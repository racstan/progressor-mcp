// A short hold on one project's plan while a tool reads and rewrites it, so two Progressor
// processes changing the same plan at once (a Session in the project and an Agent in another
// project changing it from there) take turns instead of one overwriting the other's change. Every
// file is still written whole and renamed into place, so a reader never sees half a file.
//
// The hold is a file in the system's temp folder, named after the project folder, so nothing is
// added to the project. It holds the pid of the process that made it: a hold whose process has
// ended is stale and taken over. A hold whose process still runs is left alone, however slow its
// save; an async hold refreshes its file while held, so only one not refreshed for a long time (a
// hung process, or a process number reused by another program) is stale too.
//
// Inside one process, holds take turns too: async bodies one after the other, and a body (or
// anything it awaits) that asks for the same hold again gets it at once instead of waiting for itself.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, linkSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathKey } from "./dashboard/registry.js";

export interface LockOptions {
  /** How long to wait for another process's hold before giving up. */
  timeoutMs?: number;
  /** A hold whose process still runs is stale once its file has not been refreshed for this long (a hung process). */
  staleMs?: number;
  /** How often an async hold refreshes its file while held. */
  refreshMs?: number;
  isAlive?: (pid: number) => boolean;
  /** The folder the hold files go in; the system's temp folder unless set. */
  dir?: string;
  /** Opens the hold file; only tests change it, to act out a busy file system. */
  open?: (file: string, flags: string) => number;
}

/** Errors Windows gives while another process is creating, deleting or scanning the hold file: try again. */
const BUSY = new Set(["EEXIST", "EPERM", "EBUSY", "EACCES"]);

/** Default for LockOptions.staleMs: long, since a live owner's hold is only stale when it stopped refreshing. */
export const STALE_MS = 120_000;
/** Default for LockOptions.refreshMs. */
export const REFRESH_MS = 5000;

/** One hold this process has: `active` until it is released. */
interface Hold {
  active: boolean;
}
/** The hold files this process holds now, so another body of this process waits its turn. */
const holders = new Map<string, Hold>();
/** The holds the running code is inside (carried across awaits), so a tool that calls another does not wait for itself. */
const inside = new AsyncLocalStorage<Map<string, Hold>>();
const holdingHere = (file: string) => inside.getStore()?.get(file)?.active === true;
/** Runs `body` as inside `hold` of `file`, as well as every hold the caller is inside. */
const within = <T>(file: string, hold: Hold, body: () => T): T => inside.run(new Map([...(inside.getStore() ?? []), [file, hold]]), body);

export const lockFile = (root: string, dir = tmpdir()) =>
  join(dir, `progressor-${createHash("sha1").update(pathKey(root)).digest("hex").slice(0, 16)}.lock`);

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

export const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** The text of a stale hold (its process ended, or it was not refreshed for `staleMs`), or undefined while it is live or gone. */
function staleHold(file: string, staleMs: number, isAlive: (pid: number) => boolean): string | undefined {
  try {
    const text = readFileSync(file, "utf8");
    const pid = Number(text.split(" ")[0]);
    if (Number.isInteger(pid) && pid > 0 && !isAlive(pid)) return text;
    return Date.now() - statSync(file).mtimeMs > staleMs ? text : undefined;
  } catch {
    return undefined; // just released, or being written; try again
  }
}

/**
 * Removes a stale hold whose text was `stale`. It is moved aside first, which only one process can
 * do, so two processes that both found it stale cannot each take over. If what was moved turns out
 * to be another process's fresh hold, made after the check, it is put back.
 */
function takeOver(file: string, stale: string): void {
  const aside = `${file}.${process.pid}-${randomBytes(4).toString("hex")}.stale`;
  try {
    renameSync(file, aside);
  } catch {
    return; // someone else moved or removed it first
  }
  try {
    if (readFileSync(aside, "utf8") !== stale) linkSync(aside, file);
  } catch {
    // a newer hold is already in place; the moved one was stale or its owner checks its token
  } finally {
    rmSync(aside, { force: true });
  }
}

type Attempt = "mine" | "skip" | "again" | "busy";

/** One try at making the hold file: ours, unusable (run without), worth trying at once, or busy (wait). */
function attempt(file: string, token: string, options: LockOptions): Attempt {
  try {
    const fd = (options.open ?? openSync)(file, "wx");
    try {
      writeSync(fd, token);
    } finally {
      closeSync(fd);
    }
    return "mine";
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code ?? "";
    if (!BUSY.has(code)) return "skip"; // the temp folder cannot be used: run without a hold
    const stale = code === "EEXIST" ? staleHold(file, options.staleMs ?? STALE_MS, options.isAlive ?? alive) : undefined;
    if (stale === undefined) return "busy";
    takeOver(file, stale);
    return "again";
  }
}

const busyError = (root: string) => new Error(`The plan in ${root} is busy: another Progressor is changing it. Try again in a moment.`);

function release(file: string, hold: Hold, token: string, mine: boolean): void {
  hold.active = false;
  if (holders.get(file) === hold) holders.delete(file);
  if (!mine) return;
  try {
    if (readFileSync(file, "utf8") === token) rmSync(file, { force: true });
  } catch {
    // already gone
  }
}

/** Marks the hold file as still in use, so a process that finds it does not take it over. */
function refresh(file: string, token: string): void {
  try {
    if (readFileSync(file, "utf8") === token) {
      const now = new Date();
      utimesSync(file, now, now);
    }
  } catch {
    // gone or busy: the next refresh tries again
  }
}

/**
 * Runs `body` while holding the project's plan. Waits for another process's hold, and fails with a
 * plain message if it is not released in time. When the temp folder cannot be written, `body` runs
 * without a hold rather than not at all. The wait blocks this whole process; code that serves
 * requests uses withLockAsync instead. When an async body of this same process holds the plan, it
 * cannot be waited for without blocking it too, so the plan is busy at once.
 */
export function withLock<T>(root: string, body: () => T, options: LockOptions = {}): T {
  const file = lockFile(root, options.dir);
  if (holdingHere(file)) return body();
  if (holders.has(file)) throw busyError(root);
  const deadline = Date.now() + (options.timeoutMs ?? 5000);
  const token = `${process.pid} ${randomBytes(6).toString("hex")}`;
  let result: Attempt;
  while ((result = attempt(file, token, options)) === "again" || result === "busy") {
    if (result === "busy") {
      if (Date.now() > deadline) throw busyError(root);
      pause(15);
    }
  }
  const hold: Hold = { active: true };
  holders.set(file, hold);
  try {
    return within(file, hold, body);
  } finally {
    release(file, hold, token, result === "mine");
  }
}

/**
 * Like withLock, but waits without blocking the process, so a server (the dashboard) keeps answering
 * while another Progressor holds the plan. A body that returns a promise keeps the hold until it
 * settles, refreshing it meanwhile; another async body of this process waits its turn.
 */
export async function withLockAsync<T>(root: string, body: () => T | Promise<T>, options: LockOptions = {}): Promise<T> {
  const file = lockFile(root, options.dir);
  if (holdingHere(file)) return body();
  const deadline = Date.now() + (options.timeoutMs ?? 5000);
  const token = `${process.pid} ${randomBytes(6).toString("hex")}`;
  let result: Attempt = "busy";
  for (;;) {
    if (!holders.has(file)) {
      while ((result = attempt(file, token, options)) === "again");
      if (result !== "busy") break;
    }
    if (Date.now() > deadline) throw busyError(root);
    await new Promise((r) => setTimeout(r, 15));
  }
  const hold: Hold = { active: true };
  holders.set(file, hold);
  const mine = result === "mine";
  const timer = mine ? setInterval(() => refresh(file, token), options.refreshMs ?? REFRESH_MS) : undefined;
  timer?.unref();
  try {
    return await within(file, hold, body);
  } finally {
    clearInterval(timer);
    release(file, hold, token, mine);
  }
}

/**
 * Removes `<file>.<pid>.tmp` files (half-written saves, see Project.writeText) left by a process that
 * was killed mid-save, in `dir` and the folders under it. Files of a running process are left alone.
 */
export function sweepTempFiles(dir: string, isAlive: (pid: number) => boolean = alive, depth = 2): void {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (depth > 0 && entry.name !== "history") sweepTempFiles(path, isAlive, depth - 1);
      continue;
    }
    const m = /\.(\d+)\.tmp$/.exec(entry.name);
    if (m && !isAlive(Number(m[1]))) rmSync(path, { force: true });
  }
}
