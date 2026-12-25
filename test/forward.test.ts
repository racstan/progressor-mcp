// The forwarder (forward.ts): apps that only start MCP servers on stdio get a small process that
// passes each message to the shared process's /mcp, so they share it too.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startDashboard } from "../src/dashboard/http.js";
import { runForwarder } from "../src/forward.js";
import { forwardRoot, relayNotice } from "../src/forwardCommand.js";
import { homedir } from "node:os";
import { tempDir } from "./tmp.js";

let registry: string;
let dash: Awaited<ReturnType<typeof startDashboard>> | undefined;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(async () => {
  registry = join(tempDir("progressor-registry-"), "projects.json");
  dash = await startDashboard({ registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000) });
});
afterEach(async () => {
  await dash?.close();
  dash = undefined;
});

/** A stdio app: writes messages to the forwarder's input and collects what comes out. */
function app() {
  const input = new PassThrough();
  const output = new PassThrough();
  const got: any[] = [];
  let buf = "";
  output.on("data", (d) => {
    buf += String(d);
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (line.trim()) got.push(JSON.parse(line));
    }
  });
  const send = (m: unknown) => input.write(`${JSON.stringify(m)}\n`);
  const answer = async (id: number) => {
    for (let i = 0; i < 200; i++) {
      const m = got.find((g) => g.id === id && ("result" in g || "error" in g));
      if (m) return m;
      await sleep(25);
    }
    throw new Error(`no answer to ${id}: ${JSON.stringify(got)}`);
  };
  return { input, output, got, send, answer };
}

const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "stdio-app", version: "0" } } };

describe("the forwarder", () => {
  it("passes an app's messages to the shared process and its answers back", async () => {
    const root = join(tempDir("progressor-fwd-"), "proj");
    mkdirSync(root, { recursive: true });
    const a = app();
    const done = runForwarder({ input: a.input, output: a.output, port: dash!.port, root, startHub: async () => false });
    a.send(init);
    expect((await a.answer(1)).result.serverInfo.name).toBe("progressor");
    a.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    a.send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "add_goal", arguments: { title: "Via stdio", tasks: [{ title: "x", estimate: "1h" }] } } });
    expect((await a.answer(2)).result.content[0].text).toMatch(/Added Goal/);
    expect(readFileSync(join(root, ".progressor", "roadmap.md"), "utf8")).toContain("Via stdio");
    a.input.end();
    expect(await done).toBe("ended");
  });

  it("starts a new session by itself when the shared process forgot this one (it restarted)", async () => {
    const root = join(tempDir("progressor-fwd-"), "proj");
    mkdirSync(root, { recursive: true });
    const a = app();
    const done = runForwarder({ input: a.input, output: a.output, port: dash!.port, root, startHub: async () => false });
    a.send(init);
    await a.answer(1);
    a.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    await sleep(100);
    // the dashboard restarts on the same port: every session it had is gone
    const port = dash!.port;
    await dash!.close();
    dash = await startDashboard({ registryFile: registry, port });
    a.send({ jsonrpc: "2.0", id: 3, method: "tools/list" });
    const listed = await a.answer(3);
    expect(listed.result.tools.some((t: { name: string }) => t.name === "get_status")).toBe(true);
    // the app never sees the second start
    expect(a.got.filter((m) => m.id === 1)).toHaveLength(1);
    a.input.end();
    await done;
  });

  it("says when there is no shared process to forward to, so the caller can serve by itself", async () => {
    const a = app();
    const port = dash!.port;
    await dash!.close();
    dash = undefined;
    let asked = 0;
    const result = await runForwarder({ input: a.input, output: a.output, port, root: undefined, startHub: async () => (asked++, false) });
    expect(result).toBe("no hub");
    expect(asked).toBe(1);
  });
});

describe("the folder the forwarder sends", () => {
  it("is Claude Code's project folder, else the start folder, but never the home folder", () => {
    expect(forwardRoot({ CLAUDE_PROJECT_DIR: "/p" }, "/y")).toEqual({ root: "/p" });
    expect(forwardRoot({}, "/y")).toEqual({ root: "/y" });
    expect(forwardRoot({}, homedir())).toEqual({});
  });

  it("sends PROGRESSOR_ROOT apart, as the folder for when none is open", () => {
    expect(forwardRoot({ PROGRESSOR_ROOT: "/x" }, "/y")).toEqual({ pin: "/x" });
    expect(forwardRoot({ PROGRESSOR_ROOT: "/x", CLAUDE_PROJECT_DIR: "/p" }, "/y")).toEqual({ root: "/p" });
    expect(forwardRoot({ PROGRESSOR_ROOT: "/x", CLAUDE_PROJECT_DIR: homedir() }, "/y")).toEqual({ pin: "/x" });
  });

  it("reaches the pinned folder's plan through the shared process", async () => {
    const root = join(tempDir("progressor-fwd-"), "pinned");
    mkdirSync(root, { recursive: true });
    const a = app();
    const done = runForwarder({ input: a.input, output: a.output, port: dash!.port, root: undefined, pin: root, startHub: async () => false });
    a.send(init);
    await a.answer(1);
    a.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    a.send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "get_status", arguments: {} } });
    expect((await a.answer(2)).result.content[0].text).toContain(`Project folder: ${root}`);
    a.input.end();
    await done;
  });
});

describe("the forwarder stays small (memory rule s11)", () => {
  // An ES import of node:http builds its whole namespace, which loads Node's fetch and WebSocket code:
  // about 7 MB more in every forwarder (measured 2026-12-08, Node 22, Windows). getBuiltinModule doesn't.
  it("loads node:http without an ES import, in the forwarder and in what it imports", () => {
    for (const file of ["forward.ts", "forwardCommand.ts", "root.ts", "paths.ts"]) {
      const text = readFileSync(join(__dirname, "..", "src", file), "utf8");
      expect(text, file).not.toMatch(/^import (?!type )[^;]*from "node:(http|https|net)"/m);
    }
  });
});

describe("the relay is only a fallback", () => {
  it("tells the app's log the address to connect to instead", () => {
    expect(relayNotice(4747)).toBe(
      "progressor: relaying this chat to http://localhost:4747/mcp. Apps that can connect to an address should use it directly; it saves a process per chat.\n",
    );
    expect(relayNotice(31877)).toContain("http://localhost:31877/mcp");
  });
});
