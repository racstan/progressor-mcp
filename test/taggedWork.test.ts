// Tags on Tasks and decisions: set through the usual tools, found with find_notes, counted with the
// notes' tags, and none of it offered while Tagged notes is off.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { writeSettings } from "../src/settings.js";
import { tempDir } from "./tmp.js";

export async function connect(features: Record<string, boolean> = { taggedNotes: true }) {
  const dir = tempDir("progressor-reg-");
  const registry = join(dir, "projects.json");
  const settings = join(dir, "settings.json");
  writeSettings(settings, "features", features);
  const project = new Project({ root: tempDir("progressor-"), session: { id: "s-a", pid: process.pid } });
  const server = createServer(project, { settingsFile: settings, registryFile: registry });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return { text: r.content.map((c) => c.text).join("\n"), isError: r.isError ?? false };
  };
  const said = async (name: string, args: Record<string, unknown> = {}) => (await call(name, args)).text;
  const tools = async () => (await client.listTools()).tools;
  const toggle = (value: Record<string, boolean>) => writeSettings(settings, "features", value);
  return { call, said, tools, toggle, project, registry, settings };
}

const plan = (p: Project, goal: string) => readFileSync(join(p.root, ".progressor", "goals", `${goal}.md`), "utf8");

async function filled() {
  const c = await connect();
  await c.said("add_goal", { id: "login", title: "Login", claim: true, tasks: [{ title: "Route", estimate: "1h" }, { title: "Form" }] });
  return c;
}

describe("tags on Tasks and decisions", () => {
  it("are set by add_tasks, update_task, update_tasks, save_decision and add_small_fix, and kept in the plan", async () => {
    const c = await filled();
    await c.said("add_tasks", { tasks: [{ title: "Tests", tags: ["Full Tests Pending"] }] });
    await c.said("update_task", { task: "t1", tags: ["auth"] });
    await c.said("update_tasks", { operations: [{ action: "start", task: "t2", tags: ["ui"] }] });
    await c.said("save_decision", { text: "Use links", tags: ["auth"] });
    await c.said("add_small_fix", { title: "Typo", tags: ["wording"] });
    expect(c.project.plan("login").tasks.map((t) => t.tags)).toEqual([["auth"], ["ui"], ["full-tests-pending"]]);
    expect(c.project.plan("login").decisions[0]!.tags).toEqual(["auth"]);
    expect(c.project.plan("small-fixes").tasks[0]!.tags).toEqual(["wording"]);
    expect(plan(c.project, "login")).toContain("  - tags: full-tests-pending");
    await c.said("update_task", { task: "t1", tags: [] });
    await c.said("save_decision", { id: "c1", text: "Use links only" });
    expect(c.project.plan("login").tasks[0]!.tags).toBeUndefined();
    expect(c.project.plan("login").decisions[0]!.tags).toEqual(["auth"]); // left out keeps them
  });

  it("name an existing tag a new one is close to", async () => {
    const c = await filled();
    await c.said("save_note", { text: "n", tags: ["buttons"] });
    for (const [tool, args] of [
      ["update_task", { task: "t1", tags: ["button"] }],
      ["save_decision", { text: "d", tags: ["ui-buttons"] }],
      ["add_tasks", { tasks: [{ title: "x", tags: ["butons"] }] }],
      ["update_tasks", { operations: [{ action: "start", task: "t2", tags: ["button-looks"] }] }],
      ["add_small_fix", { title: "y", tags: ["Buttonss"] }],
    ] as const)
      expect(await c.said(tool, args), tool).toMatch(/New tag "[a-z-]+" is close to "/);
    expect(await c.said("update_task", { task: "t1", tags: ["buttons"] })).not.toContain("close to");
  });

  it("are found by find_notes with their state, and counted with the notes'", async () => {
    const c = await filled();
    await c.said("save_note", { text: "Run all tests before release", tags: ["full-tests-pending"] });
    await c.said("update_tasks", { operations: [{ action: "complete", task: "t1", tags: ["full-tests-pending"] }] });
    await c.said("save_decision", { text: "Tests run at night", tags: ["full-tests-pending"] });
    const said = await c.said("find_notes", { tags: ["full-tests-pending"] });
    expect(said).toContain("k1 [full-tests-pending] Run all tests before release");
    expect(said).toContain("login t1 Task (done) [full-tests-pending]: Route");
    expect(said).toContain("login c1 Decision [full-tests-pending]: Tests run at night");
    expect(await c.said("find_notes")).toContain("- full-tests-pending (3)");
    expect(await c.said("get_status", { full: true })).toContain("Notes by tag: full-tests-pending (3).");
    expect(await c.said("find_notes", { tags: ["full-tests-pending"], query: "night" })).not.toContain("Route");
  });

  it("stay with a Task moved to another Goal", async () => {
    const c = await filled();
    await c.said("add_goal", { id: "next", title: "Next" });
    await c.said("update_task", { task: "t1", tags: ["auth"] });
    await c.said("move_task", { task: "t1", to_goal: "next" });
    expect(c.project.plan("next").tasks[0]!.tags).toEqual(["auth"]);
  });
});

describe("with Tagged notes off", () => {
  it("lists every tool as before and refuses or drops tags, keeping the stored ones", async () => {
    const off = await connect({ taggedNotes: false });
    const before = await off.tools();
    for (const t of before) expect(JSON.stringify(t.inputSchema), t.name).not.toContain('"tags"');

    const c = await filled();
    await c.said("update_task", { task: "t1", tags: ["auth"] });
    c.toggle({ taggedNotes: false });
    expect((await c.call("update_task", { task: "t1", tags: ["x"] })).isError).toBe(true);
    expect((await c.call("save_decision", { text: "d", tags: ["x"] })).isError).toBe(true);
    await c.said("update_task", { task: "t1", summary: "New words" });
    await c.said("update_tasks", { operations: [{ action: "complete", task: "t1" }] });
    expect(c.project.plan("login").tasks[0]!.tags).toEqual(["auth"]);
    expect(await c.said("get_status", { full: true })).not.toContain("by tag");
  });
});
