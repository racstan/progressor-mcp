// Cost per goal: token use read from Claude Code's transcripts by the hooks, attributed to the goal and
// step the chat was working on (its own Progressor tool calls say which), kept in .progressor/cost.json.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CostBook, collectTranscript, emptyBook, eachLine, goalCost, money, pastActivity, pastDaily, readBook, tokenWords, totalTokens } from "../src/cost.js";
import { tempDir } from "./tmp.js";

const usage = (input: number, output: number, cacheWrite = 0, cacheRead = 0) => ({
  input_tokens: input,
  output_tokens: output,
  cache_creation_input_tokens: cacheWrite,
  cache_read_input_tokens: cacheRead,
});
const reply = (id: string, u: ReturnType<typeof usage>, tools: { name: string; input: Record<string, unknown> }[] = []) =>
  JSON.stringify({ type: "assistant", message: { id, usage: u, content: tools.map((t) => ({ type: "tool_use", ...t })) } });
const user = () => JSON.stringify({ type: "user", message: { content: "hi" } });
const tool = (name: string, input: Record<string, unknown>) => ({ name: `mcp__progressor__${name}`, input });

function transcript(lines: string[]): string {
  const file = join(tempDir("progressor-cost-"), "chat.jsonl");
  writeFileSync(file, lines.map((l) => `${l}\n`).join(""));
  return file;
}

describe("reading a transcript", () => {
  it("adds each reply's tokens to the goal and step the chat had started, from its own tool calls", () => {
    const file = transcript([
      user(),
      reply("m1", usage(10, 5), [tool("claim_goal", { goal: "login" })]),
      reply("m2", usage(20, 10), [tool("start_task", { task: "t1" })]),
      reply("m3", usage(1, 1, 100, 1000)),
      reply("m4", usage(2, 2), [tool("complete_task", { task: "t1" })]),
      reply("m5", usage(3, 3)),
    ]);
    const book = emptyBook();
    collectTranscript(book, file);
    // m1 had no goal yet; m2 is the goal's (its start_task counts from the next reply); m3 and m4 are t1's; m5 the goal's again
    expect(book.other).toEqual({ input: 10, output: 5, cacheWrite: 0, cacheRead: 0 });
    expect(book.goals.login!.steps.t1).toEqual({ input: 3, output: 3, cacheWrite: 100, cacheRead: 1000 });
    expect(book.goals.login!.usage).toEqual({ input: 23, output: 13, cacheWrite: 0, cacheRead: 0 });
    expect(totalTokens(goalCost(book, "login"))).toBe(23 + 13 + 6 + 1100);
  });

  it("counts a reply split over several lines once", () => {
    const file = transcript([reply("m1", usage(10, 5), [tool("claim_goal", { goal: "a" })]), reply("m2", usage(7, 7)), reply("m2", usage(7, 7))]);
    const book = emptyBook();
    collectTranscript(book, file);
    expect(book.goals.a!.usage).toEqual({ input: 7, output: 7, cacheWrite: 0, cacheRead: 0 });
  });

  it("follows the goal a tool names, update_tasks starts, and leaves the goal on complete_goal or release_goal", () => {
    const file = transcript([
      reply("m1", usage(1, 0), [tool("claim_goal", { goal: "a" }), tool("claim_goal", { goal: "b" })]),
      reply("m2", usage(1, 0), [tool("start_task", { task: "t2", goal: "a" })]),
      reply("m3", usage(2, 0), [tool("update_tasks", { goal: "b", operations: [{ action: "complete", task: "t1" }, { action: "start", task: "t3" }] })]),
      reply("m4", usage(4, 0), [tool("complete_goal", { goal: "b" })]),
      reply("m5", usage(8, 0)),
    ]);
    const book = emptyBook();
    collectTranscript(book, file);
    expect(book.goals.a!.steps.t2!.input).toBe(2); // m3
    expect(book.goals.b!.steps.t3!.input).toBe(4); // m4
    expect(book.other.input).toBe(1 + 8); // m1 (b claimed last, nothing started), then m5 with no goal
    expect(book.goals.b!.usage.input).toBe(1); // m2: b was the latest claimed until start_task named a
  });

  it("reads only what is new on the next run, and keeps the chat's place", () => {
    const file = transcript([reply("m1", usage(1, 0), [tool("claim_goal", { goal: "a" }), tool("start_task", { task: "t1" })])]);
    const book = emptyBook();
    collectTranscript(book, file);
    appendFileSync(file, `${reply("m2", usage(5, 0))}\n${reply("m3", usage(6, 0)).slice(0, 20)}`); // the last line is still being written
    collectTranscript(book, file);
    expect(book.goals.a!.steps.t1!.input).toBe(5);
    appendFileSync(file, `${reply("m3", usage(6, 0)).slice(20)}\n`);
    collectTranscript(book, file);
    expect(book.goals.a!.steps.t1!.input).toBe(11);
  });

  it("skips lines it cannot read, and a missing transcript", () => {
    const file = transcript(["not json", reply("m1", usage(1, 1))]);
    const book = emptyBook();
    collectTranscript(book, file);
    collectTranscript(book, join(tempDir("progressor-cost-"), "gone.jsonl"));
    expect(book.other).toEqual({ input: 1, output: 1, cacheWrite: 0, cacheRead: 0 });
  });
});

describe("the book on disk", () => {
  it("reads an empty book from a missing or damaged file", () => {
    const dir = tempDir("progressor-cost-book-");
    expect(readBook(join(dir, "cost.json"))).toEqual(emptyBook());
    writeFileSync(join(dir, "cost.json"), "{oops");
    expect(readBook(join(dir, "cost.json"))).toEqual(emptyBook());
    const book: CostBook = emptyBook();
    writeFileSync(join(dir, "cost.json"), JSON.stringify(book));
    expect(JSON.parse(readFileSync(join(dir, "cost.json"), "utf8"))).toEqual(book);
  });
});

describe("in plain words", () => {
  it("says tokens briefly", () => {
    expect(tokenWords(950)).toBe("950 tokens");
    expect(tokenWords(12_400)).toBe("12k tokens");
    expect(tokenWords(3_450_000)).toBe("3.5M tokens");
    expect(tokenWords(3_991_400_000)).toBe("4B tokens");
    expect(tokenWords(12_300_000_000)).toBe("12.3B tokens");
  });

  it("prices tokens like the API: cache writes at 1.25 times input, cache reads at a tenth", () => {
    const u = { input: 1_000_000, output: 1_000_000, cacheWrite: 1_000_000, cacheRead: 1_000_000 };
    expect(money(u, { input: 3, output: 15 })).toBeCloseTo(3 + 15 + 3.75 + 0.3);
    expect(money(u, { input: 0, output: 0 })).toBeUndefined();
  });
});

describe("the hooks count it", () => {
  it("adds a chat's new token use on each message and at the end of each reply, keeping it out of git", async () => {
    const { Project } = await import("../src/project.js");
    const { runHook } = await import("../src/hooks.js");
    const root = tempDir("progressor-cost-hook-");
    const p = new Project({ root, session: { id: "s", pid: process.pid } });
    p.addGoal("Login", [{ title: "Route" }]);
    const file = transcript([reply("m1", usage(1, 0), [tool("claim_goal", { goal: "login" }), tool("start_task", { task: "t1" })])]);
    const env = { PROGRESSOR_ROOT: root, PROGRESSOR_REGISTRY: join(tempDir("progressor-reg-"), "projects.json") };
    runHook({ event: "prompt", input: JSON.stringify({ transcript_path: file }), env, canRun: () => true });
    appendFileSync(file, `${reply("m2", usage(40, 2))}\n`);
    expect(runHook({ event: "stop", input: JSON.stringify({ transcript_path: file }), env, canRun: () => true })).toBe("");
    expect(p.costBook().goals.login!.steps.t1).toEqual({ input: 40, output: 2, cacheWrite: 0, cacheRead: 0 });
    expect(readFileSync(join(root, ".progressor", ".gitignore"), "utf8")).toMatch(/^cost\/$/m);
  });
});

describe("following the goal from the tool's reply", () => {
  const call = (id: string, name: string, input: Record<string, unknown>) => ({ id, name: `mcp__progressor__${name}`, input });
  const result = (id: string, text: string, asBlocks = false) =>
    JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: asBlocks ? [{ type: "text", text }] : text }] } });
  const taskJson = (goal: string, task: string, status: string) => JSON.stringify({ tasks: [{ ref: `progressor://${goal}/${task}`, id: task, title: "x", status }] });
  const tokens = (u: { input: number }) => u.input;

  it("books to a Goal added with claim: true, whose input names only a title", () => {
    const file = transcript([
      reply("m1", usage(1, 0), [call("c1", "add_goal", { title: "Fix things", claim: true })]),
      result("c1", "Goal: Fix things (progressor://fix-things), claimed by this Session\nDone when: ..."),
      reply("m2", usage(10, 0)),
    ]);
    const book = emptyBook();
    collectTranscript(book, file);
    expect(tokens(book.goals["fix-things"]!.usage)).toBe(10);
    expect(tokens(book.other)).toBe(1);
  });

  it("does not claim a Goal that add_goal only added", () => {
    const file = transcript([reply("m1", usage(1, 0), [call("c1", "add_goal", { title: "Later" })]), result("c1", "Added Goal later (progressor://later)."), reply("m2", usage(10, 0))]);
    const book = emptyBook();
    collectTranscript(book, file);
    expect(book.goals.later).toBeUndefined();
    expect(tokens(book.other)).toBe(11);
  });

  it("takes the Goal and Task of update_tasks start from its reply, though the call names no goal", () => {
    const file = transcript([
      reply("m1", usage(1, 0), [call("c1", "update_tasks", { operations: [{ action: "start", task: "t2" }] })]),
      result("c1", taskJson("fix-stats", "t2", "in progress"), true),
      reply("m2", usage(10, 0)),
      reply("m3", usage(100, 0), [call("c2", "update_tasks", { operations: [{ action: "complete", task: "t2" }, { action: "start", task: "t3" }] })]),
      result("c2", JSON.stringify({ tasks: [{ ref: "progressor://fix-stats/t2", id: "t2", status: "done" }, { ref: "progressor://fix-stats/t3", id: "t3", status: "in progress" }] })),
      reply("m4", usage(1000, 0)),
    ]);
    const book = emptyBook();
    collectTranscript(book, file);
    expect(tokens(book.goals["fix-stats"]!.steps.t2!)).toBe(10 + 100);
    expect(tokens(book.goals["fix-stats"]!.steps.t3!)).toBe(1000);
    expect(tokens(book.other)).toBe(1);
  });

  it("follows set_task_state, and ignores calls that name another project", () => {
    const file = transcript([
      reply("m1", usage(1, 0), [call("c1", "claim_goal", { goal: "mine" })]),
      reply("m2", usage(2, 0), [call("c2", "claim_goal", { goal: "theirs", project: "Other" }), call("c3", "update_tasks", { project: "Other", operations: [{ action: "start", task: "t9" }] })]),
      result("c2", "Goal: Theirs (progressor://theirs), claimed by this Session"),
      result("c3", taskJson("theirs", "t9", "in progress")),
      reply("m3", usage(4, 0), [call("c4", "set_task_state", { task: "t1", state: "with a helper" })]),
      result("c4", taskJson("mine", "t1", "with a helper")),
      reply("m4", usage(8, 0)),
    ]);
    const book = emptyBook();
    collectTranscript(book, file);
    expect(book.goals.theirs).toBeUndefined();
    expect(tokens(book.goals.mine!.usage)).toBe(2 + 4);
    expect(tokens(book.goals.mine!.steps.t1!)).toBe(8);
  });

  it("keeps a call waiting for its reply between two reads of the transcript", () => {
    const file = transcript([reply("m1", usage(1, 0), [call("c1", "add_goal", { title: "G", claim: true })])]);
    const book = emptyBook();
    collectTranscript(book, file);
    appendFileSync(file, result("c1", "Goal: G (progressor://g), claimed by this Session") + "\n" + reply("m2", usage(5, 0)) + "\n");
    collectTranscript(book, file);
    expect(tokens(book.goals.g!.usage)).toBe(5);
  });
});

describe("on the dashboard", () => {
  it("gives each goal's and step's tokens, and money once a price is set in Settings", async () => {
    const { Project } = await import("../src/project.js");
    const { startDashboard } = await import("../src/dashboard/http.js");
    const { writeSettings } = await import("../src/settings.js");
    const { costWords } = await import("../src/costWords.js");
    const root = tempDir("progressor-cost-dash-");
    const p = new Project({ root, session: { id: "s", pid: process.pid } });
    p.addGoal("Login", [{ title: "Route" }]);
    p.collectCost(transcript([reply("m1", usage(1, 0), [tool("claim_goal", { goal: "login" }), tool("start_task", { task: "t1" })]), reply("m2", usage(1_000_000, 0))]));
    const registryFile = join(tempDir("progressor-reg-"), "projects.json");
    const settingsFile = join(tempDir("progressor-set-"), "settings.json");
    const dash = await startDashboard({ project: p, registryFile, settingsFile, port: 20000 + Math.floor(Math.random() * 20000) });
    try {
      const entry = (await (await fetch(new URL("/api/projects", dash.url!))).json())[0] as { id: string };
      const get = async () => (await (await fetch(new URL(`/api/projects/${entry.id}/cost`, dash.url!))).json()) as { priced: boolean; goals: Record<string, { tokens: number; money?: number; steps: Record<string, { tokens: number; money?: number }> }>; other: { tokens: number } };
      const first = await get();
      expect(first.priced).toBe(false);
      expect(first.goals.login).toEqual({ tokens: 1_000_000, steps: { t1: { tokens: 1_000_000 } } });
      expect(first.other.tokens).toBe(1);
      writeSettings(settingsFile, "cost", { inputPrice: 3, outputPrice: 15 });
      const priced = await get();
      expect(priced.goals.login!.money).toBeCloseTo(3);
      expect(costWords(priced.goals.login!)).toBe("Used 1M tokens (about $3.00)");
      expect(costWords({ tokens: 950 })).toBe("Used 950 tokens");
    } finally {
      await dash.close();
    }
  });
});

describe("helpers and sub-agents", () => {
  it("adds a sub-agent's tokens to the step its chat was on, and reads only what is new", async () => {
    const { mkdirSync } = await import("node:fs");
    const { collectChat } = await import("../src/cost.js");
    const dir = tempDir("progressor-cost-sub-");
    const main = join(dir, "abc.jsonl");
    writeFileSync(main, [reply("m1", usage(1, 0), [tool("claim_goal", { goal: "login" }), tool("start_task", { task: "t2" })]), reply("m2", usage(5, 0))].map((l) => `${l}\n`).join(""));
    mkdirSync(join(dir, "abc", "subagents"), { recursive: true });
    const sub = join(dir, "abc", "subagents", "agent-x.jsonl");
    writeFileSync(sub, `${reply("s1", usage(100, 10))}\n`);
    const book = emptyBook();
    collectChat(book, main);
    expect(book.goals.login!.steps.t2).toEqual({ input: 105, output: 10, cacheWrite: 0, cacheRead: 0 });
    collectChat(book, main);
    expect(book.goals.login!.steps.t2!.input).toBe(105);
  });

  it("adds a helper chat's tokens to the step its branch is for, though it claims nothing", async () => {
    const { mkdirSync } = await import("node:fs");
    const { Project } = await import("../src/project.js");
    const { runHook } = await import("../src/hooks.js");
    const root = tempDir("progressor-cost-wt-");
    const p = new Project({ root, session: { id: "s", pid: process.pid } });
    p.addGoal("Login", [{ title: "Route" }, { title: "Docs" }]);
    p.claimGoal("login");
    const gitdir = join(root, ".git", "worktrees", "h");
    mkdirSync(gitdir, { recursive: true });
    writeFileSync(join(gitdir, "HEAD"), "ref: refs/heads/claude/t2-docs-abc\n");
    writeFileSync(join(gitdir, "commondir"), "../..\n");
    const wt = join(tempDir("progressor-wt-"), "h");
    mkdirSync(wt, { recursive: true });
    writeFileSync(join(wt, ".git"), `gitdir: ${gitdir}\n`);
    const file = transcript([reply("m1", usage(40, 2))]);
    const env = { CLAUDE_PROJECT_DIR: wt, PROGRESSOR_REGISTRY: join(tempDir("progressor-reg-"), "projects.json") };
    runHook({ event: "stop", input: JSON.stringify({ transcript_path: file }), env, isAlive: () => true, canRun: () => true });
    expect(p.costBook().goals.login!.steps.t2).toEqual({ input: 40, output: 2, cacheWrite: 0, cacheRead: 0 });
  });
});

describe("money in words", () => {
  it("groups thousands so a large amount is easy to read", async () => {
    const { moneyWords } = await import("../src/costWords.js");
    expect(moneyWords(2212.45)).toBe("$2,212.45");
    expect(moneyWords(1234567.8)).toBe("$1,234,567.80");
    expect(moneyWords(3.4)).toBe("$3.40");
    expect(moneyWords(0.001)).toBe("under $0.01");
  });
});

describe("transcripts are read in small pieces (memory rule s11)", () => {
  const reply = (n: number, at: string) =>
    JSON.stringify({ type: "assistant", timestamp: at, message: { id: `m${n}`, usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: "text", text: `é ${"x".repeat(n % 7)}` }] } });

  it("gives each whole line once, across piece boundaries, and stops before a line not yet finished", () => {
    const file = join(tempDir(), "chat.jsonl");
    const lines = ["first", "", "sécond line", "a".repeat(25), "last"];
    writeFileSync(file, `${lines.join("\n")}\nhalf`);
    const seen: string[] = [];
    const end = eachLine(file, 0, (l) => seen.push(l), 8);
    expect(seen).toEqual(["first", "", "sécond line", "a".repeat(25), "last"]);
    expect(end).toBe(Buffer.byteLength(`${lines.join("\n")}\n`));
    const after: string[] = [];
    expect(eachLine(file, Buffer.byteLength("first\n"), (l) => after.push(l), 8, Buffer.byteLength("first\n\nsécond line\n"))).toBe(
      Buffer.byteLength("first\n\nsécond line\n"),
    );
    expect(after).toEqual(["", "sécond line"]);
  });

  it("counts a big transcript the same as before", () => {
    const file = join(tempDir(), "big.jsonl");
    const text = Array.from({ length: 3000 }, (_, i) => reply(i, `2026-11-${String(1 + (i % 28)).padStart(2, "0")}T10:00:00.000Z`)).join("\n");
    writeFileSync(file, `${text}\n`);
    const book = emptyBook();
    collectTranscript(book, file);
    expect(totalTokens(book.other)).toBe(3000 * 15);
    expect(book.chats[file]!.offset).toBe(Buffer.byteLength(`${text}\n`));
    const old: CostBook = { ...emptyBook(), chats: { [file]: { offset: book.chats[file]!.offset } } };
    delete (old as Partial<CostBook>).active;
    delete (old as Partial<CostBook>).daily;
    expect(pastActivity(old)!.length).toBe(book.active!.length);
    expect(pastDaily(old)).toEqual(book.daily);
  });
});
