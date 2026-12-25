// How much memory all of Progressor uses together (HARD RULE s11: 50 MB, never over 100 MB, with the
// relays of apps without HTTP counted separately). Finds
// every Progressor process on this computer (the shared background process, chat servers, hooks, the
// dashboard command, the small forwarder for apps without HTTP), reads each one's own memory the way
// Task Manager and the system monitors count it (private bytes on Windows, private pages on Linux,
// resident memory on macOS) and adds them up. `node scripts/memory.mjs` prints it.
import { execFile, execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { privateFromSmaps } from "./daemon.js";

import { MEMORY_BUDGET_MB, MEMORY_LIMIT_MB } from "./memoryWords.js";
export { MEMORY_BUDGET_MB, MEMORY_LIMIT_MB };

export type ProcessKind = "background" | "chat" | "hook" | "dashboard" | "forwarder" | "command";

export interface ProgressorProcess {
  pid: number;
  kind: ProcessKind;
  /** Its own memory in bytes. */
  memory: number;
  command: string;
}

/** A process as the system lists it. */
export interface RawProcess {
  pid: number;
  command: string;
  memory: number;
}

/** Whether a command line runs Progressor: the npm or Python package, a checkout's dist/cli.js, or the background launcher. */
const PROGRESSOR = /progressor[-_]mcp|daemon-launch\.mjs|[\\/]progressor[^\\/"]*[\\/]dist[\\/]cli\.js/i;

/** What a Progressor process is, from its command line; undefined for any other program. */
export function progressorKind(command: string): ProcessKind | undefined {
  if (!PROGRESSOR.test(command)) return undefined;
  // the word after the program decides; a bare program is a chat's MCP server
  const word = /(?:cli\.js|progressor[-_]mcp(?:\.cmd|\.exe)?)["']?\s+([a-z-]+)/i.exec(command)?.[1]?.toLowerCase();
  if (/daemon-launch\.mjs/i.test(command) || (word === "daemon" && /\bdaemon["']?\s+run\b/i.test(command))) return "background";
  if (word === "hook") return "hook";
  if (word === "dashboard") return "dashboard";
  if (word === "forward") return "forwarder";
  if (word === undefined || word === "serve") return "chat";
  return "command";
}

/** The Progressor processes among those listed, leaving out the ones named in `skip` (the measuring process itself). */
export function progressorProcesses(list: readonly RawProcess[], skip: readonly number[] = []): ProgressorProcess[] {
  const found: ProgressorProcess[] = [];
  for (const p of list) {
    if (skip.includes(p.pid)) continue;
    const kind = progressorKind(p.command);
    if (kind) found.push({ pid: p.pid, kind, memory: p.memory, command: p.command });
  }
  return found.sort((a, b) => b.memory - a.memory);
}

/** Windows: Win32_Process rows as PowerShell's ConvertTo-Json prints them (one object, or a list). */
export function parseWindowsList(json: string): RawProcess[] {
  if (!json.trim()) return [];
  const rows = JSON.parse(json) as unknown;
  const list = Array.isArray(rows) ? rows : [rows];
  return list.flatMap((r: { ProcessId?: number; CommandLine?: string | null; PrivatePageCount?: number }) =>
    typeof r?.ProcessId === "number" && typeof r.CommandLine === "string"
      ? [{ pid: r.ProcessId, command: r.CommandLine, memory: Number(r.PrivatePageCount ?? 0) }]
      : [],
  );
}

/** macOS (and any other system): `ps -axo pid=,rss=,command=` lines; rss is in KB. */
export function parsePsList(text: string): RawProcess[] {
  return text.split("\n").flatMap((line) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line);
    return m ? [{ pid: Number(m[1]), memory: Number(m[2]) * 1024, command: m[3]! }] : [];
  });
}

function linuxList(also: readonly number[]): RawProcess[] {
  const out: RawProcess[] = [];
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const command = readFileSync(`/proc/${name}/cmdline`, "utf8").split("\0").filter(Boolean).join(" ");
      if (!PROGRESSOR.test(command) && !also.includes(Number(name))) continue;
      const memory = privateFromSmaps(readFileSync(`/proc/${name}/smaps_rollup`, "utf8")) ?? 0;
      out.push({ pid: Number(name), command, memory });
    } catch {
      // the process has just exited, or belongs to another user
    }
  }
  return out;
}

function windowsList(also: readonly number[]): RawProcess[] {
  // Filtered in PowerShell, so only Progressor's rows come back.
  const pids = also.length > 0 ? ` -or @(${also.map(Number).join(",")}) -contains $_.ProcessId` : "";
  const script =
    "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'progressor[-_]mcp|daemon-launch\\.mjs|progressor[^\\\\/]*[\\\\/]dist[\\\\/]cli\\.js'" +
    pids +
    " } | " +
    "Select-Object ProcessId,CommandLine,PrivatePageCount | ConvertTo-Json -Compress";
  const json = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true, timeout: 30_000 });
  return parseWindowsList(json);
}

/**
 * Every running process that could be Progressor, with its own memory, and the processes in `also`
 * whatever they are called (a check finds the ones it started by pid, wherever the code sits).
 */
export function listProcesses(platform: NodeJS.Platform = process.platform, also: readonly number[] = []): RawProcess[] {
  if (platform === "win32") return windowsList(also);
  if (platform === "linux") return linuxList(also);
  return parsePsList(execFileSync("ps", ["-axo", "pid=,rss=,command="], { encoding: "utf8" }));
}

export interface MemoryReport {
  processes: ProgressorProcess[];
  /** All of them together, in bytes. */
  total: number;
  /** "fits" under the budget, "over budget" above it, "over limit" above the absolute limit. */
  verdict: "fits" | "over budget" | "over limit";
  /** The relays' share of the total, which the verdict leaves out (rule s11). */
  relays: number;
}

/**
 * A relay's command line is the same as that of a chat's full server (which it becomes when there is no
 * shared process), so its size tells: a relay takes about 17 MB (Node alone is 15), a full server 60 or more.
 */
const RELAY_MAX_MB = 30;
const isRelay = (p: ProgressorProcess): boolean => p.kind === "forwarder" || (p.kind === "chat" && p.memory <= RELAY_MAX_MB * 1_048_576);

export function memoryReport(processes: ProgressorProcess[], budgetMb = MEMORY_BUDGET_MB, limitMb = MEMORY_LIMIT_MB): MemoryReport {
  const total = processes.reduce((sum, p) => sum + p.memory, 0);
  const relays = processes.reduce((sum, p) => sum + (isRelay(p) ? p.memory : 0), 0);
  const mb = (total - relays) / 1_048_576;
  return { processes, total, relays, verdict: mb > limitMb ? "over limit" : mb > budgetMb ? "over budget" : "fits" };
}

const MB = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;

const KIND_WORDS: Record<ProcessKind, string> = {
  background: "shared background process",
  chat: "a chat's own server",
  hook: "hook",
  dashboard: "dashboard command",
  forwarder: "chat relay, for an app without HTTP",
  command: "command",
};

export function describeReport(r: MemoryReport, budgetMb = MEMORY_BUDGET_MB, limitMb = MEMORY_LIMIT_MB): string {
  const lines = r.processes.map((p) => `  ${String(p.pid).padStart(7)}  ${MB(p.memory).padStart(9)}  ${isRelay(p) ? KIND_WORDS.forwarder : KIND_WORDS[p.kind]}`);
  const head =
    r.processes.length === 0
      ? "No Progressor process is running."
      : `${r.processes.length} Progressor process${r.processes.length === 1 ? "" : "es"}, ${MB(r.total)} together:`;
  const verdict =
    r.verdict === "fits"
      ? `Within the ${budgetMb} MB budget.`
      : r.verdict === "over budget"
        ? `Over the ${budgetMb} MB budget (the limit is ${limitMb} MB).`
        : `Over the ${limitMb} MB limit.`;
  const apart = r.relays > 0 ? [`${MB(r.total - r.relays)} without the chat relays, which are counted separately.`] : [];
  return [head, ...lines, ...apart, verdict].join("\n");
}

/**
 * A process's own memory, as Task Manager and the system monitors count it: private bytes on
 * Windows, private pages on Linux, else (macOS) the resident memory its record has. Looked up at
 * most once a minute per process, since the Settings page asks every few seconds.
 */
const memoryCache = new Map<number, { at: number; bytes: number }>();
export async function ownMemory(pid: number, resident: number): Promise<number> {
  const cached = memoryCache.get(pid);
  if (cached && Date.now() - cached.at < 60_000) return cached.bytes;
  let bytes: number | undefined;
  try {
    if (process.platform === "linux") bytes = privateFromSmaps(readFileSync(`/proc/${pid}/smaps_rollup`, "utf8"));
    else if (process.platform === "win32")
      bytes = await new Promise<number | undefined>((done) =>
        execFile(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-Command", `(Get-Process -Id ${pid}).PrivateMemorySize64`],
          { windowsHide: true, timeout: 5000 },
          (error, out) => done(error ? undefined : Number(out.trim()) || undefined),
        ),
      );
  } catch {
    // the resident memory below
  }
  const result = bytes ?? resident;
  memoryCache.set(pid, { at: Date.now(), bytes: result });
  return result;
}

/**
 * ownMemory without waiting, for a page that asks every few seconds: what was looked up last (the
 * resident memory the first time), while a fresh look-up runs in the background for the next answer.
 */
export function ownMemoryNow(pid: number, resident: number): number {
  const cached = memoryCache.get(pid);
  if (!cached || Date.now() - cached.at >= 60_000) void ownMemory(pid, cached?.bytes ?? resident);
  return cached?.bytes ?? resident;
}
