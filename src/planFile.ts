import {
  type HeadingBlock,
  type ItemBlock,
  type TextBlock,
  type Marker,
  type MarkdownDoc,
  addDetail,
  appendSection,
  appendToSection,
  appendUnder,
  findSection,
  getDetail,
  insertSectionBefore,
  getDetails,
  itemsIn,
  itemsUnder,
  newHeading,
  newItem,
  nextId,
  parseMarkdown,
  serialiseMarkdown,
  setDetail,
} from "./markdown.js";
import { formatDuration, minutesSince, parseDuration } from "./estimate.js";
import { DEVELOPER, MAX_WAITS, MIN_WAIT, type Wait, formatWaited, parseWaited } from "./waits.js";
import { ADDED, type Stamp, UPDATED, withDates } from "./dates.js";
import { normaliseTags } from "./notes.js";
import { ORIGIN_KEY, type Origin, formatOrigin, parseOrigin } from "./origin.js";

export type TaskStatus =
  | "pending"
  | "in progress"
  | "with a helper"
  | "waiting on you"
  | "waiting on someone"
  | "checked"
  | "done"
  | "released"
  | "dropped";
export type DetourStatus = "open" | "merged back" | "returned" | "recalibrated";

export interface Task {
  /** Topics it is filed under (a `tags:` line), found with find_notes. */
  tags?: string[];
  id: string | undefined;
  ref: string | undefined;
  title: string;
  status: TaskStatus;
  line: number;
  /** One or two sentences on the fix or change the Task makes. */
  summary: string | undefined;
  /** The files the Task touches, each optionally with `:line`. */
  code: string[];
  /** The ref of the Task this one was moved from, when it came from another Goal. */
  movedFrom: string | undefined;
  addedBy: string | undefined;
  droppedBy: string | undefined;
  reason: string | undefined;
  /** How long the Task is expected to take, in minutes. */
  estimate?: number;
  /** The time worked on it in earlier stretches, in minutes, not counting a stretch still running. */
  spent: number;
  /** When the stretch still running started (an ISO time), while the Task is started and not finished. */
  timingSince?: string;
  /** The ID of the hand test whose failure added this Task. */
  fromHandTest: string | undefined;
  /** Set when the Task was last added or changed from another project. */
  updatedFrom?: Origin;
  /** When it was added and last changed, and by whom; unknown in plans from before dates. */
  added?: Stamp;
  updated?: Stamp;
  /** Where the helper's work is: its branch, its worktree folder and a label (such as the model). Kept after the Task is done. */
  helper?: HelperInfo;
  /** A short note on what was checked ("715 passed, live send OK"), written when the Task is checked. */
  evidence?: string;
  /** When the Task became checked (an ISO time), while it still is. */
  checkedSince?: string;
  /** Who it waits on, while it is waiting on someone other than the Developer (people.ts). */
  waitingFor?: string;
  /** What that person needs to do, while it waits on them. */
  need?: string;
  /** The stretches it waited on someone, ended and newest first (waits.ts). */
  waits?: Wait[];
  /** The stretch it is waiting now: on whom and since when. */
  waitingSince?: { who: string; at: string };
  /** When work on it first began (an ISO time); unknown in older plans. */
  startedAt?: string;
  /** When it was done, released or cancelled (an ISO time), while it still is; unknown in older plans. */
  finishedAt?: string;
  /** What git said when it was finished (see gitFacts.ts): its commits (short hashes, newest first) and branch. */
  commits?: string[];
  branch?: string;
  /** The test run behind it, in a few words ("715 passed"). */
  tests?: string;
  /** Whether its files still had changes not saved in git when it was finished; unknown when not checked. */
  uncommitted?: boolean;
}

/** Where a helper agent's work on a Task is; every part is optional. */
export interface HelperInfo {
  branch?: string;
  folder?: string;
  label?: string;
}

/** What can go with a state change: helper info with "with a helper", evidence with "checked", who and what with "waiting on someone". */
export interface StateExtras {
  helper?: HelperInfo;
  evidence?: string;
  person?: string;
  need?: string;
}

export interface Detour {
  id: string | undefined;
  ref: string | undefined;
  title: string;
  line: number;
  branchedFrom: string | undefined;
  reason: string | undefined;
  status: DetourStatus;
}

/** A choice made along the way for one Goal that is not a lasting project rule. */
export interface Decision {
  /** Topics it is filed under (a `tags:` line), found with find_notes. */
  tags?: string[];
  id: string | undefined;
  ref: string | undefined;
  text: string;
  line: number;
  /** The Task it shaped, when it was made during one (a `task: t2` line, which older versions keep as it is). */
  task?: string;
  /** Set when the decision was last added or changed from another project. */
  updatedFrom?: Origin;
  /** When it was added and last changed, and by whom; unknown in plans from before dates. */
  added?: Stamp;
  updated?: Stamp;
}

/** Something spotted that belongs to a Goal, possibly while working on another one. */
export interface Note {
  id: string | undefined;
  ref: string | undefined;
  text: string;
  line: number;
  resolved: boolean;
  /** The Goal that was being worked on when the note was made, if another one. */
  from: string | undefined;
  /** Set when the note was last added or changed from another project. */
  updatedFrom?: Origin;
  /** When it was added and last changed, and by whom; unknown in plans from before dates. */
  added?: Stamp;
  updated?: Stamp;
}

/** What the Developer found when they tried something by hand. */
export type HandResult = "pending" | "works" | "doesn't work" | "won't test";

/** A manual test's rank as given: either part may be left out. */
export interface HandRank {
  priority?: HandPriority | undefined;
  tryNow?: boolean | undefined;
}

/** Reads a plan's priority line; anything but high or low is normal. */
export function readPriority(text: string | undefined): HandPriority {
  const v = text?.trim().toLowerCase();
  return v === "high" || v === "low" ? v : "normal";
}

/** How soon a manual test should be tried: high first, low last. A test with none is normal. */
export type HandPriority = "high" | "normal" | "low";
export const HAND_PRIORITIES: readonly HandPriority[] = ["high", "normal", "low"];

/** Something only the Developer can try by hand, such as allowing a permission prompt and checking the reply. */
export interface HandTest {
  id: string | undefined;
  ref: string | undefined;
  text: string;
  line: number;
  result: HandResult;
  /** What the Developer typed when it did not work, or what the AI did and saw when it marked the test. */
  note: string | undefined;
  /** "AI" when the AI tried it and marked it; undefined for the Developer's mark. */
  by?: "AI" | undefined;
  /** It truly needs the Developer (their real accounts, another computer, a phone): never handed to the AI to try. */
  needsDeveloper?: boolean | undefined;
  /** How soon it should be tried; normal when the plan says nothing (plans from before priorities). */
  priority?: HandPriority;
  /** Highlighted as one to try now, ahead of the rest. */
  tryNow?: boolean;
  /** The ID of the Task this test is about, if the Agent said. */
  task: string | undefined;
  /** The ID of the Task a failed result added to the Goal. */
  taskAdded: string | undefined;
  /** When the Developer marked it (an ISO time). */
  markedAt: string | undefined;
  /** Whether the Agent has been shown the Developer's mark yet (false for a mark it has not seen). */
  seen: boolean;
  /** Set when the test was last added or changed from another project. */
  updatedFrom?: Origin;
  /** When it was added and last changed, and by whom; unknown in plans from before dates. */
  added?: Stamp;
  updated?: Stamp;
}

/** Where a message from the Developer stands: not yet shown to the Agent, shown, or replied to. */
export type MessageState = "new" | "seen" | "replied";

/** Something the Developer wrote to the Agent on the dashboard. */
export interface Message {
  id: string | undefined;
  ref: string | undefined;
  text: string;
  line: number;
  state: MessageState;
  /** When the Developer sent it, when the Agent was shown it and when it replied (ISO times). */
  sentAt: string | undefined;
  seenAt: string | undefined;
  reply: string | undefined;
  repliedAt: string | undefined;
}

/** Where a question to the Developer stands. */
export type QuestionState = "open" | "answered" | "withdrawn";

/** Something the Agent asked the Developer, with choices they can click. */
export interface Question {
  id: string | undefined;
  ref: string | undefined;
  text: string;
  line: number;
  state: QuestionState;
  choices: string[];
  /** The ID of the Task it is about, if the Agent said. */
  task: string | undefined;
  askedAt: string | undefined;
  /** The Developer's answer: one of the choices, or their own words. */
  answer: string | undefined;
  answeredAt: string | undefined;
  /** The ID of the decision the answer was recorded as. */
  decision: string | undefined;
  /** Whether the Agent has been shown the answer. */
  seen: boolean;
  /** For alternatives: one per choice, with its line of explanation and picture; empty for a plain question. */
  alternatives: Alternative[];
  /** For alternatives: the AI's own pick (1-based), which it goes ahead with if nobody picks. */
  recommended: number | undefined;
  /** For alternatives: when the AI goes ahead with its pick if nobody has picked (ISO). */
  proceeds: string | undefined;
  /** The Developer asked for other options. */
  moreRequested: boolean;
  /** Who chose the answer: the AI going ahead with its pick, or the Developer. */
  chosenBy: "AI" | "Developer" | undefined;
  /** The option the AI went ahead with, kept when the Developer later picks. */
  wentAhead: string | undefined;
}

/** One of the ways to go the AI offers the Developer: a few words, a line about it and a picture ID (pictures/<goal>/index.json). */
export interface Alternative {
  title: string;
  about?: string | undefined;
  picture?: string | undefined;
}

/** The end of an answer the AI gave itself by going ahead with its recommended option. */
export const CHOSEN_BY_AI = " (chosen by AI)";

export const TASKS = "Tasks";
export const HAND_TESTS = "Hand tests";
export const MESSAGES = "Messages";
export const QUESTIONS = "Questions";
export const DECISIONS = "Decisions";
export const NOTES = "Notes";
/** A hotfix's bug report, as the Developer or a customer wrote it, quoted so no line of it is read as plan. */
export const REPORT = "Report";
/** The longest bug report a hotfix keeps. */
export const MAX_REPORT = 8000;
const DETOUR_PREFIX = "Detour: ";

const TASK_STATUS: Record<Marker, TaskStatus> = {
  " ": "pending",
  "/": "in progress",
  x: "done",
  "-": "dropped",
};
/**
 * The checkbox of every state. The states beyond the four checkboxes are a `state` line under a
 * `[/]` or `[x]` Task, so older readers still see them as started or done.
 */
export const TASK_MARKER: Record<TaskStatus, Marker> = {
  pending: " ",
  "in progress": "/",
  "with a helper": "/",
  "waiting on you": "/",
  "waiting on someone": "/",
  checked: "/",
  done: "x",
  released: "x",
  dropped: "-",
};
/** The checkbox of each hand-test result: older readers see a tried test as done, a failed one as started. */
const HAND_MARKER: Record<HandResult, Marker> = { pending: " ", works: "x", "doesn't work": "/", "won't test": "-" };
const HAND_RESULT: Record<Marker, HandResult> = { " ": "pending", x: "works", "/": "doesn't work", "-": "won't test" };
const HAND_ORDER = ["task", "priority", "try now", "needs", "note", "by", "marked", "task added", "seen", ORIGIN_KEY, ADDED, UPDATED];
const MESSAGE_MARKER: Record<MessageState, Marker> = { new: " ", seen: "/", replied: "x" };
const MESSAGE_STATE: Record<Marker, MessageState> = { " ": "new", "/": "seen", x: "replied", "-": "seen" };
const MESSAGE_ORDER = ["sent", "seen", "reply", "replied"];
const QUESTION_STATE: Record<Marker, QuestionState> = { " ": "open", "/": "open", x: "answered", "-": "withdrawn" };
const QUESTION_ORDER = [
  "choice", ...[1, 2, 3, 4].flatMap((n) => [`about ${n}`, `picture ${n}`]), "recommended", "proceeds", "more",
  "task", "asked", "answer", "answered", "went ahead", "decision", "seen",
];
const STATE_LINE: TaskStatus[] = ["with a helper", "waiting on you", "waiting on someone", "checked", "released"];
/** Tasks in these states are over: a Goal can be completed once all its Tasks are. */
export const FINISHED: readonly TaskStatus[] = ["done", "released", "dropped"];
/** Started, but in other hands than the Agent's: a helper's, the Developer's or someone else's. */
export const ELSEWHERE: readonly TaskStatus[] = ["with a helper", "waiting on you", "waiting on someone", "checked"];
/**
 * The states whose time counts as worked: while the AI or a helper works on a Task. Its clock stops
 * while it waits on the Developer or someone else, once it is checked and waits to be merged, and
 * when it is set back to pending, done, released or dropped.
 */
export const TIMED: readonly TaskStatus[] = ["in progress", "with a helper"];

/** The time worked on a Task so far, in minutes, counting a stretch still running up to now. */
export function timeSpent(t: Pick<Task, "spent" | "timingSince">, now: Date): number {
  return t.spent + (t.timingSince ? minutesSince(t.timingSince, now) : 0);
}

export const ESTIMATE = "estimate";
const SPENT = "time spent";
const SINCE = "timing since";
const HELPER = "helper";
const HELPER_BRANCH = "helper branch";
const HELPER_FOLDER = "helper folder";
const EVIDENCE = "evidence";
const CHECKED_SINCE = "checked since";
const WAITED = "waited";
const WAITING_SINCE = "waiting since";
const WAITING_FOR = "waiting for";
const NEED = "they need to";
const STARTED = "started";
const FINISHED_AT = "finished";
/** Task details later features write (step evidence): the commits, branch, test result, and whether its files have unsaved changes. */
export const TASK_COMMITS = "commits";
export const TASK_BRANCH = "branch";
export const TASK_TESTS = "tests";
export const TASK_UNCOMMITTED = "uncommitted";

function taskStatus(b: ItemBlock): TaskStatus {
  const marked = TASK_STATUS[b.marker!];
  const state = getDetail(b, "state") as TaskStatus | undefined;
  return state && STATE_LINE.includes(state) && TASK_MARKER[state] === b.marker ? state : marked;
}
const DETOUR_STATUSES: DetourStatus[] = ["open", "merged back", "returned", "recalibrated"];

/** The `updatedFrom` of an item, left out when the item has no `updated from` line. */
function withOrigin(b: ItemBlock): { updatedFrom?: Origin } {
  const origin = parseOrigin(getDetail(b, ORIGIN_KEY));
  return origin ? { updatedFrom: origin } : {};
}

/** A Task's estimate and time spent, from its `estimate`, `time spent` and `timing since` lines. */
function withTime(b: ItemBlock): { estimate?: number; spent: number; timingSince?: string } {
  const estimate = parseDuration(getDetail(b, ESTIMATE) ?? "");
  const since = getDetail(b, SINCE);
  return {
    ...(estimate !== undefined ? { estimate } : {}),
    spent: parseDuration(getDetail(b, SPENT) ?? "") ?? 0,
    ...(since ? { timingSince: since } : {}),
  };
}

/** A Task's helper info and evidence, from its `helper`, `helper branch`, `helper folder`, `evidence` and `checked since` lines. */
/** What a finished Task's work was, from its `commits`, `branch`, `tests` and `uncommitted` lines. */
function withEvidence(b: ItemBlock): { commits?: string[]; branch?: string; tests?: string; uncommitted?: boolean } {
  const commits = getDetail(b, TASK_COMMITS)?.split(/\s+/).filter(Boolean);
  const branch = getDetail(b, TASK_BRANCH);
  const tests = getDetail(b, TASK_TESTS);
  const uncommitted = getDetail(b, TASK_UNCOMMITTED);
  return {
    ...(commits?.length ? { commits } : {}),
    ...(branch ? { branch } : {}),
    ...(tests ? { tests } : {}),
    ...(uncommitted !== undefined ? { uncommitted: uncommitted === "yes" } : {}),
  };
}

/** When a Task was started and finished, from its `started` and `finished` lines. */
function withTimes(b: ItemBlock): { startedAt?: string; finishedAt?: string } {
  const started = getDetail(b, STARTED);
  const finished = getDetail(b, FINISHED_AT);
  return { ...(started ? { startedAt: started } : {}), ...(finished ? { finishedAt: finished } : {}) };
}

function withHelper(b: ItemBlock): { helper?: HelperInfo; evidence?: string; checkedSince?: string } {
  const label = getDetail(b, HELPER);
  const branch = getDetail(b, HELPER_BRANCH);
  const folder = getDetail(b, HELPER_FOLDER);
  const evidence = getDetail(b, EVIDENCE);
  const since = getDetail(b, CHECKED_SINCE);
  const waitingFor = getDetail(b, WAITING_FOR);
  const need = getDetail(b, NEED);
  const waited = getDetail(b, WAITED);
  const waits = waited ? parseWaited(waited) : [];
  const open = /^(\S+) (.+)$/.exec(getDetail(b, WAITING_SINCE) ?? "");
  return {
    ...(waits.length > 0 ? { waits } : {}),
    ...(open && !Number.isNaN(Date.parse(open[1]!)) ? { waitingSince: { who: open[2]!, at: open[1]! } } : {}),
    ...(waitingFor ? { waitingFor } : {}),
    ...(need ? { need } : {}),
    ...(label || branch || folder ? { helper: { ...(branch ? { branch } : {}), ...(folder ? { folder } : {}), ...(label ? { label } : {}) } } : {}),
    ...(evidence ? { evidence } : {}),
    ...(since ? { checkedSince: since } : {}),
  };
}

const stripRef = (v: string | undefined) => v?.replace(/^\^/, "").trim();
const stripTicks = (v: string) => v.replace(/^`(.*)`$/, "$1");

export interface NewTask {
  title: string;
  summary?: string;
  code?: string[];
  /** Added already done, for work that happened before it was recorded. */
  done?: boolean;
  /** How long it is expected to take, in minutes. */
  estimate?: number;
  /** The hand test whose failure this Task is for (written as `from hand test`). */
  fromHandTest?: string;
  tags?: string[];
}

export interface TaskChanges {
  title?: string;
  /** An empty summary removes it. */
  summary?: string;
  /** Replaces the Task's files. */
  code?: string[];
  /** The new estimate in minutes; null removes it. */
  estimate?: number | null;
  /** Replaces the Task's tags; an empty list removes them. */
  tags?: string[];
}

/** Known Task details come first, in this order, when a Task is rewritten; unknown ones follow as they were. */
const DETAIL_ORDER = ["state", "summary", "tags", "code", WAITING_FOR, NEED, WAITED, WAITING_SINCE, HELPER, HELPER_BRANCH, HELPER_FOLDER, EVIDENCE, CHECKED_SINCE, TASK_COMMITS, TASK_BRANCH, TASK_TESTS, TASK_UNCOMMITTED, ESTIMATE, SPENT, SINCE, "moved from", "added by", "from hand test", "dropped by", "reason", ORIGIN_KEY, STARTED, FINISHED_AT, ADDED, UPDATED];
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
/** A file a step touches, as its plan line writes it: one line, in backticks it can't close early. */
const codeEntry = (c: string) => `\`${oneLine(c.replace(/`/g, ""))}\``;

function sortDetails(b: ItemBlock, order: string[] = DETAIL_ORDER): void {
  const rank = (c: ItemBlock["children"][number]) => {
    const i = "key" in c ? order.indexOf(c.key) : -1;
    return i < 0 ? order.length : i;
  };
  b.children = b.children
    .map((c, i) => ({ c, i }))
    .sort((x, y) => rank(x.c) - rank(y.c) || x.i - y.i)
    .map((x) => x.c);
}

const withTags = (b: ItemBlock): { tags?: string[] } => {
  const tags = normaliseTags((getDetail(b, "tags") ?? "").split(","));
  return tags.length ? { tags } : {};
};
const setTags = (b: ItemBlock, tags: string[]) => setDetail(b, "tags", normaliseTags(tags).join(", ") || undefined);

/** One Goal's Plan File: its Tasks and Detours. */
export class PlanFile {
  /** The clock that times the Tasks (see TIMED). */
  now: () => Date = () => new Date();
  /**
   * How many minutes of a stretch [from, to] (ms) work was going on, when something can say (the replies
   * of the chats, the project's cost book); undefined when nothing can. A Task's clock adds only these
   * when it stops, so a night or a weekend with the Task left "in progress" does not count.
   */
  workedMinutes: ((from: number, to: number) => number | undefined) | undefined;

  constructor(
    readonly goalId: string,
    private readonly doc: MarkdownDoc,
  ) {}

  ref(id: string | undefined): string | undefined {
    return id ? `progressor://${this.goalId}/${id}` : undefined;
  }

  get title(): string {
    const h = this.doc.blocks.find((b): b is HeadingBlock => b.type === "heading" && b.level === 1);
    return h?.text ?? this.goalId;
  }

  set title(title: string) {
    const h = this.doc.blocks.find((b): b is HeadingBlock => b.type === "heading" && b.level === 1);
    if (h) h.text = oneLine(title);
    else this.doc.blocks.unshift(newHeading(1, oneLine(title)), { type: "text", text: "" });
  }

  /** A hotfix's bug report, word for word; undefined when the Goal has none. */
  get report(): string | undefined {
    const h = findSection(this.doc, REPORT);
    if (h < 0) return undefined;
    const lines: string[] = [];
    for (const b of this.doc.blocks.slice(h + 1)) {
      if (b.type === "heading") break;
      if (b.type === "text" && /^>/.test(b.text)) lines.push(b.text.replace(/^> ?/, ""));
    }
    return lines.join("\n").trim() || undefined;
  }

  /** Keeps a hotfix's bug report under ## Report, before the Tasks; a new report replaces the old one. */
  set report(text: string | undefined) {
    const h = findSection(this.doc, REPORT);
    if (h >= 0) {
      let end = h + 1;
      while (end < this.doc.blocks.length && this.doc.blocks[end]!.type !== "heading") end++;
      this.doc.blocks.splice(h, end - h);
    }
    const body = text?.replace(/\r\n?/g, "\n").trim();
    if (!body) return;
    const quoted: TextBlock[] = body.split("\n").map((line) => ({ type: "text", text: line.trim() ? `> ${line.trimEnd()}` : ">" }));
    const blocks = [newHeading(2, REPORT), { type: "text", text: "" } as TextBlock, ...quoted, { type: "text", text: "" } as TextBlock];
    const tasks = findSection(this.doc, TASKS);
    if (tasks >= 0) this.doc.blocks.splice(tasks, 0, ...blocks);
    else this.doc.blocks.push({ type: "text", text: "" }, ...blocks);
  }

  private taskBlocks(): ItemBlock[] {
    return itemsIn(this.doc, TASKS).filter((b) => b.marker !== undefined);
  }

  get tasks(): Task[] {
    return this.taskBlocks().map((b) => ({
      id: b.id,
      ref: this.ref(b.id),
      title: b.text,
      status: taskStatus(b),
      line: b.line,
      summary: getDetail(b, "summary"),
      code: getDetails(b, "code").map(stripTicks),
      movedFrom: getDetail(b, "moved from"),
      addedBy: stripRef(getDetail(b, "added by")),
      droppedBy: stripRef(getDetail(b, "dropped by")),
      fromHandTest: stripRef(getDetail(b, "from hand test")),
      reason: getDetail(b, "reason"),
      ...withTime(b),
      ...withHelper(b),
      ...withTimes(b),
      ...withEvidence(b),
      ...withTags(b),
      ...withOrigin(b),
      ...withDates(b),
    }));
  }

  private detourHeadings(): HeadingBlock[] {
    return this.doc.blocks.filter(
      (b): b is HeadingBlock => b.type === "heading" && b.level === 2 && b.text.startsWith(DETOUR_PREFIX),
    );
  }

  private detourField(h: HeadingBlock, key: string): ItemBlock | undefined {
    return itemsUnder(this.doc, h).find((b) => b.marker === undefined && b.text.startsWith(`${key}:`));
  }

  private detourValue(h: HeadingBlock, key: string): string | undefined {
    const field = this.detourField(h, key);
    if (!field) return undefined;
    // A value that ends in a reference ("branched from: ^t2") parses as an ID marker; put it back.
    const text = field.id ? `${field.text} ^${field.id}` : field.text;
    return text.slice(key.length + 1).trim();
  }

  get detours(): Detour[] {
    return this.detourHeadings().map((h) => {
      const status = this.detourValue(h, "status") as DetourStatus | undefined;
      return {
        id: h.id,
        ref: this.ref(h.id),
        title: h.text.slice(DETOUR_PREFIX.length).trim(),
        line: h.line,
        branchedFrom: stripRef(this.detourValue(h, "branched from")),
        reason: this.detourValue(h, "reason"),
        status: status && DETOUR_STATUSES.includes(status) ? status : "open",
      };
    });
  }

  task(id: string): Task | undefined {
    return this.tasks.find((t) => t.id === id);
  }

  detour(id: string): Detour | undefined {
    return this.detours.find((d) => d.id === id);
  }

  get openDetour(): Detour | undefined {
    return this.detours.find((d) => d.status === "open");
  }

  get currentTask(): Task | undefined {
    return this.tasks.find((t) => t.status === "in progress");
  }

  get nextTask(): Task | undefined {
    return this.tasks.find((t) => t.status === "pending");
  }

  private taskBlock(id: string): ItemBlock {
    const b = this.taskBlocks().find((t) => t.id === id);
    if (!b) throw new Error(`No Task ${id} in Goal ${this.goalId}.`);
    return b;
  }

  /** Every value of one detail line on a Task, such as its `commits`; for features with details of their own. */
  taskDetail(id: string, key: string): string[] {
    return getDetails(this.taskBlock(id), key);
  }

  /**
   * Replaces one detail line on a Task (none, one, or several with the same key) and puts the Task's
   * details back in their usual order (DETAIL_ORDER); unknown details keep their place after the known ones.
   */
  setTaskDetail(id: string, key: string, values: string | string[] | undefined): void {
    const b = this.taskBlock(id);
    b.children = b.children.filter((c) => !("key" in c && c.key === key));
    for (const v of typeof values === "string" ? [values] : (values ?? [])) if (v.trim()) addDetail(b, key, oneLine(v));
    sortDetails(b);
  }

  private allIds(): (string | undefined)[] {
    return [
      ...this.taskBlocks().map((b) => b.id),
      ...this.detourHeadings().map((h) => h.id),
      ...itemsIn(this.doc, DECISIONS).map((b) => b.id),
      ...itemsIn(this.doc, NOTES).map((b) => b.id),
      ...itemsIn(this.doc, HAND_TESTS).map((b) => b.id),
      ...itemsIn(this.doc, MESSAGES).map((b) => b.id),
      ...itemsIn(this.doc, QUESTIONS).map((b) => b.id),
    ];
  }

  /** Gives every Task, Detour, decision and note that has no ID (typed by hand) the next free one. */
  assignMissingIds(): void {
    for (const b of this.taskBlocks()) if (!b.id) b.id = nextId(this.allIds(), "t");
    for (const h of this.detourHeadings()) if (!h.id) h.id = nextId(this.allIds(), "d");
    for (const b of itemsIn(this.doc, DECISIONS)) if (!b.id) b.id = nextId(this.allIds(), "c");
    for (const b of itemsIn(this.doc, NOTES)) if (!b.id) b.id = nextId(this.allIds(), "n");
    for (const b of itemsIn(this.doc, HAND_TESTS)) if (!b.id) b.id = nextId(this.allIds(), "h");
    for (const b of itemsIn(this.doc, MESSAGES)) if (!b.id) b.id = nextId(this.allIds(), "m");
    for (const b of itemsIn(this.doc, QUESTIONS)) if (!b.id) b.id = nextId(this.allIds(), "q");
  }

  /** With finishedNow, steps added already done are stamped as finished now (work just done, not older work being recorded). */
  addTasks(tasks: NewTask[], addedBy?: string, options: { finishedNow?: boolean } = {}): Task[] {
    this.assignMissingIds();
    const ids: string[] = [];
    if (tasks.some((t) => !oneLine(t.title))) throw new Error("Every Task needs a title with words in it.");
    const blocks = tasks.map((t) => {
      const id = nextId([...this.allIds(), ...ids], "t");
      ids.push(id);
      const b = newItem({ marker: t.done ? "x" : " ", text: oneLine(t.title), id });
      if (t.summary?.trim()) addDetail(b, "summary", oneLine(t.summary));
      if (t.tags) setTags(b, t.tags);
      for (const c of t.code ?? []) if (c.trim()) addDetail(b, "code", codeEntry(c));
      if (t.estimate !== undefined) addDetail(b, ESTIMATE, formatDuration(t.estimate));
      if (addedBy) addDetail(b, "added by", `^${addedBy}`);
      if (t.fromHandTest) addDetail(b, "from hand test", `^${t.fromHandTest}`);
      // A step just finished and recorded done gets its time, so the feed and Finished by day show it.
      if (t.done && options.finishedNow) addDetail(b, FINISHED_AT, this.now().toISOString());
      return b;
    });
    appendToSection(this.doc, TASKS, blocks);
    return ids.map((id) => this.task(id)!);
  }

  /**
   * Adds a copy of a Task from another Goal, with its status, summary and files, and a `moved from`
   * line saying where it came from. It goes to the end of the list, or right before or after another Task.
   */
  importTask(from: Task, movedFrom: string, to: { before?: string; after?: string } = {}): Task {
    if (to.before && to.after) throw new Error("Say before or after, not both.");
    const target = to.before ?? to.after;
    const anchor = target ? this.taskBlock(target) : undefined;
    this.assignMissingIds();
    const id = nextId(this.allIds(), "t");
    const b = newItem({ marker: TASK_MARKER[from.status], text: from.title, id });
    if (STATE_LINE.includes(from.status)) addDetail(b, "state", from.status);
    if (from.summary) addDetail(b, "summary", from.summary);
    if (from.tags) setTags(b, from.tags);
    for (const c of from.code) addDetail(b, "code", codeEntry(c));
    if (from.estimate !== undefined) addDetail(b, ESTIMATE, formatDuration(from.estimate));
    if (from.spent > 0) addDetail(b, SPENT, formatDuration(from.spent));
    if (from.timingSince) addDetail(b, SINCE, from.timingSince);
    if (from.helper?.label) addDetail(b, HELPER, from.helper.label);
    if (from.helper?.branch) addDetail(b, HELPER_BRANCH, from.helper.branch);
    if (from.helper?.folder) addDetail(b, HELPER_FOLDER, from.helper.folder);
    if (from.evidence) addDetail(b, EVIDENCE, from.evidence);
    if (from.checkedSince) addDetail(b, CHECKED_SINCE, from.checkedSince);
    if (from.waits?.length) addDetail(b, WAITED, formatWaited(from.waits));
    if (from.waitingSince) addDetail(b, WAITING_SINCE, `${from.waitingSince.at} ${from.waitingSince.who}`);
    addDetail(b, "moved from", movedFrom);
    if (from.startedAt) addDetail(b, STARTED, from.startedAt);
    if (from.finishedAt) addDetail(b, FINISHED_AT, from.finishedAt);
    if (from.added) addDetail(b, ADDED, `${from.added.at} by ${from.added.by}`);
    appendToSection(this.doc, TASKS, [b]);
    if (anchor) {
      this.doc.blocks.splice(this.doc.blocks.indexOf(b), 1);
      this.doc.blocks.splice(this.doc.blocks.indexOf(anchor) + (to.after ? 1 : 0), 0, b);
    }
    return this.task(id)!;
  }

  /**
   * Sets a Task's checkbox, and its `state` line for the states that need one. Its clock starts when it
   * enters a timed state and stops, adding the stretch to its time spent, when it leaves them.
   */
  setTaskStatus(id: string, status: TaskStatus, extras: StateExtras = {}): void {
    const b = this.taskBlock(id);
    const since = getDetail(b, SINCE);
    if (TIMED.includes(status)) {
      if (!since) setDetail(b, SINCE, this.now().toISOString());
    } else if (since !== undefined) {
      const now = this.now();
      const wall = minutesSince(since, now);
      const worked = this.workedMinutes?.(Date.parse(since), now.getTime());
      const spent = (parseDuration(getDetail(b, SPENT) ?? "") ?? 0) + (worked === undefined ? wall : Math.min(wall, worked));
      setDetail(b, SPENT, spent >= 0.5 ? formatDuration(spent) : getDetail(b, SPENT));
      setDetail(b, SINCE, undefined);
    }
    this.recordWaiting(b, status, extras.person);
    b.marker = TASK_MARKER[status];
    setDetail(b, "state", STATE_LINE.includes(status) ? status : undefined);
    // Helper info stays for good: it is how a branch left behind is found. Evidence stays through done
    // and released, but a Task sent back to work no longer has a check behind it.
    const { helper } = extras;
    if (helper?.label?.trim()) setDetail(b, HELPER, oneLine(helper.label));
    if (helper?.branch?.trim()) setDetail(b, HELPER_BRANCH, oneLine(helper.branch));
    if (helper?.folder?.trim()) setDetail(b, HELPER_FOLDER, oneLine(helper.folder));
    if (extras.evidence?.trim()) setDetail(b, EVIDENCE, oneLine(extras.evidence));
    else if (!["checked", "done", "released"].includes(status)) setDetail(b, EVIDENCE, undefined);
    setDetail(b, CHECKED_SINCE, status === "checked" ? (getDetail(b, CHECKED_SINCE) ?? this.now().toISOString()) : undefined);
    // Who it waits on, and what they need to do, only while it waits on them.
    if (status === "waiting on someone") {
      if (extras.person?.trim()) setDetail(b, WAITING_FOR, oneLine(extras.person));
      if (extras.need !== undefined) setDetail(b, NEED, extras.need.trim() ? oneLine(extras.need) : undefined);
    } else {
      setDetail(b, WAITING_FOR, undefined);
      setDetail(b, NEED, undefined);
    }
    // The first start is kept for good; the finish only while the Task stays finished.
    if (status !== "pending" && !FINISHED.includes(status) && !getDetail(b, STARTED)) setDetail(b, STARTED, this.now().toISOString());
    setDetail(b, FINISHED_AT, FINISHED.includes(status) ? (getDetail(b, FINISHED_AT) ?? this.now().toISOString()) : undefined);
    // What git said at the finish belongs to that finish: a Task sent back to work loses it.
    if (!FINISHED.includes(status)) for (const key of [TASK_COMMITS, TASK_BRANCH, TASK_TESTS, TASK_UNCOMMITTED]) setDetail(b, key, undefined);
    sortDetails(b);
  }

  /**
   * Keeps the record of who a step waits on (waits.ts): while it waits on the Developer or on someone it
   * carries `waiting since`; leaving that, or changing who it waits on, writes the stretch to `waited`
   * (newest first, 20 kept). Spent time is not touched.
   */
  private recordWaiting(b: ItemBlock, status: TaskStatus, person: string | undefined): void {
    const now = this.now();
    const was = /^(\S+) (.+)$/.exec(getDetail(b, WAITING_SINCE) ?? "");
    const who = status === "waiting on you" ? DEVELOPER : status === "waiting on someone" ? oneLine(person?.trim() || getDetail(b, WAITING_FOR) || "someone") : undefined;
    if (was && was[2]!.toLowerCase() === who?.toLowerCase()) return;
    if (was) {
      const minutes = minutesSince(was[1]!, now);
      if (minutes >= MIN_WAIT) {
        const waits = [{ who: was[2]!, at: was[1]!, minutes: Math.max(1, Math.round(minutes)) }, ...parseWaited(getDetail(b, WAITED) ?? "")].slice(0, MAX_WAITS);
        setDetail(b, WAITED, formatWaited(waits));
      }
      setDetail(b, WAITING_SINCE, undefined);
    }
    if (who) setDetail(b, WAITING_SINCE, `${now.toISOString()} ${who}`);
  }

  /** Changes a Task's title, summary or files; everything else about it stays. */
  updateTask(id: string, changes: TaskChanges): void {
    const b = this.taskBlock(id);
    if (changes.title?.trim()) b.text = oneLine(changes.title);
    if (changes.tags) setTags(b, changes.tags);
    if (changes.summary !== undefined) setDetail(b, "summary", changes.summary.trim() ? oneLine(changes.summary) : undefined);
    if (changes.code) {
      b.children = b.children.filter((c) => !("key" in c && c.key === "code"));
      for (const c of changes.code) if (c.trim()) addDetail(b, "code", codeEntry(c));
    }
    if (changes.estimate !== undefined) setDetail(b, ESTIMATE, changes.estimate === null ? undefined : formatDuration(changes.estimate));
    sortDetails(b);
  }

  addCode(id: string, code: string[]): void {
    const b = this.taskBlock(id);
    const existing = getDetails(b, "code").map(stripTicks);
    for (const c of code) if (c.trim() && !existing.includes(stripTicks(codeEntry(c)))) addDetail(b, "code", codeEntry(c));
    sortDetails(b);
  }

  dropTask(id: string, why: { reason?: string; droppedBy?: string }): void {
    this.setTaskStatus(id, "dropped");
    const b = this.taskBlock(id);
    if (why.droppedBy) setDetail(b, "dropped by", `^${why.droppedBy}`);
    if (why.reason?.trim()) setDetail(b, "reason", oneLine(why.reason));
    sortDetails(b);
  }

  startDetour(title: string, reason: string, branchedFrom: string | undefined): Detour {
    this.assignMissingIds();
    const id = nextId(this.allIds(), "d");
    const heading = newHeading(2, `${DETOUR_PREFIX}${oneLine(title)}`, id);
    const fields = [
      ...(branchedFrom ? [`branched from: ^${branchedFrom}`] : []),
      `reason: ${oneLine(reason)}`,
      "status: open",
    ].map((text) => {
      const b = newItem({ marker: undefined, text, id: undefined });
      b.section = heading.text;
      return b;
    });
    appendSection(this.doc, heading, fields);
    return this.detour(id)!;
  }

  setDetourStatus(id: string, status: DetourStatus): void {
    const h = this.detourHeadings().find((d) => d.id === id);
    if (!h) throw new Error(`No Detour ${id} in Goal ${this.goalId}.`);
    const field = this.detourField(h, "status");
    if (field) {
      field.text = `status: ${status}`;
    } else {
      const b = newItem({ marker: undefined, text: `status: ${status}`, id: undefined });
      appendUnder(this.doc, h, [b]);
    }
  }

  // --- decisions and notes ------------------------------------------------------

  get decisions(): Decision[] {
    return itemsIn(this.doc, DECISIONS).map((b) => {
      const task = getDetail(b, "task");
      return { id: b.id, ref: this.ref(b.id), text: b.text, line: b.line, ...(task ? { task } : {}), ...withTags(b), ...withOrigin(b), ...withDates(b) };
    });
  }

  get notes(): Note[] {
    return itemsIn(this.doc, NOTES).map((b) => ({
      id: b.id,
      ref: this.ref(b.id),
      text: b.text,
      line: b.line,
      resolved: b.marker === "x",
      from: getDetail(b, "from"),
      ...withOrigin(b),
      ...withDates(b),
    }));
  }

  decision(id: string): Decision | undefined {
    return this.decisions.find((d) => d.id === id);
  }

  note(id: string): Note | undefined {
    return this.notes.find((n) => n.id === id);
  }

  /**
   * Appends items to a section, creating it after the Tasks (before any Detour) when it is missing,
   * so a Plan File reads Tasks, Decisions, Notes, then the Detours as they happened.
   */
  private addToSection(name: string, item: ItemBlock): void {
    const firstDetour = this.detourHeadings()[0];
    if (findSection(this.doc, name) >= 0 || !firstDetour) appendToSection(this.doc, name, [item]);
    else insertSectionBefore(this.doc, firstDetour, newHeading(2, name), [item]);
  }

  private entryBlock(section: string, what: string, id: string): ItemBlock {
    const b = itemsIn(this.doc, section).find((i) => i.id === id);
    if (!b) throw new Error(`No ${what} ${id} in Goal ${this.goalId}.`);
    return b;
  }

  private removeBlock(b: ItemBlock): void {
    this.doc.blocks.splice(this.doc.blocks.indexOf(b), 1);
  }

  /** Adds a decision; `task` is the Task it shaped, when there is one. */
  addDecision(text: string, task?: string, tags?: string[]): Decision {
    this.assignMissingIds();
    const id = nextId(this.allIds(), "c");
    const b = newItem({ marker: undefined, text: oneLine(text), id });
    if (task) addDetail(b, "task", task);
    if (tags) setTags(b, tags);
    this.addToSection(DECISIONS, b);
    return this.decision(id)!;
  }

  setDecision(id: string, text: string, tags?: string[]): Decision {
    const b = this.entryBlock(DECISIONS, "decision", id);
    b.text = oneLine(text);
    if (tags) setTags(b, tags);
    return this.decision(id)!;
  }

  removeDecision(id: string): void {
    this.removeBlock(this.entryBlock(DECISIONS, "decision", id));
  }

  /** Adds an open note; `from` is the ref of the Goal being worked on when it was spotted. */
  addNote(text: string, from?: string): Note {
    this.assignMissingIds();
    const id = nextId(this.allIds(), "n");
    const b = newItem({ marker: " ", text: oneLine(text), id });
    if (from) addDetail(b, "from", from);
    this.addToSection(NOTES, b);
    return this.note(id)!;
  }

  updateNote(id: string, changes: { text?: string; resolved?: boolean }): Note {
    const b = this.entryBlock(NOTES, "note", id);
    if (changes.text?.trim()) b.text = oneLine(changes.text);
    if (changes.resolved !== undefined) b.marker = changes.resolved ? "x" : " ";
    return this.note(id)!;
  }

  removeNote(id: string): void {
    this.removeBlock(this.entryBlock(NOTES, "note", id));
  }

  // --- hand tests ---------------------------------------------------------------

  private handBlocks(): ItemBlock[] {
    return itemsIn(this.doc, HAND_TESTS);
  }

  get handTests(): HandTest[] {
    return this.handBlocks().map((b) => ({
      id: b.id,
      ref: this.ref(b.id),
      text: b.text,
      line: b.line,
      result: HAND_RESULT[b.marker ?? " "],
      note: getDetail(b, "note"),
      by: getDetail(b, "by") === "AI" ? "AI" : undefined,
      needsDeveloper: getDetail(b, "needs") !== undefined,
      priority: readPriority(getDetail(b, "priority")),
      tryNow: getDetail(b, "try now") !== undefined,
      task: stripRef(getDetail(b, "task")),
      taskAdded: stripRef(getDetail(b, "task added")),
      markedAt: getDetail(b, "marked"),
      seen: getDetail(b, "seen") !== undefined,
      ...withOrigin(b),
      ...withDates(b),
    }));
  }

  handTest(id: string): HandTest | undefined {
    return this.handTests.find((h) => h.id === id);
  }

  private handBlock(id: string): ItemBlock {
    const b = this.handBlocks().find((h) => h.id === id);
    if (!b) throw new Error(`No manual test ${id} in Goal ${this.goalId}.`);
    return b;
  }

  /** Adds a hand test nobody has tried yet, optionally about one of the Tasks. */
  addHandTest(text: string, task?: string, rank: HandRank = {}): HandTest {
    this.assignMissingIds();
    if (task) this.taskBlock(task);
    const id = nextId(this.allIds(), "h");
    const b = newItem({ marker: " ", text: oneLine(text), id });
    if (task) addDetail(b, "task", `^${task}`);
    if (rank.priority && rank.priority !== "normal") addDetail(b, "priority", rank.priority);
    if (rank.tryNow) addDetail(b, "try now", "yes");
    sortDetails(b, HAND_ORDER);
    this.addToSection(HAND_TESTS, b);
    return this.handTest(id)!;
  }

  /** Rewords a hand test or changes its Task (an empty `task` removes the link); its mark stays. */
  updateHandTest(id: string, changes: { text?: string; task?: string }): HandTest {
    const b = this.handBlock(id);
    if (changes.text?.trim()) b.text = oneLine(changes.text);
    if (changes.task !== undefined) {
      if (changes.task) this.taskBlock(changes.task);
      setDetail(b, "task", changes.task ? `^${changes.task}` : undefined);
    }
    sortDetails(b, HAND_ORDER);
    return this.handTest(id)!;
  }

  removeHandTest(id: string): void {
    this.removeBlock(this.handBlock(id));
  }

  /**
   * Records the Developer's mark on a hand test, or clears it (`pending`). A mark the Agent has not
   * seen yet has no `seen` line; `markHandTestsSeen` adds it.
   */
  markHandTest(id: string, result: HandResult, note: string | undefined, at: Date, by?: "AI"): HandTest {
    const b = this.handBlock(id);
    b.marker = HAND_MARKER[result];
    // A note is kept for every mark (the AI's says what it did and saw), and dropped when the mark is cleared.
    const text = note?.trim() && result !== "pending" ? oneLine(note) : undefined;
    setDetail(b, "note", text);
    setDetail(b, "by", by === "AI" && result !== "pending" ? "AI" : undefined);
    setDetail(b, "marked", result === "pending" ? undefined : at.toISOString());
    // The AI made its own mark, so it has nothing new to be shown.
    setDetail(b, "seen", by === "AI" && result !== "pending" ? "yes" : undefined);
    sortDetails(b, HAND_ORDER);
    return this.handTest(id)!;
  }

  /** Sets how soon a hand test should be tried and whether it is highlighted to try now; what is left out stays. */
  setHandTestRank(id: string, rank: HandRank): HandTest {
    const b = this.handBlock(id);
    if (rank.priority !== undefined) setDetail(b, "priority", rank.priority === "normal" ? undefined : rank.priority);
    if (rank.tryNow !== undefined) setDetail(b, "try now", rank.tryNow ? "yes" : undefined);
    sortDetails(b, HAND_ORDER);
    return this.handTest(id)!;
  }

  /** Marks a hand test as needing the Developer (a `needs: the Developer` line), or takes that off. */
  setHandTestNeedsDeveloper(id: string, on: boolean): HandTest {
    const b = this.handBlock(id);
    setDetail(b, "needs", on ? "the Developer" : undefined);
    sortDetails(b, HAND_ORDER);
    return this.handTest(id)!;
  }

  /** Links a hand test to the Task its failure added, or unlinks it. */
  setHandTestTask(id: string, taskAdded: string | undefined): void {
    const b = this.handBlock(id);
    setDetail(b, "task added", taskAdded ? `^${taskAdded}` : undefined);
    sortDetails(b, HAND_ORDER);
  }

  /** Notes that the Agent has been shown every mark; true when that changed anything. */
  markHandTestsSeen(): boolean {
    let changed = false;
    for (const b of this.handBlocks()) {
      if ((b.marker ?? " ") !== " " && getDetail(b, "seen") === undefined) {
        setDetail(b, "seen", "yes");
        sortDetails(b, HAND_ORDER);
        changed = true;
      }
    }
    return changed;
  }

  // --- messages from the Developer ------------------------------------------------

  get messages(): Message[] {
    return itemsIn(this.doc, MESSAGES).map((b) => ({
      id: b.id,
      ref: this.ref(b.id),
      text: b.text,
      line: b.line,
      state: MESSAGE_STATE[b.marker ?? " "],
      sentAt: getDetail(b, "sent"),
      seenAt: getDetail(b, "seen"),
      reply: getDetail(b, "reply"),
      repliedAt: getDetail(b, "replied"),
    }));
  }

  message(id: string): Message | undefined {
    return this.messages.find((m) => m.id === id);
  }

  /** Adds a message from the Developer, not yet shown to the Agent. */
  addMessage(text: string, at: Date): Message {
    this.assignMissingIds();
    const id = nextId(this.allIds(), "m");
    const b = newItem({ marker: MESSAGE_MARKER.new, text: oneLine(text), id });
    addDetail(b, "sent", at.toISOString());
    this.addToSection(MESSAGES, b);
    return this.message(id)!;
  }

  removeMessage(id: string): void {
    this.removeBlock(this.entryBlock(MESSAGES, "message", id));
  }

  /** Takes a question, with its answer, out of the talk. */
  removeQuestion(id: string): void {
    this.removeBlock(this.entryBlock(QUESTIONS, "question", id));
  }

  /** The Agent's reply to a message; a message replied to again keeps only the last reply. */
  replyToMessage(id: string, reply: string, at: Date): Message {
    const b = this.entryBlock(MESSAGES, "message", id);
    if (!getDetail(b, "seen")) setDetail(b, "seen", at.toISOString());
    b.marker = MESSAGE_MARKER.replied;
    setDetail(b, "reply", oneLine(reply));
    setDetail(b, "replied", at.toISOString());
    sortDetails(b, MESSAGE_ORDER);
    return this.message(id)!;
  }

  /** Marks every message not yet shown to the Agent as seen, and returns them. */
  takeNewMessages(at: Date): Message[] {
    const fresh = itemsIn(this.doc, MESSAGES).filter((b) => MESSAGE_STATE[b.marker ?? " "] === "new");
    for (const b of fresh) {
      b.marker = MESSAGE_MARKER.seen;
      setDetail(b, "seen", at.toISOString());
      sortDetails(b, MESSAGE_ORDER);
    }
    const ids = new Set(fresh.map((b) => b.id));
    return this.messages.filter((m) => ids.has(m.id));
  }

  // --- questions to the Developer --------------------------------------------------

  get questions(): Question[] {
    return itemsIn(this.doc, QUESTIONS).map((b) => {
      const choices = getDetails(b, "choice");
      const rec = Number(getDetail(b, "recommended"));
      const recommended = Number.isInteger(rec) && rec >= 1 ? rec : undefined;
      const raw = getDetail(b, "answer");
      const byAI = raw?.endsWith(CHOSEN_BY_AI) ?? false;
      const state = QUESTION_STATE[b.marker ?? " "];
      return {
        id: b.id,
        ref: this.ref(b.id),
        text: b.text,
        line: b.line,
        state,
        choices,
        task: stripRef(getDetail(b, "task")),
        askedAt: getDetail(b, "asked"),
        answer: byAI ? raw!.slice(0, -CHOSEN_BY_AI.length) : raw,
        answeredAt: getDetail(b, "answered"),
        decision: stripRef(getDetail(b, "decision")),
        seen: getDetail(b, "seen") !== undefined,
        alternatives:
          recommended === undefined
            ? []
            : choices.map((title, i) => ({ title, about: getDetail(b, `about ${i + 1}`), picture: getDetail(b, `picture ${i + 1}`) })),
        recommended,
        proceeds: getDetail(b, "proceeds"),
        moreRequested: getDetail(b, "more") !== undefined,
        chosenBy: state === "answered" && raw !== undefined ? (byAI ? "AI" : "Developer") : undefined,
        wentAhead: getDetail(b, "went ahead"),
      };
    });
  }

  question(id: string): Question | undefined {
    return this.questions.find((q) => q.id === id);
  }

  /** Adds an open question with its choices, optionally about one of the Goal's Tasks (checked by the caller: questions are kept in the talk file, apart from the Tasks). */
  addQuestion(text: string, choices: string[], task: string | undefined, at: Date): Question {
    this.assignMissingIds();
    const id = nextId(this.allIds(), "q");
    const b = newItem({ marker: " ", text: oneLine(text), id });
    for (const c of choices) addDetail(b, "choice", oneLine(c));
    if (task) addDetail(b, "task", `^${task}`);
    addDetail(b, "asked", at.toISOString());
    this.addToSection(QUESTIONS, b);
    return this.question(id)!;
  }

  /**
   * Adds open alternatives: the choices old readers see, each one's line and picture, the AI's own
   * pick and when it goes ahead with it if nobody picks.
   */
  addAlternatives(text: string, alternatives: Alternative[], recommended: number, proceeds: Date, task: string | undefined, at: Date): Question {
    this.assignMissingIds();
    const id = nextId(this.allIds(), "q");
    const b = newItem({ marker: " ", text: oneLine(text), id });
    for (const a of alternatives) addDetail(b, "choice", oneLine(a.title));
    alternatives.forEach((a, i) => {
      if (a.about) addDetail(b, `about ${i + 1}`, oneLine(a.about));
      if (a.picture) addDetail(b, `picture ${i + 1}`, a.picture);
    });
    addDetail(b, "recommended", String(recommended));
    addDetail(b, "proceeds", proceeds.toISOString());
    if (task) addDetail(b, "task", `^${task}`);
    addDetail(b, "asked", at.toISOString());
    this.addToSection(QUESTIONS, b);
    return this.question(id)!;
  }

  /**
   * Records the Developer's answer and the decision it was kept as; the Agent has not seen it yet,
   * unless `seen` (the answer changes nothing for it).
   */
  answerQuestion(id: string, answer: string, at: Date, decision: string | undefined, seen = false): Question {
    const b = this.entryBlock(QUESTIONS, "question", id);
    b.marker = "x";
    setDetail(b, "answer", oneLine(answer));
    setDetail(b, "answered", at.toISOString());
    setDetail(b, "decision", decision ? `^${decision}` : undefined);
    setDetail(b, "seen", seen ? at.toISOString() : undefined);
    sortDetails(b, QUESTION_ORDER);
    return this.question(id)!;
  }

  /** The AI goes ahead with its recommended option; `told` when it already knows (it asked with no wait). */
  goAhead(id: string, at: Date, decision: string | undefined, told: boolean): Question {
    const q = this.question(id)!;
    const pick = q.alternatives[(q.recommended ?? 1) - 1]?.title ?? q.choices[0]!;
    this.answerQuestion(id, `${pick}${CHOSEN_BY_AI}`, at, decision, told);
    const b = this.entryBlock(QUESTIONS, "question", id);
    setDetail(b, "went ahead", pick);
    sortDetails(b, QUESTION_ORDER);
    return this.question(id)!;
  }

  /** The Developer asked for other options than these. */
  requestMore(id: string): Question {
    const b = this.entryBlock(QUESTIONS, "question", id);
    setDetail(b, "more", "requested");
    sortDetails(b, QUESTION_ORDER);
    return this.question(id)!;
  }

  withdrawQuestion(id: string): Question {
    this.entryBlock(QUESTIONS, "question", id).marker = "-";
    return this.question(id)!;
  }

  /** Marks every answer the Agent has not been shown as seen, and returns those questions. */
  takeNewAnswers(at: Date): Question[] {
    const fresh = itemsIn(this.doc, QUESTIONS).filter((b) => QUESTION_STATE[b.marker ?? " "] === "answered" && getDetail(b, "seen") === undefined);
    for (const b of fresh) {
      setDetail(b, "seen", at.toISOString());
      sortDetails(b, QUESTION_ORDER);
    }
    const ids = new Set(fresh.map((b) => b.id));
    return this.questions.filter((q) => ids.has(q.id));
  }

  /** Marks a Task, decision or note as last changed from another project (an `updated from` line). */
  markOrigin(id: string, origin: Origin): void {
    const b =
      this.taskBlocks().find((t) => t.id === id) ??
      itemsIn(this.doc, DECISIONS).find((d) => d.id === id) ??
      itemsIn(this.doc, NOTES).find((n) => n.id === id) ??
      itemsIn(this.doc, HAND_TESTS).find((h) => h.id === id);
    if (!b) throw new Error(`No Task, decision or note ${id} in Goal ${this.goalId}.`);
    setDetail(b, ORIGIN_KEY, formatOrigin(origin));
    if (this.taskBlocks().includes(b)) sortDetails(b);
    else if (itemsIn(this.doc, HAND_TESTS).includes(b)) sortDetails(b, HAND_ORDER);
  }

  toString(): string {
    return serialiseMarkdown(this.doc);
  }
}

export function parsePlanFile(source: string, goalId: string): PlanFile {
  return new PlanFile(goalId, parseMarkdown(source));
}

export function newPlanFile(goalId: string, title: string): PlanFile {
  return parsePlanFile(`# ${oneLine(title)}\n\n## ${TASKS}\n`, goalId);
}
