// The shared process's own MCP transport over Node's http (memory rule s11): the SDK's ships with
// @hono/node-server and web Request/Response, about 7 MB more in the one process every chat uses.
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { afterEach, describe, expect, it } from "vitest";
import { NodeMcpTransport } from "../src/dashboard/mcpTransport.js";

let http: Server | undefined;
afterEach(() => http?.close());

/** One MCP server behind one transport, on a spare port. */
async function serve(onClosed: (id: string) => void = () => undefined) {
  const mcp = new McpServer({ name: "t", version: "0" });
  mcp.registerTool("echo", { description: "echo" }, async () => ({ content: [{ type: "text", text: "hello" }] }));
  let n = 0;
  const transport = new NodeMcpTransport({ sessionIdGenerator: () => `sid-${++n}`, onsessioninitialized: () => undefined, onsessionclosed: onClosed });
  await mcp.connect(transport);
  http = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => void transport.handleRequest(req, res, body ? JSON.parse(body) : undefined));
  });
  await new Promise<void>((r) => http!.listen(0, "127.0.0.1", r));
  const port = (http.address() as { port: number }).port;
  return { mcp, transport, url: `http://127.0.0.1:${port}/mcp` };
}

const headers = (sid?: string) => ({
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
  ...(sid ? { "mcp-session-id": sid, "mcp-protocol-version": "2025-06-18" } : {}),
});
const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "c", version: "0" } } };
/** The JSON-RPC messages in an event stream's body. */
const events = (text: string) =>
  text
    .split("\n\n")
    .map((e) => e.split("\n").find((l) => l.startsWith("data: "))?.slice(6))
    .filter((d): d is string => !!d)
    .map((d) => JSON.parse(d) as { id?: number; result?: any; method?: string });

describe("the shared process's MCP transport", () => {
  it("starts a session, answers its requests as an event stream and takes notifications with 202", async () => {
    const { url } = await serve();
    const r = await fetch(url, { method: "POST", headers: headers(), body: JSON.stringify(init) });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("text/event-stream");
    const sid = r.headers.get("mcp-session-id")!;
    expect(sid).toBe("sid-1");
    expect(events(await r.text())[0]!.result.serverInfo.name).toBe("t");
    const note = await fetch(url, { method: "POST", headers: headers(sid), body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) });
    expect(note.status).toBe(202);
    const call = await fetch(url, { method: "POST", headers: headers(sid), body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "echo", arguments: {} } }) });
    expect(events(await call.text())).toEqual([{ jsonrpc: "2.0", id: 2, result: { content: [{ type: "text", text: "hello" }] } }]);
  });

  it("answers every request in a batch on one stream", async () => {
    const { url } = await serve();
    const sid = (await fetch(url, { method: "POST", headers: headers(), body: JSON.stringify(init) })).headers.get("mcp-session-id")!;
    const both = await fetch(url, {
      method: "POST",
      headers: headers(sid),
      body: JSON.stringify([
        { jsonrpc: "2.0", id: 7, method: "tools/list" },
        { jsonrpc: "2.0", id: 8, method: "ping" },
      ]),
    });
    expect(events(await both.text()).map((m) => m.id).sort()).toEqual([7, 8]);
  });

  it("sends its own requests on the app's listening stream, and takes the answer back", async () => {
    const { url, mcp } = await serve();
    const start = await fetch(url, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ ...init, params: { ...init.params, capabilities: { roots: {} } } }),
    });
    const sid = start.headers.get("mcp-session-id")!;
    await start.text();
    await fetch(url, { method: "POST", headers: headers(sid), body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) });
    const stream = await fetch(url, { headers: { accept: "text/event-stream", "mcp-session-id": sid } });
    expect(stream.status).toBe(200);
    // a second listening stream is refused
    expect((await fetch(url, { headers: { accept: "text/event-stream", "mcp-session-id": sid } })).status).toBe(409);
    const asked = mcp.server.listRoots();
    const reader = stream.body!.getReader();
    let text = "";
    while (!text.includes("\n\n")) text += new TextDecoder().decode((await reader.read()).value);
    const question = events(text)[0]!;
    expect(question.method).toBe("roots/list");
    const answer = await fetch(url, {
      method: "POST",
      headers: headers(sid),
      body: JSON.stringify({ jsonrpc: "2.0", id: question.id, result: { roots: [{ uri: "file:///tmp/x" }] } }),
    });
    expect(answer.status).toBe(202);
    expect((await asked).roots).toEqual([{ uri: "file:///tmp/x" }]);
    await reader.cancel();
  });

  it("refuses what the protocol does not allow", async () => {
    const { url } = await serve();
    expect((await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(init) })).status).toBe(406);
    expect((await fetch(url, { method: "POST", headers: { ...headers(), "content-type": "text/plain" }, body: JSON.stringify(init) })).status).toBe(415);
    expect((await fetch(url, { method: "POST", headers: headers(), body: JSON.stringify({ hello: 1 }) })).status).toBe(400);
    const sid = (await fetch(url, { method: "POST", headers: headers(), body: JSON.stringify(init) })).headers.get("mcp-session-id")!;
    expect((await fetch(url, { method: "POST", headers: headers(), body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "ping" }) })).status).toBe(400);
    expect((await fetch(url, { method: "POST", headers: headers("other"), body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "ping" }) })).status).toBe(404);
    expect((await fetch(url, { method: "POST", headers: { ...headers(sid), "mcp-protocol-version": "1999-01-01" }, body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "ping" }) })).status).toBe(400);
    expect((await fetch(url, { method: "POST", headers: headers(sid), body: JSON.stringify(init) })).status).toBe(400);
    expect((await fetch(url, { method: "PUT", headers: headers(sid) })).status).toBe(405);
  });

  it("ends the session on DELETE", async () => {
    const closed: string[] = [];
    const { url, transport } = await serve((id) => closed.push(id));
    let ended = false;
    const before = transport.onclose;
    transport.onclose = () => {
      ended = true;
      before?.();
    };
    const sid = (await fetch(url, { method: "POST", headers: headers(), body: JSON.stringify(init) })).headers.get("mcp-session-id")!;
    expect((await fetch(url, { method: "DELETE", headers: headers(sid) })).status).toBe(200);
    expect(closed).toEqual([sid]);
    expect(ended).toBe(true);
    expect((await fetch(url, { method: "POST", headers: headers(sid), body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "ping" }) })).status).toBe(404);
  });
});

describe("the shared process stays small (memory rule s11)", () => {
  // An ES import of node:http builds its whole namespace, which loads Node's fetch and WebSocket code
  // (about 7 MB); the SDK's HTTP transport brings @hono/node-server, which does just that, and more.
  it("serves MCP and the dashboard without the SDK's HTTP transport or an ES import of node:http", () => {
    for (const file of ["dashboard/http.ts", "dashboard/mcpSessions.ts", "dashboard/mcpTransport.ts"]) {
      const text = readFileSync(join(__dirname, "..", "src", file), "utf8");
      expect(text, file).not.toMatch(/^import (?!type )[^;]*from "node:(http|https|http2)"/m);
      expect(text, file).not.toMatch(/^import (?!type )[^;]*from "@modelcontextprotocol\/sdk\/server\/(streamableHttp|webStandardStreamableHttp)\.js"/m);
    }
  });
});
