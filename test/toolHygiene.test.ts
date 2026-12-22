// MCP tool hygiene: every tool says what kind of tool it is (annotations), and answers with text alone.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { FEATURE_IDS } from "../src/features.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { writeSettings } from "../src/settings.js";
import { TOOL_ANNOTATIONS } from "../src/tools/annotations.js";
import { tempDir, allFeaturesSettings } from "./tmp.js";

let client: Client;
let settingsFile: string;

async function connect() {
  settingsFile = allFeaturesSettings();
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

// Claude Code shows the AI only structuredContent when an answer has it, so the rules, the warnings and the
// Developer's messages in the text went unseen (found 2026-12-22). Every tool answers with its text alone.
describe("answers are text alone, so no app hides part of them", () => {
  it("no tool lists an output schema", async () => {
    for (const t of await listed()) expect(t.outputSchema, t.name).toBeUndefined();
  });

  it("the status, item and Task tools send no structured copy beside their text", async () => {
    await call("add_goal", { title: "Login", claim: true, tasks: [{ title: "Route" }] });
    await call("add_goal", { title: "Other", tasks: [{ title: "Later" }] });
    const answers = [
      await call("get_status"),
      await call("get_status", { for_helper: true }),
      await call("get_item", { ref: "progressor://login/t1" }),
      await call("add_tasks", { tasks: [{ title: "Form", estimate: "30m" }] }),
      await call("update_tasks", { operations: [{ action: "start", task: "t1" }] }),
      await call("update_task", { task: "t2", title: "Login form" }),
      await call("set_task_state", { task: "t2", state: "waiting on you" }),
      await call("move_task", { task: "t2", to_goal: "other" }),
      await call("add_small_fix", { title: "Typo" }),
    ];
    for (const r of answers) {
      expect(r.isError, r.content[0]!.text).toBeFalsy();
      expect(r.structuredContent).toBeUndefined();
      expect(r.content[0]!.text).toBeTruthy();
    }
  });

  it("get_item gives each item found, and a bad ref its own error", async () => {
    await call("add_goal", { title: "Login", claim: true, tasks: [{ title: "Route", estimate: "1h" }] });
    const r = await call("get_item", { refs: ["progressor://login/t1", "progressor://login/t9"] });
    expect(r.isError).toBeFalsy();
    expect(r.content[0]!.text).toMatch(/Route/);
    expect(r.content[0]!.text).toMatch(/progressor:\/\/login\/t9: /);
  });
});
