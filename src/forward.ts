// The forwarder: what `progressor-mcp` runs when an app starts it on stdio. All of Progressor fits in
// one shared process (memory rule s11), so instead of serving on its own, this small process passes
// each message the app writes to the shared process's /mcp (mcpSessions.ts) and writes the answers
// back. It loads no MCP library, only node:http, so it stays small. When there is no shared process
// and none can be started, it says so before reading anything, and the caller serves by itself.
import type { IncomingMessage } from "node:http";
import { createRequire } from "node:module";
import type { Readable, Writable } from "node:stream";

// Not `import ... from "node:http"`: an ES import builds the module's whole namespace, which loads Node's
// fetch and WebSocket code, about 7 MB more in every forwarder (test/forward.test.ts).
const { request } = createRequire(import.meta.url)("node:http") as typeof import("node:http");

export interface ForwardOptions {
  input: Readable;
  output: Writable;
  /** The shared process's port, asked for again when it has to be reached anew: it may have been changed. */
  port: number | (() => number);
  /** The project folder, sent as ?root=; undefined lets the shared process ask the app (MCP roots). */
  root: string | undefined;
  /** The folder to use when the app has none open (PROGRESSOR_ROOT), sent as ?pin=. */
  pin?: string;
  /** Starts the shared process when none answers; true once it does. */
  startHub: () => Promise<boolean>;
  host?: string;
}

type Json = Record<string, unknown>;

/** Whether a Progressor that serves chats over HTTP answers on the port. */
export function hubServesMcp(port: number, host = "127.0.0.1", timeoutMs = 1500): Promise<boolean> {
  return new Promise((done) => {
    const req = request({ host, port, path: "/api/info", method: "GET", timeout: timeoutMs }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (d) => (body += d));
      res.on("end", () => {
        try {
          const info = JSON.parse(body) as { app?: unknown; mcp?: unknown };
          done(info.app === "progressor" && info.mcp === "/mcp");
        } catch {
          done(false);
        }
      });
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => done(false));
    req.end();
  });
}

/** Reads server-sent events, calling `onData` with each event's data. */
function readEvents(res: IncomingMessage, onData: (data: string) => void): Promise<void> {
  return new Promise((done) => {
    let buf = "";
    res.setEncoding("utf8");
    res.on("data", (chunk: string) => {
      buf += chunk.replace(/\r\n/g, "\n");
      let end: number;
      while ((end = buf.indexOf("\n\n")) >= 0) {
        const event = buf.slice(0, end);
        buf = buf.slice(end + 2);
        const data = event
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).replace(/^ /, ""))
          .join("\n");
        if (data) onData(data);
      }
    });
    res.on("end", () => done());
    res.on("close", () => done());
    res.on("error", () => done());
  });
}

export async function runForwarder(options: ForwardOptions): Promise<"ended" | "no hub"> {
  const { input, output } = options;
  const portNow = () => (typeof options.port === "function" ? options.port() : options.port);
  let port = portNow();
  const host = options.host ?? "127.0.0.1";
  if (!(await hubServesMcp(port, host)) && !(await options.startHub())) return "no hub";

  const folder = options.root ? `?root=${encodeURIComponent(options.root)}` : options.pin ? `?pin=${encodeURIComponent(options.pin)}` : "";
  const path = `/mcp${folder}`;
  let session: string | undefined;
  let protocol: string | undefined;
  /** The app's initialize request and initialized notification, to start again when the shared process restarted. */
  let initialize: Json | undefined;
  let initialized: Json | undefined;
  /** A new session being started after the shared process forgot this one; messages wait for it. */
  let restarting: Promise<void> | undefined;
  let listening = false;
  let ended = false;

  const write = (m: unknown) => output.write(`${typeof m === "string" ? m : JSON.stringify(m)}\n`);

  /** Posts one message; answers go to the app (unless `quiet`). Resolves with the HTTP status (0 when unreachable). */
  const post = (message: Json, quiet = false, retried = false): Promise<number> =>
    new Promise((done) => {
      let responded = false;
      const body = JSON.stringify(message);
      const headers: Record<string, string> = {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "content-length": String(Buffer.byteLength(body)),
      };
      if (session && message.method !== "initialize") headers["mcp-session-id"] = session;
      if (protocol) headers["mcp-protocol-version"] = protocol;
      const req = request({ host, port, path, method: "POST", headers }, (res) => {
        responded = true;
        const sid = res.headers["mcp-session-id"];
        if (typeof sid === "string") session = sid;
        const status = res.statusCode ?? 0;
        const deliver = (text: string) => {
          if (message.method === "initialize") {
            try {
              const v = (JSON.parse(text) as { result?: { protocolVersion?: unknown } }).result?.protocolVersion;
              if (typeof v === "string") protocol = v;
            } catch {
              // the app reads the answer as it is
            }
          }
          if (!quiet) write(text);
        };
        if (status === 404 && session) {
          res.resume();
          return done(404);
        }
        if ((res.headers["content-type"] ?? "").includes("text/event-stream")) {
          void readEvents(res, deliver).then(() => done(status));
          return;
        }
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (d) => (text += d));
        res.on("end", () => {
          if (text.trim()) {
            try {
              const parsed = JSON.parse(text) as unknown;
              for (const m of Array.isArray(parsed) ? parsed : [parsed]) deliver(JSON.stringify(m));
            } catch {
              // not JSON-RPC: nothing for the app
            }
          }
          done(status);
        });
      });
      req.on("error", (e: NodeJS.ErrnoException) => {
        // A connection reset before any answer came: try the message once more on a fresh connection.
        if (!responded && !retried && (e.code === "ECONNRESET" || /socket hang up/i.test(e.message))) return void post(message, quiet, true).then(done);
        done(0);
      });
      req.end(body);
    });

  /** The stream the shared process sends its own requests on (such as asking for the app's roots). */
  const listen = () => {
    if (listening || !session || ended) return;
    listening = true;
    const headers: Record<string, string> = { accept: "text/event-stream", "mcp-session-id": session };
    if (protocol) headers["mcp-protocol-version"] = protocol;
    const req = request({ host, port, path, method: "GET", headers }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        listening = false;
        return;
      }
      void readEvents(res, write).then(() => {
        listening = false;
        // the stream dropped (the shared process restarted, say): listen again a moment later
        if (!ended) setTimeout(listen, 1000).unref();
      });
    });
    req.on("error", () => {
      listening = false;
    });
    req.end();
  };

  /** Starts a new session the app never sees, after the shared process restarted or forgot this one. */
  const restart = async () => {
    if (!initialize) return;
    session = undefined;
    port = portNow();
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!(await hubServesMcp(port, host))) await options.startHub();
      if ((await post(initialize, true)) === 200) {
        if (initialized) await post(initialized, true);
        listen();
        return;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  };

  const forward = async (message: Json) => {
    if (message.method === "initialize") initialize = message;
    if (message.method === "notifications/initialized") initialized = message;
    if (restarting) await restarting;
    let status = await post(message);
    if ((status === 404 || status === 0) && initialize && message !== initialize) {
      restarting ??= restart().finally(() => (restarting = undefined));
      await restarting;
      status = await post(message);
    }
    if (status === 0 && typeof message.id !== "undefined")
      write({ jsonrpc: "2.0", id: message.id, error: { code: -32000, message: "Progressor's shared process could not be reached." } });
    if (message.method === "notifications/initialized") listen();
  };

  return new Promise((done) => {
    let buf = "";
    const pending = new Set<Promise<void>>();
    input.setEncoding("utf8");
    input.on("data", (chunk: string) => {
      buf += chunk;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let message: Json;
        try {
          message = JSON.parse(line) as Json;
        } catch {
          continue;
        }
        // in order for the start, then side by side: an answer to the shared process's question never waits behind a request
        const p = forward(message).catch(() => undefined);
        pending.add(p);
        void p.finally(() => pending.delete(p));
      }
    });
    input.on("end", () => {
      ended = true;
      void Promise.all(pending).then(() => {
        if (session) {
          const req = request({ host, port, path, method: "DELETE", headers: { "mcp-session-id": session } }, (res) => res.resume());
          req.on("error", () => undefined);
          req.on("close", () => done("ended"));
          req.end();
        } else done("ended");
      });
    });
  });
}
