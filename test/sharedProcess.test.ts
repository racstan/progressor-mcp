// One process for every chat (memory rule s11): AI apps connect to the dashboard's own MCP address
// over HTTP, and each connection is a Session of its own, with its own project folder.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ListRootsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startDashboard } from "../src/dashboard/http.js";
import { claimMayBeLive } from "../src/project.js";
import { announceServer, listServers, sessionOfProcess } from "../src/servers.js";
import { tempDir } from "./tmp.js";

let registry: string;
let dash: Awaited<ReturnType<typeof startDashboard>> | undefined;
const open: { client: Client; transport: StreamableHTTPClientTransport }[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(async () => {
  registry = join(tempDir("progressor-registry-"), "projects.json");
  dash = await startDashboard({ registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000), mcp: { graceMs: 100, idleMs: 400, sweepMs: 50 } });
});
afterEach(async () => {
  for (const c of open.splice(0)) await c.client.close().catch(() => undefined);
  await dash?.close();
  dash = undefined;
});

const mcpUrl = (root?: string) => new URL(`/mcp${root ? `?root=${encodeURIComponent(root)}` : ""}`, `http://127.0.0.1:${dash!.port}/`);

async function chat(root?: string, roots?: string[], more: { pin?: string; name?: string } = {}) {
  const client = new Client({ name: more.name ?? "test-chat", version: "0" }, roots ? { capabilities: { roots: { listChanged: true } } } : undefined);
  if (roots) client.setRequestHandler(ListRootsRequestSchema, async () => ({ roots: roots.map((r) => ({ uri: pathToFileURL(r).href })) }));
  const url = mcpUrl(root);
  if (more.pin) url.searchParams.set("pin", more.pin);
  const transport = new StreamableHTTPClientTransport(url);
  await client.connect(transport);
  open.push({ client, transport });
  return { client, transport };
}

const text = (r: unknown) => ((r as { content: { text: string }[] }).content ?? []).map((c) => c.text).join("\n");
const call = async (c: Client, name: string, args: Record<string, unknown> = {}) => text(await c.callTool({ name, arguments: args }));

function project(name: string): string {
  const root = join(tempDir("progressor-chat-"), name);
  mkdirSync(root, { recursive: true });
  return root;
}

describe("chats over HTTP share one process", () => {
  it("serves each chat its own project, from the folder in the address", async () => {
    const [a, b] = [project("alpha"), project("beta")];
    const one = await chat(a);
    const two = await chat(b);
    await call(one.client, "add_goal", { title: "Alpha goal", claim: true, tasks: [{ title: "A step", estimate: "1h" }] });
    await call(two.client, "add_goal", { title: "Beta goal", claim: true, tasks: [{ title: "B step", estimate: "1h" }] });
    expect(await call(one.client, "get_status")).toContain(`Project folder: ${a}`);
    expect(await call(two.client, "get_status")).toContain(`Project folder: ${b}`);
    expect(readFileSync(join(a, ".progressor", "roadmap.md"), "utf8")).toContain("Alpha goal");
    expect(readFileSync(join(b, ".progressor", "roadmap.md"), "utf8")).not.toContain("Alpha goal");
  });

  it("takes the folder from the app's MCP roots when the address names none", async () => {
    const root = project("rooted");
    const c = await chat(undefined, [root]);
    await sleep(100);
    expect(await call(c.client, "get_status")).toContain(`Project folder: ${root}`);
  });

  it("asks again while the app names one of Claude's spare folders, and never lists or writes in it", async () => {
    const spare = join(tempDir("progressor-home-"), ".claude", "spares", "spare-a1");
    mkdirSync(spare, { recursive: true });
    const root = project("moved-to");
    const roots = [spare];
    const c = await chat(undefined, roots);
    await sleep(100);
    const lost = await call(c.client, "get_status");
    expect(lost).toMatch(/doesn't know which folder this chat is in/);
    expect(lost).toMatch(/pass project/i);
    expect(existsSync(join(spare, ".progressor"))).toBe(false);
    roots[0] = root;
    expect(await call(c.client, "get_status")).toContain(`Project folder: ${root}`);
    expect(existsSync(registry) ? readFileSync(registry, "utf8") : "").not.toContain("spare-a1");
  });

  it("moves when the app says its folder changed, but not while the chat holds a Goal", async () => {
    const [a, b, d] = [project("first"), project("second"), project("third")];
    const roots = [a];
    const c = await chat(undefined, roots);
    await sleep(100);
    expect(await call(c.client, "get_status")).toContain(`Project folder: ${a}`);
    roots[0] = b;
    await c.client.sendRootsListChanged();
    expect(await call(c.client, "get_status")).toContain(`Project folder: ${b}`);
    await call(c.client, "add_goal", { title: "Held", claim: true, tasks: [{ title: "x", estimate: "1h" }] });
    roots[0] = d;
    await c.client.sendRootsListChanged();
    expect(await call(c.client, "get_status")).toContain(`Project folder: ${b}`);
  });

  it("reads a folder an app put in the address as it is, as Cursor does with ${workspaceFolder}", async () => {
    const root = project("cursor style");
    const client = new Client({ name: "test-chat", version: "0" });
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${dash!.port}/mcp?root=${root}`));
    await client.connect(transport);
    open.push({ client, transport });
    expect(await call(client, "get_status")).toContain(`Project folder: ${root}`);
  });

  it("asks the app instead when the address names no full folder path (a placeholder the app didn't fill in)", async () => {
    const root = project("placeholder");
    const c = await chat("${workspaceFolder}", [root]);
    await sleep(100);
    expect(await call(c.client, "get_status")).toContain(`Project folder: ${root}`);
  });

  it("starts no plan when it can't tell the folder", async () => {
    const c = await chat();
    const out = await call(c.client, "add_goal", { title: "Nowhere", tasks: [{ title: "x", estimate: "1h" }] });
    expect(out).toMatch(/will not start a plan in .*: the app has not said which folder this chat has open/);
    expect(existsSync(join(homedir(), ".progressor", "roadmap.md"))).toBe(false);
  });

  it("gives every chat a Session of its own, so one chat's claim holds against another in the same project", async () => {
    const root = project("shared");
    const one = await chat(root);
    const two = await chat(root);
    await call(one.client, "add_goal", { id: "g", title: "Shared goal", claim: true, tasks: [{ title: "A step", estimate: "1h" }] });
    const refused = await call(two.client, "claim_goal", { goal: "g" });
    expect(refused).toMatch(/claimed by Session s-[0-9a-f]{6}.*still running/);
  });

  it("lists its chats in its process record, so hooks and other processes see each one", async () => {
    const record = announceServer({ kind: "dashboard", root: "x" }, { dir: join(registry, "..", "servers"), version: "test", onStop: () => undefined });
    const root = project("listed");
    await chat(root);
    await chat(root);
    await sleep(50);
    const listed = listServers(join(registry, "..", "servers")).filter((s) => s.pid === process.pid && s.shared);
    record.close();
    expect(listed.map((c) => [c.kind, c.root])).toEqual([["session", root], ["session", root]]);
    const [s1, s2] = listed.map((c) => c.session);
    expect(s1).not.toBe(s2);
    // another process judging a claim by this pid finds both Sessions live, and a third one ended
    const sessionOf = () => [s1!, s2!];
    expect(claimMayBeLive({ session: s1!, pid: process.pid, since: undefined }, { isAlive: () => true, sessionOf, self: { id: "other", pid: process.pid } })).toBe(true);
    expect(claimMayBeLive({ session: "s-gone00", pid: process.pid, since: undefined }, { isAlive: () => true, sessionOf, self: { id: "other", pid: process.pid } })).toBe(false);
  });

  it("ends a chat's Session when the app goes away, releasing its Goals", async () => {
    const root = project("leaving");
    const one = await chat(root);
    await call(one.client, "add_goal", { id: "g", title: "Left behind", claim: true, tasks: [{ title: "A step", estimate: "1h" }] });
    await one.transport.terminateSession();
    await one.client.close();
    await sleep(100);
    const two = await chat(root);
    expect(await call(two.client, "claim_goal", { goal: "g" })).toMatch(/claimed by this Session/);
  });

  it("ends a quiet chat whose app stopped listening, and answers its old session with 404", async () => {
    const root = project("quiet");
    const one = await chat(root);
    await call(one.client, "add_goal", { id: "g", title: "Quiet", claim: true, tasks: [{ title: "A step", estimate: "1h" }] });
    const sid = one.transport.sessionId!;
    await one.client.close(); // closes the listening stream without saying goodbye
    await sleep(400);
    const two = await chat(root);
    expect(await call(two.client, "claim_goal", { goal: "g" })).toMatch(/claimed by this Session/);
    const res = await fetch(mcpUrl(root), {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-session-id": sid },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(404);
  });

  it("refuses web pages and other computers", async () => {
    const res = await fetch(mcpUrl(), {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", origin: "http://evil.example" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "0" } } }),
    });
    expect(res.status).toBe(403);
  });
});

describe("a pinned folder (PROGRESSOR_ROOT, sent as ?pin=)", () => {
  it("gives way to the folder the app has open", async () => {
    const [pinned, opened] = [project("pinned"), project("opened")];
    const c = await chat(undefined, [opened], { pin: pinned });
    await sleep(100);
    expect(await call(c.client, "get_status")).toContain(`Project folder: ${opened}`);
  });

  it("is used when the app has no folder open, or doesn't say", async () => {
    const pinned = project("pinned");
    expect(await call((await chat(undefined, undefined, { pin: pinned })).client, "get_status")).toContain(`Project folder: ${pinned}`);
    const none = await chat(undefined, [], { pin: pinned });
    await sleep(100);
    expect(await call(none.client, "get_status")).toContain(`Project folder: ${pinned}`);
  });

  it("waits for the project while the app names a spare folder", async () => {
    const spare = join(tempDir("progressor-home-"), ".claude", "spares", "spare-a1");
    mkdirSync(spare, { recursive: true });
    const c = await chat(undefined, [spare], { pin: project("pinned") });
    await sleep(100);
    expect(await call(c.client, "get_status")).toMatch(/doesn't know which folder this chat is in/);
  });
});

describe("the connection Claude Desktop shares between its Code tab chats", () => {
  const name = "local-agent-mode-progressor";

  it("never answers with the pinned project's plan, and says to name the project", async () => {
    const pinned = project("pinned");
    const own = await chat(pinned);
    await call(own.client, "add_goal", { title: "Pinned goal", tasks: [{ title: "x", estimate: "1h" }] });
    const c = await chat(undefined, undefined, { pin: pinned, name });
    const out = await call(c.client, "get_status");
    expect(out).not.toContain("Pinned goal");
    expect(out).toMatch(/shares one connection.*pass project/is);
    expect(await call(c.client, "add_goal", { title: "Lost", tasks: [{ title: "x", estimate: "1h" }] })).toMatch(/will not start a plan/);
  });

  it("works on the project it names as its own: no 'made from' mark, and nothing reported back to it", async () => {
    const root = project("named");
    const own = await chat(root);
    await call(own.client, "add_goal", { id: "g", title: "Named goal", tasks: [{ title: "x", estimate: "1h" }] });
    const c = await chat(undefined, undefined, { name });
    const status = await call(c.client, "get_status", { project: root });
    expect(status).toContain("Named goal");
    expect(status).not.toMatch(/another project's plan|undefined/);
    const claimed = await call(c.client, "claim_goal", { goal: "g", project: root });
    expect(claimed).not.toMatch(/updated from|undefined/);
    await call(c.client, "update_tasks", { goal: "g", project: root, operations: [{ action: "start", task: "t1" }] });
    expect(readFileSync(join(root, ".progressor", "goals", "g.md"), "utf8")).not.toMatch(/updated from/);
    expect(await call(own.client, "get_status")).not.toMatch(/Changed from elsewhere/);
  });

  it("is still a live Session for other processes, so the Goals it holds stay held", async () => {
    const dir = join(registry, "..", "servers");
    const record = announceServer({ kind: "dashboard", root: "x" }, { dir, version: "test", onStop: () => undefined });
    await chat(undefined, undefined, { name });
    await sleep(50);
    const sessions = sessionOfProcess(dir, process.pid);
    const listed = listServers(dir).filter((s) => s.shared);
    record.close();
    expect(sessions).toEqual(["dashboard", expect.stringMatching(/^s-[0-9a-f]{6}$/)]);
    expect(listed).toEqual([]);
  });

  it("says how to start a plan when the folder it names has none", async () => {
    const root = project("bare");
    const c = await chat(undefined, undefined, { name });
    expect(await call(c.client, "get_status", { project: root })).toMatch(/has no Progressor plan.*start_project/s);
    expect(existsSync(join(root, ".progressor"))).toBe(false);
  });
});
