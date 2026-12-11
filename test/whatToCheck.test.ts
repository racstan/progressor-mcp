// What to check: the AI's short reading guide on a finished goal (complete_goal check, update_goal check),
// and the decisions that shaped a goal linked to the Task they belong to.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it } from "vitest";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { checkCountWords, decisionsByTask } from "../src/ui/whatToCheck.js";
import { tempDir } from "./tmp.js";

let root: string;
let project: Project;

beforeEach(() => {
  root = tempDir("progressor-check-");
});

async function connect() {
  project = new Project({ root, session: { id: "s", pid: process.pid } });
  project.addGoal("Sync", [{ title: "Sync button" }, { title: "Settings page" }]);
  const server = createServer(project, {
    registryFile: join(tempDir("progressor-reg-"), "registry.json"),
    settingsFile: join(tempDir("progressor-settings-"), "settings.json"),
    claudeHome: tempDir("progressor-home-"),
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "t", version: "1" });
  await client.connect(b);
  return async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    const text = r.content.map((c) => c.text).join("\n");
    if (r.isError) throw new Error(text);
    return text;
  };
}

async function finishTasks(call: Awaited<ReturnType<typeof connect>>) {
  await call("claim_goal", { goal: "sync" });
  await call("update_tasks", { operations: [{ action: "start", task: "t1" }, { action: "complete", task: "t1" }, { action: "start", task: "t2" }, { action: "complete", task: "t2" }] });
}

describe("complete_goal check", () => {
  it("keeps the AI's list on the goal, one check line each, which the plan file keeps", async () => {
    const call = await connect();
    await finishTasks(call);
    const r = await call("complete_goal", { check: ["Open Settings › Sync and press Sync now", "  ", "Check the new Board on your phone"] });
    expect(r).toContain("is done");
    expect(r).not.toMatch(/what to check/i);
    expect(project.roadmap().goal("sync")!.check).toEqual(["Open Settings › Sync and press Sync now", "Check the new Board on your phone"]);
    const file = readFileSync(join(root, ".progressor", "roadmap.md"), "utf8");
    expect(file).toContain("  - check: Open Settings › Sync and press Sync now");
  });

  it("is never required, and the reply gently asks for it when it is missing", async () => {
    const call = await connect();
    await finishTasks(call);
    const r = await call("complete_goal");
    expect(r).toContain("is done");
    expect(r).toMatch(/update_goal with check/);
    expect(project.roadmap().goal("sync")!.check).toBeUndefined();
  });

  it("status asks for it when every Task is done", async () => {
    const call = await connect();
    await finishTasks(call);
    const s = await call("get_status");
    expect(s).toMatch(/complete_goal with check/);
  });

  it("refuses more than five or one too long, changing nothing", async () => {
    const call = await connect();
    await finishTasks(call);
    await expect(call("complete_goal", { check: ["a", "b", "c", "d", "e", "f"] })).rejects.toThrow();
    await expect(call("complete_goal", { check: ["x".repeat(301)] })).rejects.toThrow();
    expect(project.roadmap().goal("sync")!.status).not.toBe("done");
  });

  it("update_goal sets it later on a finished goal without a claim, and empty removes it", async () => {
    const call = await connect();
    await finishTasks(call);
    await call("complete_goal");
    await call("update_goal", { goal: "sync", check: ["Press Sync now"] });
    expect(project.roadmap().goal("sync")!.check).toEqual(["Press Sync now"]);
    await call("update_goal", { goal: "sync", check: [] });
    expect(project.roadmap().goal("sync")!.check).toBeUndefined();
  });

  it("old goals simply have none", () => {
    project = new Project({ root, session: { id: "s", pid: process.pid } });
    project.addGoal("Old", [{ title: "A" }]);
    expect(project.roadmap().goal("old")!.check).toBeUndefined();
  });
});

describe("decisions linked to their Task", () => {
  it("update_tasks links a completed Task's decisions to it, save_decision to the Task in progress", async () => {
    const call = await connect();
    await call("claim_goal", { goal: "sync" });
    await call("update_tasks", { operations: [{ action: "start", task: "t1" }] });
    await call("save_decision", { text: "Sync every 5 minutes" });
    await call("update_tasks", { operations: [{ action: "complete", task: "t1", decisions: ["Keep the last 10 syncs"] }] });
    await call("save_decision", { text: "No Task under way" });
    const plan = project.plan("sync");
    expect(plan.decisions.map((d) => [d.text, d.task])).toEqual([
      ["Sync every 5 minutes", "t1"],
      ["Keep the last 10 syncs", "t1"],
      ["No Task under way", undefined],
    ]);
  });

  it("add_tasks with done links its decisions to the one Task it adds", async () => {
    const call = await connect();
    await call("claim_goal", { goal: "sync" });
    await call("add_tasks", { tasks: [{ title: "Fix typo", estimate: "5m", done: true }], decisions: ["British spelling"] });
    expect(project.plan("sync").decisions.map((d) => d.task)).toEqual(["t3"]);
  });
});

describe("the page's words", () => {
  it("groups decisions by Task and keeps the rest apart", () => {
    const byTask = decisionsByTask([
      { id: "c1", text: "a", task: "t1" },
      { id: "c2", text: "b" },
      { id: "c3", text: "c", task: "t1" },
    ]);
    expect(byTask.get("t1")!.map((d) => d.id)).toEqual(["c1", "c3"]);
    expect(byTask.get(undefined)!.map((d) => d.id)).toEqual(["c2"]);
  });

  it("says the count on a Board card", () => {
    expect(checkCountWords(undefined)).toBeUndefined();
    expect(checkCountWords([])).toBeUndefined();
    expect(checkCountWords(["a"])).toBe("1 thing to check");
    expect(checkCountWords(["a", "b"])).toBe("2 things to check");
  });
});
