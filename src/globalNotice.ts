// Telling AI chats that are running when a rule or context for everything changes (globalRules.ts).
//
// A chat reads the rules for everything when it starts; a change made later (on the dashboard, or by
// another chat) would go unseen until its next get_status with the rules in full. So each change
// leaves a one-line notice for every project that has an AI chat running right now (its server's
// heartbeat record, servers.ts), and the project's next reminder carries it once: the prompt hook's
// text in Claude Code, or get_status in any app. Whoever reads it first takes it.
//
// The notices live in `global-notices.json` beside `global.json`, keyed by the project's folder, and
// are written under the same hold on that folder as the rules themselves.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathKey } from "./dashboard/registry.js";
import { withLock } from "./lock.js";
import { type ListOptions, listServers } from "./servers.js";

interface Pending {
  changes: string[];
  at: string;
}

/** `global-notices.json` beside `global.json`. */
export const noticeFileFor = (globalFile: string) => join(dirname(globalFile), "global-notices.json");

/** How many changes one notice names before saying how many earlier ones there were. */
const SHOWN = 5;
/** A notice nobody took for this long is dropped: that project's next chat reads the rules fresh. */
const FORGET_MS = 7 * 24 * 3_600_000;

function read(file: string): Record<string, Pending> {
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, Pending>) : {};
  } catch {
    return {};
  }
}

function write(file: string, data: Record<string, Pending>): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  try {
    renameSync(tmp, file);
  } catch {
    writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  }
}

/** The line a chat is given: the changes in the order they were made, the last SHOWN of them. */
export function noticeLine(changes: readonly string[]): string {
  const shown = changes.slice(-SHOWN);
  const earlier = changes.length - shown.length;
  return (
    `The rules for everything changed: ${shown.join("; ")}${earlier > 0 ? ` (and ${earlier} earlier changes)` : ""}. ` +
    "Follow the new version from your next step; get_status shows them in full."
  );
}

/**
 * Leaves a notice of `change` (such as `added g4 "Use pnpm"`) for every project with an AI chat
 * running now, the servers' records being in `servers` beside `global.json`. Gives back the project
 * folders told. Never throws: the change itself is already saved.
 */
export function queueGlobalNotice(globalFile: string, change: string, options: ListOptions = {}): string[] {
  try {
    const now = (options.now ?? (() => new Date()))();
    const roots = new Map<string, string>();
    for (const r of listServers(join(dirname(globalFile), "servers"), options))
      if (r.kind === "session") roots.set(pathKey(r.root), r.root);
    if (roots.size === 0) return [];
    const file = noticeFileFor(globalFile);
    withLock(dirname(globalFile), () => {
      const data = read(file);
      for (const [k, v] of Object.entries(data)) if (!(now.getTime() - Date.parse(v?.at ?? "") < FORGET_MS)) delete data[k];
      for (const key of roots.keys()) {
        const changes = Array.isArray(data[key]?.changes) ? data[key]!.changes : [];
        data[key] = { changes: [...changes, change], at: now.toISOString() };
      }
      write(file, data);
    });
    return [...roots.values()];
  } catch {
    return [];
  }
}

/** The notice waiting for this project, taken so it is said once; undefined when there is none. */
export function takeGlobalNotice(globalFile: string, root: string): string | undefined {
  try {
    const file = noticeFileFor(globalFile);
    const key = pathKey(root);
    if (!read(file)[key]) return undefined;
    return withLock(dirname(globalFile), () => {
      const data = read(file);
      const pending = data[key];
      if (!pending) return undefined;
      delete data[key];
      write(file, data);
      return Array.isArray(pending.changes) && pending.changes.length > 0 ? noticeLine(pending.changes) : undefined;
    });
  } catch {
    return undefined; // a notice never fails the reminder
  }
}
