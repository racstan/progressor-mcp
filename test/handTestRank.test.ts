import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { backlogView } from "../src/dashboard/routes/backlog.js";
import { projectEntry } from "../src/dashboard/registry.js";
import { byRank, compareRank, rankWords } from "../src/handRank.js";
import { parsePlanFile } from "../src/planFile.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { overdueForAI } from "../src/untried.js";
import { orderItems } from "../src/ui/walkthrough.js";
import { tempDir, withoutDates } from "./tmp.js";

const NOW = new Date("2026-12-17T10:00:00.000Z");
let root: string;
let agent: Project;
let client: Client;
let d: Dashboard;
let id: string;

const planText = () => withoutDates(readFileSync(join(root, ".progressor/goals/attachments.md"), "utf8"));
const plan = () => parsePlanFile(planText(), "attachments");
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  return { text: r.content.map((c) => c.text).join("\n"), isError: r.isError ?? false };
};

beforeEach(async () => {
  root = tempDir("progressor-rank-");
  agent = new Project({ root, session: { id: "s-a", pid: process.pid }, now: () => NOW });
  const goal = agent.addGoal("Attachments", [{ title: "Read attached files" }]);
  agent.claimGoal(goal.id);
  const server = createServer(agent);
  const [c, s] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(s), client.connect(c)]);
  d = await startDashboard({ project: agent, registryFile: join(tempDir("progressor-registry-"), "projects.json"), port: 20000 + Math.floor(Math.random() * 20000) });
  id = projectEntry(root).id;
});
afterEach(async () => {
  await d.close();
});

describe("ranking helpers", () => {
  it("puts try-now first, then high, normal and low, keeping the order of equals", () => {
    const list = [
      { n: "a", priority: "low" as const },
      { n: "b" },
      { n: "c", priority: "high" as const },
      { n: "d", tryNow: true, priority: "low" as const },
      { n: "e" },
    ];
    expect(byRank(list).map((x) => x.n)).toEqual(["d", "c", "b", "e", "a"]);
    expect(compareRank({}, { priority: "normal" })).toBe(0);
    expect(rankWords({ tryNow: true, priority: "high" })).toBe("try now, high priority");
    expect(rankWords({})).toBe("");
  });

  it("ranks the walkthrough and the AI's overdue list the same way", () => {
    const item = (key: string, extra = {}) => ({ key, projectId: "p", goalId: "g", goalTitle: "G", projectName: "P", testId: key, added: "2026-11-01T00:00:00Z", ...extra });
    expect(orderItems([item("a"), item("b", { priority: "high" }), item("c", { tryNow: true })]).map((i) => i.key)).toEqual(["c", "b", "a"]);
    const w = (id: string, extra = {}) => ({ goal: "g", id, text: id, at: "2026-11-01T00:00:00Z", ...extra });
    expect(overdueForAI([w("a"), w("b", { priority: "high" })], 3, NOW).map((t) => t.id)).toEqual(["b", "a"]);
  });
});

describe("a manual test's priority and try-now highlight in the plan", () => {
  it("is stored as detail lines only when it is not the default, and reads back", () => {
    agent.addHandTest("Plain");
    agent.addHandTest("Urgent", undefined, "t1", { priority: "high", tryNow: true });
    agent.addHandTest("Later", undefined, undefined, { priority: "low" });
    const text = planText();
    expect(text).toContain("- [ ] Plain ^h1\n- [ ] Urgent ^h2\n  - task: ^t1\n  - priority: high\n  - try now: yes\n");
    expect(plan().handTests.map((h) => [h.priority, h.tryNow])).toEqual([["normal", false], ["high", true], ["low", false]]);
  });

  it("reads old plans as normal and not highlighted, and an odd priority as normal", () => {
    const old = parsePlanFile("# G\n\n## Tasks\n\n- [ ] A ^t1\n\n## Hand tests\n\n- [ ] Old one ^h1\n- [ ] Odd ^h2\n  - priority: urgent!!\n", "g");
    expect(old.handTests.map((h) => [h.priority, h.tryNow])).toEqual([["normal", false], ["normal", false]]);
  });

  it("changes and clears the rank without touching the mark or the text", () => {
    agent.addHandTest("Check it");
    agent.markHandTest("attachments", "h1", "works", "ok", "AI");
    agent.setHandTestRank("attachments", "h1", { priority: "high", tryNow: true });
    expect(plan().handTest("h1")).toMatchObject({ priority: "high", tryNow: true, result: "works", note: "ok", text: "Check it" });
    agent.setHandTestRank("attachments", "h1", { tryNow: false });
    expect(plan().handTest("h1")).toMatchObject({ priority: "high", tryNow: false });
    agent.setHandTestRank("attachments", "h1", { priority: "normal" });
    expect(planText()).not.toContain("priority");
  });
});

describe("the tools", () => {
  it("save_hand_test adds one with a priority and try_now, and changes them later", async () => {
    const added = await call("save_hand_test", { text: "Open the page", priority: "high", try_now: true });
    expect(added.isError).toBe(false);
    expect(plan().handTest("h1")).toMatchObject({ priority: "high", tryNow: true });
    const low = await call("save_hand_test", { id: "h1", priority: "low", try_now: false });
    expect(low.text).toContain("low priority");
    expect(plan().handTest("h1")).toMatchObject({ priority: "low", tryNow: false });
  });

  it("save_hand_test without them still works as before", async () => {
    await call("save_hand_test", { text: "Plain" });
    expect(plan().handTest("h1")).toMatchObject({ priority: "normal", tryNow: false });
  });

  it("update_tasks, add_tasks and complete_goal take plain texts, or ones starting with [high], [low] and [now]", async () => {
    await call("add_tasks", { tasks: [{ title: "Second", hand_tests: ["Plain", "[high] Ranked"] }] });
    await call("update_tasks", { operations: [{ action: "complete", task: "t1", hand_tests: ["[now] Now!", "Plain too"] }] });
    await call("complete_goal", { hand_tests: ["[low][now]  At the end"] });
    const tests = plan().handTests;
    expect(tests.map((h) => [h.text, h.priority, h.tryNow])).toEqual([
      ["Plain", "normal", false],
      ["Ranked", "high", false],
      ["Now!", "normal", true],
      ["Plain too", "normal", false],
      ["At the end", "low", true],
    ]);
  });

  it("an empty text in an object is refused before anything is saved", async () => {
    const r = await call("update_tasks", { operations: [{ action: "complete", task: "t1", hand_tests: ["[high]  "] }] });
    expect(r.isError).toBe(true);
    expect(plan().handTests).toHaveLength(0);
  });
});

describe("the dashboard", () => {
  const post = (goal: string, test: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(new URL(`/api/projects/${id}/goals/${goal}/hand-tests/${test}`, d.url), {
      method: "POST",
      headers: { origin: new URL(d.url).origin, "x-progressor": "mark", "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  it("lets the Developer set priority and try now, and refuses nonsense", async () => {
    agent.addHandTest("Check it");
    expect((await post("attachments", "h1", { priority: "high", tryNow: true })).status).toBe(200);
    expect(plan().handTest("h1")).toMatchObject({ priority: "high", tryNow: true, result: "pending" });
    expect((await post("attachments", "h1", { priority: "urgent" })).status).toBe(400);
    expect((await post("attachments", "h1", { tryNow: "yes" })).status).toBe(400);
    expect((await post("attachments", "h9", { tryNow: true })).status).toBe(404);
    expect((await post("attachments", "h1", { tryNow: false }, { "x-progressor": "" })).status).toBe(403);
  });

  it("lists the backlog in rank order, with the try-now ones across every goal on top", async () => {
    agent.addHandTest("Plain");
    agent.addHandTest("Soon", undefined, undefined, { priority: "high" });
    agent.addHandTest("Right now", undefined, undefined, { tryNow: true });
    const other = agent.addGoal("Other", [{ title: "X" }]);
    agent.claimGoal(other.id);
    agent.addHandTest("Elsewhere now", other.id, undefined, { tryNow: true, priority: "high" });
    const view = backlogView(agent);
    const mine = view.goals.find((g) => g.id === "attachments")!;
    expect(mine.tests.map((t) => t.text)).toEqual(["Right now", "Soon", "Plain"]);
    expect(view.goals.map((g) => g.id)).toEqual(["other", "attachments"]);
    expect(view.tryNow.map((t) => [t.goal, t.text])).toEqual([["other", "Elsewhere now"], ["attachments", "Right now"]]);
  });
});
