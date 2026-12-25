// One process for every chat (memory rule s11, decision c1 of memory-budget): the dashboard's hub
// answers MCP at /mcp over Streamable HTTP, and every connection is an AI chat's Session of its own,
// with its own Project and tool server inside this process. Loaded only when the first chat connects.
//
// - The folder: `?root=` in the address (init writes it for this computer), else the app's MCP roots,
//   asked again when the app says they changed and while it names no real project (Claude can start a
//   chat in one of its spare folders and move it to the project later), else `?pin=` (PROGRESSOR_ROOT,
//   for an app with no folder open), but not on a connection shared by chats in different folders.
//   A chat whose folder is unknown gets the home folder, where Progressor refuses to start a plan.
// - Who: a fresh Session ID per connection; its pid is this process's. The process record lists the
//   live chats (servers.ts), so claims of a pid with several Sessions are judged per Session.
// - How long: while the app keeps its listening stream open, or made a request lately. A chat whose
//   stream closed and that sent nothing for a while has gone: its Session ends and its Goals are
//   released. A request naming an ended session gets 404, and the app starts a new one.
import { randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { homedir } from "node:os";
import { isAbsolute } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Project } from "../project.js";
import { canBeProject, chooseRoot, isClaudeSpare, sharesOneConnection, unsafeRoot } from "../root.js";
import { RootsListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { appRoots, createServer } from "../server.js";
import { type ChatRecord, lastCallOf, refreshRecord, sessionOfProcess, setChatsSource } from "../servers.js";
import { planRootFor } from "../worktree.js";
import { NodeMcpTransport } from "./mcpTransport.js";
import { registerProject } from "./registry.js";

export interface McpTimings {
  /** How long a chat whose listening stream closed may stay quiet before its Session ends. */
  graceMs?: number;
  /** How long a chat that never kept a listening stream may stay quiet. */
  idleMs?: number;
  /** How often quiet chats are looked for. */
  sweepMs?: number;
}

export interface McpSessionsOptions {
  registryFile: string;
  serversDir: string;
  /** The dashboard's address for a project folder, for get_status. */
  dashboardUrl: (root: string) => string | undefined;
  timings?: McpTimings;
}

interface Chat {
  /** The Progressor Session ID (s-xxxxxx). */
  id: string;
  /** The MCP session ID the app sends back, once it has connected. */
  mcpId?: string;
  project: Project;
  server: McpServer;
  transport: NodeMcpTransport;
  /** Open listening streams. */
  streams: number;
  hadStream: boolean;
  lastSeen: number;
  since: string;
  /** Whether the folder is known (from the address or the app's roots). */
  placed: boolean;
  /** For a subagent chat in a git worktree of the project: that folder and its branch. */
  worktree?: string;
  branch?: string;
  /** Until the app has said which folder it has open (MCP roots): requests wait for the answer. */
  rootsPending?: Promise<void>;
  /** Asks the app for its roots, once its listening stream is open (a request sent before then is lost). */
  askRoots?: () => void;
  /** The app answered, but with a folder that is no project: it is asked again at the chat's next request. */
  askAgain?: boolean;
  /** The app named one of Claude's spare folders: the chat moves to its project later. */
  inSpare?: boolean;
}

/** What a chat whose folder is not known is told by get_status. */
const FOLDER_UNKNOWN =
  "Progressor doesn't know which folder this chat is in: the app has not named a project's folder. " +
  "Pass project (the project's folder, or its name on the dashboard) to get_status and to every other Progressor tool in this chat.";

/** The same for a connection shared by chats in different folders (sharesOneConnection). */
const FOLDER_SHARED =
  "Claude Desktop shares one connection to Progressor between all its Code tab chats, so Progressor can't tell which folder this chat is in. " +
  "Pass project (the full path of the folder you are working in) to get_status now, and to every other Progressor tool in this chat.";

/** The biggest MCP message read: tool arguments are small, ideas and notes are the largest. */
const MAX_BODY = 4 * 1_048_576;

const jsonError = (res: ServerResponse, status: number, message: string) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: status === 404 ? -32001 : -32600, message }, id: null }));
};

/** Whether a browser page from anywhere but this computer's dashboard sent the request (DNS rebinding, CSRF). */
function fromOtherSite(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return false;
  try {
    const host = new URL(origin).hostname;
    return !["localhost", "127.0.0.1", "[::1]", "::1"].includes(host);
  } catch {
    return true;
  }
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((done, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        fail(new Error("too big"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        done(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (e) {
        fail(e);
      }
    });
    req.on("error", fail);
  });
}

/** Whether a message (or batch) holds a request from the app, rather than notifications or answers to ours. */
const asksSomething = (body: unknown): boolean =>
  (Array.isArray(body) ? body : [body]).some((m) => typeof (m as { method?: unknown })?.method === "string" && (m as { id?: unknown }).id !== undefined);

export class McpSessions {
  private readonly chats = new Map<string, Chat>();
  private readonly sweep: NodeJS.Timeout;
  private readonly graceMs: number;
  private readonly idleMs: number;

  constructor(private readonly options: McpSessionsOptions) {
    this.graceMs = options.timings?.graceMs ?? 120_000;
    this.idleMs = options.timings?.idleMs ?? 2 * 3_600_000;
    this.sweep = setInterval(() => this.endQuiet(), options.timings?.sweepMs ?? 15_000);
    this.sweep.unref();
    setChatsSource(() => this.list());
  }

  /** The live chats, for this process's record; one whose folder is not known has an empty root. */
  list(): ChatRecord[] {
    return [...this.chats.values()]
      .map((c) => ({
        session: c.id,
        root: c.placed ? c.project.root : "",
        ...(c.worktree ? { worktree: c.worktree } : {}),
        ...(c.branch ? { branch: c.branch } : {}),
        ...(c.server.server.getClientVersion()?.name ? { app: c.server.server.getClientVersion()!.name } : {}),
        since: c.since,
      }));
  }

  /** The Sessions a process runs: for this one, its live chats besides what its record says. */
  private readonly sessionOf = (pid: number): string | readonly string[] | undefined => {
    const recorded = sessionOfProcess(this.options.serversDir, pid);
    if (pid !== process.pid) return recorded;
    const own = recorded === undefined ? [] : Array.isArray(recorded) ? recorded : [recorded as string];
    return [...new Set([...own, ...[...this.chats.values()].map((c) => c.id)])];
  };

  async handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (fromOtherSite(req)) return jsonError(res, 403, "Only AI apps on this computer can connect to Progressor.");
    const sid = req.headers["mcp-session-id"];
    let body: unknown;
    if (req.method === "POST") {
      try {
        body = await readJson(req);
      } catch {
        return jsonError(res, 400, "That is not a readable MCP message.");
      }
    }
    if (typeof sid === "string") {
      const chat = this.chats.get(sid);
      if (!chat) return jsonError(res, 404, "That session has ended; start a new one.");
      chat.lastSeen = Date.now();
      if (req.method === "GET") {
        chat.streams++;
        chat.hadStream = true;
        if (chat.askRoots) setTimeout(chat.askRoots, 20).unref();
        res.on("close", () => {
          chat.streams--;
          chat.lastSeen = Date.now();
        });
      }
      res.on("finish", () => (chat.lastSeen = Date.now()));
      // A request waits for the app's roots, so it is answered in the right project; its answers to ours never wait.
      if (chat.askAgain && !chat.placed && chat.streams > 0 && asksSomething(body)) this.askNow(chat);
      if (chat.rootsPending && asksSomething(body)) await chat.rootsPending;
      return chat.transport.handleRequest(req, res, body);
    }
    if (req.method !== "POST") return jsonError(res, 400, "Start a session first.");
    // only a full folder path counts: a placeholder an app left unfilled (${workspaceFolder}) means ask the app
    const folder = (key: string) => {
      const named = url.searchParams.get(key);
      return named && isAbsolute(named) && !isClaudeSpare(named) ? named : undefined;
    };
    const chat = await this.open(folder("root"), folder("pin"));
    await chat.transport.handleRequest(req, res, body);
    // a first message that was not a proper start leaves nothing behind
    if (!chat.mcpId) void chat.server.close().catch(() => undefined);
  }

  private async open(root: string | undefined, pin?: string): Promise<Chat> {
    const id = `s-${randomBytes(3).toString("hex")}`;
    const where = root ? planRootFor(root) : { root: homedir() };
    const project = new Project({
      root: where.root,
      session: { id, pid: process.pid },
      sessionOf: this.sessionOf,
      lastCallOf: (session) => lastCallOf(this.options.serversDir, session),
      // until the app says which folder it has open, no plan is started anywhere
      unsafe: (r) => (chat.placed ? unsafeRoot(r, { home: homedir(), systemRoot: process.env.SystemRoot, platform: process.platform }) : "the app has not said which folder this chat has open"),
    });
    project.setWorktree(where.worktree);
    const server = createServer(project, {
      registryFile: this.options.registryFile,
      folderUnknown: () => (chat.placed ? undefined : sharesOneConnection(server.server.getClientVersion()?.name) ? FOLDER_SHARED : FOLDER_UNKNOWN),
      dashboard: {
        get url() {
          return dashboard(project.root);
        },
        notice: undefined,
        refresh: async () => undefined,
      },
    });
    const dashboard = (r: string) => this.options.dashboardUrl(r);
    const chat: Chat = {
      id,
      project,
      server,
      transport: undefined as unknown as NodeMcpTransport,
      streams: 0,
      hadStream: false,
      lastSeen: Date.now(),
      since: new Date().toISOString(),
      placed: !!root,
      ...("worktree" in where && where.worktree ? { worktree: where.worktree } : {}),
      ...("branch" in where && where.branch ? { branch: where.branch } : {}),
    };
    chat.transport = new NodeMcpTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (mcpId) => {
        chat.mcpId = mcpId;
        this.chats.set(mcpId, chat);
        if (chat.placed) this.register(project.root);
        refreshRecord();
      },
      onsessionclosed: (mcpId) => this.end(mcpId),
    });
    chat.transport.onclose = () => {
      if (chat.mcpId) this.end(chat.mcpId);
    };
    if (!root) {
      let settle!: () => void;
      chat.rootsPending = new Promise<void>((r) => (settle = r)).then(() => {
        chat.rootsPending = undefined;
        chat.askRoots = undefined;
        // no project folder is open: the pinned one, unless the app is still to name the project (a spare folder)
        if (pin && !chat.placed && !chat.inSpare && !sharesOneConnection(server.server.getClientVersion()?.name)) this.place(chat, pin);
      });
      let asked = false;
      chat.askRoots = () => {
        if (asked) return;
        asked = true;
        void this.askRoots(chat).finally(settle);
      };
      // the app opens its listening stream right after connecting; one that doesn't (or has no roots) holds nothing up for long
      server.server.oninitialized = () => {
        if (!server.server.getClientCapabilities()?.roots) settle();
        else setTimeout(settle, 2000).unref();
      };
      setTimeout(settle, 6000).unref();
      // The app moved the chat to another folder: follow it, unless the chat holds a Goal where it is.
      server.server.setNotificationHandler(RootsListChangedNotificationSchema, () => {
        if (!chat.placed || project.claimedGoals().length === 0) this.askNow(chat);
      });
    }
    await server.connect(chat.transport);
    return chat;
  }

  /** Asks the app for its folder again; requests wait for the answer. */
  private askNow(chat: Chat): void {
    if (chat.rootsPending) return;
    chat.rootsPending = this.askRoots(chat)
      .catch(() => undefined)
      .finally(() => (chat.rootsPending = undefined));
  }

  /** Asks the app which folder it has open (MCP roots) and moves the chat's Session there. */
  private async askRoots(chat: Chat): Promise<void> {
    const roots = await appRoots(chat.server, 3000);
    // an app that doesn't answer is not asked at every request: each would wait for nothing
    chat.askAgain = roots !== undefined;
    if (!roots) return;
    chat.inSpare = roots.some(isClaudeSpare);
    const folder = chooseRoot({ env: {}, roots, cwd: homedir(), usable: canBeProject });
    if (canBeProject(folder)) this.place(chat, folder);
  }

  /** Puts the chat's Session in a project's folder. */
  private place(chat: Chat, folder: string): void {
    const where = planRootFor(folder);
    chat.project.moveTo(where.root);
    chat.project.setWorktree(where.worktree);
    [chat.worktree, chat.branch] = [where.worktree, where.branch];
    chat.placed = true;
    this.register(where.root);
    refreshRecord();
  }

  private register(root: string): void {
    try {
      registerProject(root, this.options.registryFile);
    } catch {
      // the dashboard lists it at its next look; the chat works without it
    }
  }

  private end(mcpId: string): void {
    const chat = this.chats.get(mcpId);
    if (!chat) return;
    this.chats.delete(mcpId);
    try {
      chat.project.releaseAll();
    } catch {
      // a claim left behind is cleared by the next reader, as this Session has ended
    }
    void chat.transport.close().catch(() => undefined);
    void chat.server.close().catch(() => undefined);
    refreshRecord();
  }

  private endQuiet(): void {
    const now = Date.now();
    for (const [mcpId, chat] of this.chats)
      if (chat.streams <= 0 && now - chat.lastSeen > (chat.hadStream ? this.graceMs : this.idleMs)) this.end(mcpId);
  }

  /** Ends every chat's Session, when the hub stops serving. */
  close(): void {
    clearInterval(this.sweep);
    for (const mcpId of [...this.chats.keys()]) this.end(mcpId);
    setChatsSource(undefined);
  }
}
