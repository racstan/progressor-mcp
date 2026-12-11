import { type FSWatcher, existsSync, readdirSync, statSync, watch } from "node:fs";
import { join } from "node:path";
import { HISTORY_DIR } from "../history.js";
import { PROGRESSOR_DIR } from "../project.js";
import type { ServerRecord } from "../servers.js";
import { pathKey } from "./registry.js";

/**
 * What changes in .progressor/ without changing what the dashboard shows: the plan's history (each
 * change adds an entry, and the change itself is reported anyway) and the last health check's result.
 */
export const unwatched = (rel: string) => rel === HISTORY_DIR || rel.startsWith(`${HISTORY_DIR}/`) || rel === "checkup.json";

/**
 * Calls `onChange` with the changed files (relative to .progressor/) shortly after anything under
 * `<root>/.progressor` changes. Bursts are batched, and the folder is waited for if it does not exist
 * yet (or is deleted). Returns a function that stops watching.
 *
 * Each folder is watched on its own rather than with `recursive: true`: on Linux, Node's recursive
 * watcher loses a file once it is replaced by a rename, and every save is a write-then-rename, so
 * only the first save of a Plan File was ever reported. A folder's own watcher sees every rename.
 *
 * A live watch keeps every folder under .progressor/ open, and Windows will not rename or delete a
 * folder while one inside it is open: use it only for a project in use (watchProject). Given
 * `onLost`, a watcher that fails (EPERM while the folder is being deleted) or a .progressor/ that is
 * removed closes the watch and calls it, instead of opening the folders again a second later.
 * Without `onLost`, a watch that keeps failing is opened again after longer and longer waits (one
 * second, then two, four... up to a minute), back to a second once it has held for a minute.
 */
export function watchProgress(
  root: string,
  onChange: (files: string[]) => void,
  debounceMs = 80,
  fsWatch: typeof watch = watch,
  onLost?: () => void,
): () => void {
  const dir = join(root, PROGRESSOR_DIR);
  const watchers = new Map<string, FSWatcher>();
  let poll: NodeJS.Timeout | undefined;
  let flush: NodeJS.Timeout | undefined;
  let stopped = false;
  let fails = 0;
  let startedAt = 0;
  const pending = new Set<string>();

  const notify = (file: string) => {
    if (file.endsWith(".tmp")) return; // the write-then-rename of a save; the rename is reported too
    const rel = file.replace(/\\/g, "/");
    if (unwatched(rel)) return;
    pending.add(rel);
    clearTimeout(flush);
    flush = setTimeout(() => {
      const files = [...pending];
      pending.clear();
      onChange(files);
    }, debounceMs);
  };

  const isDir = (path: string) => {
    try {
      return statSync(path).isDirectory();
    } catch {
      return false;
    }
  };

  /** Watches a folder (`sub` is its path inside .progressor/, "" for .progressor/ itself) and every folder in it. */
  const add = (sub: string) => {
    const path = sub ? join(dir, sub) : dir;
    if (watchers.has(sub) || unwatched(sub) || !isDir(path)) return;
    const w = fsWatch(path, (_event, name) => {
      if (!existsSync(dir)) return restart(); // .progressor/ itself was removed
      const file = name ? String(name) : "";
      const rel = sub && file ? `${sub}/${file}` : sub || file;
      // A folder made inside, such as goals/ in a new project, is watched too. It can be gone again
      // before it is watched (an idea's attachments folder made and removed); an error thrown here
      // would end the whole process, so start over instead.
      try {
        if (file && !file.endsWith(".tmp") && isDir(join(path, file))) add(rel);
      } catch {
        return restart();
      }
      notify(rel);
    });
    w.on("error", restart);
    watchers.set(sub, w);
    for (const entry of readdirSync(path, { withFileTypes: true })) if (entry.isDirectory()) add(sub ? `${sub}/${entry.name}` : entry.name);
  };

  const closeAll = () => {
    for (const w of watchers.values()) w.close();
    watchers.clear();
  };

  const start = () => {
    if (stopped) return;
    if (!existsSync(dir)) {
      poll = setTimeout(start, 1000);
      return;
    }
    try {
      add("");
      startedAt = Date.now();
      notify(""); // the folder may have just appeared
    } catch {
      closeAll();
      poll = setTimeout(start, backoff());
    }
  };
  /** The wait before opening the folders again after a failure: doubling, unless the last watch held a good while. */
  const backoff = () => {
    if (startedAt && Date.now() - startedAt >= RESTART_MAX_MS) fails = 0;
    startedAt = 0;
    fails++;
    return Math.min(1000 * 2 ** (fails - 1), RESTART_MAX_MS);
  };
  // A watched folder that is deleted or fails: start over once the folder is back, or hand over to onLost.
  function restart() {
    closeAll();
    if (stopped) return;
    if (onLost) {
      stopped = true;
      clearTimeout(poll);
      clearTimeout(flush);
      onLost();
      return;
    }
    clearTimeout(poll);
    poll = setTimeout(start, backoff());
  }

  start();
  return () => {
    stopped = true;
    closeAll();
    clearTimeout(poll);
    clearTimeout(flush);
  };
}

/** The longest wait before a failing watchProgress without onLost opens its folders again. */
const RESTART_MAX_MS = 60_000;

/**
 * How often a project not in use (no AI chat, no page open) is checked for changes (pollProgress). Each
 * check reads every file's time under .progressor/; with dozens of projects every 2 seconds that kept
 * the shared process busy and its memory churning (memory rule s11), for plans that rarely change then.
 */
export const POLL_MS = 10_000;
/** How long a project stays in use after its page on the dashboard last asked for something. */
export const VIEW_MS = 120_000;
/** How long after a live watch first failed before the project may be watched live again; doubled after each further failure. */
export const LIVE_RETRY_MS = 30_000;
/** After this many failures in a row the project is no longer watched live, only checked (ProjectWatch.watchedLive). */
export const MAX_LIVE_FAILURES = 5;
/** A live watch that held this long before failing starts the count of failures over. */
export const LIVE_HEALTHY_MS = 600_000;

/** Each file under .progressor/ (relative, with /) with its modification time and size; undefined when there is no .progressor/. */
function stock(dir: string): Map<string, string> | undefined {
  const files = new Map<string, string>();
  const walk = (sub: string): boolean => {
    let entries;
    try {
      entries = readdirSync(sub ? join(dir, sub) : dir, { withFileTypes: true });
    } catch {
      return false;
    }
    for (const entry of entries) {
      const rel = sub ? `${sub}/${entry.name}` : entry.name;
      if (unwatched(rel) || entry.name.endsWith(".tmp")) continue;
      if (entry.isDirectory()) walk(rel);
      else {
        try {
          const s = statSync(join(dir, rel));
          files.set(rel, `${s.mtimeMs}:${s.size}`);
        } catch {
          // gone between the listing and the look: the next look reports it
        }
      }
    }
    return true;
  };
  return walk("") ? files : undefined;
}

/**
 * Calls `onChange` with the files (relative to .progressor/) that were saved, added or removed under
 * `<root>/.progressor`, checking every `intervalMs`. Unlike watchProgress it keeps no folder open
 * between two looks, so the project folder can be renamed or deleted at any time; a .progressor/ that
 * is gone is looked for again on the next check. The first look only takes stock. Returns a function
 * that stops checking.
 */
export function pollProgress(root: string, onChange: (files: string[]) => void, intervalMs = POLL_MS): () => void {
  const dir = join(root, PROGRESSOR_DIR);
  let last = stock(dir);
  const timer = setInterval(() => {
    const now = stock(dir);
    const changed: string[] = [];
    const before = last ?? new Map<string, string>();
    const after = now ?? new Map<string, string>();
    for (const [rel, stamp] of after) if (before.get(rel) !== stamp) changed.push(rel);
    for (const rel of before.keys()) if (!after.has(rel)) changed.push(rel);
    if (!last && now && changed.length === 0) changed.push(""); // the folder appeared, empty
    last = now;
    if (changed.length > 0) onChange(changed);
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

/** A project's watch: live (watchProgress) while the project is in use, checked (pollProgress) otherwise. */
export interface ProjectWatch {
  readonly mode: "live" | "poll";
  /** False once live watching failed MAX_LIVE_FAILURES times in a row and was given up: the project is only checked now. */
  readonly watchedLive: boolean;
  /** Whether the project is in use now; a live watch that failed lately stays checked for a while (LIVE_RETRY_MS, doubled per failure). */
  setActive(active: boolean): void;
  stop(): void;
}

export interface ProjectWatchOptions {
  active?: boolean;
  pollMs?: number;
  debounceMs?: number;
  /** How long after a failed live watch before watching live again; doubled after each further failure. */
  retryMs?: number;
  /** How many failures in a row before live watching is given up. */
  maxFailures?: number;
  /** Called when live watching is given up, so the dashboard can say so. */
  onGiveUp?: () => void;
  fsWatch?: typeof watch;
  now?: () => number;
}

/**
 * Watches one project's plan for the dashboard. Only a project in use is watched live, since a live
 * watch holds its folders open; the others are checked with stat, which leaves them free to rename,
 * move or delete. A live watch that fails (the folder renamed or deleted under it) falls back to
 * checking rather than opening the folders again; it is tried again after a wait that doubles with
 * each failure in a row, and after MAX_LIVE_FAILURES of them the project is only checked from then on.
 */
export function watchProject(root: string, onChange: (files: string[]) => void, options: ProjectWatchOptions = {}): ProjectWatch {
  const { pollMs = POLL_MS, debounceMs = 80, retryMs = LIVE_RETRY_MS, maxFailures = MAX_LIVE_FAILURES, fsWatch = watch, now = Date.now } = options;
  let mode: "live" | "poll" = "poll";
  let stopCurrent: () => void = () => undefined;
  let lostAt: number | undefined;
  let liveSince = 0;
  let failures = 0;
  let gaveUp = false;
  let stopped = false;

  const checkNow = () => {
    stopCurrent();
    mode = "poll";
    stopCurrent = pollProgress(root, onChange, pollMs);
  };
  const goLive = () => {
    stopCurrent();
    mode = "live";
    liveSince = now();
    stopCurrent = watchProgress(root, onChange, debounceMs, fsWatch, () => {
      lostAt = now();
      if (lostAt - liveSince >= LIVE_HEALTHY_MS) failures = 0;
      failures++;
      if (failures >= maxFailures && !gaveUp) {
        gaveUp = true;
        options.onGiveUp?.();
      }
      if (!stopped) checkNow();
    });
  };

  const setActive = (active: boolean) => {
    if (stopped) return;
    if (!active) {
      if (mode === "live") checkNow();
      return;
    }
    if (mode === "live" || gaveUp) return;
    if (lostAt !== undefined && now() - lostAt < retryMs * 2 ** (failures - 1)) return;
    goLive();
  };

  checkNow();
  setActive(options.active ?? false);
  return {
    get mode() {
      return mode;
    },
    get watchedLive() {
      return !gaveUp;
    },
    setActive,
    stop() {
      stopped = true;
      stopCurrent();
    },
  };
}

/**
 * The project a dashboard request shows is open, or undefined. Only the project page's own requests count
 * (its plan, its AI chats, its goals): Home and other pages ask every project for summaries such as its
 * launch readiness, and counting those would watch every folder live and keep them all locked on Windows.
 */
export function opensProject(path: string): string | undefined {
  const m = /^\/api\/projects\/([^/]+)\/(roadmap|sessions|goals)(?:\/|$)/.exec(path);
  if (!m) return undefined;
  try {
    return decodeURIComponent(m[1]!);
  } catch {
    return undefined;
  }
}

/** Whether a project is in use, so worth watching live: an AI chat runs in it, or its page on the dashboard asked for something lately. */
export function watchLive(root: string, at: { records: readonly ServerRecord[]; viewedAt: number | undefined; now: number }): boolean {
  if (at.viewedAt !== undefined && at.now - at.viewedAt < VIEW_MS) return true;
  const here = pathKey(root);
  return at.records.some((r) => r.kind === "session" && pathKey(r.root) === here);
}
