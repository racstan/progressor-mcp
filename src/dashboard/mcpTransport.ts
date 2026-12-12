// The shared process's MCP transport (Streamable HTTP), on Node's own request and response. The SDK's
// StreamableHTTPServerTransport works through @hono/node-server and web Request/Response, which load
// Node's fetch code: about 7 MB more in the one process every chat shares (memory rule s11,
// test/mcpTransport.test.ts). This does what Progressor used of it: a session id, requests answered
// as an event stream, one listening stream (GET) for the server's own requests, DELETE to end.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import {
  type JSONRPCMessage,
  JSONRPCMessageSchema,
  type RequestId,
  SUPPORTED_PROTOCOL_VERSIONS,
  isInitializeRequest,
  isJSONRPCErrorResponse,
  isJSONRPCRequest,
  isJSONRPCResultResponse,
} from "@modelcontextprotocol/sdk/types.js";

export interface NodeMcpTransportOptions {
  sessionIdGenerator: () => string;
  onsessioninitialized?: (sessionId: string) => void;
  onsessionclosed?: (sessionId: string) => void;
  /** How often an open event stream gets a comment line, so nothing on the way closes it as idle. */
  keepAliveMs?: number;
}

/** The SDK's limit on one batch. */
const MAX_BATCH = 100;
const SSE_HEADERS = { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" };

/** An open event stream: one POST's answers, or the app's listening stream. */
interface Stream {
  res: ServerResponse;
  /** The requests it answers; empty for the listening stream. */
  waiting: Set<RequestId>;
  keepAlive: NodeJS.Timeout;
}

function jsonError(res: ServerResponse, status: number, code: number, message: string, headers: Record<string, string> = {}): void {
  if (res.headersSent) return void res.end();
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code, message }, id: null }));
}

const isResponse = (m: JSONRPCMessage) => isJSONRPCResultResponse(m) || isJSONRPCErrorResponse(m);

export class NodeMcpTransport implements Transport {
  sessionId?: string;
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: (message: JSONRPCMessage) => void;

  private initialized = false;
  private closed = false;
  private listening: Stream | undefined;
  /** Which stream answers each request still open. */
  private readonly streamOf = new Map<RequestId, Stream>();
  private readonly keepAliveMs: number;

  constructor(private readonly options: NodeMcpTransportOptions) {
    this.keepAliveMs = options.keepAliveMs ?? 15_000;
  }

  async start(): Promise<void> {
    // nothing to set up: requests arrive through handleRequest
  }

  /** Handles one HTTP request; `body` is its JSON, already read (POST only). */
  async handleRequest(req: IncomingMessage, res: ServerResponse, body?: unknown): Promise<void> {
    if (req.method === "POST") return this.post(req, res, body);
    if (req.method === "GET") return this.listen(req, res);
    if (req.method === "DELETE") {
      if (!this.checkSession(req, res) || !this.checkVersion(req, res)) return;
      try {
        this.options.onsessionclosed?.(this.sessionId!);
        res.writeHead(200).end();
      } finally {
        await this.close();
      }
      return;
    }
    jsonError(res, 405, -32000, "Method not allowed.", { allow: "GET, POST, DELETE" });
  }

  private checkSession(req: IncomingMessage, res: ServerResponse): boolean {
    if (!this.initialized) return jsonError(res, 400, -32000, "Bad Request: Server not initialized"), false;
    const sid = req.headers["mcp-session-id"];
    if (!sid) return jsonError(res, 400, -32000, "Bad Request: Mcp-Session-Id header is required"), false;
    if (sid !== this.sessionId || this.closed) return jsonError(res, 404, -32001, "Session not found"), false;
    return true;
  }

  private checkVersion(req: IncomingMessage, res: ServerResponse): boolean {
    const v = req.headers["mcp-protocol-version"];
    if (typeof v === "string" && !SUPPORTED_PROTOCOL_VERSIONS.includes(v)) {
      jsonError(res, 400, -32000, `Bad Request: Unsupported protocol version: ${v} (supported versions: ${SUPPORTED_PROTOCOL_VERSIONS.join(", ")})`);
      return false;
    }
    return true;
  }

  /** Opens an event stream on `res`, with a keep-alive comment now and then. */
  private openStream(res: ServerResponse, waiting: Set<RequestId>): Stream {
    res.writeHead(200, { ...SSE_HEADERS, ...(this.sessionId ? { "mcp-session-id": this.sessionId } : {}) });
    res.flushHeaders();
    const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), this.keepAliveMs);
    keepAlive.unref();
    const stream: Stream = { res, waiting, keepAlive };
    res.on("close", () => this.drop(stream));
    return stream;
  }

  private drop(stream: Stream): void {
    clearInterval(stream.keepAlive);
    for (const id of stream.waiting) if (this.streamOf.get(id) === stream) this.streamOf.delete(id);
    if (this.listening === stream) this.listening = undefined;
    if (!stream.res.writableEnded) stream.res.end();
  }

  private async post(req: IncomingMessage, res: ServerResponse, body: unknown): Promise<void> {
    const accept = req.headers.accept ?? "";
    if (!accept.includes("application/json") || !accept.includes("text/event-stream"))
      return jsonError(res, 406, -32000, "Not Acceptable: Client must accept both application/json and text/event-stream");
    if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return jsonError(res, 415, -32000, "Unsupported Media Type: Content-Type must be application/json");
    if (Array.isArray(body) && body.length > MAX_BATCH) return jsonError(res, 400, -32600, `Invalid Request: Batch must not exceed ${MAX_BATCH} messages`);
    let messages: JSONRPCMessage[];
    try {
      messages = (Array.isArray(body) ? body : [body]).map((m) => JSONRPCMessageSchema.parse(m));
    } catch {
      return jsonError(res, 400, -32700, "Parse error: Invalid JSON-RPC message");
    }
    if (this.closed) return jsonError(res, 404, -32001, "Session not found");
    const starting = messages.some(isInitializeRequest);
    if (starting) {
      if (this.initialized) return jsonError(res, 400, -32600, "Invalid Request: Server already initialized");
      if (messages.length > 1) return jsonError(res, 400, -32600, "Invalid Request: Only one initialization request is allowed");
      this.sessionId = this.options.sessionIdGenerator();
      this.initialized = true;
      this.options.onsessioninitialized?.(this.sessionId);
    } else if (!this.checkSession(req, res) || !this.checkVersion(req, res)) return;

    const requests = messages.filter(isJSONRPCRequest);
    if (requests.length === 0) {
      res.writeHead(202).end();
      for (const m of messages) this.onmessage?.(m);
      return;
    }
    const stream = this.openStream(res, new Set(requests.map((r) => r.id)));
    for (const r of requests) this.streamOf.set(r.id, stream);
    for (const m of messages) this.onmessage?.(m);
  }

  private listen(req: IncomingMessage, res: ServerResponse): void {
    if (!(req.headers.accept ?? "").includes("text/event-stream")) return jsonError(res, 406, -32000, "Not Acceptable: Client must accept text/event-stream");
    if (!this.checkSession(req, res) || !this.checkVersion(req, res)) return;
    if (this.listening) return jsonError(res, 409, -32000, "Conflict: Only one SSE stream is allowed per session");
    this.listening = this.openStream(res, new Set());
  }

  async send(message: JSONRPCMessage, options?: { relatedRequestId?: RequestId }): Promise<void> {
    const id = isResponse(message) ? (message as { id: RequestId }).id : options?.relatedRequestId;
    const write = (s: Stream) => s.res.write(`event: message\ndata: ${JSON.stringify(message)}\n\n`);
    if (id === undefined) {
      // the server's own requests and notifications go on the listening stream; with none open, they are dropped, as the SDK does
      if (isResponse(message)) throw new Error("Cannot send a response on a standalone SSE stream unless resuming a previous client request");
      if (this.listening) write(this.listening);
      return;
    }
    const stream = this.streamOf.get(id);
    if (!stream) throw new Error(`No connection established for request ID: ${String(id)}`);
    write(stream);
    if (isResponse(message)) {
      this.streamOf.delete(id);
      stream.waiting.delete(id);
      if (stream.waiting.size === 0) this.drop(stream);
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const s of new Set([...this.streamOf.values(), ...(this.listening ? [this.listening] : [])])) this.drop(s);
    this.streamOf.clear();
    this.onclose?.();
  }
}
