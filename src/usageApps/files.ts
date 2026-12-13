// Reading the logs of the apps that are not Claude Code: a growing log is read as a stream in pieces, from where
// the last scan stopped; a file written as a whole (JSON) is read again only when it changed. Nothing the size of
// a log is held in memory (rule s11).
import { closeSync, fstatSync, openSync, readFileSync, readSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { collectGarbage } from "../gcTrim.js";
import type { FilePlace } from "./types.js";

const CHUNK = 256 * 1024;
/** A line longer than this (a pasted picture) holds no usage a reader needs, and is not kept. */
const MAX_LINE = 2 * 1024 * 1024;
/** A JSON file bigger than this is not read whole: parsing it would cost more memory than the usage page may use. */
export const MAX_JSON = 16 * 1024 * 1024;
const COLLECT_EVERY = 8 * 1024 * 1024;

let spare: Buffer | undefined;
let sinceCollect = 0;

export const breathe = (): Promise<void> => new Promise<void>((resume) => setImmediate(resume));

/** Reads what a log gained after `place.offset`, line by line, up to its last whole line. */
export async function readLinesFrom(path: string, place: FilePlace, onLine: (line: string) => void, has?: string[]): Promise<void> {
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    const size = fstatSync(fd).size;
    if (size < place.offset) {
      place.offset = 0; // started over
      delete place.state;
    }
    if (size === place.offset) return;
    const needles = has?.map((h) => Buffer.from(h));
    let buf = spare ?? Buffer.allocUnsafe(2 * CHUNK);
    spare = undefined;
    let pos = place.offset;
    let have = 0;
    let skipping = false;
    while (pos < size) {
      if (buf.length < have + CHUNK) {
        const bigger = Buffer.allocUnsafe(have + CHUNK);
        buf.copy(bigger, 0, 0, have);
        buf = bigger;
      }
      const n = readSync(fd, buf, have, Math.min(CHUNK, size - pos), pos);
      if (n === 0) break;
      pos += n;
      if ((sinceCollect += n) >= COLLECT_EVERY) {
        sinceCollect = 0;
        collectGarbage();
      }
      const end = have + n;
      let from = 0;
      for (let nl = buf.indexOf(0x0a, from); nl >= 0 && nl < end; nl = buf.indexOf(0x0a, from)) {
        if (skipping) skipping = false;
        else {
          let to = nl;
          if (to > from && buf[to - 1] === 0x0d) to--;
          if (!needles || needles.some((needle) => {
            const at = buf.indexOf(needle, from);
            return at >= 0 && at < to;
          })) onLine(buf.toString("utf8", from, to));
        }
        from = nl + 1;
      }
      if (skipping) have = 0;
      else {
        buf.copyWithin(0, from, end);
        have = end - from;
        if (have > MAX_LINE) {
          skipping = true;
          have = 0;
        }
      }
      if (have === 0 && buf.length > 4 * CHUNK) buf = Buffer.allocUnsafe(2 * CHUNK);
      await breathe();
    }
    place.offset = skipping ? pos : pos - have;
    spare = buf.length <= 4 * CHUNK ? buf : undefined;
  } catch {
    // a log that cannot be read adds nothing
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** A file written as a whole, parsed, when its size or time changed since `place`; undefined when unchanged, unreadable or too big. */
export function readJsonFile(path: string, place: FilePlace): unknown {
  try {
    const st = statSync(path);
    if (st.size === place.offset && st.mtimeMs === place.mtime) return undefined;
    if (st.size > MAX_JSON) return undefined;
    const text = readFileSync(path, "utf8");
    place.offset = st.size;
    place.mtime = st.mtimeMs;
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export const readDir = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

/** Every file under `dir` (to `depth` folders down) whose name passes `want`. */
export function walkFiles(dir: string, want: (name: string) => boolean, depth = 8): string[] {
  const out: string[] = [];
  const visit = (d: string, left: number) => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(d, e.name);
      if (e.isDirectory()) {
        if (left > 0) visit(p, left - 1);
      } else if (want(e.name)) out.push(p);
    }
  };
  visit(dir, depth);
  return out;
}

/** The folders a setting names (ccusage's way: a comma-separated list), or the defaults when it is empty or not set. */
export function rootsFrom(value: string | undefined, defaults: string[]): string[] {
  const listed = (value ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return listed.length > 0 ? listed : defaults;
}

/** The number a log holds in a field: whole, finite and not below zero (anything else is 0). */
export const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0);

/** A time: ISO text or milliseconds, as milliseconds; undefined when it is neither. */
export function timeOf(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return v < 1e11 ? v * 1000 : v;
  if (typeof v === "string") {
    const ms = Date.parse(v);
    return Number.isNaN(ms) ? undefined : ms;
  }
  return undefined;
}
