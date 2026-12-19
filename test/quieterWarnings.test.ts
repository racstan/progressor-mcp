import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it } from "vitest";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { tempDir } from "./tmp.js";

let root: string;
let clock: Date;
let client: Client;
const WARN = /Warning: Task t1 Route in goal login has been checked for/;

beforeEach(async () => {
  root = tempDir("progressor-quiet-");
  clock = new Date("2026-10-26T10:00:00.000Z");
  const server = createServer(new Project({ root, session: { id: "s-a", pid: process.pid }, now: () => clock }));
  const [c, s] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(s), client.connect(c)]);
});

async function call(name: string, args: Record<string, unknown> = {}) {
  const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  return { text: r.content.map((c) => c.text).join("\n"), isError: r.isError ?? false };
}

describe("warnings", () => {
  it("are not given for a Goal that is done or dropped", async () => {
    await call("add_goal", { title: "Login", claim: true, tasks: [{ title: "Route" }] });
    await call("set_task_state", { task: "t1", state: "checked" });
    clock = new Date("2026-10-28T10:00:00.000Z");
    expect((await call("get_status")).text).toMatch(WARN);
    await call("set_task_state", { task: "t1", state: "released" });
    await call("complete_goal", {});
    expect((await call("get_status", { check: true })).text).not.toMatch(WARN);
  });

  it("are said once to a chat, again when asked in full or when the text changes", async () => {
    await call("add_goal", { title: "Login", claim: true, tasks: [{ title: "Route" }] });
    await call("set_task_state", { task: "t1", state: "checked" });
    clock = new Date("2026-10-28T10:00:00.000Z");
    expect((await call("get_status")).text).toMatch(/checked for 48 h/);
    expect((await call("get_status")).text).not.toMatch(WARN);
    expect((await call("get_status", { full: true })).text).toMatch(/checked for 48 h/);
    expect((await call("get_status", { check: true })).text).toMatch(/checked for 48 h/);
    clock = new Date("2026-10-29T10:00:00.000Z");
    expect((await call("get_status")).text).toMatch(/checked for 72 h/);
  });
});

describe("repeated reply text", () => {
  it("leaves out the alternatives hint after the first time in a chat", async () => {
    const hint = /alternatives with ask_developer/;
    const first = await call("add_goal", { title: "Login", claim: true, tasks: [{ title: "Route" }] });
    expect(first.text).toMatch(hint);
    expect((await call("set_task_state", { task: "t1", state: "checked" })).text).not.toMatch(hint);
    expect((await call("get_status")).text).not.toMatch(hint);
    expect((await call("get_status", { full: true })).text).toMatch(hint);
  });

  it("moves a Goal and shows only it and its neighbours", async () => {
    for (const t of ["A", "B", "C", "D", "E"]) await call("add_goal", { title: t });
    const r = await call("move_goal", { goal: "e", before: "b" });
    expect(r.text).toBe("Goals in order:\n- a: A (planned)\n- e: E (planned)\n- b: B (planned)");
    const last = await call("move_goal", { goal: "a", after: "d" });
    expect(last.text).toBe("Goals in order:\n- d: D (planned)\n- a: A (planned)");
  });
});
