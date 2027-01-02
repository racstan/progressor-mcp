// The rules are not printed a second time when a chat's connection is made again after the session-start
// hook gave them (an idle connection is ended, and reopened at the chat's next call), and a chat whose
// hook did not give them still gets them in full.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runHook } from "../src/hooks.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { INSTRUCTIONS_AT_START } from "../src/statusText.js";
import { tempDir } from "./tmp.js";

const RULE = "Write tests first";
const MINUTE = 60_000;

function setUp() {
  const registry = join(tempDir("progressor-reg-"), "projects.json");
  const root = tempDir("progressor-");
  mkdirSync(join(root, ".claude"), { recursive: true });
  const hook = (name: string) => [{ hooks: [{ type: "command", command: `progressor-mcp hook ${name}` }] }];
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify({ hooks: { SessionStart: hook("session-start"), UserPromptSubmit: hook("prompt") } }));
  const project = () => new Project({ root, session: { id: "s-a", pid: process.pid } });
  project().addGoal("Login", [{ title: "Route" }]);
  project().addStandingInstruction(RULE);
  const hookRan = (ago: number) =>
    runHook({ event: "session-start", input: JSON.stringify({ cwd: root }), env: { PROGRESSOR_REGISTRY: registry }, canRun: () => true, now: () => new Date(Date.now() - ago) });
  /** A new connection, as after the shared process ended an idle one. */
  const connect = async () => {
    const server = createServer(project(), { registryFile: registry, claudeHome: tempDir("progressor-home-") });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "claude-code", version: "2" });
    await Promise.all([server.connect(b), client.connect(a)]);
    return async (args: Record<string, unknown> = {}) => ((await client.callTool({ name: "get_status", arguments: args })) as { content: { text: string }[] }).content[0]!.text;
  };
  return { project, hookRan, connect };
}

describe("rules at the start of a chat", () => {
  it("are not printed again when the connection is made minutes after the hook gave them", async () => {
    const { hookRan, connect } = setUp();
    expect(hookRan(7 * MINUTE)).toContain(RULE);
    const status = await connect();
    const first = await status();
    expect(first).toContain(INSTRUCTIONS_AT_START);
    expect(first).not.toContain(RULE);
    expect(await status({ full: true })).toContain(RULE);
  });

  it("are printed in full when the hook did not run lately, or gave other rules", async () => {
    const old = setUp();
    old.hookRan(45 * MINUTE);
    expect(await (await old.connect())()).toContain(RULE);

    const changed = setUp();
    changed.hookRan(5 * MINUTE);
    changed.project().addStandingInstruction("Never force-push", true);
    const text = await (await changed.connect())();
    expect(text).toContain(RULE);
    expect(text).toContain("Never force-push");

    const never = setUp();
    expect(await (await never.connect())()).toContain(RULE);
  });
});
