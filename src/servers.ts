// The running Progressor processes, so the dashboard can list them and stop one. Each process (a
// Session's MCP server, or a `progressor-mcp dashboard` command) keeps a small record in
// `~/.progressor/servers/<pid>.json`, refreshes it while it runs and removes it when it exits.
// Stopping is cooperative: the dashboard drops a `<pid>.stop` file and the process exits by itself,
// so a pid that was reused by some other program can never be hit.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { defaultRegistryFile } from "./dashboard/registry.js";
import { processIsAlive } from "./project.js";

export interface ServerRecord {
  pid: number;
  /** A Session's MCP server, the `progressor-mcp dashboard` command, the background dashboard (daemon.ts), or a chat's relay to it (relayRecord.ts; no Session of its own). */
  kind: "session" | "dashboard" | "background" | "relay";
  /** The project folder, or the Workspace folder for the dashboard command. */
  root: string;
  /** The Session ID, for a Session's server. */
  session?: string;
  /** For a chat started in a git worktree of the project (a subagent chat): that folder and its branch. */
  worktree?: string;
  branch?: string;
  /** The name the chat's app gave when it connected (the MCP client name), once it has. */
  app?: string;
  version: string;
  startedAt: string;
  /** When the record was last refreshed. */
  beatAt: string;
  /** When each chat this process serves last made a Progressor tool call (ms since 1970), so an idle chat can be told from a busy one. */
  calls?: Record<string, number>;
  /** Resident memory in bytes, as of the last refresh (the dashboard shows the process's private memory instead: memoryUse.ts ownMemory). */
  memory: number;
  /**
   * The AI chats this process serves over HTTP (one process for every chat, mcpSessions.ts). listServers
   * gives each one as a "session" record of its own, marked `shared`, with the process's pid.
   */
  chats?: ChatRecord[];
  /** A chat served over HTTP by the process `pid`, listed from its record's `chats`; stopping it stops that process. */
  shared?: boolean;
}

/** A chat served over HTTP by a shared process. */
export interface ChatRecord {
  session: string;
  /** Empty while the chat's folder is not known: it holds its Goals like any other, but is listed in no project. */
  root: string;
  worktree?: string;
  branch?: string;
  app?: string;
  /** When it connected. */
  since: string;
}

/** Each chat's last tool call served by this process; written with the next heartbeat. */
const lastCalls = new Map<string, number>();

/** Notes that a chat just made a tool call: kept in memory only, so it is cheap. */
export function noteCall(session: string, at = Date.now()): void {
  lastCalls.set(session, at);
}

/** When a chat last made a tool call, from this process or any other process's record (read at most every 5 s per folder). */
export function lastCallOf(dir: string, session: string): number | undefined {
  let latest = lastCalls.get(session);
  const read = callCache.get(dir);
  let calls = read?.calls;
  if (!read || Date.now() - read.at > 5_000) {
    calls = [];
    try {
      for (const name of readdirSync(dir).filter((n) => /^\d+\.json$/.test(n))) {
        try {
          const record = JSON.parse(readFileSync(join(dir, name), "utf8")) as ServerRecord;
          if (record.calls) calls.push(record.calls);
        } catch {
          // an unreadable record says nothing
        }
      }
    } catch {
      // no records folder yet
    }
    callCache.set(dir, { at: Date.now(), calls });
  }
  for (const c of calls ?? []) if (typeof c[session] === "number" && (latest === undefined || c[session]! > latest)) latest = c[session];
  return latest;
}
const callCache = new Map<string, { at: number; calls: Record<string, number>[] }>();

/** The chats this process serves over HTTP, written into its record (mcpSessions.ts sets it). */
let chatsSource: (() => ChatRecord[]) | undefined;
const writers = new Set<() => void>();

/** Names where this process's HTTP chats come from, and writes its record now. */
export function setChatsSource(source: (() => ChatRecord[]) | undefined): void {
  chatsSource = source;
  refreshRecord();
}

/** Writes this process's record now, such as when a chat has connected or left. */
export function refreshRecord(): void {
  for (const w of writers) w();
}

export interface AnnounceOptions {
  /** Folder of the records; `servers/` beside the project registry unless set. */
  dir?: string;
  pid?: number;
  version: string;
  /** Called once when the dashboard asks this process to stop. */
  onStop: () => void;
  /** How often the record is refreshed. */
  beatMs?: number;
  /** How often a stop request is looked for. */
  pollMs?: number;
}

/** `~/.progressor/servers/`, beside the project registry. */
export const defaultServersDir = (registryFile = defaultRegistryFile()) => join(dirname(registryFile), "servers");

/** A record not refreshed for this long belongs to a process that hung or whose pid was reused. */
const STALE_MS = 60_000;

const recordFile = (dir: string, pid: number) => join(dir, `${pid}.json`);
const stopFile = (dir: string, pid: number) => join(dir, `${pid}.stop`);

function remove(file: string): void {
  rmSync(file, { force: true });
}

/** Writes this process's record and keeps it fresh until `close()`. */
export function announceServer(
  info: Pick<ServerRecord, "kind" | "root" | "session" | "worktree" | "branch" | "app">,
  options: AnnounceOptions,
): { close(): void } {
  const dir = options.dir ?? defaultServersDir();
  const pid = options.pid ?? process.pid;
  const startedAt = new Date().toISOString();
  const write = () => {
    const record: ServerRecord = {
      pid,
      ...info,
      version: options.version,
      startedAt,
      beatAt: new Date().toISOString(),
      memory: process.memoryUsage.rss(),
    };
    if (lastCalls.size > 0) {
      const recent = Date.now() - 24 * 3_600_000;
      record.calls = Object.fromEntries([...lastCalls].filter(([, at]) => at > recent));
    }
    const chats = chatsSource?.();
    if (chats && chats.length > 0) record.chats = chats;
    const file = recordFile(dir, pid);
    const tmp = `${file}.tmp`;
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(tmp, JSON.stringify(record));
      renameSync(tmp, file);
    } catch {
      // the record is only for the dashboard; a server keeps working without it
    }
  };
  remove(stopFile(dir, pid));
  write();
  writers.add(write);
  const beat = setInterval(write, options.beatMs ?? 15_000);
  let stopped = false;
  const poll = setInterval(() => {
    if (stopped || !existsSync(stopFile(dir, pid))) return;
    stopped = true;
    remove(stopFile(dir, pid));
    options.onStop();
  }, options.pollMs ?? 1000);
  beat.unref();
  poll.unref();
  return {
    close() {
      writers.delete(write);
      clearInterval(beat);
      clearInterval(poll);
      remove(recordFile(dir, pid));
      remove(stopFile(dir, pid));
    },
  };
}

export interface ListOptions {
  isAlive?: (pid: number) => boolean;
  now?: () => Date;
}

/** The running servers, oldest first. Records of processes that have died are cleared. */
export function listServers(dir = defaultServersDir(), options: ListOptions = {}): ServerRecord[] {
  const isAlive = options.isAlive ?? processIsAlive;
  const now = (options.now ?? (() => new Date()))().getTime();
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => /^\d+\.json$/.test(n));
  } catch {
    return [];
  }
  const live: ServerRecord[] = [];
  for (const name of names) {
    let record: ServerRecord;
    try {
      record = JSON.parse(readFileSync(join(dir, name), "utf8")) as ServerRecord;
      if (typeof record.pid !== "number" || typeof record.root !== "string") continue;
    } catch {
      continue;
    }
    if (!isAlive(record.pid)) {
      remove(join(dir, name));
      remove(stopFile(dir, record.pid));
      continue;
    }
    if (now - Date.parse(record.beatAt) > STALE_MS) continue;
    live.push(record);
    for (const c of Array.isArray(record.chats) ? record.chats : [])
      if (typeof c?.session === "string" && typeof c.root === "string" && c.root)
        live.push({
          pid: record.pid,
          kind: "session",
          root: c.root,
          session: c.session,
          ...(c.worktree ? { worktree: c.worktree } : {}),
          ...(c.branch ? { branch: c.branch } : {}),
          ...(c.app ? { app: c.app } : {}),
          version: record.version,
          startedAt: c.since,
          beatAt: record.beatAt,
          memory: 0,
          shared: true,
        });
  }
  return live.sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.pid - b.pid);
}

/**
 * The Session a process runs, from its record while that is fresh: "dashboard" for the dashboard
 * command, undefined when Progressor knows nothing about the process. Lets a Claim whose pid was
 * reused by another Progressor process be told apart from a live one. A process that serves chats
 * over HTTP runs several Sessions: then all of them.
 */
export function sessionOfProcess(dir: string, pid: number, now: () => Date = () => new Date()): string | string[] | undefined {
  try {
    const record = JSON.parse(readFileSync(recordFile(dir, pid), "utf8")) as ServerRecord;
    if (record.pid !== pid || !(now().getTime() - Date.parse(record.beatAt) <= STALE_MS)) return undefined;
    if (record.kind === "relay") return undefined;
    const own = record.kind === "session" ? record.session : "dashboard";
    const chats = Array.isArray(record.chats) ? record.chats.map((c) => c.session) : [];
    return chats.length > 0 ? [...(own ? [own] : []), ...chats] : own;
  } catch {
    return undefined;
  }
}

/** Asks a listed server to stop. False when no running server has that pid. */
export function requestStop(dir: string, pid: number, options: ListOptions = {}): boolean {
  if (!listServers(dir, options).some((s) => s.pid === pid)) return false;
  writeFileSync(stopFile(dir, pid), "");
  return true;
}
