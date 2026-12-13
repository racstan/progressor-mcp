// Cost per goal: how many tokens each goal and task used. Claude Code gives its hooks the chat's
// transcript (a JSONL file): every AI reply there carries its token use, and the chat's own Progressor
// tool calls (claim_goal, update_tasks...; older chats used start_task and complete_task) say which goal and task it was on. The hooks
// read what is new in the transcript on each message (collectTranscript) and add it up in
// .progressor/cost/tokens.json. Nothing needs setting up; a price in Settings turns tokens into money.
import { closeSync, copyFileSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { keepBrokenCopy } from "./brokenCopy.js";

/** The book is .progressor/cost/tokens.json: a folder, so .progressor/.gitignore can keep it on this computer. */
export const COST_DIR = "cost";
export const COST_FILE = "tokens.json";

export interface Usage {
  input: number;
  output: number;
  /** Tokens written to the prompt cache. */
  cacheWrite: number;
  /** Tokens read from the prompt cache: many, but cheap. */
  cacheRead: number;
  /** Of cacheWrite, the ones written for an hour (priced higher than the 5-minute ones); the usage page keeps it, the cost book does not. */
  cacheWrite1h?: number;
  /** Tokens an app counted in its total that are none of the four kinds above (not priced); the usage page keeps it. */
  extra?: number;
  /** Replies whose cost the app recorded itself (dollars) and the tokens those replies used, which are not priced again; the usage page keeps it. */
  paid?: { cost: number; input: number; output: number; cacheWrite: number; cacheRead: number };
}

/** Where one chat's transcript was read up to, and the goal and task it was on there. */
interface ChatPlace {
  offset: number;
  goal?: string;
  task?: string;
  /** The last reply counted: a reply can be split over several lines. */
  lastId?: string;
  /** Progressor calls whose reply has not been read yet, by the call's id: the reply names the Goal (see followResult). */
  pending?: Record<string, { tool: string; claim?: boolean }>;
}

/** The cost file's format. Raise it with a new task in COST_UPGRADES, never by starting the book again. */
export const COST_VERSION = 1;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** One upgrade task for the cost file: the version it brings the book to, and the change, which keeps every count. */
export interface CostUpgrade {
  to: number;
  run: (data: Json) => Json;
}

/** Every upgrade task, oldest first. A book from before versions (no version) is version 0. */
export const COST_UPGRADES: CostUpgrade[] = [{ to: 1, run: (data) => data }];

export interface CostBook {
  /** The format it is in: COST_VERSION, or higher for a newer Progressor's book (read, never written). */
  version: number;
  chats: Record<string, ChatPlace>;
  goals: Record<string, { usage: Usage; steps: Record<string, Usage> }>;
  /** Tokens used while no goal was claimed. */
  other: Usage;
  /** When the AI was replying in this project: 5-minute marks (ms since 1970, each the start of its 5 minutes), sorted, each once. */
  active?: number[];
  /** Tokens used each day (all kinds, as totalTokens counts them), by local day "2026-11-30". Kept from the version that added it; older days are read back from the chats once (pastDaily). */
  daily?: Record<string, number>;
}

/** How long one activity mark covers. */
export const ACTIVITY_MARK_MS = 5 * 60_000;
/** The most marks kept (about 350 days of steady work); the oldest go first. */
const MAX_MARKS = 100_000;

/** How much of a transcript is read at a time: Claude Code's grow past 100 MB, which must never sit in memory whole (rule s11). */
const PIECE = 256 * 1024;

/**
 * Calls `onLine` with each whole line of `file` from byte `from` up to `to` (the file's end by
 * default), with the byte just after it, reading the file a piece at a time; returns the byte just
 * after the last whole line. A line still being written is left for next time. Only one line is held whole.
 */
export function eachLine(file: string, from: number, onLine: (line: string, next: number) => void, piece = PIECE, to?: number): number {
  const fd = openSync(file, "r");
  try {
    const end = Math.min(to ?? Infinity, fstatSync(fd).size);
    const buf = Buffer.allocUnsafe(piece);
    let carry: Buffer[] = [];
    let pos = from;
    let done = from;
    while (pos < end) {
      const got = readSync(fd, buf, 0, Math.min(piece, end - pos), pos);
      if (got <= 0) break;
      let start = 0;
      for (let nl = buf.indexOf(0x0a, 0); nl >= 0 && nl < got; nl = buf.indexOf(0x0a, start)) {
        const part = buf.subarray(start, nl);
        start = nl + 1;
        done = pos + start;
        onLine((carry.length ? Buffer.concat([...carry, part]) : part).toString("utf8"), done);
        carry = [];
      }
      if (start < got) carry.push(Buffer.from(buf.subarray(start, got)));
      pos += got;
    }
    return done;
  } finally {
    closeSync(fd);
  }
}

const ASSISTANT = /"type"\s*:\s*"assistant"/;
const TIMESTAMP = /"timestamp"\s*:\s*"([^"]+)"/;

/**
 * For a book from before reply times were kept: the times of the replies already counted, read back
 * once from the chats it lists (up to where each was read). Undefined when the book has them already.
 * Done outside the plan's lock: it reads whole transcripts, which takes a few seconds on big ones.
 */
export function pastActivity(book: CostBook): number[] | undefined {
  if (book.active !== undefined) return undefined;
  const found: CostBook = { ...emptyBook(), active: [] };
  for (const [file, place] of Object.entries(book.chats)) {
    try {
      eachLine(file, 0, (line) => ASSISTANT.test(line) && addActivity(found, TIMESTAMP.exec(line)?.[1]), PIECE, place.offset);
    } catch {
      continue; // a chat that is gone or cannot be read adds nothing
    }
  }
  return found.active!;
}

/** A time's local day as "2026-11-30". */
export function localDay(ms: number): string {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** Adds a reply's tokens to its day; a time that cannot be read adds nothing. */
export function addDaily(book: CostBook, at: unknown, tokens: number): void {
  const ms = typeof at === "string" ? Date.parse(at) : NaN;
  if (Number.isNaN(ms) || tokens <= 0) return;
  const daily = (book.daily ??= {});
  const day = localDay(ms);
  daily[day] = (daily[day] ?? 0) + tokens;
}

/**
 * For a book from before tokens per day were kept: each day's tokens, read back once from the chats it
 * lists (up to where each was read), a reply counted once. Undefined when the book has them already.
 * Done outside the plan's lock, like pastActivity.
 */
export function pastDaily(book: CostBook): Record<string, number> | undefined {
  if (book.daily !== undefined) return undefined;
  const found: CostBook = emptyBook();
  for (const [file, place] of Object.entries(book.chats)) {
    let lastId: string | undefined;
    const onLine = (line: string) => {
      if (!ASSISTANT.test(line)) return;
      try {
        const entry = JSON.parse(line) as { timestamp?: unknown; message?: { id?: unknown; usage?: Record<string, unknown> } };
        const id = typeof entry.message?.id === "string" ? entry.message.id : undefined;
        if (entry.message?.usage && (!id || id !== lastId)) addDaily(found, entry.timestamp, totalTokens(usageOf(entry.message.usage)));
        if (id) lastId = id;
      } catch {
        // a line that cannot be read adds nothing
      }
    };
    try {
      eachLine(file, 0, onLine, PIECE, place.offset);
    } catch {
      continue; // a chat that is gone or cannot be read adds nothing
    }
  }
  return found.daily ?? {};
}

/** Records that the AI replied at `at` (an ISO time); a time that cannot be read records nothing. */
export function addActivity(book: CostBook, at: unknown): void {
  const ms = typeof at === "string" ? Date.parse(at) : NaN;
  if (Number.isNaN(ms)) return;
  const mark = Math.floor(ms / ACTIVITY_MARK_MS) * ACTIVITY_MARK_MS;
  const marks = (book.active ??= []);
  if (marks.length === 0 || mark > marks.at(-1)!) marks.push(mark);
  else {
    let lo = 0;
    let hi = marks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (marks[mid]! < mark) lo = mid + 1;
      else hi = mid;
    }
    if (marks[lo] !== mark) marks.splice(lo, 0, mark);
  }
  if (marks.length > MAX_MARKS) marks.splice(0, marks.length - MAX_MARKS);
}

export const noUsage = (): Usage => ({ input: 0, output: 0, cacheWrite: 0, cacheRead: 0 });
export const emptyBook = (): CostBook => ({ version: COST_VERSION, chats: {}, goals: {}, other: noUsage() });

const add = (to: Usage, u: Usage) => {
  to.input += u.input;
  to.output += u.output;
  to.cacheWrite += u.cacheWrite;
  to.cacheRead += u.cacheRead;
};
export const sumUsage = (list: Usage[]): Usage => {
  const total = noUsage();
  for (const u of list) add(total, u);
  return total;
};
export const totalTokens = (u: Usage): number => u.input + u.output + u.cacheWrite + u.cacheRead + (u.extra ?? 0);

/** A goal's whole use: its own and its tasks'. */
export function goalCost(book: CostBook, goalId: string): Usage {
  const g = book.goals[goalId];
  return g ? sumUsage([g.usage, ...Object.values(g.steps)]) : noUsage();
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

const usageOf = (u: Record<string, unknown>): Usage => ({
  input: num(u.input_tokens),
  output: num(u.output_tokens),
  cacheWrite: num(u.cache_creation_input_tokens),
  cacheRead: num(u.cache_read_input_tokens),
});

/** The Progressor tool a tool call is, such as "start_task" from "mcp__progressor__start_task". */
function progressorTool(name: unknown): string | undefined {
  if (typeof name !== "string" || !name.includes("progressor")) return undefined;
  const at = name.lastIndexOf("__");
  return at >= 0 ? name.slice(at + 2) : undefined;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** Moves the chat's place on by one Progressor tool call. */
function follow(place: ChatPlace, tool: string, input: Record<string, unknown>): void {
  const goal = str(input.goal);
  const task = str(input.task);
  const sameGoal = !goal || goal === place.goal;
  switch (tool) {
    case "claim_goal":
    case "add_goal":
      if (goal) {
        place.goal = goal;
        delete place.task;
      }
      return;
    case "start_task":
      if (goal) place.goal = goal;
      if (task) place.task = task;
      return;
    case "complete_task":
    case "drop_task":
      if (sameGoal && task === place.task) delete place.task;
      return;
    case "update_tasks": {
      const ops = Array.isArray(input.operations) ? (input.operations as Record<string, unknown>[]) : [];
      for (const op of ops) {
        const action = str(op.action);
        const opGoal = str(op.goal) ?? goal;
        if (action === "start") follow(place, "start_task", { task: op.task, goal: opGoal });
        else if (action === "complete" || action === "drop") follow(place, "complete_task", { task: op.task, goal: opGoal });
      }
      return;
    }
    case "complete_goal":
    case "release_goal":
      if (sameGoal) {
        delete place.goal;
        delete place.task;
      }
      return;
  }
}

/** Adds one transcript line to the book; lines that are not AI replies, or cannot be read, add nothing. */
/** Where a chat's tokens go while its own tool calls name no goal: a subagent's task, or the task its parent chat is on. */
export interface CostFallback {
  goal?: string | undefined;
  task?: string | undefined;
}

/** The Progressor calls whose reply says where the chat is now (the call's own input may not name the Goal). */
const FOLLOWED_BY_REPLY = new Set(["add_goal", "claim_goal", "update_tasks", "set_task_state"]);
const MAX_PENDING = 20;
const GOAL_REF = /progressor:\/\/([A-Za-z0-9._-]+)/;
const TASK_REF = /^progressor:\/\/([^/]+)\/(.+)$/;
const LEFT_OPEN = new Set(["done", "released", "dropped", "checked"]);

const textOf = (content: unknown): string =>
  typeof content === "string" ? content : Array.isArray(content) ? content.map((c) => (typeof (c as { text?: unknown })?.text === "string" ? (c as { text: string }).text : "")).join("\n") : "";

/**
 * Moves the chat's place on by a Progressor call's reply: a Goal claimed (claim_goal, or add_goal with
 * claim) is the one named in the reply, and a Task started or finished (update_tasks, set_task_state)
 * comes with its Goal in the reply's refs, so no guess is made from the call's input.
 */
function followResult(place: ChatPlace, call: { tool: string; claim?: boolean }, text: string): void {
  switch (call.tool) {
    case "add_goal":
    case "claim_goal": {
      if (call.tool === "add_goal" && !call.claim) return;
      const goal = GOAL_REF.exec(text)?.[1];
      if (goal && goal !== place.goal) {
        place.goal = goal;
        delete place.task;
      } else if (goal) delete place.task;
      return;
    }
    case "update_tasks":
    case "set_task_state": {
      let tasks: unknown;
      try {
        tasks = (JSON.parse(text) as { tasks?: unknown }).tasks;
      } catch {
        return; // an error or older wording: what the call's input said stays
      }
      for (const t of Array.isArray(tasks) ? (tasks as Record<string, unknown>[]) : []) {
        const ref = typeof t.ref === "string" ? TASK_REF.exec(t.ref) : null;
        const status = str(t.status);
        if (!ref || !status) continue;
        const [, goal, task] = ref;
        if (status === "in progress" || status === "with a helper") {
          place.goal = goal!;
          place.task = task!;
        } else if (LEFT_OPEN.has(status) && place.goal === goal && place.task === task) delete place.task;
      }
      return;
    }
  }
}

function addLine(book: CostBook, place: ChatPlace, line: string, fallback?: CostFallback): void {
  let entry: { type?: unknown; timestamp?: unknown; message?: { id?: unknown; usage?: Record<string, unknown>; content?: unknown } };
  try {
    entry = JSON.parse(line);
  } catch {
    return;
  }
  if (entry?.type === "user" && place.pending && Array.isArray(entry.message?.content)) {
    // the replies to Progressor calls
    for (const block of entry.message.content as { type?: unknown; tool_use_id?: unknown; content?: unknown; is_error?: unknown }[]) {
      const id = block?.type === "tool_result" && typeof block.tool_use_id === "string" ? block.tool_use_id : undefined;
      const call = id ? place.pending[id] : undefined;
      if (!id || !call) continue;
      delete place.pending[id];
      if (block.is_error !== true) followResult(place, call, textOf(block.content));
    }
    if (Object.keys(place.pending).length === 0) delete place.pending;
    return;
  }
  if (entry?.type !== "assistant" || !entry.message) return;
  addActivity(book, entry.timestamp);
  const m = entry.message;
  const id = typeof m.id === "string" ? m.id : undefined;
  if (m.usage && (!id || id !== place.lastId)) {
    const u = usageOf(m.usage);
    addDaily(book, entry.timestamp, totalTokens(u));
    const at = place.goal ? place : fallback?.goal ? fallback : undefined;
    if (at?.goal) {
      const g = (book.goals[at.goal] ??= { usage: noUsage(), steps: {} });
      add(at.task ? (g.steps[at.task] ??= noUsage()) : g.usage, u);
    } else add(book.other, u);
  }
  if (id) place.lastId = id;
  // The reply's own tool calls change where the chat is from the next reply on.
  for (const block of Array.isArray(m.content) ? m.content : []) {
    const b = block as { type?: unknown; id?: unknown; name?: unknown; input?: unknown };
    const tool = b?.type === "tool_use" ? progressorTool(b.name) : undefined;
    if (!tool) continue;
    const input = (b.input && typeof b.input === "object" ? b.input : {}) as Record<string, unknown>;
    // a call for another project's plan says nothing about where this chat is working here
    if (str(input.project)) continue;
    if (FOLLOWED_BY_REPLY.has(tool) && typeof b.id === "string") {
      const pending = (place.pending ??= {});
      pending[b.id] = { tool, ...(input.claim === true ? { claim: true } : {}) };
      const ids = Object.keys(pending);
      if (ids.length > MAX_PENDING) for (const old of ids.slice(0, ids.length - MAX_PENDING)) delete pending[old];
    }
    follow(place, tool, input);
  }
}

/** Reads what is new in one chat's transcript since the last time, up to its last whole line. */
export function collectTranscript(book: CostBook, file: string, fallback?: CostFallback): void {
  if (!existsSync(file)) return;
  const place = (book.chats[file] ??= { offset: 0 });
  try {
    const size = statSync(file).size;
    if (size < place.offset) place.offset = 0; // a transcript started over
    if (size === place.offset) return;
    // the place moves on with each line counted, so a read that fails halfway counts nothing twice
    eachLine(file, place.offset, (line, next) => {
      if (line.trim()) addLine(book, place, line, fallback);
      place.offset = next;
    });
  } catch {
    // a transcript that cannot be read adds nothing
  }
}

/**
 * Reads what is new in a chat's transcript and in its sub-agents' (Claude Code keeps those in
 * `<transcript>/subagents/*.jsonl`): a sub-agent's tokens go to the task the chat is on, unless its
 * own Progressor calls say otherwise. `fallback` is where the chat's go while it names no goal itself.
 */
export function collectChat(book: CostBook, file: string, fallback?: CostFallback): void {
  collectTranscript(book, file, fallback);
  const place = book.chats[file];
  const parent: CostFallback = place?.goal ? { goal: place.goal, task: place.task } : (fallback ?? {});
  for (const sub of subagentFiles(file)) collectTranscript(book, sub, parent);
}

/** The sub-agent transcripts Claude Code keeps beside a chat's (`<transcript>/subagents/*.jsonl`). */
function subagentFiles(file: string): string[] {
  const dir = join(file.replace(/\.jsonl$/i, ""), "subagents");
  try {
    return readdirSync(dir)
      .filter((n) => n.endsWith(".jsonl"))
      .map((n) => join(dir, n));
  } catch {
    return []; // no sub-agents
  }
}

const sizeOf = (file: string): number | undefined => {
  try {
    return statSync(file).size;
  } catch {
    return undefined;
  }
};

/**
 * Whether collectChat would read anything: the chat or one of its sub-agents has grown (or shrunk,
 * when it started over) since the book's place. Only sizes are looked at, so a hook can skip the
 * lock and the write when a message adds nothing.
 */
export function chatHasNews(book: CostBook, file: string): boolean {
  for (const f of [file, ...subagentFiles(file)]) {
    const size = sizeOf(f);
    if (size !== undefined && size !== (book.chats[f]?.offset ?? 0)) return true;
  }
  return false;
}

/** Chats read to the end whose transcript has not changed for this many days are forgotten. */
export const OLD_CHAT_DAYS = 90;
/** Activity marks are kept this many days: the dashboard's longest view is a year. */
export const KEEP_MARKS_DAYS = 366;
const DAY_MS = 86_400_000;

/**
 * Drops what the book no longer needs: chats whose transcript is gone (Claude Code deletes old ones),
 * chats read to the end that have not changed for OLD_CHAT_DAYS, and activity marks older than
 * KEEP_MARKS_DAYS. A chat not read to the end is kept, so its lines are still counted once.
 */
export function pruneBook(book: CostBook, now = Date.now()): void {
  for (const [file, place] of Object.entries(book.chats)) {
    let stat: { size: number; mtimeMs: number } | undefined;
    try {
      stat = statSync(file);
    } catch {
      stat = undefined;
    }
    if (!stat || (place.offset >= stat.size && stat.mtimeMs < now - OLD_CHAT_DAYS * DAY_MS)) delete book.chats[file];
  }
  if (book.active?.length) {
    const from = now - KEEP_MARKS_DAYS * DAY_MS;
    const first = book.active.findIndex((m) => m >= from);
    if (first !== 0) book.active.splice(0, first < 0 ? book.active.length : first);
  }
}

/** The version a book on disk says it is: 0 before versions; undefined when there is none or it can't be read. */
function versionOnDisk(file: string): number | undefined {
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (!isObject(data)) return undefined;
    return typeof data.version === "number" ? data.version : 0;
  } catch {
    return undefined;
  }
}

/**
 * The book in .progressor/cost/tokens.json. An older one is brought up to date by the upgrade tasks,
 * keeping every count; a newer Progressor's is read as it is. An empty book when there is none, or
 * when it can't be read: a damaged file is first copied to tokens.json.broken, so its counts are kept.
 */
export function readBook(file: string, options: { steps?: CostUpgrade[]; current?: number } = {}): CostBook {
  const current = options.current ?? COST_VERSION;
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return emptyBook();
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = undefined;
  }
  if (!isObject(data) || !isObject(data.goals) || !isObject(data.chats)) {
    if (text.trim()) keepBrokenCopy(file, text);
    return emptyBook();
  }
  let book: Json = data;
  const from = typeof book.version === "number" ? book.version : 0;
  if (from < current)
    for (const step of [...(options.steps ?? COST_UPGRADES)].filter((s) => s.to > from && s.to <= current).sort((a, b) => a.to - b.to))
      book = { ...step.run(book), version: step.to };
  const active = Array.isArray(book.active) ? book.active.filter((n): n is number => typeof n === "number" && Number.isFinite(n)) : undefined;
  const daily = isObject(book.daily)
    ? Object.fromEntries(Object.entries(book.daily).filter(([k, v]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === "number" && Number.isFinite(v) && v >= 0))
    : undefined;
  const { active: _a, daily: _d, ...rest } = book;
  return {
    ...rest,
    version: book.version as number,
    chats: book.chats as CostBook["chats"],
    goals: book.goals as CostBook["goals"],
    other: { ...noUsage(), ...(isObject(book.other) ? book.other : {}) },
    ...(active ? { active } : {}),
    ...(daily ? { daily } : {}),
  } as CostBook;
}

/**
 * Saves the book. A newer Progressor's book on disk is never written over (false). An older one is
 * copied to tokens.json.v<its version> first, once, so the upgrade can always be undone.
 */
export function writeBook(file: string, book: CostBook): boolean {
  const onDisk = versionOnDisk(file);
  if (onDisk !== undefined && onDisk > COST_VERSION) return false;
  if (book.version > COST_VERSION) return false;
  if (onDisk !== undefined && onDisk < COST_VERSION && !existsSync(`${file}.v${onDisk}`)) copyFileSync(file, `${file}.v${onDisk}`);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(book)}
`);
  renameSync(tmp, file);
  return true;
}

export { type Prices, money, moneyWords, tokenWords, costWords } from "./costWords.js";
