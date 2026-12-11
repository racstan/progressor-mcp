// MCP tool hygiene: every tool says what kind of tool it is (annotations), and the main tools answer
// with structured data and a schema for it, beside the same text older apps read.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { FEATURE_IDS } from "../src/features.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { writeSettings } from "../src/settings.js";
import { TOOL_ANNOTATIONS } from "../src/tools/annotations.js";
import { tempDir } from "./tmp.js";

let client: Client;
let settingsFile: string;

async function connect() {
  settingsFile = join(tempDir("progressor-set-"), "settings.json");
  const project = new Project({ root: tempDir("progressor-hyg-"), session: { id: "s", pid: process.pid }, isAlive: (p) => p === process.pid });
  const server = createServer(project, { settingsFile, registryFile: join(tempDir("progressor-reg-"), "projects.json") });
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
}

beforeEach(connect);

type Result = { content: { type: string; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
const call = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as Result;
const listed = async () => (await client.listTools()).tools;

describe("annotations", () => {
  it("every tool says whether it only reads and whether it reaches outside the plan; tools that change it also say whether they can remove or replace and whether a repeat changes more", async () => {
    for (const t of await listed()) {
      const a = t.annotations ?? {};
      expect(typeof t.title, `${t.name} title`).toBe("string");
      expect(typeof a.readOnlyHint, `${t.name} readOnlyHint`).toBe("boolean");
      expect(typeof a.openWorldHint, `${t.name} openWorldHint`).toBe("boolean");
      if (a.readOnlyHint) continue;
      expect(typeof a.destructiveHint, `${t.name} destructiveHint`).toBe("boolean");
      expect(typeof a.idempotentHint, `${t.name} idempotentHint`).toBe("boolean");
    }
  });

  it("the table names exactly the tools there are, so a new tool can't be left out", async () => {
    expect(Object.keys(TOOL_ANNOTATIONS).sort()).toEqual((await listed()).map((t) => t.name).sort());
  });

  it("marks the lookups read-only, the removals destructive, the additions not, and nothing open-world", async () => {
    const by = Object.fromEntries((await listed()).map((t) => [t.name, t.annotations ?? {}]));
    for (const name of ["get_status", "get_item", "launch_readiness"]) expect(by[name]!.readOnlyHint, name).toBe(true);
    for (const name of ["drop_goal", "update_context", "plan_history", "end_detour", "update_tasks"]) expect(by[name]!.destructiveHint, name).toBe(true);
    for (const name of ["add_goal", "add_tasks", "add_small_fix", "start_detour", "reply_to_developer"]) {
      expect(by[name]!.readOnlyHint, name).toBe(false);
      expect(by[name]!.destructiveHint, name).toBe(false);
    }
    for (const [name, a] of Object.entries(by)) expect(a.openWorldHint, name).toBe(false);
  });

  it("stay on the tools still listed when features are switched off", async () => {
    writeSettings(settingsFile, "features", Object.fromEntries(FEATURE_IDS.map((id) => [id, false])));
    const tools = await listed();
    expect(tools.length).toBeLessThan(Object.keys(TOOL_ANNOTATIONS).length);
    for (const t of tools) expect(typeof t.annotations?.readOnlyHint, t.name).toBe("boolean");
  });
});

describe("structured answers", () => {
  const STRUCTURED = ["get_status", "get_item", "add_tasks", "add_small_fix", "update_tasks", "update_task", "set_task_state", "move_task"];

  it("the main tools list an output schema", async () => {
    const by = Object.fromEntries((await listed()).map((t) => [t.name, t]));
    for (const name of STRUCTURED) expect(by[name]!.outputSchema?.type, name).toBe("object");
  });

  it("get_status gives the project folder and the held Goals with their Tasks' counts, and keeps its text", async () => {
    await call("add_goal", { title: "Login", claim: true, tasks: [{ title: "Route", estimate: "1h" }, { title: "Form" }] });
    const r = await call("get_status");
    expect(r.content[0]!.text).toMatch(/Login/);
    const s = r.structuredContent as { project_folder: string; held: { id: string; title: string; status: string; done: number; total: number; next_task?: { id: string } }[] };
    expect(s.project_folder).toBeTruthy();
    expect(s.held).toHaveLength(1);
    expect(s.held[0]).toMatchObject({ id: "login", title: "Login", done: 0, total: 2, next_task: { id: "t1" } });
  });

  it("get_item gives each item found, and a bad ref its own error", async () => {
    await call("add_goal", { title: "Login", claim: true, tasks: [{ title: "Route", estimate: "1h" }] });
    const r = await call("get_item", { refs: ["progressor://login/t1", "progressor://login/t9"] });
    expect(r.isError).toBeFalsy();
    expect(r.content[0]!.text).toMatch(/Route/);
    const items = (r.structuredContent as { items: Record<string, unknown>[] }).items;
    expect(items[0]).toMatchObject({ ref: "progressor://login/t1", kind: "task", title: "Route", status: "pending" });
    expect(items[1]).toMatchObject({ ref: "progressor://login/t9" });
    expect(items[1]!.error).toBeTruthy();
  });

  it("the Task tools give the Tasks they changed, with ref, state and estimate", async () => {
    await call("add_goal", { title: "Login", claim: true, tasks: [{ title: "Route" }] });
    await call("add_goal", { title: "Other", tasks: [{ title: "Later" }] });
    const added = await call("add_tasks", { tasks: [{ title: "Form", estimate: "30m" }] });
    expect(added.content[0]!.text).toMatch(/Added/);
    expect(added.structuredContent).toEqual({ tasks: [{ ref: "progressor://login/t2", id: "t2", title: "Form", status: "pending", estimate_minutes: 30 }] });

    const updated = await call("update_tasks", { operations: [{ action: "start", task: "t1" }] });
    expect((updated.structuredContent as { tasks: unknown[] }).tasks).toEqual([expect.objectContaining({ id: "t1", status: "in progress" })]);

    const renamed = await call("update_task", { task: "t2", title: "Login form" });
    expect(renamed.structuredContent).toMatchObject({ tasks: [{ id: "t2", title: "Login form" }] });

    const state = await call("set_task_state", { task: "t2", state: "waiting on you" });
    expect(state.structuredContent).toMatchObject({ tasks: [{ id: "t2", status: "waiting on you" }] });

    const moved = await call("move_task", { task: "t2", to_goal: "other" });
    expect(moved.structuredContent).toMatchObject({ tasks: [{ ref: "progressor://other/t2", title: "Login form" }] });

    const fix = await call("add_small_fix", { title: "Typo" });
    expect(fix.structuredContent).toMatchObject({ tasks: [{ title: "Typo", status: "done" }] });
  });

  it("an error has no structured answer, only its text", async () => {
    const r = await call("update_task", { task: "t1", title: "x" });
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toBeUndefined();
    expect(r.content[0]!.text).toBeTruthy();
  });
});
