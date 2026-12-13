// How chats are counted: the shared process reads the project's chat logs that grew since the last count,
// on its rescan timer and when a Goal or Statistics page opens. No hook or setup is needed. Only sizes are
// looked at to find them.
import { closeSync, openSync, readSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { chatHasNews } from "./cost.js";
import { claudeLogsRoot } from "./usage.js";
import { stepForBranch } from "./hooks.js";
import type { Project } from "./project.js";

/** The folder name Claude Code gives a project's chats: every character of its path that is not a letter or digit becomes a dash. */
export const logFolderFor = (root: string): string => root.replace(/[^A-Za-z0-9]/g, "-");

const WORKTREE_PART = "--claude-worktrees-";
/** Most new bytes read in one catch-up (the rest comes the next time), so a project with years of logs does not stop the dashboard. */
const BUDGET = 48 * 1024 * 1024;
/** A catch-up this recent is not repeated. */
const FRESH_MS = 30_000;
const lastRun = new Map<string, number>();

/** The git branch a chat's log says it ran on (its first lines carry it), for the Task a helper's chat belongs to. */
function branchOf(file: string): string | undefined {
  let fd: number | undefined;
  try {
    fd = openSync(file, "r");
    const buf = Buffer.alloc(32 * 1024);
    const n = readSync(fd, buf, 0, buf.length, 0);
    return /"gitBranch"\s*:\s*"([^"]+)"/.exec(buf.toString("utf8", 0, n))?.[1];
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Reads what is new in this project's chat logs (and its worktrees') into its cost book. Never throws. */
export function catchUpCost(project: Project, logsRoot: string = claudeLogsRoot(), opts: { force?: boolean; budgetBytes?: number } = {}): void {
  try {
    const now = Date.now();
    if (!opts.force && now - (lastRun.get(project.root) ?? 0) < FRESH_MS) return;
    lastRun.set(project.root, now);
    const key = logFolderFor(project.root);
    let budget = opts.budgetBytes ?? BUDGET;
    const book = project.costBook();
    for (const folder of readdirSync(logsRoot)) {
      const isWorktree = folder.startsWith(key + WORKTREE_PART);
      if (folder !== key && !isWorktree) continue;
      const dir = join(logsRoot, folder);
      for (const name of readdirSync(dir)) {
        if (!name.endsWith(".jsonl")) continue;
        const file = join(dir, name);
        if (!chatHasNews(book, file)) continue;
        if (budget <= 0) return;
        let fallback: ReturnType<typeof stepForBranch>;
        if (isWorktree) {
          // a helper's chat in a worktree: its tokens go to the Task its branch is for, as the hook does
          const branch = branchOf(file);
          fallback = branch ? stepForBranch(project, branch) : undefined;
        }
        budget -= Math.max(1, statSync(file).size);
        project.collectCost(file, fallback);
      }
    }
  } catch {
    // counting never gets in the way of showing the page
  }
}

/** Most new bytes read per timer tick: small, so the shared process stays light (memory rule s11); a big backlog is read tick by tick. */
const TICK_BUDGET = 8 * 1024 * 1024;
let cursor = 0;
/**
 * Called from the dashboard's rescan timer: catches up one project per call, in turn, so chats are
 * counted from the logs alone, with no hook and no page open.
 */
export function catchUpNext(projects: readonly Project[], logsRoot: string = claudeLogsRoot(), opts: { force?: boolean } = {}): void {
  if (projects.length === 0) return;
  cursor = (cursor + 1) % projects.length;
  catchUpCost(projects[cursor]!, logsRoot, { ...opts, budgetBytes: TICK_BUDGET });
}
