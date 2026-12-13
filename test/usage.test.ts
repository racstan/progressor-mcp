import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { emptyUsageBook, projectName, priceOf, scanUsage, usageCost, usageView } from "../src/usage.js";
import { tempDir } from "./tmp.js";

const reply = (id: string, at: string, model: string, u: Partial<Record<string, number>> = {}) =>
  JSON.stringify({ type: "assistant", timestamp: at, message: { id, model, usage: { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 5, cache_read_input_tokens: 100, ...u } } }) + "\n";

function logs() {
  const root = tempDir("progressor-usage-");
  mkdirSync(join(root, "C--Code-App"), { recursive: true });
  return { root, file: join(root, "C--Code-App", "a.jsonl") };
}

describe("reading AI logs", () => {
  it("adds tokens per day, project and model, a split reply once", async () => {
    const { root, file } = logs();
    writeFileSync(file, reply("m1", "2026-12-01T10:00:00Z", "claude-sonnet-4-5") + reply("m1", "2026-12-01T10:00:01Z", "claude-sonnet-4-5") + reply("m2", "2026-12-01T11:00:00Z", "claude-opus-4-5") + "not json\n" + JSON.stringify({ type: "user" }) + "\n");
    const book = emptyUsageBook();
    await scanUsage(book, root);
    const day = Object.values(book.days)[0]!;
    const project = day["C--Code-App"]!;
    expect(project["claude-sonnet-4-5"]).toEqual({ input: 10, output: 20, cacheWrite: 5, cacheRead: 100 });
    expect(project["claude-opus-4-5"]!.output).toBe(20);
  });

  it("reads only what is new on the next scan, and never half a line", async () => {
    const { root, file } = logs();
    writeFileSync(file, reply("m1", "2026-12-01T10:00:00Z", "claude-sonnet-4-5"));
    const book = emptyUsageBook();
    await scanUsage(book, root);
    appendFileSync(file, reply("m2", "2026-12-01T10:05:00Z", "claude-sonnet-4-5").slice(0, 30)); // half written
    await scanUsage(book, root);
    appendFileSync(file, reply("m2", "2026-12-01T10:05:00Z", "claude-sonnet-4-5").slice(30));
    await scanUsage(book, root);
    await scanUsage(book, root);
    const u = Object.values(Object.values(book.days)[0]!["C--Code-App"]!)[0]!;
    expect(u.output).toBe(40);
  });

  it("reads sub-agent logs too and folds worktree folders into their project", async () => {
    const { root } = logs();
    mkdirSync(join(root, "C--Code-App--claude-worktrees-x", "s1", "subagents"), { recursive: true });
    writeFileSync(join(root, "C--Code-App--claude-worktrees-x", "s1", "subagents", "agent-1.jsonl"), reply("m9", "2026-12-02T10:00:00Z", "claude-haiku-4-5"));
    const book = emptyUsageBook();
    await scanUsage(book, root);
    expect(Object.keys(Object.values(book.days)[0]!)).toEqual(["C--Code-App"]);
  });

  it("skips synthetic replies and copes with a missing folder", async () => {
    const { root, file } = logs();
    writeFileSync(file, reply("m1", "2026-12-01T10:00:00Z", "<synthetic>"));
    const book = emptyUsageBook();
    await scanUsage(book, root);
    await scanUsage(book, join(root, "nowhere"));
    expect(book.days).toEqual({});
  });

  it("names a project from its folder", () => {
    expect(projectName("C--Programming-CompStack-Progressor")).toBe("Progressor");
    expect(projectName("-home-me-code-shop")).toBe("shop");
  });
});

describe("what usage costs", () => {
  const u = { input: 1_000_000, output: 1_000_000, cacheWrite: 1_000_000, cacheRead: 1_000_000 };
  it("prices known models, and falls back to the Settings prices for others", () => {
    expect(priceOf("claude-sonnet-4-5")).toEqual({ input: 3, output: 15 });
    expect(usageCost(u, "claude-sonnet-4-5", { input: 0, output: 0 })).toBeCloseTo(3 + 15 + 3.75 + 0.3);
    expect(usageCost(u, "mystery", { input: 0, output: 0 })).toBeUndefined();
    expect(usageCost(u, "mystery", { input: 2, output: 10 })).toBeCloseTo(2 + 10 + 2.5 + 0.2);
  });
});

describe("the usage summary", () => {
  it("adds up today, this week and this month, by day, project and model, and warns near the limit", () => {
    const book = emptyUsageBook();
    const s = { input: 1_000_000, output: 0, cacheWrite: 0, cacheRead: 0 }; // $3 on Sonnet
    book.days["2026-12-09"] = { "C--Code-App": { "claude-sonnet-4-5": s } };
    book.days["2026-12-03"] = { "C--Code-Shop": { "claude-sonnet-4-5": s } };
    book.days["2026-11-20"] = { "C--Code-App": { "claude-sonnet-4-5": s } };
    const v = usageView(book, { now: new Date(2026, 11, 9, 12).getTime(), prices: { input: 0, output: 0 }, monthlyLimit: 7 });
    expect(v.today.cost).toBeCloseTo(3);
    expect(v.month.cost).toBeCloseTo(6);
    expect(v.month.tokens).toBe(2_000_000); // Nov 20 is last month
    expect(v.byProject.map((p) => p.name)).toEqual(["App", "Shop"]);
    expect(v.byProject[0]!.tokens).toBe(1_000_000);
    expect(v.byModel[0]!.model).toBe("claude-sonnet-4-5");
    expect(v.byDay).toHaveLength(30);
    expect(v.limit).toEqual({ amount: 7, spent: 6, percent: 86, state: "near" });
  });

  it("says over when the limit is passed and has no limit warning when none is set", () => {
    const book = emptyUsageBook();
    book.days["2026-12-09"] = { x: { "claude-sonnet-4-5": { input: 1_000_000, output: 0, cacheWrite: 0, cacheRead: 0 } } };
    const now = new Date(2026, 11, 9, 12).getTime();
    expect(usageView(book, { now, prices: { input: 0, output: 0 }, monthlyLimit: 2 }).limit?.state).toBe("over");
    expect(usageView(book, { now, prices: { input: 0, output: 0 }, monthlyLimit: 0 }).limit).toBeUndefined();
  });
});

describe("project names from the folder a chat ran in", () => {
  it("names a project after itself, not after a helper's worktree inside it", async () => {
    const { root, file } = logs();
    const at = (cwd: string, id: string) =>
      JSON.stringify({ type: "assistant", cwd, timestamp: "2026-12-01T10:00:00Z", message: { id, model: "claude-sonnet-4-5", usage: { input_tokens: 1, output_tokens: 1 } } }) + "\n";
    writeFileSync(file, at(String.raw`C:\Code\App\.claude\worktrees\agent-abed82c609b9247b4`, "m1") + at(String.raw`C:\Code\App`, "m2"));
    const book = emptyUsageBook();
    await scanUsage(book, root);
    expect(book.names["C--Code-App"]).toBe("App");
    const posix = logs();
    writeFileSync(posix.file, at("/home/me/App/.claude/worktrees/agent-x1", "m3"));
    const other = emptyUsageBook();
    await scanUsage(other, posix.root);
    expect(other.names["C--Code-App"]).toBe("App");
  });
});

describe("long log lines", () => {
  /** An AI reply whose content is `size` bytes long, with the usage after it and the time at the end, as the real logs have them. */
  const longReply = (id: string, size: number, at = "2026-12-01T10:00:00Z") =>
    `{"type":"assistant","cwd":"C:\\\\Code\\\\App","message":{"id":"${id}","model":"claude-sonnet-4-5","content":[{"type":"text","text":"${"x".repeat(size)}"}],"usage":{"input_tokens":7,"output_tokens":9,"cache_creation_input_tokens":1,"cache_read_input_tokens":2}},"timestamp":"${at}"}\n`;

  it("counts a reply of several megabytes, wherever the pieces it is read in end", async () => {
    for (const size of [3_000, 262_000, 262_144, 262_500, 300_001, 524_000, 1_100_000, 1_300_001, 2_000_000, 3_145_700, 5_000_123]) {
      const { root, file } = logs();
      writeFileSync(file, reply("m0", "2026-12-01T09:00:00Z", "claude-sonnet-4-5") + longReply("m1", size) + reply("m2", "2026-12-01T11:00:00Z", "claude-sonnet-4-5"));
      const book = emptyUsageBook();
      await scanUsage(book, root);
      const u = Object.values(Object.values(book.days)[0]!["C--Code-App"]!)[0]!;
      expect(u.output, `size ${size}`).toBe(20 + 9 + 20);
      expect(u.input, `size ${size}`).toBe(10 + 7 + 10);
    }
  });

  it("skips a long line that is not a reply, and counts the next one", async () => {
    const { root, file } = logs();
    writeFileSync(file, `{"type":"user","message":{"content":"${"y".repeat(4_000_000)}"}}\n` + reply("m1", "2026-12-01T10:00:00Z", "claude-sonnet-4-5"));
    const book = emptyUsageBook();
    await scanUsage(book, root);
    expect(Object.values(Object.values(book.days)[0]!["C--Code-App"]!)[0]!.output).toBe(20);
  });

  it("reads a long reply still being written from its start next time", async () => {
    const { root, file } = logs();
    const line = longReply("m1", 3_000_000);
    writeFileSync(file, line.slice(0, 2_500_000));
    const book = emptyUsageBook();
    await scanUsage(book, root);
    expect(book.days).toEqual({});
    appendFileSync(file, line.slice(2_500_000));
    await scanUsage(book, root);
    expect(Object.values(Object.values(book.days)[0]!["C--Code-App"]!)[0]!.output).toBe(9);
  });
});
