// How much memory all of Progressor uses together (HARD RULE s11: 50 MB, never over 100 MB). Finds
// every Progressor process on this computer (the shared background process, chat servers, hooks, the
// dashboard command, the small forwarder for apps without HTTP), reads each one's own memory the way
// Task Manager and the system monitors count it (private bytes on Windows, private pages on Linux,
// resident memory on macOS) and adds them up. `node scripts/memory.mjs` prints it.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { privateFromSmaps } from "./daemon.js";

/** The budget and the absolute limit, in MB. */
export const MEMORY_BUDGET_MB = 50;
export const MEMORY_LIMIT_MB = 100;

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
}

export function memoryReport(processes: ProgressorProcess[], budgetMb = MEMORY_BUDGET_MB, limitMb = MEMORY_LIMIT_MB): MemoryReport {
  const total = processes.reduce((sum, p) => sum + p.memory, 0);
  const mb = total / 1_048_576;
  return { processes, total, verdict: mb > limitMb ? "over limit" : mb > budgetMb ? "over budget" : "fits" };
}

const MB = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;

const KIND_WORDS: Record<ProcessKind, string> = {
  background: "shared background process",
  chat: "a chat's own server",
  hook: "hook",
  dashboard: "dashboard command",
  forwarder: "forwarder for an app without HTTP",
  command: "command",
};

export function describeReport(r: MemoryReport, budgetMb = MEMORY_BUDGET_MB, limitMb = MEMORY_LIMIT_MB): string {
  const lines = r.processes.map((p) => `  ${String(p.pid).padStart(7)}  ${MB(p.memory).padStart(9)}  ${KIND_WORDS[p.kind]}`);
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
  return [head, ...lines, verdict].join("\n");
}
