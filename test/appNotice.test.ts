// An app without hooks is told once, in its first get_status, what to do in their place; Claude Code never is.
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it } from "vitest";
import { liveSessions } from "../src/liveSessions.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import type { ServerRecord } from "../src/servers.js";
import { tempDir } from "./tmp.js";

let root: string;
beforeEach(() => {
  root = tempDir("progressor-appnote-");
});

async function connect(app: string) {
  const project = new Project({ root, session: { id: "s", pid: process.pid } });
  const server = createServer(project, { registryFile: join(tempDir("progressor-reg-"), "registry.json"), settingsFile: join(tempDir("progressor-set-"), "settings.json"), claudeHome: tempDir("progressor-home-") });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: app, version: "1" });
  await client.connect(b);
  return async () => ((await client.callTool({ name: "get_status", arguments: {} })) as { content: { text: string }[] }).content.map((c) => c.text).join("\n");
}

describe("the notice to the AI", () => {
  it("comes once in Cursor, with what to do instead", async () => {
    const status = await connect("cursor-vscode");
    const first = await status();
    expect(first).toContain("runs in Cursor, which has no Progressor hooks");
    expect(await status()).not.toContain("no Progressor hooks");
  });
  it("never comes in Claude Code", async () => {
    const status = await connect("claude-code");
    expect(await status()).not.toContain("which has no Progressor hooks");
  });
});

describe("the dashboard's list of chats", () => {
  it("names each chat's app", () => {
    const project = new Project({ root, session: { id: "s-a", pid: process.pid } });
    const rec = (session: string, app?: string): ServerRecord => ({ pid: 1, kind: "session", root, session, ...(app ? { app } : {}), version: "1", startedAt: "2026-12-08T09:00:00Z", beatAt: "2026-12-08T09:00:10Z", memory: 0 });
    const list = liveSessions(project, [rec("s-a", "codex-mcp-client"), rec("s-b")]);
    expect(list.find((s) => s.session === "s-a")?.app).toMatchObject({ id: "codex", label: "Codex", hooks: false });
    expect(list.find((s) => s.session === "s-b")?.app).toBeUndefined();
  });
});
