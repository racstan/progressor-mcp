// The usage tracker: how much AI you use, by day, app, project and model, across every project on this
// computer. It reads the AI apps' own logs (Claude Code keeps one JSONL transcript per chat under
// ~/.claude/projects/<folder>/, and sub-agents under <chat>/subagents/; the other apps are in src/usageApps/) the way
// ccusage does (https://github.com/ryoppippi/ccusage, MIT), but with no outside code and nothing leaving this computer. Logs can be gigabytes, so they are read as a
// stream in 1 MB pieces, only what is new since the last time (a place per file), and only the totals
// are kept (usage.json beside the project list). Money is an estimate: ccusage's per-model prices (costWords.ts).
import { closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { USAGE_APPS } from "./usageApps/index.js";
import { breathe, readJsonFile, readLinesFrom } from "./usageApps/files.js";
import { APP_IDS, appName } from "./usageApps/names.js";
import type { AppContext, AppReply, FilePlace } from "./usageApps/types.js";
import { collectGarbage } from "./gcTrim.js";
import { IdSet } from "./idSet.js";
import { type Prices, type Usage, localDay, noUsage, totalTokens } from "./cost.js";
import { modelPrice, priceUsage, settingsPrice } from "./costWords.js";

/** Tokens per day -> AI app -> project folder -> model. */
export type UsageDays = Record<string, Record<string, Record<string, Record<string, Usage>>>>;

export interface UsageBook {
  version: 3;
  files: Record<string, FilePlace>;
  days: UsageDays;
  /** A project folder's real name, from the folder the chat ran in. */
  names: Record<string, string>;
  /** A project folder's full path, from the folder the chat ran in (shown on hover). */
  paths: Record<string, string>;
  /** The replies already counted (kept in usage.ids, not in usage.json). */
  ids: IdSet;
}

export const emptyUsageBook = (): UsageBook => ({ version: 3, files: {}, days: {}, names: {}, paths: {}, ids: new IdSet() });

/** Where Claude Code keeps its chats. */
export const claudeLogsRoot = (): string => process.env.PROGRESSOR_USAGE_LOGS || join(homedir(), ".claude", "projects");

const CHUNK = 256 * 1024;
/*
 * Logs are read with the synchronous calls, a piece at a time with the event loop given back between
 * pieces: the same reads through fs/promises left 10 MB more of the process's memory in use after a
 * scan of 4 GB of logs (measured 2026-12-12, Windows), which the shared process is not allowed (rule s11).
 */
/** A log line longer than one piece read (a pasted picture) is not held in memory whole, so the read buffer never has to grow. */
const LONG_LINE = CHUNK;
/** Days kept: a year and a bit, so the longest view has its data. */
const KEEP_DAYS = 400;
const SYNTHETIC = "<synthetic>";

/** The project a log folder belongs to: a worktree's folder counts for the project it was made from. */
const projectKey = (folder: string): string => folder.replace(/--claude-worktrees-.*$/, "");

/** A project's name from its log folder ("C--Code-App" -> "App"), when the logs said no better. */
export const projectName = (folder: string): string => projectKey(folder).split("-").filter(Boolean).at(-1) ?? folder;

/** The folder key other apps' replies are filed under: the name Claude Code gives the log folder of the same project (every letter or digit kept, the rest a dash). */
export const folderKey = (cwd: string): string => projectKey(cwd.replace(/[^a-zA-Z0-9]/g, "-"));

/** Where a reply's tokens go: the day, the app, the folder and the model's total. */
function bucket(book: UsageBook, ms: number, app: string, key: string, model: string): Usage {
  return ((((book.days[localDay(ms)] ??= {})[app] ??= {})[key] ??= {})[model] ??= noUsage());
}

/** Names a folder from the folder a reply ran in (a worktree inside the project still names the project itself). */
function nameFolder(book: UsageBook, key: string, cwd: string): void {
  const own = cwd.replace(/[\\/]+$/, "").replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/, "");
  if (!own) return;
  // the last part of the path with either kind of slash: logs written on Windows name the project on Linux and macOS too
  book.names[key] ??= own.split(/[\\/]/).pop() || basename(own);
  book.paths[key] = own;
}

/** What an app is filed under when its replies do not say which folder they ran in. */
const noFolder = (app: string): string => `app:${app}`;

/** Adds one reply from an app other than Claude Code: a reply seen twice counts once. */
function addAppReply(book: UsageBook, app: string, r: AppReply): void {
  if (r.id && !book.ids.add(`${app}:${r.id}`)) return;
  if (!r.model || totalTokens(r.usage) === 0 || !(r.time > 0)) return;
  const dir = r.cwd?.trim();
  const key = dir ? folderKey(dir) : noFolder(app);
  if (dir) nameFolder(book, key, dir);
  else book.names[key] ??= `${appName(app)} (no folder)`;
  const into = bucket(book, r.time, app, key, r.model);
  const u = r.usage;
  into.input += u.input;
  into.output += u.output;
  into.cacheWrite += u.cacheWrite;
  into.cacheRead += u.cacheRead;
  if (u.extra) into.extra = (into.extra ?? 0) + u.extra;
  if (u.paid) {
    const p = (into.paid ??= { cost: 0, input: 0, output: 0, cacheWrite: 0, cacheRead: 0 });
    p.cost += u.paid.cost;
    p.input += u.paid.input;
    p.output += u.paid.output;
    p.cacheWrite += u.paid.cacheWrite;
    p.cacheRead += u.paid.cacheRead;
  }
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

const RE = {
  assistant: /"type"\s*:\s*"assistant"/,
  id: /"id"\s*:\s*"([^"]+)"/,
  model: /"model"\s*:\s*"([^"]+)"/,
  time: /"timestamp"\s*:\s*"([^"]+)"/,
  cwd: /"cwd"\s*:\s*("(?:[^"\\]|\\.)*")/,
  requestId: /"requestId"\s*:\s*"([^"]+)"/,
};
const TOKENS = {
  input: /"input_tokens"\s*:\s*(\d+)/,
  output: /"output_tokens"\s*:\s*(\d+)/,
  cacheWrite: /"cache_creation_input_tokens"\s*:\s*(\d+)/,
  cacheRead: /"cache_read_input_tokens"\s*:\s*(\d+)/,
  cacheWrite1h: /"ephemeral_1h_input_tokens"\s*:\s*(\d+)/,
};

/** The text of the first "usage":{...} object in a line, found by matching its braces (it holds a nested cache_creation object). */
function usageObject(text: string): string | undefined {
  const m = /"usage"\s*:\s*\{/.exec(text);
  if (!m) return undefined;
  const start = m.index + m[0].length;
  let depth = 1;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (inString) {
      if (c === 0x5c) i++;
      else if (c === 0x22) inString = false;
    } else if (c === 0x22) inString = true;
    else if (c === 0x7b) depth++;
    else if (c === 0x7d && --depth === 0) return text.slice(start, i);
  }
  return text.slice(start); // a line cut short: what there is
}
const field = (usage: string, re: RegExp) => num(Number(re.exec(usage)?.[1]));
/** How much of a line is looked at first (its start, its usage and its end). */
const EDGE = 1500;

function addLine(book: UsageBook, place: FilePlace, key: string, isWorktree: boolean, data: Buffer, from: number, to: number): void {
  // Cheap test first, on the bytes: only AI replies carry usage.
  const at = data.indexOf('"usage"', from);
  if (at < 0 || at >= to) return;
  // A reply's id, model and folder are at the start of its line, its usage after its (possibly huge) content, and its time at the end.
  let text =
    to - from <= 3 * EDGE
      ? data.toString("utf8", from, to)
      : [data.toString("utf8", from, from + EDGE), data.toString("utf8", at, Math.min(to, at + EDGE)), data.toString("utf8", to - EDGE, to)].join(" ");
  if (usageObject(text) === undefined || !RE.time.test(text) || !RE.model.test(text)) text = data.toString("utf8", from, to); // not where expected: read the whole line
  addReply(book, place, key, isWorktree, text);
}

/** A line too long to hold whole: its start, the first "usage" in it and its end, which are all a reply's tokens need. */
interface LongLine {
  head: Buffer;
  mid: Buffer | undefined;
  /** How many more bytes after the "usage" the next pieces still have to give. */
  midNeed: number;
  tail: Buffer;
}

const tailOf = (b: Buffer): Buffer => Buffer.from(b.subarray(Math.max(0, b.length - EDGE)));

const MARK = Buffer.from('"usage"');

/** Takes the next piece of a long line, keeping only its start, its first "usage" and its last bytes (nothing the size of a piece is copied). */
function addToLong(long: LongLine, piece: Buffer): void {
  if (long.head.length < EDGE) long.head = Buffer.concat([long.head, piece.subarray(0, EDGE - long.head.length)]);
  if (long.midNeed > 0) {
    const more = piece.subarray(0, long.midNeed);
    long.mid = Buffer.concat([long.mid!, more]);
    long.midNeed -= more.length;
  } else if (!long.mid) {
    // a "usage" split between two pieces is looked for across the join
    const join = Buffer.concat([long.tail.subarray(Math.max(0, long.tail.length - MARK.length + 1)), piece.subarray(0, MARK.length - 1)]);
    const split = join.indexOf(MARK);
    const at = split >= 0 ? -1 : piece.indexOf(MARK);
    if (split >= 0) {
      // the mark began in the tail: its text is the end of the tail, then the start of this piece
      const fromTail = long.tail.subarray(Math.max(0, long.tail.length - MARK.length + 1)).subarray(split);
      long.mid = Buffer.concat([fromTail, piece.subarray(0, EDGE - fromTail.length)]);
      long.midNeed = EDGE - long.mid.length;
    } else if (at >= 0) {
      long.mid = Buffer.from(piece.subarray(at, at + EDGE));
      long.midNeed = EDGE - long.mid.length;
    }
  }
  long.tail = piece.length >= EDGE ? tailOf(piece) : tailOf(Buffer.concat([long.tail, piece]));
}

function addLong(book: UsageBook, place: FilePlace, key: string, isWorktree: boolean, long: LongLine): void {
  if (!long.mid) return;
  addReply(book, place, key, isWorktree, [long.head, long.mid, long.tail].map((b) => b.toString("utf8")).join(" "));
}

/** The last reply added in the log being read: a reply split over several lines is counted again with its last line's (fuller) numbers. */
let last: { id: string; request: string | undefined; into: Usage; add: Usage } | undefined;

function addReply(book: UsageBook, place: FilePlace, key: string, isWorktree: boolean, text: string): void {
  if (!RE.assistant.test(text)) return;
  const usage = usageObject(text);
  const model = RE.model.exec(text)?.[1];
  const ms = Date.parse(RE.time.exec(text)?.[1] ?? "");
  if (usage === undefined || model === undefined || Number.isNaN(ms)) return;
  const cwd = RE.cwd.exec(text)?.[1];
  if (!isWorktree && (!book.names[key] || !book.paths[key]) && cwd) {
    try {
      // a subagent working in a worktree inside the project (.claude/worktrees/<name>) still names the project itself
      nameFolder(book, key, JSON.parse(cwd) as string);
    } catch {
      // a folder name that cannot be read
    }
  }
  const id = RE.id.exec(text.slice(text.indexOf('"message"') >= 0 ? text.indexOf('"message"') : 0))?.[1];
  const request = RE.requestId.exec(text)?.[1];
  const add: Usage = { input: field(usage, TOKENS.input), output: field(usage, TOKENS.output), cacheWrite: field(usage, TOKENS.cacheWrite), cacheRead: field(usage, TOKENS.cacheRead) };
  const write1h = Math.min(field(usage, TOKENS.cacheWrite1h), add.cacheWrite);
  if (write1h > 0) add.cacheWrite1h = write1h;
  if (id && last && last.id === id && last.request === request) {
    // the next line of the same reply: it carries the numbers so far, so only what grew is added
    for (const k of ["input", "output", "cacheWrite", "cacheRead", "cacheWrite1h"] as const) {
      const grew = (add[k] ?? 0) - (last.add[k] ?? 0);
      if (grew > 0) {
        last.into[k] = (last.into[k] ?? 0) + grew;
        last.add[k] = add[k]!;
      }
    }
    return;
  }
  last = undefined;
  // a reply copied into another log (or again into this one) counts once; one with no request id cannot be matched
  if (id && request && !book.ids.add(`${id}:${request}`)) return;
  if (model === SYNTHETIC) return;
  if (totalTokens(add) === 0) return;
  const into = bucket(book, ms, "claude", key, model);
  into.input += add.input;
  into.output += add.output;
  into.cacheWrite += add.cacheWrite;
  into.cacheRead += add.cacheRead;
  if (add.cacheWrite1h) into.cacheWrite1h = (into.cacheWrite1h ?? 0) + add.cacheWrite1h;
  if (id) last = { id, request, into, add: { ...add } };
}

/** The read buffer, kept from one log to the next so each of the hundreds of logs does not allocate its own. */
let spare: Buffer | undefined;
/** Bytes read between collections. */
const COLLECT_EVERY = 8 * 1024 * 1024;
let sinceCollect = 0;

/** Reads what is new in one log, as a stream, up to its last whole line. */
async function readNew(book: UsageBook, path: string, rel: string, key: string, isWorktree: boolean): Promise<void> {
  const place = (book.files[rel] ??= { offset: 0 });
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    const size = fstatSync(fd).size;
    last = undefined;
    if (size < place.offset) place.offset = 0; // started over
    if (size === place.offset) return;
    // One buffer is reused: what is left of a half-read line stays at its start, and the next piece is read after it.
    let buf = spare ?? Buffer.allocUnsafe(2 * CHUNK);
    spare = undefined;
    let pos = place.offset;
    let have = 0;
    // A line that does not end within LONG_LINE bytes (a pasted picture, a whole file written) is not held: see LongLine.
    let long: LongLine | undefined;
    let longStart = 0;
    while (pos < size) {
      if (buf.length < have + CHUNK) {
        const bigger = Buffer.allocUnsafe(have + CHUNK);
        buf.copy(bigger, 0, 0, have);
        buf = bigger;
      }
      const bytesRead = readSync(fd, buf, have, Math.min(CHUNK, size - pos), pos);
      if (bytesRead === 0) break;
      pos += bytesRead;
      if ((sinceCollect += bytesRead) >= COLLECT_EVERY) {
        sinceCollect = 0;
        collectGarbage();
      }
      const end = have + bytesRead;
      let from = 0;
      if (long) {
        const nl = buf.subarray(0, end).indexOf(0x0a);
        addToLong(long, buf.subarray(0, nl < 0 ? end : nl));
        if (nl < 0) {
          have = 0;
          await new Promise<void>((resume) => setImmediate(resume));
          continue;
        }
        addLong(book, place, key, isWorktree, long);
        long = undefined;
        from = nl + 1;
      }
      for (let nl = buf.indexOf(0x0a, from); nl >= 0 && nl < end; nl = buf.indexOf(0x0a, from)) {
        addLine(book, place, key, isWorktree, buf, from, nl);
        from = nl + 1;
      }
      buf.copyWithin(0, from, end);
      have = end - from;
      if (have > LONG_LINE) {
        longStart = pos - have;
        long = { head: Buffer.alloc(0), mid: undefined, midNeed: 0, tail: Buffer.alloc(0) };
        addToLong(long, buf.subarray(0, have));
        have = 0;
      }
      if (have === 0 && buf.length > 4 * CHUNK) buf = Buffer.allocUnsafe(2 * CHUNK);
      // between two pieces the dashboard answers what it was asked
      await new Promise<void>((resume) => setImmediate(resume));
    }
    // a long line still open is read again from its start next time
    place.offset = long ? longStart : pos - have;
    spare = buf.length <= 4 * CHUNK ? buf : undefined;
  } catch {
    // a log that cannot be read adds nothing
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

const safeDir = async (dir: string): Promise<string[]> => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

/** Reads every chat log under `root` that has grown since the last scan into the book, and, with a `home`, the other AI apps' logs under it. */
export async function scanUsage(book: UsageBook, root: string = claudeLogsRoot(), home: string | null = null): Promise<void> {
  const seen = new Set<string>();
  for (const folder of await safeDir(root)) {
    const dir = join(root, folder);
    const key = projectKey(folder);
    const isWorktree = key !== folder;
    for (const name of await safeDir(dir)) {
      const files: [string, string][] = [];
      if (name.endsWith(".jsonl")) files.push([join(dir, name), `${folder}/${name}`]);
      else
        for (const sub of await safeDir(join(dir, name, "subagents")))
          if (sub.endsWith(".jsonl")) files.push([join(dir, name, "subagents", sub), `${folder}/${name}/subagents/${sub}`]);
      for (const [path, rel] of files) {
        seen.add(rel);
        await readNew(book, path, rel, key, isWorktree);
      }
    }
  }
  const claudeSeen = seen.size > 0;
  if (home !== null) await scanApps(book, home, seen);
  // Only totals are kept; a log that is gone (old chats are deleted) keeps its totals but not its place.
  for (const rel of Object.keys(book.files)) {
    const other = rel.includes(":");
    if (!seen.has(rel) && (other ? home !== null : claudeSeen)) delete book.files[rel];
  }
  const first = localDay(Date.now() - KEEP_DAYS * 86_400_000);
  for (const day of Object.keys(book.days)) if (day < first) delete book.days[day];
}

/** Reads the other AI apps' logs, each app on its own: one that is not installed finds nothing, and one that fails adds nothing. */
async function scanApps(book: UsageBook, home: string, seen: Set<string>): Promise<void> {
  for (const app of USAGE_APPS) {
    const ctx: AppContext = {
      home,
      env: process.env,
      place: (rel) => {
        const key = `${app.id}:${rel}`;
        seen.add(key);
        return (book.files[key] ??= { offset: 0 });
      },
      add: (reply) => addAppReply(book, app.id, reply),
      readLines: async (path, rel, onLine, has) => {
        const place = ctx.place(rel);
        await readLinesFrom(path, place, (line) => onLine(line, place), has);
      },
      readJson: (path, rel) => {
        const place = ctx.place(rel);
        const value = readJsonFile(path, place);
        return value === undefined ? undefined : { value, place };
      },
      breathe,
    };
    try {
      await app.scan(ctx);
    } catch {
      // an app whose logs cannot be read adds nothing
    }
  }
}

// --- Prices -------------------------------------------------------------------------------------

/** The price of a model, or undefined when it is not one Progressor knows (the table is in costWords.ts, shared with the cost view). */
export const priceOf = modelPrice;

/**
 * What the tokens cost on a model: the cost an app recorded itself, plus the rest priced (the Settings prices stand in for an
 * unknown model); `unpriced` when some tokens had no price, so the money is short.
 */
export function usageCostOf(u: Usage, model: string, fallback: Prices): { cost: number; unpriced: boolean } {
  const p = modelPrice(model) ?? (fallback.input > 0 || fallback.output > 0 ? settingsPrice(fallback) : undefined);
  if (p) return { cost: priceUsage(u, p), unpriced: false };
  const paid = u.paid;
  if (!paid) return { cost: 0, unpriced: true };
  const rest = u.input - paid.input + (u.output - paid.output) + (u.cacheWrite - paid.cacheWrite) + (u.cacheRead - paid.cacheRead);
  return { cost: paid.cost, unpriced: rest > 0 };
}

/** What the tokens cost on a model; undefined when the model has no price (and none is set in Settings). */
export function usageCost(u: Usage, model: string, fallback: Prices): number | undefined {
  const c = usageCostOf(u, model, fallback);
  return c.unpriced ? undefined : c.cost;
}

// --- The summary --------------------------------------------------------------------------------

export interface UsageTotal {
  tokens: number;
  /** Dollars, for the models that could be priced. */
  cost: number;
  /** Some tokens here were on a model with no price, so the money is short. */
  unpriced: boolean;
}

/** The periods the usage page can total: this calendar month, the last 30 days, and everything the book keeps (400 days). */
export const PERIODS = ["month", "days30", "all"] as const;
export type Period = (typeof PERIODS)[number];
export type ByPeriod<T> = Record<Period, T[]>;

export interface UsageView {
  today: UsageTotal;
  week: UsageTotal;
  month: UsageTotal;
  /** The last 30 days, oldest first, every day present. */
  byDay: ({ day: string } & UsageTotal)[];
  /** Every folder that used AI (Progressor projects or not), most first, for each period; `path` is the folder's full path. */
  /** Every AI app that was used, most first, for each period. */
  byApp: ByPeriod<{ app: string; name: string } & UsageTotal>;
  byFolder: ByPeriod<{ key: string; name: string; path: string } & UsageTotal>;
  byModel: ByPeriod<{ model: string } & UsageTotal>;
  limit?: { amount: number; spent: number; percent: number; state: "ok" | "near" | "over" };
  /** The oldest day with any usage. */
  since?: string;
  /** The logs are still being read, so the numbers are not whole yet; ask again in a few seconds. */
  updating?: boolean;
}

const none = (): UsageTotal => ({ tokens: 0, cost: 0, unpriced: false });
function addTo(t: UsageTotal, u: Usage, model: string, prices: Prices): void {
  t.tokens += totalTokens(u);
  const c = usageCostOf(u, model, prices);
  if (c.unpriced) t.unpriced = true;
  t.cost += c.cost;
}

const slot = (m: Map<string, UsageTotal>, k: string): UsageTotal => m.get(k) ?? m.set(k, none()).get(k)!;

export function usageView(book: Pick<UsageBook, "days"> & Partial<Pick<UsageBook, "names" | "paths">>, opts: { now: number; prices: Prices; monthlyLimit: number }): UsageView {
  const { now, prices } = opts;
  const dayOf = (back: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() - back);
    return localDay(d.getTime());
  };
  const today = dayOf(0);
  const weekFrom = dayOf(6);
  const monthPrefix = today.slice(0, 7);
  const v: UsageView = {
    today: none(),
    week: none(),
    month: none(),
    byDay: Array.from({ length: 30 }, (_, i) => ({ day: dayOf(29 - i), ...none() })),
    byApp: { month: [], days30: [], all: [] },
    byFolder: { month: [], days30: [], all: [] },
    byModel: { month: [], days30: [], all: [] },
  };
  const days = new Map(v.byDay.map((d) => [d.day, d]));
  const folders = { month: new Map<string, UsageTotal>(), days30: new Map<string, UsageTotal>(), all: new Map<string, UsageTotal>() };
  const apps = { month: new Map<string, UsageTotal>(), days30: new Map<string, UsageTotal>(), all: new Map<string, UsageTotal>() };
  const models = { month: new Map<string, UsageTotal>(), days30: new Map<string, UsageTotal>(), all: new Map<string, UsageTotal>() };
  for (const [day, byAppDay] of Object.entries(book.days)) {
    if (!v.since || day < v.since) v.since = day;
    if (day > today) continue;
    const inPeriod: Period[] = ["all", ...(day >= days.keys().next().value! ? (["days30"] as const) : []), ...(day.startsWith(monthPrefix) ? (["month"] as const) : [])];
    for (const [app, byFolder] of Object.entries(byAppDay))
      for (const [key, byModel] of Object.entries(byFolder))
        for (const [model, u] of Object.entries(byModel)) {
        if (day === today) addTo(v.today, u, model, prices);
        if (day >= weekFrom) addTo(v.week, u, model, prices);
        const inDays = days.get(day);
        if (inDays) addTo(inDays, u, model, prices);
        if (day.startsWith(monthPrefix)) addTo(v.month, u, model, prices);
          for (const p of inPeriod) {
            addTo(slot(apps[p], app), u, model, prices);
            addTo(slot(folders[p], key), u, model, prices);
            addTo(slot(models[p], model), u, model, prices);
          }
        }
  }
  const most = (a: UsageTotal, b: UsageTotal) => b.cost - a.cost || b.tokens - a.tokens;
  for (const p of PERIODS) {
    v.byApp[p] = [...apps[p]].map(([app, t]) => ({ app, name: appName(app), ...t })).sort(most);
    v.byFolder[p] = [...folders[p]].map(([key, t]) => ({ key, name: book.names?.[key] ?? projectName(key), path: book.paths?.[key] ?? key, ...t })).sort(most);
    v.byModel[p] = [...models[p]].map(([model, t]) => ({ model, ...t })).sort(most);
  }
  if (opts.monthlyLimit > 0) {
    const percent = Math.round((v.month.cost / opts.monthlyLimit) * 100);
    v.limit = { amount: opts.monthlyLimit, spent: v.month.cost, percent, state: percent >= 100 ? "over" : percent >= 80 ? "near" : "ok" };
  }
  return v;
}

// --- The kept book ------------------------------------------------------------------------------

/** usage.json beside the project list. */
export const usageFileFor = (registryFile: string): string => join(dirname(registryFile), "usage.json");

/** The replies already counted, beside usage.json. */
const idsFileFor = (file: string): string => file.replace(/\.json$/, "") + ".ids";

export function readUsageBook(file: string): UsageBook {
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as Partial<Omit<UsageBook, "version">> & { version?: number };
    if (data && data.version === 3 && data.files && data.days) return { version: 3, files: data.files, days: data.days, names: data.names ?? {}, paths: data.paths ?? {}, ids: new IdSet(idsFileFor(file)) };
    if (data && data.version === 2 && data.files && data.days) {
      // an older book held Claude Code only, with no app level: its days move under "claude", and the other apps are read from their logs
      const days: UsageDays = {};
      for (const [day, byFolder] of Object.entries(data.days)) days[day] = { claude: byFolder as unknown as UsageDays[string][string] };
      return { version: 3, files: data.files, days, names: data.names ?? {}, paths: data.paths ?? {}, ids: new IdSet(idsFileFor(file)) };
    }
  } catch {
    // none, or unreadable: start again from the logs
  }
  return emptyUsageBook();
}

function writeUsageBook(file: string, book: UsageBook): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ ...book, ids: undefined }));
  renameSync(tmp, file);
  // after the totals: a crash between the two can only let a copy be counted again later, never lose a reply
  book.ids.save(idsFileFor(file));
  book.ids.release();
}

let running: Promise<UsageBook> | undefined;
/** The book the scan under way is filling: the kept totals and what was counted since. */
let filling: UsageBook | undefined;
let lastRun = 0;
let lastFile = "";
/** A scan this recent is not repeated. */
const FRESH_MS = 15_000;

/** The book, brought up to date from the logs. One scan at a time; a fresh one is reused. `root` and `force` are for tests. */
export async function refreshUsage(file: string, root?: string, force = false, home?: string | null): Promise<UsageBook> {
  if (running) return running;
  if (!force && lastFile === file && Date.now() - lastRun < FRESH_MS) return readUsageBook(file);
  running = (async () => {
    try {
      const book = (filling = readUsageBook(file));
      // the other apps are read when the real logs are (or a home is given); a test that gives its own Claude Code logs reads those alone
      const apps = home !== undefined ? home : root === undefined && !process.env.PROGRESSOR_USAGE_LOGS ? (process.env.PROGRESSOR_USAGE_HOME ?? homedir()) : (process.env.PROGRESSOR_USAGE_HOME ?? null);
      await scanUsage(book, root ?? claudeLogsRoot(), apps);
      writeUsageBook(file, book);
      return book;
    } finally {
      lastRun = Date.now();
      lastFile = file;
      running = undefined;
      filling = undefined;
    }
  })();
  return running;
}

/**
 * The book for the page: brought up to date when that takes at most `waitMs`, else as far as it is
 * counted now, with `updating`, while the scan goes on (days of logs can take a minute).
 */
export async function usageSoon(file: string, waitMs: number, root?: string, home?: string | null): Promise<{ book: UsageBook; updating: boolean }> {
  const scan = refreshUsage(file, root, false, home);
  scan.catch(() => undefined); // after the wait nobody else hears of a failure; the next look starts again
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<undefined>((r) => (timer = setTimeout(() => r(undefined), waitMs)));
  try {
    const book = await Promise.race([scan, late]);
    return book ? { book, updating: false } : { book: filling ?? readUsageBook(file), updating: !!filling };
  } finally {
    clearTimeout(timer);
  }
}
