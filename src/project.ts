import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import {
  type Decision,
  type Detour,
  FINISHED,
  type HelperInfo,
  type StateExtras,
  type HandResult,
  type HandRank,
  type HandPriority,
  type HandTest,
  type Message,
  type Question,
  type Alternative,
  type NewTask,
  type Note,
  PlanFile,
  type Task,
  type TaskChanges,
  type TaskStatus,
  DECISIONS,
  HAND_TESTS,
  MAX_REPORT,
  NOTES,
  TASKS,
  TASK_BRANCH,
  TASK_COMMITS,
  TASK_TESTS,
  TASK_UNCOMMITTED,
  newPlanFile,
  parsePlanFile,
} from "./planFile.js";
import { type Sharing, gitignoreFor, sharingOf } from "./sharing.js";
import { ARCHIVE_DIR, type ArchivedGoal, type ArchivedPlace, archiveFileName, archivedAtPlace, formatArchive, indexArchive, isArchiveFile, parseArchive, withGoal } from "./archive.js";
import { pause, sweepTempFiles, withLock, withLockAsync } from "./lock.js";
import { BACKUPS_DIR, FORMAT_FILE, PLAN_FORMAT, formatNote, upgradePlan } from "./planFormat.js";
import { HISTORY_DIR, type HistoryItem, type HistorySettings, entryChanges, listHistory, recordEntry, restorePlan, tracked } from "./history.js";
import { SETTINGS_DEFAULTS } from "./settings.js";
import { type MarkdownDoc, findSection, parseMarkdown } from "./markdown.js";
import { gitBranches, orphanWarnings } from "./helperWork.js";
import type { GlobalRule } from "./globalRules.js";
import { selectToClose } from "./backlog.js";
import { overdueForAI } from "./untried.js";
import { type CommitFiles, type GitFacts, type GitRange, type GitSnapshot, realGit } from "./gitFacts.js";
import type { LiveSession } from "./liveSessions.js";
import { type CiDeps, kickCiRefresh, readCiCache } from "./ci.js";
import { type Report, listReports, readReport } from "./reports.js";
import { waitLine, waitTotals } from "./waits.js";
import { type BranchFacts, type PrAction, type SyncAction, isDecorated, linkedBranch, syncFromPullRequests, syncSteps } from "./stepSync.js";
import { pathKey } from "./dashboard/registry.js";
import { type GoalLookup, type Waiting, finishedState, parseWaitRef, waitCycle } from "./dependencies.js";
import { type Origin } from "./origin.js";
import { ResourceLocks } from "./resources.js";
import { unsafeRoot } from "./root.js";
import { type Routine, dueRoutines, formatEvery, nextAfter, nextDue, parseEvery, splitStep } from "./routines.js";
import { formatDuration, parseDuration } from "./estimate.js";
import { type Readiness, readiness } from "./readiness.js";
import { COST_DIR, COST_FILE, type CostBook, type CostFallback, chatHasNews, collectChat, pastActivity, pastDaily, pruneBook, readBook, writeBook } from "./cost.js";
import { type Claim, type Goal, GOAL_BUNDLES, GOAL_CHECK, GOAL_FOR_LAUNCH, GOAL_FROM_ROUTINE, GOAL_RESTORE_POINT, GOAL_RELEASE, GOAL_WAITS_ON, GOALS, IDEAS, type Idea, ROADMAP_REF, STANDING_INSTRUCTIONS, Roadmap, type StandingInstruction, helperLimit, ruleLimit } from "./roadmap.js";
import { type Actor, type DateScope, stampDates } from "./dates.js";
import { type Schedule, type Subagent, computeSchedule, helperKeys } from "./schedule.js";
import { type Calibration, IDLE_MS, activeMinutes, calibration } from "./stats.js";
import { PEOPLE_FILE, type Person, findPerson, formatPeople, nextPersonId, parsePeople, personName } from "./people.js";
import { type ActualMilestone, MILESTONES_FILE, type Milestone, actualRoadmap, changeWords, dayOf, formatMilestones, isDay, milestoneLine, nextMilestoneId, parseMilestones } from "./milestones.js";
import { RISKS_FILE, type Risk, type RiskChanges, type Level, formatRisks, nextRiskId, parseRisks, riskLine, riskScore, unreducedSeriousRisks } from "./risks.js";
import { NOTES_FILE, type NewProjectNote, type NotesData, type ProjectNote, type ProjectNoteChanges, formatNotes, nextNoteId, type TaggedItem, normaliseTag, tagCounts, normaliseTags, noteLine, parseNotes, replacedBy } from "./notes.js";
import { WISHLIST_FILE, type Attachment, type Wish, formatWishlist, isWishId, nextWishId, parseWishlist, wishText } from "./wishlist.js";

/** The estimates settings the schedule needs (settings.ts); without them estimates are taken as written. */
/** One untried manual test, as the backlog and the AI's reminder list it. */
export interface UntriedTest {
  id: string;
  text: string;
  at?: string;
  needsDeveloper: boolean;
  priority: HandPriority;
  tryNow: boolean;
}

export interface EstimateSettings {
  learn: boolean;
  window: number;
}
/** Finished Tasks with an estimate and a time needed before estimates are adjusted. */
export const MIN_SAMPLES = 5;

/** Where a chat finds pull requests for its Tasks: the kept answers (ci.ts), how to ask the host, and whether it is on. */
export interface PullRequestSource {
  /** Read each time, since the project folder can change once the app says which folder it has open. */
  cacheFile: () => string;
  deps: CiDeps;
  on?: () => boolean;
}

/** The Tasks are checked against git at most this often by one chat. */
export const GIT_SYNC_EVERY_MS = 30_000;

export interface SessionIdentity {
  id: string;
  pid: number;
  /** The computer this chat runs on (this computer's name unless set); recorded on its claims. */
  host?: string;
}

/** A computer's name as a claim records it: one word, so it reads back. */
export function hostName(name: string = hostname()): string {
  return name.trim().replace(/\s+/g, "-") || "unknown";
}

/** History labels of changes Progressor makes by itself: left out of the signs of work (Project.activity). */
const AUTOMATIC_LABELS = new Set(["get_status", "status", "check-up"]);

export interface ProjectOptions {
  /** The project folder; progress lives in `<root>/.progressor`. */
  root: string;
  /** What git says about a finished Task's work (gitFacts.ts); tests pass their own. */
  git?: GitFacts;
  session: SessionIdentity;
  /** Whether a process is still running; used to spot stale Claims. */
  isAlive?: (pid: number) => boolean;
  /**
   * The Session a running Progressor process has announced (see servers.ts), when it is known; a
   * Claim whose pid now runs another Session is stale, because the pid was reused.
   */
  sessionOf?: SessionOf;
  /** When a Session last made a Progressor tool call (ms), when known (servers.ts lastCallOf): a busy chat keeps its Goals. */
  lastCallOf?: (session: string) => number | undefined;
  /**
   * Whether reading the status clears Claims whose Session has ended (on by default). Off for
   * readers that are not a Session, such as the dashboard, which only shows what is in the files.
   */
  clearStaleClaims?: boolean;
  now?: () => Date;
  /**
   * Who the dates on the plan say made a change: "Developer" for the dashboard (the Session "dashboard"),
   * "AI" for any other Session. A change from another project is always the AI's.
   */
  actor?: Actor;
  /** Why a folder is the wrong place to start a progress record, if it is (see unsafeRoot). */
  unsafe?: (root: string) => string | undefined;
  /**
   * Set when this is another project's plan, changed from elsewhere: the name of the project the
   * Agent works in. Every item changed is then marked `updated from` it, nothing is claimed, Goals a
   * running Session holds are left alone (but for notes), and no plan is ever started (see elsewhere.ts).
   */
  from?: string;
  /** How a file is moved into place (the file system's rename unless set); tests swap it to see a save fail. */
  rename?: (from: string, to: string) => void;
  /** The history settings for a project folder (settings.ts); the defaults unless set. */
  history?: (root: string) => HistorySettings;
  /** How long a claim whose Session can't be told apart from a reused process lasts with no change (Settings › Claims). */
  claims?: (root: string) => { idleHours: number };
  /** Whether and when finished goals move to the archive (Settings › Archive); on after 30 days unless set. */
  archive?: (root: string) => { enabled: boolean; afterDays: number };
}

/** What going back in the plan's history did (Project.restoreHistory). */
export interface Restored {
  /** The change gone back to before. */
  item: HistoryItem;
  /** Every change undone: that one and all after it, oldest first. */
  undone: HistoryItem[];
  /** The plan files put back, relative to .progressor/. */
  files: string[];
  /** The new history entry for the going-back itself, which undoes it; undefined when history is off. */
  entry: HistoryItem | undefined;
}

export type DetourEnding = "merge back" | "return" | "recalibrate";

export interface NewGoalOptions {
  /** A short ID for the Goal's refs, such as "web-ui"; made from the title when absent. */
  id?: string;
  /** What done looks like. */
  outcome?: string;
  /** Add the Goal even if another one has the same title. */
  allowDuplicate?: boolean;
  /** Record a Goal that is already finished, with its finished Tasks. */
  done?: boolean;
  /** How long the Goal is expected to take, in minutes, when its Tasks are not estimated one by one. */
  estimate?: number;
  /** Manual tests for the Goal; a finished Goal with some is recorded as waiting on them. */
  handTests?: { text: string; rank?: HandRank }[];
  /** What to check: a short reading guide for the finished Goal. */
  check?: string[];
}

/**
 * One change in an update_tasks call; `state` is needed for "state", `reason` for "drop" and
 * `estimate` for "estimate". An `estimate` given with any other action is set too.
 */
export interface TaskOperation {
  /** Replaces the Task's tags; an empty list removes them. */
  tags?: string[];
  action: "start" | "complete" | "state" | "drop" | "estimate";
  task: string;
  /** The claimed Goal the Task is in; the call's own Goal when absent. */
  goal?: string;
  state?: Exclude<TaskStatus, "dropped">;
  /** For "state" with a helper: where the subagent's work is. */
  helper?: HelperInfo;
  /** For "state" checked: a short note on what was checked. */
  evidence?: string;
  /** For "state" waiting on someone: who, and what they need to do. */
  person?: string;
  need?: string;
  reason?: string;
  /** For "complete": files the Task touched. */
  code?: string[];
  /** For "complete": the Task's final summary. */
  summary?: string;
  /** The Task's new estimate in minutes; null removes it. */
  estimate?: number | null;
}

export interface Status {
  goal: Goal | undefined;
  planFile: string | undefined;
  currentTask: Task | undefined;
  openDetour: Detour | undefined;
  nextTask: Task | undefined;
  /** Tasks handed to a subagent agent. */
  withHelper: Task[];
  /** Tasks the Agent is waiting on the Developer for; while there are any, so is the Goal. */
  waitingOnYou: Task[];
  /** Tasks waiting on someone other than the Developer (people.ts). */
  waitingOnOthers: Task[];
  /** Tasks whose subagent's work the Agent has checked, not yet released. */
  checked: Task[];
  /** Done and released Tasks. */
  done: number;
  /** Every Task that is not dropped. */
  total: number;
  decisions: Decision[];
  /** The notes not yet resolved. */
  notes: Note[];
  /** Everything the Developer is asked to try by hand, with their marks. */
  handTests: HandTest[];
  /** The Developer's messages the Agent has not replied to yet. */
  messages: Message[];
  /** The Agent's questions the Developer has not answered yet. */
  questions: Question[];
  /** Answers the Agent has not been shown yet. */
  answers: Question[];
  standingInstructions: StandingInstruction[];
  /** The project's Project context: lasting background, kept by the Agent. */
  context: string;
  /** Every Goal on the Roadmap, so a Session without a Claim can pick one. */
  goals: Goal[];
  /** When the Goal's plan last changed (the Plan File's time, else the Roadmap's), in ms since 1970. */
  updatedAt: number | undefined;
  /** A hotfix's bug report, word for word. */
  report?: string;
  /** How long the Goal's Tasks waited, by who (waits.ts): one line, when there was any waiting. */
  waited?: string;
}

/** Every Goal this Session holds, with what get_status shows besides. */
export interface SessionStatus {
  /** In Roadmap order. */
  held: Status[];
  standingInstructions: StandingInstruction[];
  context: string;
  /** The Developer's ideas, which the Agent may suggest Goals from. */
  wishes: Wish[];
  goals: Goal[];
}

/** One open Goal as get_status's overview lists it (the Goals done or dropped are left out). */
export interface OpenGoal {
  id: string;
  title: string;
  state: "in progress elsewhere" | "paused" | "waiting on manual tests" | "planned";
  hotfix: boolean;
  /** The Task under way (or, for a paused Goal, the one it stopped at). */
  current?: Task | undefined;
  next?: Task | undefined;
}

export interface ProjectOverview {
  /** Goals held by a running Session. */
  active: Status[];
  /** Goals started earlier and not held by a running Session. */
  paused: Status[];
  planned: Goal[];
  standingInstructions: StandingInstruction[];
  context: string;
  wishes: Wish[];
  /** The Developer's messages to the whole project not replied to yet. */
  projectMessages: Message[];
}

export type FoundItem =
  | { kind: "goal"; ref: string; file: string; line: number; item: Goal; planFile: string; tasks: Task[] }
  | { kind: "task"; ref: string; file: string; line: number; item: Task; reports: Report[] }
  | { kind: "report"; ref: string; file: string; line: number; item: Report; text: string }
  | { kind: "detour"; ref: string; file: string; line: number; item: Detour }
  | { kind: "decision"; ref: string; file: string; line: number; item: Decision }
  | { kind: "note"; ref: string; file: string; line: number; item: Note }
  | { kind: "hand test"; ref: string; file: string; line: number; item: HandTest }
  | { kind: "idea"; ref: string; file: string; line: number; item: Idea }
  | { kind: "standing instruction"; ref: string; file: string; line: number; item: StandingInstruction };

/** The longest message the Developer can send from the dashboard, and the longest reply or question. */
export const MAX_MESSAGE = 2000;
/** What the Developer sent or answered since the Agent last looked (takeNewFromDeveloper). */
export interface FromDeveloper {
  messages: Message[];
  answers: Question[];
}
const cutText = (text: string, max = MAX_MESSAGE) => text.replace(/\s+/g, " ").trim().slice(0, max);

/** The longest note the Developer can type on a failed manual test. */
export const MAX_HAND_NOTE = 500;
const handFailureTitle = (test: string): string => {
  const t = test.replace(/[.\s]+$/, "");
  return `Fix: ${t.length > 80 ? `${t.slice(0, 79).trimEnd()}…` : t}`;
};
const handFailureSummary = (test: string, note: string | undefined): string =>
  `The Developer tried "${test}" by hand and it did not work.${note ? ` Their note: ${note}` : " They left no note."}`;

export const PROGRESSOR_DIR = ".progressor";
/** The folder in .progressor/ that holds each Goal's talk with the Developer, kept out of git. */
export const TALK_DIR = "talk";
/** The folder in .progressor/ that holds the screenshots and recordings shown to the Developer, kept out of git. */
export const PICTURES_DIR = "pictures";
/** The biggest picture or recording that can be attached, in bytes. */
export const MAX_PICTURE_BYTES = 10 * 1024 * 1024;
/** The longest caption of a picture. */
export const MAX_CAPTION = 200;
/** What can be attached, by file extension. */
export const PICTURE_TYPES: Record<string, { kind: "image" | "video"; mime: string }> = {
  ".png": { kind: "image", mime: "image/png" },
  ".jpg": { kind: "image", mime: "image/jpeg" },
  ".jpeg": { kind: "image", mime: "image/jpeg" },
  ".webp": { kind: "image", mime: "image/webp" },
  ".gif": { kind: "image", mime: "image/gif" },
  ".webm": { kind: "video", mime: "video/webm" },
  ".mp4": { kind: "video", mime: "video/mp4" },
};

/** The folder in .progressor/ that holds the files the Developer attaches to ideas, kept out of git. */
export const ATTACHMENTS_DIR = "attachments";
/** The biggest file that can be attached to an idea, in bytes. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
/** What the dashboard shows as itself (by file extension); everything else is only offered as a download. */
const SHOWN_ATTACHMENTS: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
};
const attachmentNumber = (file: string) => Number(/^(\d+)-/.exec(file)?.[1] ?? 0);
/** A file name that is safe on every system: no folders, no odd characters, a lower-case extension, not too long. */
function safeFileName(name: string): string {
  const ext = extname(name).toLowerCase().replace(/[^a-z0-9.]/g, "");
  const stem = name
    .slice(0, name.length - extname(name).length)
    .replace(/[^\p{L}\p{N}_\- ]/gu, "_")
    .replace(/^[. _]+/, "")
    .slice(0, 80);
  return `${stem || "file"}${ext}`;
}

/** A screenshot or recording the AI showed the Developer, kept in `.progressor/pictures/<goal>/`. */
export interface Picture {
  id: string;
  /** The stored name, such as "p3.png" (never the name it came with). */
  file: string;
  caption: string;
  /** The Task it is about. */
  task?: string;
  /** The manual test it is about. */
  handTest?: string;
  /** Added by the Developer on the dashboard (a screenshot on a manual test), not shown by the AI. */
  byDeveloper?: boolean;
  kind: "image" | "video";
  addedAt: string;
}

/** The talk with the whole project rather than one Goal; a Goal ID never starts with "_". */
export const PROJECT_TALK = "_project";
/** The standing goal that small one-off fixes are recorded under (addSmallFix). */
export const SMALL_FIXES_ID = "small-fixes";
const SMALL_FIXES_OUTCOME = "Quick fixes made outside any planned goal, each recorded as a finished Task.";
export const ROADMAP_FILE = "roadmap.md";
/** `.progressor/.gitignore` for a new plan: git ignores the whole plan until the Developer chooses to share it. */
export const PRIVATE_GITIGNORE = `# Progressor keeps this plan on this computer: git ignores everything in .progressor/.
# To share it through git (with your team or other computers), ask your AI, or delete the * line.
*
`;
/** Errors that mean the file is held for a moment (Windows), so a rename is tried again. */
const RETRY_CODES = ["EPERM", "EBUSY", "EACCES"];
const RENAME_TRIES = 5;
/** How long shutdown waits for another process to finish with the plan. */
const SHUTDOWN_LOCK_MS = 1000;
/** Whether a file has anything but blank lines and a title: a file with only that is new, not damaged. */
const hasBody = (doc: MarkdownDoc) => doc.blocks.some((b) => (b.type === "text" ? b.text.trim() !== "" : b.type === "item" || b.level > 1));
export const CONTEXT_FILE = "context.md";
/** The Project context goes to the Agent in full at every session start, so it stays short. */
export const MAX_CONTEXT_LENGTH = 4000;
const CONTEXT_HEADING = "# Important context";

/**
 * Whether the Session holding a Claim may still be running. It has ended when its process has died,
 * when its pid is this process's but this process is another Session (one process is one Session),
 * or when its pid now runs another Progressor Session; in each case the pid may have been reused.
 * A Claim without a pid, or whose live process Progressor knows nothing more about, may be live.
 */
export function claimMayBeLive(
  claim: Claim,
  options: {
    isAlive: (pid: number) => boolean;
    sessionOf?: SessionOf;
    self?: SessionIdentity;
    /** When the claimed Goal's plan last changed, and the time now: see CLAIM_IDLE_MS. */
    lastActive?: number;
    now?: number;
    /** How long such a claim lasts with no change; CLAIM_IDLE_MS unless set. */
    idleMs?: number;
    /** This computer's name (hostName() unless set). */
    host?: string;
  },
): boolean {
  if (claim.pid === undefined) return true;
  // A claim made on another computer (the plan is synced): its pid says nothing here, so only a
  // plan left unchanged for the quiet time ends it.
  if (claim.host !== undefined && claim.host !== (options.host ?? hostName())) {
    return !(options.lastActive !== undefined && options.now !== undefined && options.now - options.lastActive > (options.idleMs ?? CLAIM_IDLE_MS));
  }
  // Another chat that is running, but has changed nothing for a while, does not block anyone.
  const quiet = options.lastActive !== undefined && options.now !== undefined && options.now - options.lastActive > HOLDER_IDLE_MS;
  if (options.self && claim.pid === options.self.pid) {
    if (claim.session === options.self.id) return true;
    // a process that serves several chats over HTTP (mcpSessions.ts) says which of its Sessions are live
    const here = options.sessionOf?.(claim.pid);
    return Array.isArray(here) && here.includes(claim.session) && !quiet;
  }
  if (!options.isAlive(claim.pid)) return false;
  const running = options.sessionOf?.(claim.pid);
  if (running !== undefined) return (Array.isArray(running) ? running.includes(claim.session) : running === claim.session) && !quiet;
  // Some process has that number, but nothing says it is this Session: the number may have been
  // reused after the chat closed. A claim on a plan nobody has changed for a day is taken as ended.
  if (options.lastActive !== undefined && options.now !== undefined && options.now - options.lastActive > (options.idleMs ?? CLAIM_IDLE_MS)) return false;
  return true;
}

/**
 * Each plan file's text as last read, kept until its size or modified time changes: the dashboard reads
 * the same plan files on every request, and a stat is much cheaper than a read. A change by another
 * process changes the modified time, so it shows at once. One store for the whole process, so the
 * dashboard's reader and every chat's Session in the shared process (memory rule s11) keep one copy
 * of a file, and only the most recently used files up to TEXT_KEEP_CHARS.
 */
const keptTexts = new Map<string, { mtimeMs: number; size: number; text: string }>();
/**
 * Where each goal is in the archive files last read, so looking up many goals goes through each file
 * once. One for the whole process, and only the places: each chat's Project used to keep the whole
 * archive, twice (3 MB a chat with 190 goals, 2026-12-25). The text itself is in keptTexts.
 */
const archivePlaces = new Map<string, { mtimeMs: number; size: number; places: ArchivedPlace[] }>();
const ARCHIVES_KEEP = 50;
let keptChars = 0;
/**
 * One to two MB of text: the plan files of the projects in use, while those of the others are read
 * again when asked for. Four million kept every project's plan, 4 to 8 MB of the shared process's
 * 50 MB (measured with 25 projects, 2026-12-12).
 */
export const TEXT_KEEP_CHARS = 1_000_000;

/**
 * Whether a paused Goal reads as built (see settleBuilt), kept per Plan File until the file changes:
 * every read of a Roadmap used to parse every paused Goal's whole Plan File again (9 MB of garbage
 * for a project with 90 of them), which the shared process then held on to (memory rule s11).
 */
const settledVerdicts = new Map<string, { mtimeMs: number; size: number; verdict: "testing" | "done" | null }>();
const SETTLED_KEEP = 5000;

function forget(path: string): void {
  const kept = keptTexts.get(path);
  if (!kept) return;
  keptTexts.delete(path);
  keptChars -= kept.text.length;
}

/** A file's text through the store; undefined when there is no file. */
export function readKept(path: string): string | undefined {
  const st = statSync(path, { throwIfNoEntry: false });
  if (!st) {
    forget(path);
    return undefined;
  }
  // Something that is not a file (a folder where the plan should be) fails to read, as it always did.
  if (!st.isFile()) return readFileSync(path, "utf8");
  const kept = keptTexts.get(path);
  if (kept && kept.mtimeMs === st.mtimeMs && kept.size === st.size) {
    // most recently used last
    keptTexts.delete(path);
    keptTexts.set(path, kept);
    return kept.text;
  }
  forget(path);
  const text = readFileSync(path, "utf8");
  keptTexts.set(path, { mtimeMs: st.mtimeMs, size: st.size, text });
  keptChars += text.length;
  for (const [oldest] of keptTexts) {
    if (keptChars <= TEXT_KEEP_CHARS || oldest === path) break;
    forget(oldest);
  }
  return text;
}

/** How many characters the store keeps now, for tests. */
export const keptTextChars = (): number => keptChars;

/** The Session (or, for a process serving chats over HTTP, the Sessions) a process runs, when known. */
export type SessionOf = (pid: number) => string | readonly string[] | undefined;

/** The claim's session for a Goal handed to whichever chat starts next (Project.handGoal). */
export const HANDED_TO_NEXT = "next";
/** A Goal reserved for a chat that is not running yet: it takes it by claiming it by ID; get_status never does. */
export const HANDED_BY_ID = "new";
const isHanded = (session: string): boolean => session === HANDED_TO_NEXT || session === HANDED_BY_ID;

/** How long a claim whose process can't be told apart from a reused one stays held with no change to its plan. */
export const CLAIM_IDLE_MS = 24 * 3_600_000;

/** A chat that is running but has changed nothing on its Goal for this long no longer holds it against another chat. */
export const HOLDER_IDLE_MS = 2 * 3_600_000;

export function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** What is dated in the Roadmap: the Goals, whose Claim comes and goes without the Goal changing. */
const ROADMAP_DATES: DateScope = { sections: [GOALS], counts: (b) => b.marker !== undefined && !!b.id, ignore: ["claimed by"] };
/** What is dated in a Plan File; a manual test the Agent has seen has not changed. */
const PLAN_DATES: DateScope = {
  sections: [TASKS, DECISIONS, NOTES, HAND_TESTS],
  counts: (b) => b.section !== TASKS || b.marker !== undefined,
  ignore: ["seen"],
};

/** The progress record of one project, as seen by one Session. Every call re-reads the files. */
/** A hotfix's title from its report: the first line, cut at a word to at most 80 characters. */
export function hotfixTitle(report: string): string {
  const first = report.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).find((l) => l) ?? "Hotfix";
  if (first.length <= 80) return first;
  const cut = first.slice(0, 80);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : 80).trimEnd()}…`;
}

export class Project {
  private folder: string;
  readonly session: SessionIdentity;
  /** This computer's name, recorded on claims and used to judge them (see claimMayBeLive). */
  readonly host: string;
  private readonly isAlive: (pid: number) => boolean;
  private readonly sessionOf: SessionOf | undefined;
  private readonly lastCallOf: ((session: string) => number | undefined) | undefined;
  private readonly tidy: boolean;
  readonly now: () => Date;
  /** Who the dates on the plan say made a change (see ProjectOptions.actor). */
  readonly actor: Actor;
  private readonly unsafe: (root: string) => string | undefined;
  private readonly rename: (from: string, to: string) => void;
  private readonly git: GitFacts;
  /** The project the changes come from, when this is another project's plan (see ProjectOptions.from). */
  readonly from: string | undefined;
  /** The history settings for this project (see ProjectOptions.history); read when a change is recorded. */
  history: (root: string) => HistorySettings;
  claims: (root: string) => { idleHours: number };
  archive: (root: string) => { enabled: boolean; afterDays: number };
  /** While a transaction runs: what it is, and each plan file's text before its first write in it. */
  private journal: { label: string; files: Map<string, string | null> } | undefined;
  private swept = false;
  private upgraded = false;

  constructor(options: ProjectOptions) {
    this.folder = options.root;
    this.session = options.session;
    this.host = hostName(options.session.host);
    this.isAlive = options.isAlive ?? processIsAlive;
    this.sessionOf = options.sessionOf;
    this.lastCallOf = options.lastCallOf;
    this.tidy = options.clearStaleClaims ?? true;
    this.now = options.now ?? (() => new Date());
    this.actor = options.from ? "AI" : (options.actor ?? (options.session.id === "dashboard" ? "Developer" : "AI"));
    this.unsafe =
      options.unsafe ?? ((root) => unsafeRoot(root, { home: homedir(), systemRoot: process.env.SystemRoot, platform: process.platform }));
    this.from = options.from?.trim() || undefined;
    this.rename = options.rename ?? renameSync;
    this.git = options.git ?? realGit;
    this.history = options.history ?? (() => SETTINGS_DEFAULTS.history);
    this.claims = options.claims ?? (() => SETTINGS_DEFAULTS.claims);
    this.archive = options.archive ?? (() => ({ enabled: true, afterDays: 30 }));
  }

  /**
   * Another project's plan, to change from this one: what changes there is marked as coming from
   * `from` (this project's name). The folder must already have a .progressor/ (see resolveProject).
   * Without `from` the chat has no project of its own (its folder is not known), so this is the one it
   * works on and nothing is marked.
   */
  elsewhere(root: string, from: string | undefined): Project {
    return new Project({
      root,
      session: this.session,
      isAlive: this.isAlive,
      sessionOf: this.sessionOf,
      now: this.now,
      unsafe: this.unsafe,
      clearStaleClaims: false,
      ...(from ? { from } : {}),
      history: this.history,
    });
  }

  /** The `updated from` mark for a change made now, when this is another project's plan. */
  private origin(): Origin | undefined {
    return this.from ? { project: this.from, at: this.now().toISOString() } : undefined;
  }

  /** The project folder; progress lives in `<root>/.progressor`. */
  get root(): string {
    return this.folder;
  }

  /** Switches to another project folder, once the app has said which folder it has open. */
  moveTo(root: string): void {
    this.folder = root;
  }

  // --- files ---------------------------------------------------------------

  private path(...parts: string[]): string {
    return join(this.root, PROGRESSOR_DIR, ...parts);
  }

  /** Path of a Plan File relative to the project root, using forward slashes. */
  planFilePath(goalId: string): string {
    return `${PROGRESSOR_DIR}/goals/${goalId}.md`;
  }

  /**
   * Each file's text as last read, kept until its size or modified time changes: the dashboard reads
   * the same plan files on every request, and a stat is much cheaper than a read. A change by another
   * process changes the modified time, so it shows at once.
   */
  private readText(path: string): string | undefined {
    return readKept(path);
  }

  // --- history -------------------------------------------------------------

  /** A plan file's path relative to .progressor/ when the history keeps it, else undefined. */
  private trackedName(path: string): string | undefined {
    const base = join(this.root, PROGRESSOR_DIR);
    if (!path.startsWith(base)) return undefined;
    const rel = path.slice(base.length + 1).replace(/\\/g, "/");
    return tracked(rel) ? rel : undefined;
  }

  /** Notes a plan file's text before its first write in the open transaction. */
  private journalBefore(path: string): void {
    if (!this.journal) return;
    const rel = this.trackedName(path);
    if (rel !== undefined && !this.journal.files.has(rel)) this.journal.files.set(rel, this.readText(path) ?? null);
  }

  /**
   * Runs `body` holding the plan's lock (lock.ts) as one change in the plan's history: every plan file
   * it writes is noted before its first write, and when it ends the change is saved as one entry (if
   * anything changed and history is on). A transaction inside another joins it, so a tool that calls
   * another makes one entry. `label` says what the change is: a tool's name, or what the Developer did
   * on the dashboard; who made it is this Project's actor. A body that throws still records what it
   * wrote before it failed.
   */
  transaction<T>(label: string, body: () => T): T {
    return withLock(this.root, () => this.inTransaction(label, body));
  }

  /**
   * Like transaction, but waits for another process's hold without blocking this one, so the
   * dashboard's server keeps answering while it waits. `body` itself runs in one go.
   */
  transactionAsync<T>(label: string, body: () => T): Promise<T> {
    return withLockAsync(this.root, () => this.inTransaction(label, body));
  }

  private inTransaction<T>(label: string, body: () => T): T {
    if (this.journal) return body();
    if (label !== "check-up") this.sweepTemps(); // the health check removes them itself, and says so
    this.journal = { label, files: new Map() };
    try {
      return body();
    } finally {
      try {
        this.commit();
      } finally {
        this.journal = undefined;
      }
    }
  }

  /**
   * Before the plan's first write in this Session: runs the plan format's upgrade Tasks (planFormat.ts),
   * keeping their backups out of git. Every write refuses a plan written by a newer Progressor.
   */
  private upgradeFormat(): void {
    const dir = join(this.root, PROGRESSOR_DIR);
    const note = formatNote(dir);
    if (note) throw new Error(note);
    if (this.upgraded) return;
    this.upgraded = true;
    const done = upgradePlan(dir, { now: this.now() });
    if (done.backup) this.ignoreLocal(BACKUPS_DIR, "Copies of the plan from before a Progressor update changed it stay on this computer");
  }

  /** A warning for the AI when the plan was written by a newer Progressor, else undefined. */
  formatNote(): string | undefined {
    return formatNote(join(this.root, PROGRESSOR_DIR));
  }

  /** Once per Session: removes half-written `.pid.tmp` saves left by a process that was killed mid-save. */
  private sweepTemps(): void {
    if (this.swept) return;
    this.swept = true;
    sweepTempFiles(join(this.root, PROGRESSOR_DIR), this.isAlive);
  }

  /** The history folder, `.progressor/history/`. */
  get historyDir(): string {
    return this.path(HISTORY_DIR);
  }

  /**
   * Saves what the open transaction changed so far as one history entry and starts noting afresh.
   * Files written back to what they were are left out; nothing is saved when nothing changed or
   * history is off. Never fails the change itself.
   */
  private commit(restores?: string): HistoryItem | undefined {
    const journal = this.journal;
    if (!journal || journal.files.size === 0) return undefined;
    const files: Record<string, string | null> = {};
    for (const [rel, before] of journal.files) if ((this.readText(this.path(rel)) ?? null) !== before) files[rel] = before;
    journal.files = new Map();
    if (Object.keys(files).length === 0) return undefined;
    try {
      const settings = this.history(this.root);
      if (!settings.enabled) return undefined;
      this.ignoreLocal(HISTORY_DIR, "The plan's history, for undoing changes, stays on this computer");
      return recordEntry(this.historyDir, { at: this.now(), actor: this.actor, label: journal.label, files, ...(restores ? { restores } : {}) }, settings);
    } catch {
      return undefined; // the change is made; only its undo is lost
    }
  }

  /**
   * Goes back to before a change in the plan's history: every plan file that change or a later one
   * touched gets back the text it had before. Talk, pictures and attachments are not touched. The
   * going-back is itself one history entry, so it is undone the same way. Claims of Sessions that have
   * ended are cleared afterwards, as reading the status does.
   */
  restoreHistory(id: string): Restored {
    return this.transaction("plan_history", () => {
      const { item, undone, files } = restorePlan(this.historyDir, id);
      this.commit(); // what the call changed before this is its own entry
      const journal = this.journal!;
      const outer = journal.label;
      journal.label = `Went back to before: ${item.label}`;
      try {
        const changed: string[] = [];
        for (const [rel, before] of files) {
          const path = this.path(rel);
          if ((this.readText(path) ?? null) === before) continue;
          if (before === null) {
            this.journalBefore(path);
            rmSync(path, { force: true });
          } else this.writeText(path, before);
          changed.push(rel);
        }
        this.clearEndedClaims();
        return { item, undone, files: changed, entry: this.commit(id) };
      } finally {
        journal.label = outer;
      }
    });
  }

  /** What one history entry changed, file by file; undefined when there is no such entry. */
  historyChanges(id: string) {
    return entryChanges(this.historyDir, id, (rel) => this.readText(this.path(rel)));
  }

  /**
   * Clears the Claims of Sessions that have ended, also for a reader that is not a Session (the
   * dashboard), which then counts no Claim as its own, so it never clears a live Session's Claim.
   */
  clearEndedClaims(): string[] {
    const roadmap = this.roadmap();
    const self = this.tidy ? this.session : undefined;
    const ended = roadmap.goals.filter(
      (g) =>
        g.claim &&
        g.claim.session !== this.session.id &&
        !claimMayBeLive(g.claim, {
          isAlive: this.isAlive,
          sessionOf: this.sessionOf,
          ...(self ? { self } : {}),
          lastActive: this.lastActive(g, g.claim),
          now: this.now().getTime(),
          idleMs: this.idleMs(),
          host: this.host,
        }),
    );
    if (ended.length === 0) return [];
    for (const g of ended) roadmap.setClaim(g.id, undefined);
    this.saveRoadmap(roadmap);
    return ended.map((g) => g.id);
  }

  // --- health check ------------------------------------------------------------

  /** The last health check (checkup.ts), kept on this computer for the dashboard. */
  get checkupFile(): string {
    return this.path("checkup", "last.json");
  }

  /** Keeps the last health check's result (git-ignored). */
  saveCheckup(text: string): void {
    this.ignoreLocal("checkup", "The last health check stays on this computer");
    mkdirSync(this.path("checkup"), { recursive: true });
    this.writeText(this.checkupFile, text);
  }

  // --- handoffs -------------------------------------------------------------

  /** The handoffs folder, `.progressor/handoffs/` (handoff.ts); it follows the plan's own git rule. */
  get handoffsDir(): string {
    return this.path("handoffs");
  }

  /** Saves one handoff file; noted in the history like any plan write. */
  saveHandoffFile(file: string, text: string): void {
    mkdirSync(this.handoffsDir, { recursive: true });
    this.writeText(this.path("handoffs", file), text);
  }

  // --- reports on a Task ---------------------------------------------------------

  private worktree: string | undefined;

  /** The folder this chat was started in when it is a git worktree of the project (a subagent chat). */
  get worktreeFolder(): string | undefined {
    return this.worktree;
  }

  setWorktree(folder: string | undefined): void {
    this.worktree = folder;
  }

  /** A goal's reports folder, `.progressor/reports/<goal>/` (reports.ts); `make` false only names it. */
  reportsDir(goalId: string, make = true): string {
    const dir = this.path("reports", goalId);
    if (make) mkdirSync(dir, { recursive: true });
    return dir;
  }

  /** Saves one report file; noted in the history like any plan write, and under the plan's own git rule. */
  saveReportFile(goalId: string, file: string, text: string): void {
    this.writeText(join(this.reportsDir(goalId), file), text);
  }

  removeReportFile(goalId: string, file: string): void {
    rmSync(join(this.reportsDir(goalId, false), file), { force: true });
  }

  /** Removes an old handoff the settings no longer keep. */
  removeHandoffFile(file: string): void {
    rmSync(this.path("handoffs", file), { force: true });
  }

  /** The commits since `since` (an ISO time) that touch `files`, with the files each changed; undefined without git. */
  commitFiles(files: string[], since: string): CommitFiles[] | undefined {
    return this.git.commitFiles?.(this.root, since, files);
  }

  /** The commits in a range, for a handoff (gitFacts.ts); undefined without git. */
  gitRange(range: GitRange, max: number): { total: number; lines: string[]; files: string[] } | undefined {
    return this.git.range?.(this.root, range, max);
  }

  /** When a commit was made; undefined when git doesn't know it. */
  gitTimeOf(ref: string): string | undefined {
    return this.git.timeOf?.(this.root, ref);
  }

  /** Puts a plan file's text back as given (a health check repair); noted in the history like any write. */
  rewritePlanFile(rel: string, text: string): void {
    this.writeText(this.path(...rel.split("/")), text);
  }

  private writeText(path: string, text: string): void {
    if (this.from && !existsSync(join(this.root, PROGRESSOR_DIR)))
      throw new Error(`${this.root} has no Progressor plan, and a plan is never started from another project.`);
    const starting = !existsSync(join(this.root, PROGRESSOR_DIR));
    // The home folder's .progressor is Progressor's own folder (the project list), never a plan.
    if (starting || resolve(this.root) === resolve(homedir())) {
      const why = this.unsafe(this.root);
      if (why)
        throw new Error(
          `Progressor will not start a plan in ${this.root}: ${why}, so the app most likely started Progressor outside the project. ` +
            "Pass project (the project's folder, or its name on the dashboard) to this tool, or open the project's folder in the app, or set PROGRESSOR_ROOT to it in Progressor's MCP settings, then try again.",
        );
    }
    if (!starting) this.upgradeFormat();
    this.journalBefore(path);
    mkdirSync(dirname(path), { recursive: true });
    if (starting) {
      writeFileSync(join(this.root, PROGRESSOR_DIR, ".gitignore"), PRIVATE_GITIGNORE);
      writeFileSync(join(this.root, PROGRESSOR_DIR, FORMAT_FILE), `Progressor plan format: ${PLAN_FORMAT}
`);
    }
    const tmp = `${path}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, text);
      // On Windows another program (a virus scanner, an editor) can hold the file for a moment.
      for (let attempt = 1; ; attempt++) {
        try {
          this.rename(tmp, path);
          return;
        } catch (e) {
          if (!RETRY_CODES.includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
          if (attempt >= RENAME_TRIES) break;
          pause(attempt * 20);
        }
      }
      writeFileSync(path, text);
    } finally {
      rmSync(tmp, { force: true });
      // This process's own write: drop what is kept for the file, since a same-size write in the same
      // millisecond (- [ ] to - [-]) leaves its size and modified time as they were.
      forget(path);
      settledVerdicts.delete(path);
    }
  }

  /** The error for a file that is not a Progressor file, so a tool never reads it as empty and writes over it. */
  private damaged(file: string, why: string): Error {
    return new Error(
      `\`${PROGRESSOR_DIR}/${file}\` could not be read as a Progressor plan (${why}), so it was not changed. ` +
        `Fix the file (git can restore it: \`git checkout -- ${PROGRESSOR_DIR}/${file}\`), then try again.`,
    );
  }

  /**
   * The Goals a Session holds, from the Roadmap's claims alone. The dashboard asks this every few
   * seconds for each chat, so the claims are kept until the file changes.
   */
  goalsHeldBy(session: string): { id: string; title: string }[] {
    const st = statSync(this.path(ROADMAP_FILE), { throwIfNoEntry: false });
    const key = st ? `${st.mtimeMs}-${st.size}` : "";
    if (this.heldClaims?.key !== key)
      this.heldClaims = { key, goals: this.roadmap().goals.flatMap((g) => (g.claim ? [{ session: g.claim.session, id: g.id, title: g.title }] : [])) };
    return this.heldClaims.goals.filter((g) => g.session === session).map(({ id, title }) => ({ id, title }));
  }
  private heldClaims: { key: string; goals: { session: string; id: string; title: string }[] } | undefined;

  roadmap(): Roadmap {
    const text = this.readText(this.path(ROADMAP_FILE)) ?? "";
    const doc = parseMarkdown(text);
    if (hasBody(doc) && ![GOALS, IDEAS, STANDING_INSTRUCTIONS].some((name) => findSection(doc, name) >= 0))
      throw this.damaged(ROADMAP_FILE, "it has no Goals section");
    return this.settleBuilt(new Roadmap(doc));
  }

  /**
   * A Goal left paused (a chat ended or let it go) with every Task done, released or dropped and no
   * Detour open is not part-way: it is built. It reads as waiting on the Developer's tests while one
   * is unmarked, and as finished when there is nothing to try. Only how it is read changes.
   */
  private settleBuilt(roadmap: Roadmap): Roadmap {
    for (const g of roadmap.goals) {
      if (g.status !== "paused") continue;
      try {
        const file = this.path("goals", `${g.id}.md`);
        const st = statSync(file, { throwIfNoEntry: false });
        const kept = st?.isFile() ? settledVerdicts.get(file) : undefined;
        let verdict: "testing" | "done" | null;
        if (kept && kept.mtimeMs === st!.mtimeMs && kept.size === st!.size) verdict = kept.verdict;
        else {
          const text = this.readText(file) ?? this.archivedEntry(g.id)?.goal.text;
          if (text === undefined) continue;
          const plan = new PlanFile(g.id, parseMarkdown(text));
          verdict = plan.tasks.length === 0 || plan.openDetour || !plan.tasks.every((t) => FINISHED.includes(t.status)) ? null : plan.handTests.some((h) => h.result === "pending") ? "testing" : "done";
          // only what a file said is kept (not what an archive said), until the file changes
          if (st?.isFile()) {
            if (settledVerdicts.size >= SETTLED_KEEP) settledVerdicts.clear();
            settledVerdicts.set(file, { mtimeMs: st.mtimeMs, size: st.size, verdict });
          }
        }
        if (verdict) roadmap.settle(g.id, verdict);
      } catch {
        // an unreadable plan file keeps the Goal as the roadmap says
      }
    }
    return roadmap;
  }

  /**
   * The minutes of a stretch in which the AI was replying here (the cost book's reply marks, with the
   * usual 20-minute gaps allowed), for a Task's clock (planFile.ts workedMinutes). With no marks the
   * hooks never counted, so nothing says: undefined. Marks but none in the stretch: the clock gets
   * 20 minutes, not the whole night.
   */
  private workedMinutes = (from: number, to: number): number | undefined => {
    try {
      const marks = this.costBook().active;
      if (!marks || marks.length === 0) return undefined;
      const worked = activeMinutes([[from, to]], marks);
      return worked > 0 ? worked : Math.min(Math.round((to - from) / 60_000), IDLE_MS / 60_000);
    } catch {
      return undefined;
    }
  };

  plan(goalId: string): PlanFile {
    const text = this.readText(this.path("goals", `${goalId}.md`)) ?? this.archivedEntry(goalId)?.goal.text;
    let plan: PlanFile;
    if (text !== undefined) {
      const doc = parseMarkdown(text);
      if (hasBody(doc) && findSection(doc, TASKS) < 0 && !doc.blocks.some((b) => b.type === "item"))
        throw this.damaged(`goals/${goalId}.md`, "it has no Tasks section");
      plan = new PlanFile(goalId, doc);
    } else {
      const goal = this.roadmap().goal(goalId);
      if (!goal) throw new Error(`No Goal ${goalId} on the Roadmap.`);
      plan = newPlanFile(goalId, goal.title);
    }
    plan.now = this.now;
    plan.workedMinutes = this.workedMinutes;
    return plan;
  }

  /**
   * A Goal's talk with the Developer (messages and questions), kept in `.progressor/talk/<goal>.md`
   * apart from the Plan File, because the Plan Files are usually committed and what people type to
   * their AI should not end up in git. Read with the same parser; it has no Tasks.
   */
  talk(goalId: string, goalTitle?: string): PlanFile {
    const text = this.readText(this.path(TALK_DIR, `${goalId}.md`));
    // The roadmap is read for the title only when there is no talk file yet, and the caller didn't give it.
    const title = () => (goalId === PROJECT_TALK ? "The whole project" : (goalTitle ?? this.roadmap().goal(goalId)?.title ?? goalId));
    const talk = parsePlanFile(text ?? `# ${title()}: talk with the Developer\n`, goalId);
    talk.now = this.now;
    return talk;
  }

  /** How many of the AI's questions about a goal are still open; a goal nobody talked about has none (and costs no roadmap read). */
  openQuestions(goalId: string): number {
    if (this.readText(this.path(TALK_DIR, `${goalId}.md`)) === undefined) return 0;
    return this.talk(goalId).questions.filter((q) => q.state === "open").length;
  }

  private saveTalk(talk: PlanFile): void {
    talk.assignMissingIds();
    this.ignoreLocal(TALK_DIR, "What you and your AI say on the dashboard stays on this computer");
    this.writeText(this.path(TALK_DIR, `${talk.goalId}.md`), talk.toString());
  }

  // --- cost ---------------------------------------------------------------------

  /** How many tokens each goal and Task used (cost.ts); empty until a hook has read a transcript. */
  costBook(): CostBook {
    return readBook(this.path(COST_DIR, COST_FILE));
  }

  /**
   * The AI's reply times (5-minute marks) from the cost book. A book from before they were kept has
   * them read back from its chats once (pastActivity) and saved, so the first look is already right.
   */
  private replyActivity(): number[] {
    const book = this.costBook();
    if (book.active) return book.active;
    const past = pastActivity(book);
    if (!past || Object.keys(book.chats).length === 0) return past ?? [];
    try {
      withLock(
        this.root,
        () => {
          const now = this.costBook();
          if (now.active) return;
          now.active = past;
          writeBook(this.path(COST_DIR, COST_FILE), now);
        },
        { timeoutMs: 1000 },
      );
    } catch {
      // a busy plan: saved another time
    }
    return past;
  }

  /**
   * Tokens used each day (local day "2026-11-30" to total), from the cost book. A book from before they
   * were kept has them read back from its chats once (pastDaily) and saved.
   */
  dailyTokens(): Record<string, number> {
    const book = this.costBook();
    if (book.daily) return book.daily;
    const past = pastDaily(book);
    if (!past || Object.keys(book.chats).length === 0) return past ?? {};
    try {
      withLock(
        this.root,
        () => {
          const now = this.costBook();
          if (now.daily) return;
          now.daily = past;
          writeBook(this.path(COST_DIR, COST_FILE), now);
        },
        { timeoutMs: 1000 },
      );
    } catch {
      // a busy plan: saved another time
    }
    return past;
  }

  /**
   * Every sign that work was going on in this project, as ms times, sorted: the AI's replies (5-minute
   * marks the hooks keep), the plan's history, and when goals, Tasks, decisions, notes and manual tests
   * were added, started, changed or finished. Time worked counts only time near these (stats.ts).
   */
  activity(): number[] {
    const times: number[] = [];
    // Dates the plan stamps on its own pages; kept apart so those made by Progressor itself can go.
    const stamps: number[] = [];
    const add = (s: string | undefined) => {
      const ms = s ? Date.parse(s) : NaN;
      if (!Number.isNaN(ms)) stamps.push(ms);
    };
    // What a status call changes by itself (routines, repeating goals, stale claims, subagent states) is
    // no sign that anyone was working: it happens when a chat opens or the dashboard starts.
    const automatic: number[] = [];
    try {
      times.push(...this.replyActivity());
    } catch {
      // no marks from replies
    }
    try {
      for (const h of listHistory(this.historyDir)) {
        if (AUTOMATIC_LABELS.has(h.label)) automatic.push(Date.parse(h.at));
        else add(h.at);
      }
    } catch {
      // no history
    }
    for (const g of this.roadmap().goals) {
      add(g.added?.at);
      add(g.updated?.at);
      let plan;
      try {
        plan = this.plan(g.id);
      } catch {
        continue;
      }
      for (const t of plan.tasks) [t.added?.at, t.updated?.at, t.startedAt, t.finishedAt].forEach(add);
      for (const item of [...plan.decisions, ...plan.notes, ...plan.handTests] as { added?: { at: string }; updated?: { at: string } }[]) {
        add(item.added?.at);
        add(item.updated?.at);
      }
    }
    // the pages a housekeeping change stamped carry the same moment as its history entry
    const own = (ms: number) => automatic.some((x) => Math.abs(x - ms) <= 2000);
    times.push(...stamps.filter((ms) => !own(ms)));
    return times.sort((a, b) => a - b);
  }

  /**
   * Adds what is new in a chat's transcript to the cost book (the hooks call it on each message). Under
   * the plan's lock but not a plan change: no history entry. Never throws: counting must not get in the way.
   */
  collectCost(transcript: string, fallback?: CostFallback): void {
    try {
      // reply times from before they were kept, read back once outside the lock (pastActivity)
      let past: number[] | undefined;
      let pastDays: Record<string, number> | undefined;
      try {
        const old = this.costBook();
        // Nothing new since the last message (say, the prompt right after a reply's Stop hook): no lock
        // and no write, so the dashboard has nothing to refresh either.
        if (old.active && old.daily && !chatHasNews(old, transcript)) return;
        past = pastActivity(old);
        pastDays = pastDaily(old);
      } catch {
        past = undefined;
      }
      withLock(
        this.root,
        () => {
          const book = this.costBook();
          const before = JSON.stringify(book);
          book.active ??= past ?? [];
          book.daily ??= pastDays ?? {};
          collectChat(book, transcript, fallback);
          pruneBook(book, this.now().getTime());
          // Another hook may have read the same lines first.
          if (JSON.stringify(book) !== before) writeBook(this.path(COST_DIR, COST_FILE), book);
          this.ignoreLocal(COST_DIR, "How many tokens each goal used, counted on this computer");
        },
        { timeoutMs: 1000 },
      );
    } catch {
      // a busy plan skips this count; the next message reads the same lines
    }
  }

  /** Whether the plan is kept on this computer (private) or in git for the team (shared); see sharing.ts. */
  sharing(): Sharing {
    return sharingOf(this.readText(this.path(".gitignore")));
  }

  /** Switches the plan between private and shared by rewriting `.progressor/.gitignore`; never starts a plan. */
  setSharing(want: Sharing): Sharing {
    if (!existsSync(join(this.root, PROGRESSOR_DIR))) throw new Error(`${this.root} has no plan yet, so there is nothing to share. Plan a Goal first.`);
    return this.transaction(want === "shared" ? "Share the plan" : "Keep the plan private", () => {
      const file = this.path(".gitignore");
      const now = this.readText(file);
      const text = gitignoreFor(want, now);
      if (text !== now) this.writeText(file, text);
      return want;
    });
  }

  /** Makes sure `.progressor/.gitignore` keeps a folder out of git (each added once, to whatever is there). */
  private ignoreLocal(dir: string, comment: string): void {
    const file = this.path(".gitignore");
    const now = this.readText(file) ?? "";
    if (new RegExp(`^/?${dir}/?\\s*$`, "m").test(now)) return;
    const entry = `# ${comment}\n${dir}/\n`;
    this.writeText(file, now.trim() ? `${now.replace(/\n*$/, "\n")}\n${entry}` : entry);
  }

  // --- pictures ------------------------------------------------------------------------

  /** A Goal's pictures, in the order they were attached. */
  pictures(goalId: string): Picture[] {
    const text = this.readText(this.path(PICTURES_DIR, goalId, "index.json"));
    if (!text) return [];
    try {
      const list: unknown = JSON.parse(text);
      return Array.isArray(list) ? (list as Picture[]) : [];
    } catch {
      return [];
    }
  }

  /** The stored file of a picture the Goal lists, found by its stored name; undefined for anything else (a path is never built from the name alone). */
  pictureFile(goalId: string, file: string): { path: string; mime: string } | undefined {
    if (!this.roadmap().goal(goalId)) return undefined;
    const listed = this.pictures(goalId).find((p) => p.file === file);
    if (!listed) return undefined;
    const type = PICTURE_TYPES[extname(listed.file)];
    const path = this.path(PICTURES_DIR, goalId, listed.file);
    return type && existsSync(path) ? { path, mime: type.mime } : undefined;
  }

  /**
   * Shows the Developer a screenshot or recording: copies the file (never moves it) into
   * `.progressor/pictures/<goal>/` under a safe name (p3.png) and lists it. `source` is a path,
   * absolute or from the project root.
   */
  attachPicture(source: string, caption: string, about: { task?: string; handTest?: string } = {}, goalId?: string, anyGoal = false): Picture {
    const { goal, plan } = anyGoal ? this.goalAndPlan(goalId ?? this.requireClaim().goal.id) : this.annotatable(goalId);
    const words = cutText(caption, MAX_CAPTION);
    if (!words) throw new Error("A picture needs a caption: say in a few words what it shows.");
    if (about.task && !plan.task(about.task)) throw new Error(`No Task ${about.task} in Goal ${goal.id}.`);
    if (about.handTest && !plan.handTest(about.handTest)) throw new Error(`No manual test ${about.handTest} in Goal ${goal.id}.`);
    const from = isAbsolute(source) ? source : resolve(this.root, source);
    const ext = extname(from).toLowerCase();
    const type = PICTURE_TYPES[ext];
    if (!type) throw new Error(`${ext || "That file"} cannot be attached; use ${Object.keys(PICTURE_TYPES).join(", ")}.`);
    let size: number;
    try {
      const info = statSync(from);
      if (!info.isFile()) throw new Error("not a file");
      size = info.size;
    } catch {
      throw new Error(`There is no file at ${from}.`);
    }
    if (size > MAX_PICTURE_BYTES) throw new Error(`That file is ${Math.ceil(size / 1024 / 1024)} MB; the limit is ${MAX_PICTURE_BYTES / 1024 / 1024} MB.`);
    return this.storePicture(goal.id, ext, words, about, (path) => copyFileSync(from, path));
  }

  /** Lists a goal's next picture (p1, p2, ...) and writes its file with `write`. */
  private storePicture(goalId: string, ext: string, caption: string, about: { task?: string; handTest?: string; byDeveloper?: boolean }, write: (path: string) => void): Picture {
    const type = PICTURE_TYPES[ext]!;
    const list = this.pictures(goalId);
    const next = list.reduce((n, p) => Math.max(n, Number(/^p(\d+)$/.exec(p.id)?.[1] ?? 0)), 0) + 1;
    const picture: Picture = { id: `p${next}`, file: `p${next}${ext}`, caption, kind: type.kind, addedAt: this.now().toISOString() };
    if (about.task) picture.task = about.task;
    if (about.handTest) picture.handTest = about.handTest;
    if (about.byDeveloper) picture.byDeveloper = true;
    this.ignoreLocal(PICTURES_DIR, "Screenshots and recordings your AI shows you stay on this computer");
    const dir = this.path(PICTURES_DIR, goalId);
    mkdirSync(dir, { recursive: true });
    write(join(dir, picture.file));
    this.writeText(join(dir, "index.json"), `${JSON.stringify([...list, picture], null, 2)}\n`);
    return picture;
  }

  /** The ID of the Goal a tool means: the one named, or the only one this Session holds. */
  goalIdFor(goalId?: string): string {
    return this.requireClaim(goalId, undefined, false).goal.id;
  }

  /**
   * The Goal an annotation (manual test, decision, picture) is for. A named Goal is used as it is, claimed or not, finished
   * or not, without claiming it; with no Goal named it is the one this Session holds. Another project's plan keeps
   * the stricter rules of `changeable`.
   */
  private annotatable(goalId?: string): { goal: Goal; plan: PlanFile } {
    if (goalId !== undefined && !this.from) return this.goalAndPlan(goalId);
    return this.requireClaim(goalId);
  }

  /** Any Goal on the Roadmap that is not dropped, with its plan, whether or not a chat holds it. */
  private goalAndPlan(goalId: string) {
    const goal = this.roadmap().goal(goalId);
    if (!goal) throw new Error(`No Goal ${goalId} on the Roadmap.`);
    if (goal.status === "dropped") throw new Error(`Goal ${goalId} is dropped; nothing can be added to it.`);
    const plan = this.plan(goalId);
    plan.assignMissingIds();
    return { goal, plan };
  }

  /**
   * A screenshot the Developer adds on the dashboard to a manual test (pasted or picked), whether or not a
   * chat holds the goal: kept with the goal's pictures under a safe name, tied to the manual test.
   */
  addHandTestPicture(goalId: string, testId: string, name: string, data: Buffer): Picture {
    const goal = this.roadmap().goal(goalId);
    if (!goal) throw new Error(`No Goal ${goalId} on the Roadmap.`);
    if (goal.status === "dropped") throw new Error(`Goal ${goal.id} is dropped; nothing can be added to it.`);
    const plan = this.plan(goal.id);
    plan.assignMissingIds();
    if (!plan.handTest(testId)) throw new Error(`No manual test ${testId} in Goal ${goal.id}.`);
    const original = name.split(/[\\/]/).pop()?.trim() || "screenshot.png";
    const ext = extname(original).toLowerCase();
    if (!PICTURE_TYPES[ext]) throw new Error(`${ext || "That file"} cannot be added; use ${Object.keys(PICTURE_TYPES).join(", ")}.`);
    if (data.length === 0) throw new Error("That file is empty.");
    if (data.length > MAX_PICTURE_BYTES) throw new Error(`That file is ${Math.ceil(data.length / 1024 / 1024)} MB; the limit is ${MAX_PICTURE_BYTES / 1024 / 1024} MB.`);
    return this.storePicture(goal.id, ext, cutText(original.slice(0, original.length - ext.length), MAX_CAPTION) || "Screenshot", { handTest: testId, byDeveloper: true }, (path) => writeFileSync(path, data));
  }

  /** Takes a picture back: removes its entry and its stored file. */
  removePicture(id: string, goalId?: string): Picture {
    const { goal } = this.annotatable(goalId);
    const list = this.pictures(goal.id);
    const picture = list.find((p) => p.id === id);
    if (!picture) throw new Error(`No picture ${id} in Goal ${goal.id}.`);
    this.writeText(this.path(PICTURES_DIR, goal.id, "index.json"), `${JSON.stringify(list.filter((p) => p !== picture), null, 2)}\n`);
    rmSync(this.path(PICTURES_DIR, goal.id, picture.file), { force: true });
    return picture;
  }

  private saveRoadmap(roadmap: Roadmap): void {
    roadmap.assignMissingIds();
    const file = this.path(ROADMAP_FILE);
    this.writeText(file, stampDates(roadmap.toString(), this.readText(file), ROADMAP_DATES, this.now(), this.actor));
  }

  /**
   * Saves a new Goal's plan file first, then the Roadmap that lists it, so a save that fails part-way
   * never leaves a listed Goal with no Tasks. If the Roadmap cannot be saved, the plan file is taken back.
   */
  private saveNewGoal(roadmap: Roadmap, plan: PlanFile): void {
    const file = this.path("goals", `${plan.goalId}.md`);
    const existed = existsSync(file);
    this.savePlan(plan);
    try {
      this.saveRoadmap(roadmap);
    } catch (e) {
      if (!existed) rmSync(file, { force: true });
      throw e;
    }
  }

  // --- archive (archive.ts) -------------------------------------------------

  /** The archive files, oldest year first. */
  private archiveFiles(): string[] {
    try {
      return readdirSync(this.path(ARCHIVE_DIR)).filter(isArchiveFile).sort();
    } catch {
      return []; // no archive yet
    }
  }

  private archiveGoals(file: string): ArchivedGoal[] {
    const path = this.path(ARCHIVE_DIR, file);
    const text = this.readText(path);
    return text === undefined ? [] : parseArchive(text);
  }

  /** Where each goal is in an archive file, without its text. */
  private archivePlaces(file: string): ArchivedPlace[] {
    const path = this.path(ARCHIVE_DIR, file);
    const st = statSync(path, { throwIfNoEntry: false });
    if (!st) {
      archivePlaces.delete(path);
      return [];
    }
    const kept = archivePlaces.get(path);
    if (kept && kept.mtimeMs === st.mtimeMs && kept.size === st.size) return kept.places;
    const places = indexArchive(this.readText(path) ?? "");
    archivePlaces.delete(path);
    archivePlaces.set(path, { mtimeMs: st.mtimeMs, size: st.size, places });
    if (archivePlaces.size > ARCHIVES_KEEP) archivePlaces.delete(archivePlaces.keys().next().value!);
    return places;
  }

  private archivedEntry(goalId: string): { file: string; goal: ArchivedGoal } | undefined {
    for (const file of this.archiveFiles()) {
      const place = this.archivePlaces(file).find((p) => p.id === goalId);
      const text = place && this.readText(this.path(ARCHIVE_DIR, file));
      if (!place || text === undefined) continue;
      // the file may have been written again since the places were worked out: then it is gone through afresh
      const right = text.slice(Math.max(0, place.start - goalId.length - 80), place.start).includes(`<!-- archived goal: ${goalId} |`);
      const goal = right ? archivedAtPlace(text, place) : parseArchive(text).find((g) => g.id === goalId);
      if (goal) return { file, goal };
    }
    return undefined;
  }

  /** Takes a goal out of its archive file (the file goes when it is empty); true when it was there. */
  private removeFromArchive(goalId: string): boolean {
    const found = this.archivedEntry(goalId);
    if (!found) return false;
    const path = this.path(ARCHIVE_DIR, found.file);
    const rest = this.archiveGoals(found.file).filter((g) => g.id !== goalId);
    if (rest.length === 0) rmSync(path, { force: true });
    else this.writeText(path, formatArchive(Number(found.file.slice(0, 4)), rest));
    archivePlaces.delete(path);
    return true;
  }

  /** The goals whose plan files are in the archive, with the year file each is in. */
  archivedGoals(): { id: string; year: number; archivedAt: string }[] {
    return this.archiveFiles().flatMap((file) => this.archivePlaces(file).map((g) => ({ id: g.id, year: Number(file.slice(0, 4)), archivedAt: g.archivedAt })));
  }

  /** Puts an archived goal's plan file back into goals/; false when it was not archived. */
  unarchiveGoal(goalId: string): boolean {
    return this.transaction("unarchive", () => {
      const found = this.archivedEntry(goalId);
      if (!found) return false;
      const file = this.path("goals", `${goalId}.md`);
      if (!existsSync(file)) this.writeText(file, found.goal.text);
      this.removeFromArchive(goalId);
      return true;
    });
  }

  /**
   * Moves the plan files of goals finished more than `afterDays` ago (30 unless given) into the
   * archive, and returns their IDs. A goal still held, with a Task open, a Detour open or a hand
   * test unmarked stays. Safe to run any time; the Roadmap line stays, so nothing else changes.
   */
  archiveFinished(options: { afterDays?: number } = {}): string[] {
    const afterDays = options.afterDays ?? this.archive(this.root).afterDays;
    const cutoff = this.now().getTime() - afterDays * 86_400_000;
    const moved: string[] = [];
    const byYear = new Map<number, ArchivedGoal[]>();
    return this.transaction("archive", () => {
      const roadmap = this.roadmap();
      for (const g of roadmap.goals) {
        if (g.status !== "done" || g.claim) continue;
        const file = this.path("goals", `${g.id}.md`);
        const text = this.readText(file);
        if (text === undefined) continue;
        let plan: PlanFile;
        try {
          plan = new PlanFile(g.id, parseMarkdown(text));
        } catch {
          continue;
        }
        if (plan.tasks.length === 0 || plan.openDetour || !plan.tasks.every((t) => FINISHED.includes(t.status)) || plan.handTests.some((h) => h.result === "pending")) continue;
        const times = plan.tasks.flatMap((t) => (t.finishedAt ? [Date.parse(t.finishedAt)] : [])).filter(Number.isFinite);
        const finished = times.length > 0 ? Math.max(...times) : g.updated?.at ? Date.parse(g.updated.at) : NaN;
        if (!Number.isFinite(finished) || finished > cutoff) continue;
        const year = new Date(finished).getUTCFullYear();
        const going = byYear.get(year) ?? [];
        going.push({ id: g.id, archivedAt: this.now().toISOString(), text });
        byYear.set(year, going);
        moved.push(g.id);
      }
      // each year's file is written once, however many goals move, and before any plan file goes
      for (const [year, going] of byYear) {
        const goals = going.reduce(withGoal, this.archiveGoals(archiveFileName(year)));
        this.writeText(this.path(ARCHIVE_DIR, archiveFileName(year)), formatArchive(year, goals));
      }
      for (const id of moved) {
        const file = this.path("goals", `${id}.md`);
        this.journalBefore(file);
        rmSync(file, { force: true });
      }
      return moved;
    });
  }

  private savePlan(plan: PlanFile): void {
    plan.assignMissingIds();
    const file = this.path("goals", `${plan.goalId}.md`);
    // a change to an archived goal brings it back into goals/ (the live file wins from now on)
    if (!existsSync(file)) this.removeFromArchive(plan.goalId);
    this.writeText(file, stampDates(plan.toString(), this.readText(file), PLAN_DATES, this.now(), this.actor));
  }

  // --- Claims --------------------------------------------------------------

  /** The Goals this Session has claimed, in Roadmap order. */
  claimedGoals(roadmap = this.roadmap()): Goal[] {
    return roadmap.goals.filter((g) => g.claim?.session === this.session.id && g.status === "active");
  }

  /** The Goal this Session has claimed, when it holds exactly one. */
  claimedGoal(roadmap = this.roadmap()): Goal | undefined {
    const held = this.claimedGoals(roadmap);
    return held.length === 1 ? held[0] : undefined;
  }

  /**
   * The claimed Goal a change is for: the one named, which this Session must hold, or else the only
   * one it holds.
   */
  private requireClaim(goalId?: string, loaded?: Map<string, PlanFile>, claimFree = true): { goal: Goal; plan: PlanFile } {
    if (this.from) {
      const goal = this.changeable(goalId);
      return { goal, plan: loaded?.get(goal.id) ?? this.plan(goal.id) };
    }
    const roadmap = this.roadmap();
    const held = this.claimedGoals(roadmap);
    const planOf = (g: Goal) => loaded?.get(g.id) ?? this.plan(g.id);
    if (held.length === 0) {
      const back = this.takeBackEndedGoal(roadmap, goalId);
      if (back) return { goal: back, plan: planOf(back) };
    }
    if (goalId !== undefined) {
      const goal = held.find((g) => g.id === goalId);
      if (goal) return { goal, plan: planOf(goal) };
      const named = roadmap.goal(goalId);
      if (!named) throw new Error(`No Goal ${goalId} on the Roadmap.`);
      if (named.status === "dropped") throw new Error(`Goal ${goalId} is dropped; add a new Goal instead.`);
      // Work on a Goal nobody running holds claims it, quietly; only a running holder refuses.
      if (claimFree && !this.claimIsLive(named)) {
        roadmap.setClaim(goalId, { session: this.session.id, pid: this.session.pid, since: this.now().toISOString(), host: this.host });
        roadmap.setGoalStatus(goalId, "started");
        roadmap.setWaitingOnTests(goalId, false);
        this.markGoal(roadmap, goalId);
        this.saveRoadmap(roadmap);
        this.notices.push(`Claimed Goal ${goalId} for this chat.`);
        return { goal: roadmap.goal(goalId)!, plan: planOf(named) };
      }
      throw new Error(this.notHeldText(named));
    }
    if (held.length === 0) {
      const ended = this.endedClaims(roadmap);
      if (ended.length > 1)
        throw new Error(
          `This Session has no Goal; claim a Goal first (claim_goal). ${ended.length} Goals are held by chats that have ended, so none was taken back by guessing: ${ended.map((g) => g.id).join(", ")}. Claim the one you want.`,
        );
      throw new Error("This Session has no Goal; claim a Goal first (claim_goal).");
    }
    if (held.length > 1)
      throw new Error(`This Session holds several Goals (${held.map((g) => g.id).join(", ")}); say which with goal.`);
    return { goal: held[0]!, plan: planOf(held[0]!) };
  }

  /** Lines for the reply of the call that just ran, such as a Goal taken back; read once (takeNotices). */
  private notices: string[] = [];

  /** What happened beside the call just made (a Goal taken back after a restart), once. */
  takeNotices(): string[] {
    const out = this.notices;
    this.notices = [];
    return out;
  }

  /**
   * After the dashboard restarts, a chat's new Session holds nothing while the Goal it claimed still names
   * the old Session. When exactly one unfinished Goal here is held by a Session that has ended (the pid is
   * dead, or this very process does not list it), this Session takes it over and says so. With two or more
   * it guesses nothing: the error lists them. A Goal of a Session that may still run is never taken.
   */
  private takeBackEndedGoal(roadmap: Roadmap, goalId?: string): Goal | undefined {
    const ended = this.endedClaims(roadmap);
    const pick = goalId === undefined ? (ended.length === 1 ? ended[0] : undefined) : ended.find((g) => g.id === goalId);
    if (!pick) return undefined;
    const old = pick.claim!;
    roadmap.setClaim(pick.id, { session: this.session.id, pid: this.session.pid, since: this.now().toISOString(), host: this.host });
    this.saveRoadmap(roadmap);
    this.notices.push(`Took back Goal ${pick.id}, held by a chat that ended when the dashboard restarted (Session ${old.session}).`);
    return roadmap.goal(pick.id)!;
  }

  /** The unfinished Goals held by another Session that has ended. */
  private endedClaims(roadmap: Roadmap): Goal[] {
    return roadmap.goals.filter(
      (g) => g.claim && g.status === "active" && g.claim.session !== this.session.id && !isHanded(g.claim.session) && !this.claimMayBeLive(g.claim, g),
    );
  }

  /**
   * A Goal of another project's plan that may be changed from here: named, not dropped, not done
   * (unless `done` is allowed) and not held by a Session that may still be running. Nothing is claimed.
   */
  private changeable(goalId: string | undefined, options: { done?: boolean } = {}): Goal {
    if (goalId === undefined) throw new Error("Say which Goal with goal: a change to another project's plan needs the Goal's ID.");
    const roadmap = this.roadmap();
    const goal = roadmap.goal(goalId);
    if (!goal) throw new Error(`No Goal ${goalId} on the Roadmap.`);
    if (goal.status === "dropped") throw new Error(`Goal ${goalId} is dropped; it cannot be changed.`);
    if (goal.status === "done" && !options.done && !roadmap.isSettled(goalId))
      throw new Error(`Goal ${goalId} is finished. To add to it, reopen it from its own project.`);
    if (this.claimIsLive(goal))
      throw new Error(
        `Goal ${goalId} is being worked on by an AI chat in that project (Session ${goal.claim!.session}, still running), so it cannot be changed from here. ` +
          "Add a note to it with save_note instead, or make the change from that project.",
      );
    return goal;
  }

  /** Why this Session may not change a Goal it does not hold, saying who holds it and how to take it. */
  private notHeldText(goal: Goal): string {
    const claim = goal.claim;
    if (!claim) return `Goal ${goal.id} is not held by any chat; claim it first (claim_goal).`;
    if (isHanded(claim.session)) return `Goal ${goal.id} was handed on to a chat that has not taken it yet; claim it (claim_goal) to take it here.`;
    const live = this.claimIsLive(goal);
    return (
      `Goal ${goal.id} is held by another chat, Session ${claim.session} (${live ? "still running" : "ended"}); this chat is Session ${this.session.id}. ` +
      "The per-message status lists every Goal in progress in this project, not only this chat's. " +
      (live
        ? "Ask that chat to hand it over (release_goal with to), or take it here with claim_goal and takeover only if the Developer asks."
        : "Claim it here with claim_goal.")
    );
  }

  /** Whether a Claim's Session may still be running (see claimMayBeLive). */
  private claimMayBeLive(claim: Claim, goal?: Goal): boolean {
    // A Goal handed to the next chat waits for one, but not for ever.
    if (isHanded(claim.session)) {
      const since = claim.since ? Date.parse(claim.since) : NaN;
      return !Number.isFinite(since) || this.now().getTime() - since <= this.idleMs();
    }
    return claimMayBeLive(claim, {
      isAlive: this.isAlive,
      sessionOf: this.sessionOf,
      self: this.session,
      host: this.host,
      ...(goal ? { lastActive: this.lastActive(goal, claim), now: this.now().getTime(), idleMs: this.idleMs() } : {}),
    });
  }

  /** How long a claim that may be a reused process lasts with no change, from Settings. */
  private idleMs(): number {
    try {
      return this.claims(this.root).idleHours * 3_600_000;
    } catch {
      return CLAIM_IDLE_MS;
    }
  }

  /** The latest of when a claimed Goal was claimed, last changed on the Roadmap, and its plan file last saved. */
  private lastActive(goal: Goal, claim: Claim): number {
    const times = [claim.since, goal.updated?.at].map((t) => (t ? Date.parse(t) : NaN));
    times.push(this.lastCallOf?.(claim.session) ?? NaN);
    try {
      times.push(statSync(this.path("goals", `${goal.id}.md`)).mtimeMs);
    } catch {
      // no plan file yet
    }
    const known = times.filter((t) => Number.isFinite(t));
    return known.length > 0 ? Math.max(...known) : this.now().getTime();
  }

  /**
   * The locks on shared resources (see resources.ts). A reader that is not a Session (the
   * dashboard) has no `self`, so a lock held by this very process still shows as held.
   */
  resources(sessionOf: SessionOf | undefined = this.sessionOf): ResourceLocks {
    const self = this.tidy ? this.session : undefined;
    return new ResourceLocks({
      root: this.root,
      ...(self ? { self } : {}),
      mayBeLive: ({ session, pid }) => claimMayBeLive({ session, pid, since: undefined }, { isAlive: this.isAlive, sessionOf, ...(self ? { self } : {}) }),
      now: this.now,
    });
  }

  /** Whether a Goal is held by another Session that may still be running, which alone may change it. */
  heldElsewhere(goal: Goal): boolean {
    return this.claimIsLive(goal);
  }

  /** Whether a Goal is held by another Session that may still be running. A Claim whose Session has ended is stale. */
  private claimIsLive(goal: Goal): boolean {
    const claim = goal.claim;
    if (!claim || claim.session === this.session.id || isHanded(claim.session)) return false;
    return this.claimMayBeLive(claim, goal);
  }

  /**
   * The Roadmap, with the Claims of Sessions that have ended cleared, so a chat that closed without
   * releasing its Goals stops showing them as held; their Goals are paused. Claims of Sessions that
   * may still be running are left alone. When the Roadmap cannot be written the cleared one is still
   * returned, so reading the status never fails because of this.
   */
  private tidyRoadmap(): Roadmap {
    const roadmap = this.roadmap();
    if (!this.tidy) return roadmap;
    const stale = roadmap.goals.filter((g) => g.claim && g.claim.session !== this.session.id && !this.claimMayBeLive(g.claim, g));
    if (stale.length === 0) return roadmap;
    for (const g of stale) roadmap.setClaim(g.id, undefined);
    try {
      this.saveRoadmap(roadmap);
    } catch {
      // cleared in what is returned; the next reader tries again
    }
    return roadmap;
  }

  /**
   * Claims a Goal for this Session, which keeps any other Goals it holds. Claiming a done Goal
   * reopens it, so Tasks found in a later review join the same list; its finished Tasks stay done.
   */
  claimGoal(goalId: string, options: { takeover?: boolean } = {}): Goal {
    const roadmap = this.tidyRoadmap();
    const goal = roadmap.goal(goalId);
    if (!goal) throw new Error(`No Goal ${goalId} on the Roadmap.`);
    if (goal.status === "dropped") throw new Error(`Goal ${goalId} is dropped; add a new Goal instead.`);
    if (this.claimIsLive(goal) && !options.takeover)
      throw new Error(
        `Goal ${goalId} is claimed by Session ${goal.claim!.session} (pid ${goal.claim!.pid ?? "unknown"}), which is still running. ` +
          "Pick another Goal, or take it over only if the Developer asks.",
      );
    roadmap.setClaim(goalId, { session: this.session.id, pid: this.session.pid, since: this.now().toISOString(), host: this.host });
    roadmap.setGoalStatus(goalId, "started");
    roadmap.setWaitingOnTests(goalId, false);
    this.markGoal(roadmap, goalId);
    this.saveRoadmap(roadmap);
    return roadmap.goal(goalId)!;
  }

  /**
   * The real path of a folder another project's chat or the dashboard may set up: it must be given in
   * full, exist, be a folder and not be an unsafe place (a home folder or a system folder).
   */
  checkFolder(folder: string): string {
    if (!isAbsolute(folder)) throw new Error(`Give the full path of the folder, not "${folder}".`);
    let isDir = false;
    try {
      isDir = statSync(folder).isDirectory();
    } catch {
      throw new Error(`The folder ${folder} does not exist, so nothing was created. Check the path, or make the folder first.`);
    }
    if (!isDir) throw new Error(`${folder} is not a folder, so nothing was created.`);
    const root = realpathSync(folder);
    const why = this.unsafe(root);
    if (why) throw new Error(`Progressor will not set up ${root}: ${why}, so nothing was changed. Give the project's own folder.`);
    return root;
  }

  /** Whether a folder already has a Progressor plan. */
  hasPlanIn(root: string): boolean {
    return existsSync(join(root, PROGRESSOR_DIR));
  }

  /** Starts the plan (an empty Roadmap, private to this computer) in a checked folder that has none; one that has a plan is left as it is. */
  startPlanIn(folder: string): void {
    const root = this.checkFolder(folder);
    if (this.hasPlanIn(root)) return;
    new Project({ root, session: this.session, unsafe: this.unsafe, now: this.now, history: this.history }).writeText(join(root, PROGRESSOR_DIR, ROADMAP_FILE), "# Roadmap\n\n## Goals\n\n");
  }

  /** Releases this Session's Claim on a Goal, leaving it paused. Returns the released Goal, if any. */
  releaseGoal(goalId?: string): Goal | undefined {
    if (goalId === undefined && this.claimedGoals().length === 0) return undefined;
    // A Goal this Session does not hold and no running chat holds: nothing to release, and nothing is claimed.
    if (goalId !== undefined && !this.from) {
      const named = this.roadmap().goal(goalId);
      if (named && named.claim?.session !== this.session.id && !this.claimIsLive(named)) return undefined;
    }
    const { goal } = this.requireClaim(goalId, undefined, false);
    const roadmap = this.roadmap();
    roadmap.setClaim(goal.id, undefined);
    this.saveRoadmap(roadmap);
    return roadmap.goal(goal.id);
  }

  /**
   * Hands a Goal this Session holds straight to another chat, in one change: a running Session in
   * this project (`live`, from the servers' records), which then holds it, or HANDED_TO_NEXT, which
   * the next chat to call get_status takes (takeHandedGoals). The Goal stays in progress.
   */
  handGoal(goalId: string | undefined, to: string, live: readonly { session: string; pid: number }[]): Goal {
    const target = to.trim();
    const { goal } = this.requireClaim(goalId, undefined, false);
    if (target === this.session.id) throw new Error(`This chat (Session ${target}) already holds Goal ${goal.id}.`);
    let claim: Claim;
    if (target === HANDED_TO_NEXT || target === HANDED_BY_ID) claim = { session: target, pid: undefined, since: this.now().toISOString() };
    else {
      const others = live.filter((r) => r.session !== this.session.id);
      const exact = live.find((r) => r.session === target);
      const byPrefix = others.filter((r) => r.session.toLowerCase().startsWith(target.toLowerCase()));
      if (!exact && byPrefix.length > 1)
        throw new Error(`"${target}" fits more than one chat running here: ${byPrefix.map((r) => r.session).join(", ")}. Give more of the Session ID.`);
      const found = exact ?? byPrefix[0];
      if (!found) {
        const others = live.filter((r) => r.session !== this.session.id).map((r) => r.session);
        throw new Error(
          `No chat running in this project is Session ${target}. ${others.length > 0 ? `Running here: ${others.join(", ")}.` : "No other chat is running here."} ` +
            `Give one of those (or the start of its ID), "${HANDED_BY_ID}" to reserve it for a chat you start for it, or "${HANDED_TO_NEXT}" for the next chat that starts.`,
        );
      }
      claim = { session: found.session, pid: found.pid, since: this.now().toISOString(), host: this.host };
    }
    const roadmap = this.roadmap();
    roadmap.setClaim(goal.id, claim);
    this.saveRoadmap(roadmap);
    return roadmap.goal(goal.id)!;
  }

  /** Claims the Goals handed to the next chat, when this Session holds none yet; returns them. */
  takeHandedGoals(): Goal[] {
    const roadmap = this.tidyRoadmap();
    if (this.claimedGoals(roadmap).length > 0) return [];
    const handed = roadmap.goals.filter((g) => g.claim?.session === HANDED_TO_NEXT && g.status !== "done" && g.status !== "dropped");
    if (handed.length === 0) return [];
    for (const g of handed) roadmap.setClaim(g.id, { session: this.session.id, pid: this.session.pid, since: this.now().toISOString(), host: this.host });
    this.saveRoadmap(roadmap);
    return handed.map((g) => roadmap.goal(g.id)!);
  }

  /** Releases every Goal this Session holds, as it ends. */
  releaseAll(): void {
    try {
      // Under the plan's lock like every other change, but only briefly: shutdown never hangs. A
      // Goal left claimed is cleared by the next reader, because this Session has ended.
      withLock(
        this.root,
        () => {
          this.resources().releaseAll();
          const roadmap = this.roadmap();
          const held = this.claimedGoals(roadmap);
          if (held.length === 0) return;
          for (const g of held) roadmap.setClaim(g.id, undefined);
          this.saveRoadmap(roadmap);
        },
        { timeoutMs: SHUTDOWN_LOCK_MS },
      );
    } catch (e) {
      if (!/is busy/.test((e as Error).message)) throw e;
    }
  }

  // --- Goals and Tasks -----------------------------------------------------

  /**
   * Marks a claimed Goal done and releases it, once every Task is done, released or dropped and no
   * Detour is open. While the Developer has manual tests left to mark, it is released as "testing"
   * instead, and markHandTest finishes it when the last one is marked.
   */
  completeGoal(goalId?: string, options: { unmarkedHandTests?: boolean; restorePoint?: string; check?: string[] } = {}): Goal {
    const { goal, plan } = this.requireClaim(goalId);
    const open = plan.tasks.filter((t) => !FINISHED.includes(t.status));
    if (open.length > 0)
      throw new Error(
        `Goal ${goal.id} is not finished: ${open.map((t) => `${t.id} ${t.title} (${t.status})`).join(", ")}. Complete, release or drop ${open.length === 1 ? "it" : "them"} first.`,
      );
    if (plan.openDetour)
      throw new Error(`Goal ${goal.id} has an open Detour, "${plan.openDetour.title}". End it with end_detour first.`);
    const untested = plan.handTests.some((h) => h.result === "pending") && !options.unmarkedHandTests;
    const roadmap = this.roadmap();
    roadmap.setClaim(goal.id, undefined);
    roadmap.setGoalStatus(goal.id, untested ? "started" : "done");
    roadmap.setWaitingOnTests(goal.id, untested);
    if (options.restorePoint) roadmap.setGoalDetail(goal.id, GOAL_RESTORE_POINT, options.restorePoint);
    if (options.check?.length) roadmap.setGoalDetail(goal.id, GOAL_CHECK, options.check);
    this.markGoal(roadmap, goal.id);
    this.saveRoadmap(roadmap);
    return roadmap.goal(goal.id)!;
  }

  /** Marks a Goal changed from elsewhere, when this is another project's plan. */
  private markGoal(roadmap: Roadmap, goalId: string): void {
    const origin = this.origin();
    if (origin) roadmap.setGoalOrigin(goalId, origin);
  }

  /** Marks Tasks, decisions or notes changed from elsewhere, when this is another project's plan. */
  private markItems(plan: PlanFile, ids: (string | undefined)[]): void {
    const origin = this.origin();
    if (origin) for (const id of new Set(ids)) if (id) plan.markOrigin(id, origin);
  }

  /**
   * Adds a Goal to the end of the Roadmap. A title some other Goal already has (not counting dropped
   * ones) is refused unless `allowDuplicate`, since it is usually a mistake. `done` records a Goal
   * that was finished before it was recorded; all its Tasks must then be done too.
   */
  addGoal(title: string, tasks: NewTask[] = [], options: NewGoalOptions = {}): Goal {
    const roadmap = this.roadmap();
    const key = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();
    const same = roadmap.goals.find((g) => g.status !== "dropped" && key(g.title) === key(title));
    if (same && !options.allowDuplicate)
      throw new Error(
        `There is already a Goal "${same.title}" (${same.id}, ${same.status}). Use that one, or pass allow_duplicate: true to add another.`,
      );
    const unfinished = options.done ? tasks.find((t) => !t.done) : undefined;
    if (unfinished) throw new Error(`Task "${unfinished.title}" is not done, so the Goal cannot be recorded as done.`);
    const goal = roadmap.addGoal(title, { id: options.id, outcome: options.outcome, estimate: options.estimate });
    if (options.done) roadmap.setGoalStatus(goal.id, "done");
    if (options.check?.length) roadmap.setGoalDetail(goal.id, GOAL_CHECK, options.check);
    this.markGoal(roadmap, goal.id);
    const plan = newPlanFile(goal.id, title);
    plan.now = this.now;
    plan.workedMinutes = this.workedMinutes;
    if (tasks.length > 0) this.markItems(plan, plan.addTasks(tasks).map((t) => t.id));
    for (const t of options.handTests ?? []) this.markItems(plan, [plan.addHandTest(t.text, undefined, t.rank).id]);
    if (options.done && (options.handTests?.length ?? 0) > 0) {
      roadmap.setGoalStatus(goal.id, "started");
      roadmap.setWaitingOnTests(goal.id, true);
    }
    this.saveNewGoal(roadmap, plan);
    return roadmap.goal(goal.id)!;
  }

  /**
   * Adds a hotfix: a bug to fix before any other work. It goes at the top of the Roadmap (after older
   * hotfixes), keeps the report word for word, and has two Tasks: a test that shows the bug, then the
   * fix. Its title is the report's first line unless one is given. Every Session is told about it
   * until one claims it (see waitingHotfixes).
   */
  addHotfix(report: string, options: { title?: string } = {}): Goal {
    const text = report.replace(/\r\n?/g, "\n").trim();
    if (!text) throw new Error("Give the bug report: what goes wrong, and how to make it happen if known.");
    if (text.length > MAX_REPORT) throw new Error(`The report is ${text.length} characters; keep it to ${MAX_REPORT}.`);
    const title = options.title?.replace(/\s+/g, " ").trim() || hotfixTitle(text);
    const roadmap = this.roadmap();
    const goal = roadmap.addGoal(title, { hotfix: true, outcome: "The reported bug is fixed, with a test that showed it failing and now passes." });
    this.markGoal(roadmap, goal.id);
    const plan = newPlanFile(goal.id, title);
    plan.now = this.now;
    plan.workedMinutes = this.workedMinutes;
    plan.report = text;
    const tasks = plan.addTasks([
      { title: "Write a test that shows the bug", summary: "A test that follows the report and fails because of the bug." },
      { title: "Fix the bug", summary: "Make that test pass without breaking the others." },
    ]);
    this.markItems(plan, tasks.map((t) => t.id));
    this.saveNewGoal(roadmap, plan);
    return roadmap.goal(goal.id)!;
  }

  /** The commits after a git ref such as `v1.3.0` (gitFacts.ts); undefined without git or that ref. */
  commitsAfter(ref: string, max = 40): { total: number; lines: string[] } | undefined {
    return this.git.commitsAfter?.(this.root, ref, max);
  }

  /** Marks goals as needed for the launch, or unmarks them (readiness.ts). Needs no Claim. */
  /** Sets a Goal's What to check list (any Goal, finished ones too; needs no Claim); an empty list removes it. */
  setCheck(goalId: string, check: string[]): Goal {
    const roadmap = this.roadmap();
    if (!roadmap.goal(goalId)) throw new Error(`No Goal ${goalId} on the Roadmap.`);
    roadmap.setGoalDetail(goalId, GOAL_CHECK, check);
    this.markGoal(roadmap, goalId);
    this.saveRoadmap(roadmap);
    return this.roadmap().goal(goalId)!;
  }

  setForLaunch(goalIds: string[], needed: boolean): Goal[] {
    const roadmap = this.roadmap();
    for (const id of goalIds) if (!roadmap.goal(id)) throw new Error(`No Goal ${id} on the Roadmap.`);
    for (const id of goalIds) {
      roadmap.setGoalDetail(id, GOAL_FOR_LAUNCH, needed ? "yes" : undefined);
      this.markGoal(roadmap, id);
    }
    this.saveRoadmap(roadmap);
    const after = this.roadmap();
    return goalIds.map((id) => after.goal(id)!);
  }

  /** What still stands between the project and a launch or release (readiness.ts); a goal whose plan cannot be read adds nothing. */
  readiness(): Readiness {
    const goals = this.roadmap().goals;
    const input: Parameters<typeof readiness>[0] = { goals, steps: [], untried: [], questions: [], risks: [] };
    for (const g of goals) {
      if (g.status === "dropped") continue;
      try {
        const plan = this.plan(g.id);
        for (const t of plan.tasks)
          input.steps.push({ goal: g.id, step: t.id ?? `line-${t.line}`, title: t.title, status: t.status, ...(t.waitingFor ? { waitingFor: t.waitingFor } : {}), ...(t.need ? { need: t.need } : {}) });
        for (const h of plan.handTests) if (h.result === "pending") input.untried.push({ goal: g.id, test: h.id ?? `line-${h.line}`, text: h.text });
        for (const q of this.talk(g.id).questions) if (q.state === "open") input.questions.push({ goal: g.id, id: q.id ?? `line-${q.line}`, text: q.text });
      } catch {
        // nothing from a plan that cannot be read
      }
    }
    try {
      const status = new Map(goals.map((g) => [g.id, g.status]));
      input.risks = unreducedSeriousRisks(this.risks(), (id) => status.get(id)).map((r) => ({ id: r.id, title: r.title, score: riskScore(r) }));
    } catch {
      // a risks file that cannot be read adds nothing
    }
    return readiness(input);
  }

  /** Makes a Goal a release goal: the version it releases and the finished goals it bundles. */
  setRelease(goalId: string, version: string, bundles: string[]): Goal {
    const roadmap = this.roadmap();
    if (!roadmap.goal(goalId)) throw new Error(`No Goal ${goalId} on the Roadmap.`);
    for (const id of bundles) if (!roadmap.goal(id)) throw new Error(`No Goal ${id} on the Roadmap to bundle.`);
    roadmap.setGoalDetail(goalId, GOAL_RELEASE, version);
    roadmap.setGoalDetail(goalId, GOAL_BUNDLES, bundles);
    this.markGoal(roadmap, goalId);
    this.saveRoadmap(roadmap);
    return this.roadmap().goal(goalId)!;
  }

  /** Renames a Goal or changes its Done when or estimate; its ID, refs and Plan File stay the same. Needs no Claim. */
  updateGoal(goalId: string, changes: { title?: string; outcome?: string; estimate?: number | null }): Goal {
    if (this.from) this.changeable(goalId, { done: true });
    const roadmap = this.roadmap();
    roadmap.updateGoal(goalId, changes);
    this.markGoal(roadmap, goalId);
    this.saveRoadmap(roadmap);
    if (changes.title?.trim()) {
      const plan = this.plan(goalId);
      plan.title = changes.title;
      this.savePlan(plan);
    }
    return roadmap.goal(goalId)!;
  }

  /**
   * Sets the goals a Goal waits on (none clears them): goals here by ID, or `<project>/<goal>` in
   * another project. A goal here must exist, and a loop of goals waiting on each other is refused.
   */
  setWaitsOn(goalId: string, refs: string[]): Goal {
    if (this.from) this.changeable(goalId, { done: true });
    const roadmap = this.roadmap();
    if (!roadmap.goal(goalId)) throw new Error(`No Goal ${goalId} on the Roadmap.`);
    const wanted = [...new Set(refs.map((r) => parseWaitRef(r).raw).filter(Boolean))];
    const here = wanted.map(parseWaitRef).filter((r) => !r.project).map((r) => r.goal);
    for (const id of here) if (!roadmap.goal(id)) throw new Error(`No Goal ${id} on the Roadmap to wait on.`);
    const loop = waitCycle(goalId, here, (id) => (roadmap.goal(id)?.waitsOn ?? []).map(parseWaitRef).filter((r) => !r.project).map((r) => r.goal));
    if (loop) throw new Error(`Goal ${goalId} would wait on itself: ${loop.join(" → ")}.`);
    roadmap.setGoalDetail(goalId, GOAL_WAITS_ON, wanted);
    this.markGoal(roadmap, goalId);
    this.saveRoadmap(roadmap);
    return this.roadmap().goal(goalId)!;
  }

  /** What each goal a Goal waits on is now; another project's goals are asked of `lookup` (unknown without one). */
  waitingOn(goalId: string, lookup?: GoalLookup): Waiting[] {
    const roadmap = this.roadmap();
    return (roadmap.goal(goalId)?.waitsOn ?? []).map((raw) => {
      const ref = parseWaitRef(raw);
      const found = ref.project ? lookup?.(ref.project, ref.goal) : roadmap.goal(ref.goal);
      return found ? { ref, state: finishedState(found.status), title: found.title } : { ref, state: "unknown" as const };
    });
  }

  /** Moves a Goal right before or after another, to put the Roadmap in the order the work should happen. */
  moveGoal(goalId: string, to: { before?: string; after?: string }): Goal[] {
    if (this.from) this.changeable(goalId, { done: true });
    const roadmap = this.roadmap();
    roadmap.moveGoal(goalId, to);
    this.markGoal(roadmap, goalId);
    this.saveRoadmap(roadmap);
    return this.roadmap().goals;
  }

  /** Drops a Goal that will not be done, with the reason; releases this Session's Claim on it. `stopRepeating` also stops the routine that made it. */
  dropGoal(goalId: string, reason: string, options: { stopRepeating?: boolean } = {}): Goal {
    const roadmap = this.roadmap();
    const goal = roadmap.goal(goalId);
    if (!goal) throw new Error(`No Goal ${goalId} on the Roadmap.`);
    if (goal.status === "done" || goal.status === "dropped") throw new Error(`Goal ${goalId} is already ${goal.status}.`);
    if (this.claimIsLive(goal))
      throw new Error(`Goal ${goalId} is claimed by Session ${goal.claim!.session}, which is still running; it cannot be dropped from here.`);
    roadmap.setClaim(goalId, undefined);
    roadmap.setGoalStatus(goalId, "dropped");
    roadmap.setGoalReason(goalId, reason);
    if (options.stopRepeating && goal.fromRoutine && roadmap.routine(goal.fromRoutine)) roadmap.removeRoutine(goal.fromRoutine);
    this.saveRoadmap(roadmap);
    return roadmap.goal(goalId)!;
  }

  // --- Routines (routines.ts) ---------------------------------------------

  /** The routines that bring goals back. */
  routines(): Routine[] {
    return this.roadmap().routines;
  }

  /**
   * Makes a Goal come back on a pace (1d, 1w, 2w, 1mo, monday): a routine with the Goal's title,
   * Done when and Tasks, next due one turn from now. The Goal is the routine's first.
   */
  repeatGoal(goalId: string, every: string): Routine {
    const pace = parseEvery(every);
    if (!pace) throw new Error(`Say how often it comes back: 1d, 1w, 2w, 1mo or a weekday such as monday (not "${every}").`);
    const roadmap = this.roadmap();
    const goal = roadmap.goal(goalId);
    if (!goal) throw new Error(`No Goal ${goalId} on the Roadmap.`);
    if (goal.fromRoutine && roadmap.routine(goal.fromRoutine)) throw new Error(`Goal ${goalId} already comes back with routine ${goal.fromRoutine}.`);
    let steps: string[] = [];
    try {
      steps = this.plan(goalId)
        .tasks.filter((t) => t.status !== "dropped")
        .map((t) => (t.estimate !== undefined ? `${t.title} (${formatDuration(t.estimate)})` : t.title));
    } catch {
      // a Goal whose Plan File cannot be read still repeats, without Tasks
    }
    const routine = roadmap.addRoutine({
      title: goal.title,
      every: formatEvery(pace),
      next: nextDue(pace, this.now()).toISOString(),
      outcome: goal.outcome,
      steps,
      lastGoal: goalId,
    });
    roadmap.setGoalDetail(goalId, GOAL_FROM_ROUTINE, routine.id);
    this.saveRoadmap(roadmap);
    return this.roadmap().routine(routine.id)!;
  }

  /**
   * Adds a goal for each routine that is due (routines.ts dueRoutines), each as one change in the
   * plan's history. Whether it is still due is checked again holding the plan's lock, and its next
   * time moves on in the same write, so two processes never add two goals for one turn.
   */
  runRoutines(): Goal[] {
    const made: Goal[] = [];
    for (const due of dueRoutines(this.roadmap(), this.now())) {
      const goal = this.transaction(`Routine: ${due.title}`, () => {
        const roadmap = this.roadmap();
        const r = dueRoutines(roadmap, this.now()).find((d) => d.id === due.id);
        if (!r) return undefined;
        const tasks = r.steps.map((step) => {
          const { title, estimate } = splitStep(step);
          const minutes = estimate !== undefined ? parseDuration(estimate) : undefined;
          return minutes !== undefined ? { title, estimate: minutes } : { title: step };
        });
        const g = this.addGoal(r.title, tasks, { outcome: r.outcome, allowDuplicate: true });
        const after = this.roadmap();
        after.setGoalDetail(g.id, GOAL_FROM_ROUTINE, r.id);
        after.updateRoutine(r.id, { lastGoal: g.id, next: nextAfter(parseEvery(r.every)!, new Date(r.next!), this.now()).toISOString() });
        this.saveRoadmap(after);
        return after.goal(g.id)!;
      });
      if (goal) made.push(goal);
    }
    return made;
  }

  /** Pauses a routine (it adds no goals) or lets it carry on. */
  pauseRoutine(id: string, paused: boolean): Routine {
    const roadmap = this.roadmap();
    const r = roadmap.updateRoutine(id, { paused });
    this.saveRoadmap(roadmap);
    return r;
  }

  /** Stops a routine for good; the goals it made stay. */
  stopRoutine(id: string): Routine {
    const roadmap = this.roadmap();
    const r = roadmap.routine(id);
    if (!r) throw new Error(`No routine ${id} on the Roadmap.`);
    roadmap.removeRoutine(id);
    this.saveRoadmap(roadmap);
    return r;
  }

  /** Appends Tasks to the end of a claimed Goal's Task list. */
  /**
   * Records a small one-off fix, made outside any planned goal, as a done Task of the standing "Small
   * fixes" goal, which is made the first time. Nothing is claimed. The goal stays finished, or waits on
   * the Developer while a fix has something to try (it finishes when they mark the last one); a goal a
   * chat has claimed again is left as it is.
   */
  addSmallFix(fix: Omit<NewTask, "done"> & { handTest?: string }): { goal: Goal; task: Task; handTest?: HandTest } {
    const roadmap = this.roadmap();
    let plan: PlanFile;
    if (roadmap.goal(SMALL_FIXES_ID)) plan = this.plan(SMALL_FIXES_ID);
    else {
      roadmap.addGoal("Small fixes", { id: SMALL_FIXES_ID, outcome: SMALL_FIXES_OUTCOME });
      plan = newPlanFile(SMALL_FIXES_ID, "Small fixes");
    }
    plan.now = this.now;
    plan.workedMinutes = this.workedMinutes;
    const { handTest: tryIt, ...task } = fix;
    const [added] = plan.addTasks([{ ...task, done: true }], undefined, { finishedNow: true });
    const test = tryIt?.trim() ? plan.addHandTest(tryIt, added!.id) : undefined;
    this.markItems(plan, [added!.id, test?.id]);
    if (!roadmap.goal(SMALL_FIXES_ID)!.claim) {
      const waiting = plan.handTests.some((h) => h.result === "pending");
      roadmap.setGoalStatus(SMALL_FIXES_ID, waiting ? "started" : "done");
      roadmap.setWaitingOnTests(SMALL_FIXES_ID, waiting);
    }
    this.markGoal(roadmap, SMALL_FIXES_ID);
    this.saveNewGoal(roadmap, plan);
    const saved = this.plan(SMALL_FIXES_ID);
    return {
      goal: this.roadmap().goal(SMALL_FIXES_ID)!,
      task: saved.task(added!.id!)!,
      ...(test ? { handTest: saved.handTest(test.id!)! } : {}),
    };
  }

  addTasks(tasks: NewTask[], goalId?: string): Task[] {
    const { plan } = this.requireClaim(goalId);
    const added = plan.addTasks(tasks, undefined, { finishedNow: true });
    this.markItems(plan, added.map((t) => t.id));
    this.savePlan(plan);
    return added.map((t) => plan.task(t.id!)!);
  }

  /** Puts a Task in the Agent's own hands; only one Task of a Goal can be in progress. */
  startTask(id: string, goalId?: string): Task {
    return this.change(goalId, (plan) => this.start(plan, id));
  }

  /**
   * Moves a Task to any state but dropped (dropping wants a reason). In progress follows
   * startTask's rule; several Tasks may be with a helper, waiting on the Developer or checked.
   */
  setTaskState(id: string, state: Exclude<TaskStatus, "dropped">, goalId?: string, extras: StateExtras = {}): Task {
    return this.change(goalId, (plan) => this.setState(plan, id, state, extras));
  }

  /** Changes a Task's title, summary or files (which replace the old ones). */
  updateTask(id: string, changes: TaskChanges, goalId?: string): Task {
    return this.change(goalId, (plan) => {
      this.taskIn(plan, id);
      plan.updateTask(id, changes);
      return plan.task(id)!;
    });
  }

  /** The commits last seen ahead of HEAD on each branch, so a Task is known to have had work once its branch is merged (syncWithGit). */
  private readonly aheadSeen = new Map<string, string[]>();
  private lastGitSync = 0;

  /**
   * Keeps the Tasks of the goals this chat holds in step with local git: a Task whose branch a live
   * subagent chat works on in a worktree becomes "with a helper", and a Task whose branch has been merged
   * becomes done, with the commits. At most once every 30 seconds; says nothing (and changes nothing)
   * when git or the plan cannot be read. Returns the line to add to a reply, or undefined.
   */
  syncWithGit(chats: readonly LiveSession[]): string | undefined {
    try {
      if (this.from || this.session.id === "dashboard") return undefined;
      const held = this.claimedGoals();
      if (held.length === 0) return undefined;
      const at = this.now().getTime();
      const due = !(at - this.lastGitSync < GIT_SYNC_EVERY_MS && at >= this.lastGitSync);
      const fresh = this.gitLook !== undefined;
      if (!due && !fresh) return undefined;
      if (due) this.lastGitSync = at;
      const said: string[] = [];
      const goals = held.map((goal) => {
        const steps = this.plan(goal.id).tasks.flatMap((t) => (t.id ? [{ id: t.id, status: t.status, helper: t.helper, startedAt: t.startedAt, commits: t.commits, branch: t.branch, finishedAt: t.finishedAt }] : []));
        return { goal, steps, open: steps.filter((s) => !FINISHED.includes(s.status)) };
      });
      if (goals.every((g) => g.open.length === 0)) return undefined;
      // A git that can look in the background (the real one) is never asked inside a tool call, which
      // holds the plan's lock: a look is started now, and the next call acts on what it found.
      let view: GitSnapshot | undefined;
      if (this.git.snapshot) {
        if (due) this.lookAtGit((all) => [...new Set(goals.flatMap((g) => g.open.flatMap((s) => linkedBranch(s, all) ?? [])))]);
        if (!this.gitLook) return undefined;
        view = this.gitLook;
        this.gitLook = undefined; // acted on once, then dropped: nothing is kept between looks
      }
      const known = view ? view.branches : this.git.branches?.(this.root);
      const branches = known ? [...known.exists] : [];
      // Pull requests: what is already kept, and a refresh started in the background for next time.
      const source = this.pullRequests;
      const cache = source && (source.on?.() ?? true) ? readCiCache(source.cacheFile()) : undefined;
      if (source && cache)
        void kickCiRefresh(
          this.root,
          () => goals.flatMap((g) => g.steps.map((t) => ({ id: t.id, status: t.status, commits: t.commits, branch: t.branch, finishedAt: t.finishedAt, helperBranch: t.helper?.branch }))),
          source.cacheFile(),
          source.deps,
          () => undefined,
          branches,
        )?.catch(() => undefined);
      for (const { goal, steps, open } of goals) {
        if (open.length === 0) continue;
        const facts: Record<string, BranchFacts> = {};
        for (const s of open) {
          const b = known ? linkedBranch(s, branches) : undefined;
          if (!b || facts[b]) continue;
          const exists = known!.exists.has(b);
          const merged = exists && known!.merged.has(b);
          const ahead = exists && !merged ? ((view ? view.ahead[b] : this.git.ahead?.(this.root, b)) ?? []) : [];
          if (ahead.length > 0) this.aheadSeen.set(b, ahead);
          facts[b] = { exists, merged, ahead };
          // Merged with nothing seen ahead (nobody called Progressor while the subagent worked): find the merge commit.
          if (merged && !this.aheadSeen.get(b)?.length) {
            const found = view ? view.mergedInto[b] : this.git.mergedInto?.(this.root, b);
            if (found) facts[b]!.mergedInto = found;
          }
        }
        const gitActions = known ? syncSteps({ steps, sessions: [...chats], self: this.session.id, branches, facts, seen: Object.fromEntries(this.aheadSeen), since: goal.claim?.since }) : [];
        const prActions = cache ? syncFromPullRequests({ goal: goal.id, steps, branches, cache, since: goal.claim?.since }) : [];
        // A pull request's word beats a subagent chat's; a merged branch and a merged pull request agree.
        const byStep = new Map<string, SyncAction | PrAction>(gitActions.map((a) => [a.task, a]));
        for (const a of prActions) if (byStep.get(a.task)?.kind !== "done") byStep.set(a.task, a);
        for (const a of byStep.values()) {
          try {
            if (a.kind === "done") {
              const how = "branch" in a ? `branch ${a.branch} merged` : `PR #${a.pr} merged`;
              this.completeTask(a.task, [], undefined, goal.id);
              this.recordEvidence(a.task, goal.id, { commits: a.commits.length > 0 ? a.commits : undefined, ...("branch" in a ? { branch: a.branch } : {}) });
              said.push(`${a.task} is done (${how}${a.commits.length > 0 ? `, commits ${a.commits.join(", ")}` : ""})`);
            } else if (a.kind === "checked") {
              this.setTaskState(a.task, "checked", goal.id, { evidence: a.evidence });
              said.push(`${a.task} is checked (${a.evidence})`);
            } else {
              this.setTaskState(a.task, "with a helper", goal.id, { helper: { branch: a.branch, folder: a.folder, label: a.label } });
              said.push(`${a.task} is with a subagent (${a.label} on branch ${a.branch})`);
            }
          } catch {
            // a Task that cannot be changed now is tried again at the next sync
          }
        }
      }
      return said.length > 0 ? `Kept in step with git: ${said.join("; ")}.` : undefined;
    } catch {
      return undefined;
    }
  }

  /** The look at git taken in the background (syncWithGit) and not acted on yet. */
  private gitLook: GitSnapshot | undefined;
  private gitLooking = false;

  /** Starts a look at git in the background (GitFacts.snapshot), one at a time; a failed look is just not there. */
  private lookAtGit(wanted: (branches: string[]) => string[]): void {
    if (this.gitLooking || !this.git.snapshot) return;
    this.gitLooking = true;
    this.git
      .snapshot(this.root, wanted)
      .then((snapshot) => {
        if (snapshot) this.gitLook = snapshot;
      })
      .catch(() => undefined)
      .finally(() => (this.gitLooking = false));
  }

  /** Where this chat finds pull requests for its Tasks (syncWithGit); set once by the server. */
  private pullRequests: PullRequestSource | undefined;

  /** Turns on following pull requests: the kept answers file and how to ask the git host (ci.ts). */
  followPullRequests(source: PullRequestSource): void {
    this.pullRequests = source;
  }

  /** A claimed Goal's Task's status, without changing anything. */
  taskStatus(id: string, goalId?: string): Task["status"] {
    return this.taskIn(this.requireClaim(goalId, undefined, false).plan, id).status;
  }

  /**
   * Marks a Task done, adding the files it touched and, optionally, the summary of what it changed.
   * A released Task stays released.
   */
  completeTask(id: string, code: string[] = [], summary?: string, goalId?: string): Task {
    return this.change(goalId, (plan) => this.complete(plan, id, code, summary));
  }

  /**
   * Writes on a finished Task what its work was: the commits since it started (or those given), the
   * branch, the test run given, and whether its files still have changes not saved in git. A Task not
   * done or released is left alone. Git knowing nothing leaves those lines out.
   */
  recordEvidence(id: string, goalId?: string, given: { commits?: string[]; tests?: string; branch?: string } = {}): Task {
    const commits = given.commits?.map((c) => c.trim()).filter(Boolean);
    if (commits?.some((c) => !/^[0-9a-f]{4,40}$/i.test(c))) throw new Error("Commits are short hashes, such as a1b2c3d.");
    return this.change(goalId, (plan) => {
      const task = this.taskIn(plan, id);
      if (task.status !== "done" && task.status !== "released") return task;
      const found = commits?.length ? commits : this.git.commitsSince(this.root, task.startedAt, task.code);
      plan.setTaskDetail(id, TASK_COMMITS, found?.length ? found.map((c) => c.slice(0, 12)).join(" ") : undefined);
      plan.setTaskDetail(id, TASK_BRANCH, given.branch ?? this.git.branch(this.root));
      if (given.tests?.trim()) plan.setTaskDetail(id, TASK_TESTS, given.tests);
      // Only a Task that lists its files is checked: the whole folder often has other work in it.
      plan.setTaskDetail(id, TASK_UNCOMMITTED, task.code.length > 0 && this.git.dirty(this.root, task.code) ? "yes" : undefined);
      return plan.task(id)!;
    });
  }

  /**
   * Whether another Task of the same goal is already marked as having files not saved in git, so the
   * warning about it has been given once already. Read before a finished Task is recorded.
   */
  uncommittedWarned(id: string, goalId?: string): boolean {
    const { plan } = this.requireClaim(goalId);
    return plan.tasks.some((t) => t.id !== id && t.uncommitted === true);
  }

  /** Whether any file the Tasks of a claimed goal list still has changes not saved in git; undefined when git cannot say. */
  goalUncommitted(goalId?: string): boolean | undefined {
    const { plan } = this.requireClaim(goalId);
    const files = [...new Set(plan.tasks.filter((t) => t.status === "done" || t.status === "released").flatMap((t) => t.code))];
    return files.length > 0 ? this.git.dirty(this.root, files) : false;
  }

  /** Where a commit of this project can be seen online (add the short hash), when its git remote is known. */
  commitLink(): string | undefined {
    return this.git.commitLink(this.root);
  }

  dropTask(id: string, reason: string, goalId?: string): Task {
    return this.change(goalId, (plan) => this.drop(plan, id, reason));
  }

  /**
   * Applies several Task changes in order, such as completing two Tasks and starting the next, all
   * or nothing: if one fails, none is saved. Each change can name its own claimed Goal; each Goal's
   * Plan File is written once. Returns the Tasks as they ended up, one per change.
   */
  updateTasks(operations: TaskOperation[], goalId?: string): { goal: string; task: Task }[] {
    if (operations.length === 0) throw new Error("Give at least one operation.");
    const plans = new Map<string, PlanFile>();
    const results = operations.map((op, i) => {
      try {
        const { goal, plan } = this.requireClaim(op.goal ?? goalId, plans);
        plans.set(goal.id, plan);
        return { goal: goal.id, task: this.operate(plan, op) };
      } catch (e) {
        throw new Error(`Operation ${i + 1} (${op.action} ${op.task}): ${(e as Error).message} Nothing was changed.`);
      }
    });
    for (const plan of plans.values()) {
      this.markItems(plan, results.filter((r) => r.goal === plan.goalId).map((r) => r.task.id));
      this.savePlan(plan);
    }
    this.startedFromElsewhere(results.map((r) => r.goal));
    // A Task changed twice is reported as it ended up.
    return results.map((r) => ({ goal: r.goal, task: plans.get(r.goal)!.task(r.task.id!)! }));
  }

  private operate(plan: PlanFile, op: TaskOperation): Task {
    if (op.estimate !== undefined || op.tags) {
      this.taskIn(plan, op.task);
      plan.updateTask(op.task, { ...(op.estimate !== undefined ? { estimate: op.estimate } : {}), ...(op.tags ? { tags: op.tags } : {}) });
    }
    switch (op.action) {
      case "estimate":
        if (op.estimate === undefined) throw new Error("The estimate action needs an estimate.");
        return plan.task(op.task)!;
      case "start":
        return this.start(plan, op.task);
      case "complete":
        return this.complete(plan, op.task, op.code ?? [], op.summary);
      case "state":
        if (!op.state) throw new Error("The state action needs a state.");
        return this.setState(plan, op.task, op.state, { helper: op.helper, evidence: op.evidence, person: op.person, need: op.need });
      case "drop":
        if (!op.reason?.trim()) throw new Error("The drop action needs a reason.");
        return this.drop(plan, op.task, op.reason);
    }
  }

  private start(plan: PlanFile, id: string): Task {
    const task = this.taskIn(plan, id);
    const current = plan.currentTask;
    if (current && current.id !== id)
      throw new Error(`Task ${current.id} is already in progress; complete or drop it first.`);
    if (FINISHED.includes(task.status)) throw new Error(`Task ${id} is already ${task.status}.`);
    plan.setTaskStatus(id, "in progress");
    return plan.task(id)!;
  }

  private setState(plan: PlanFile, id: string, state: Exclude<TaskStatus, "dropped">, extras: StateExtras = {}): Task {
    const hasHelper = !!(extras.helper?.branch?.trim() || extras.helper?.folder?.trim() || extras.helper?.label?.trim());
    if (hasHelper && state !== "with a helper") throw new Error(`Subagent info (branch, folder, label) goes with the state "with a helper", not "${state}".`);
    if (extras.evidence?.trim() && state !== "checked") throw new Error(`Evidence goes with the state "checked", not "${state}".`);
    if ((extras.person?.trim() || extras.need?.trim()) && state !== "waiting on someone")
      throw new Error(`A person and need go only with 'waiting on someone', not "${state}".`);
    if (state === "waiting on someone") {
      if (!extras.person?.trim()) throw new Error("Say who the Task waits on (person), such as 'Priya' or 'Stripe support'.");
      this.taskIn(plan, id);
      extras = { ...extras, person: this.ensurePerson(extras.person).name };
    }
    if (state === "in progress") return this.start(plan, id);
    const task = this.taskIn(plan, id);
    if (task.status === "dropped") throw new Error(`Task ${id} is dropped; add a new Task instead.`);
    plan.setTaskStatus(id, state, extras);
    return plan.task(id)!;
  }

  private complete(plan: PlanFile, id: string, code: string[], summary: string | undefined): Task {
    if (this.taskIn(plan, id).status !== "released") plan.setTaskStatus(id, "done");
    if (code.length > 0) plan.addCode(id, code);
    if (summary?.trim()) plan.updateTask(id, { summary });
    return plan.task(id)!;
  }

  private drop(plan: PlanFile, id: string, reason: string): Task {
    this.taskIn(plan, id);
    plan.dropTask(id, { reason });
    return plan.task(id)!;
  }

  /** Runs a change to one Task of a claimed Goal's plan and saves it. */
  private change(goalId: string | undefined, body: (plan: PlanFile) => Task): Task {
    const { goal, plan } = this.requireClaim(goalId);
    const result = body(plan);
    this.markItems(plan, [result.id]);
    this.savePlan(plan);
    if (result.status !== "pending" && result.status !== "dropped") this.startedFromElsewhere([goal.id]);
    return plan.task(result.id!)!;
  }

  /**
   * A Goal not started yet whose Tasks were moved on from another project is started (it reads as
   * paused, since nothing there holds it), so it does not say "not started" with Tasks done.
   */
  private startedFromElsewhere(goalIds: string[]): void {
    if (!this.from) return;
    const roadmap = this.roadmap();
    const planned = [...new Set(goalIds)].filter((id) => roadmap.goal(id)?.status === "planned");
    if (planned.length === 0) return;
    for (const id of planned) {
      roadmap.setGoalStatus(id, "started");
      this.markGoal(roadmap, id);
    }
    this.saveRoadmap(roadmap);
  }

  /**
   * Moves a Task of a claimed Goal to another Goal: a copy with its title, summary, files and state
   * goes to the end of that Goal's list (or before or after one of its Tasks) under a new ID, with a
   * `moved from` line. The old Task stays as a trace, dropped with the reason `Moved to the goal "<title>" (<ref>)`, so
   * its ref still resolves and Detours that branched from it still point somewhere; its ID is not
   * reused. A Task in progress moves too, unless the other Goal has a Task in progress of its own.
   * The other Goal must not be dropped, done or held by another running Session.
   */
  moveTask(id: string, toGoal: string, to: { before?: string; after?: string } = {}, goalId?: string): Task {
    const { goal, plan } = this.requireClaim(goalId);
    if (toGoal === goal.id) throw new Error(`Task ${id} is already in Goal ${goal.id}; give another Goal to move it to.`);
    const roadmap = this.roadmap();
    const target = roadmap.goal(toGoal);
    if (!target) throw new Error(`No Goal ${toGoal} on the Roadmap.`);
    if (target.status === "dropped") throw new Error(`Goal ${toGoal} is dropped; move the Task to another Goal.`);
    if (target.status === "done") throw new Error(`Goal ${toGoal} is done; claim it with claim_goal to reopen it, then move the Task.`);
    if (this.claimIsLive(target)) throw new Error(`Goal ${toGoal} is claimed by Session ${target.claim!.session}, which is still running.`);
    const task = this.taskIn(plan, id);
    if (task.status === "dropped") throw new Error(`Task ${id} is dropped; there is nothing to move.`);
    const targetPlan = this.plan(toGoal);
    const busy = targetPlan.currentTask;
    if (task.status === "in progress" && busy)
      throw new Error(`Task ${busy.id} is already in progress in Goal ${toGoal}; finish it or set the Task to pending first.`);
    const moved = targetPlan.importTask(task, task.ref!, to);
    plan.dropTask(id, { reason: `Moved to the goal "${target.title}" (${moved.ref})` });
    // The Task is written to its new home first, so a failure in between leaves a copy, not a loss.
    this.savePlan(targetPlan);
    this.savePlan(plan);
    return moved;
  }

  private taskIn(plan: PlanFile, id: string): Task {
    plan.assignMissingIds();
    const task = plan.task(id);
    if (!task) throw new Error(`No Task ${id} in Goal ${plan.goalId}.`);
    return task;
  }

  // --- Detours -------------------------------------------------------------

  /** Declares that the work is splitting off from the plan, branching from the current Task. */
  startDetour(title: string, reason: string, goalId?: string): Detour {
    const { plan } = this.requireClaim(goalId);
    const open = plan.openDetour;
    if (open) throw new Error(`Detour ${open.id} is still open; end it (end_detour) before starting another.`);
    const detour = plan.startDetour(title, reason, plan.currentTask?.id);
    this.savePlan(plan);
    return detour;
  }

  /**
   * Ends the open Detour. Merge back leaves the Tasks alone; Return appends `tasks` (if any) to the
   * Task list; Recalibration drops every remaining Task and appends `tasks` as the new list.
   */
  endDetour(ending: DetourEnding, tasks: NewTask[] = [], goalId?: string): { detour: Detour; added: Task[]; dropped: Task[] } {
    const { plan } = this.requireClaim(goalId);
    const detour = plan.openDetour;
    if (!detour?.id) throw new Error("No open Detour to end.");
    let added: Task[] = [];
    let dropped: Task[] = [];
    if (ending === "merge back") {
      plan.setDetourStatus(detour.id, "merged back");
    } else if (ending === "return") {
      plan.setDetourStatus(detour.id, "returned");
      if (tasks.length > 0) added = plan.addTasks(tasks, detour.id);
    } else {
      if (tasks.length === 0) throw new Error("A Recalibration needs the new Task list that replaces the remaining Tasks.");
      plan.setDetourStatus(detour.id, "recalibrated");
      dropped = plan.tasks.filter((t) => !FINISHED.includes(t.status));
      for (const t of dropped) plan.dropTask(t.id!, { droppedBy: detour.id });
      added = plan.addTasks(tasks, detour.id);
    }
    this.savePlan(plan);
    return { detour: plan.detour(detour.id)!, added, dropped: dropped.map((t) => plan.task(t.id!)!) };
  }

  // --- decisions and notes ---------------------------------------------------

  /** Records a choice made for a claimed Goal that is not a lasting project rule, linked to `task` or else the Task in progress. */
  addDecision(text: string, goalId?: string, task?: string, tags?: string[]): Decision {
    const { plan } = this.annotatable(goalId);
    const decision = plan.addDecision(text, task ?? plan.currentTask?.id, tags);
    this.markItems(plan, [decision.id]);
    this.savePlan(plan);
    return plan.decision(decision.id!)!;
  }

  /** Rewords a decision, or removes it when the text is empty; returns undefined when removed. */
  updateDecision(id: string, text: string, goalId?: string, tags?: string[]): Decision | undefined {
    const { plan } = this.annotatable(goalId);
    plan.assignMissingIds();
    let result: Decision | undefined;
    if (text.trim()) {
      this.markItems(plan, [plan.setDecision(id, text, tags).id]);
      result = plan.decision(id);
    } else plan.removeDecision(id);
    this.savePlan(plan);
    return result;
  }

  // --- manual tests -------------------------------------------------------------

  /**
   * Adds something for the Developer to try by hand to a Goal (any not dropped, claimed or not, without claiming it).
   * On a finished Goal the new pending test puts it back to "waiting on manual tests" so it is not lost.
   */
  addHandTest(text: string, goalId?: string, task?: string, rank?: HandRank): HandTest {
    const { goal, plan } = this.annotatable(goalId);
    const test = plan.addHandTest(text, task, rank);
    this.markItems(plan, [test.id]);
    this.savePlan(plan);
    if (goal.status === "done" && test.result === "pending") {
      const roadmap = this.roadmap();
      roadmap.setGoalStatus(goal.id, "started");
      roadmap.setWaitingOnTests(goal.id, true);
      this.saveRoadmap(roadmap);
    }
    return plan.handTest(test.id!)!;
  }

  /** Rewords a manual test or changes its Task, or removes it when the text is empty; undefined when removed. */
  updateHandTest(id: string, changes: { text?: string; task?: string }, goalId?: string): HandTest | undefined {
    const { plan } = this.annotatable(goalId);
    plan.assignMissingIds();
    let result: HandTest | undefined;
    if (changes.text !== undefined && !changes.text.trim()) plan.removeHandTest(id);
    else {
      plan.updateHandTest(id, changes);
      this.markItems(plan, [id]);
      result = plan.handTest(id);
    }
    this.savePlan(plan);
    return result;
  }

  /**
   * Records a mark on a manual test (the dashboard calls it for the Developer; the AI's `save_hand_test`
   * passes by "AI"), needing no Claim and working on any Goal on the Roadmap. The AI's mark records who made it,
   * keeps its note for every result and is already seen; the Developer's mark replaces it. "doesn't work" adds a pending Task to the Goal, titled
   * from the test and summarising the note, and reopens a finished Goal so the next Session sees it.
   * Marking again or clearing (`pending`) drops that Task if nobody has started it.
   */
  markHandTest(goalId: string, id: string, result: HandResult, note?: string, by?: "AI"): HandTest {
    const roadmap = this.roadmap();
    const goal = roadmap.goal(goalId);
    if (!goal) throw new Error(`No Goal ${goalId} on the Roadmap.`);
    if (goal.status === "dropped") throw new Error(`Goal ${goalId} is dropped; its manual tests cannot be marked.`);
    const plan = this.plan(goalId);
    plan.assignMissingIds();
    const test = plan.handTest(id);
    if (!test) throw new Error(`No manual test ${id} in Goal ${goalId}.`);
    const text = note?.trim().slice(0, MAX_HAND_NOTE);
    plan.markHandTest(id, result, text, this.now(), by);
    let reopen = false;
    const added = test.taskAdded ? plan.task(test.taskAdded) : undefined;
    if (result !== "doesn't work") {
      if (added?.id && added.status === "pending")
        plan.dropTask(added.id, { reason: "The manual test was marked again, so this Task is not needed." });
      plan.setHandTestTask(id, undefined);
    } else if (added?.id && added.status !== "dropped") {
      plan.updateTask(added.id, { summary: handFailureSummary(test.text, text) });
    } else {
      const [task] = plan.addTasks([{ title: handFailureTitle(test.text), summary: handFailureSummary(test.text, text), fromHandTest: id }]);
      plan.setHandTestTask(id, task!.id);
      reopen = goal.status === "done" || goal.status === "testing";
    }
    this.savePlan(plan);
    // A Goal waiting on these tests finishes once none is left unmarked and no failure added a Task.
    const finished = goal.status === "testing" && !reopen && plan.tasks.every((t) => FINISHED.includes(t.status)) && plan.handTests.every((h) => h.result !== "pending");
    if (reopen || finished) {
      roadmap.setGoalStatus(goalId, finished ? "done" : "started");
      roadmap.setWaitingOnTests(goalId, false);
      this.saveRoadmap(roadmap);
    }
    return plan.handTest(id)!;
  }

  /**
   * Marks a manual test as needing the Developer (their real accounts, another computer, a phone), or
   * takes that off. Like a mark, it needs no Claim and works on any Goal that is not dropped.
   */
  setHandTestNeedsDeveloper(goalId: string, id: string, on: boolean): HandTest {
    const goal = this.roadmap().goal(goalId);
    if (!goal) throw new Error(`No Goal ${goalId} on the Roadmap.`);
    if (goal.status === "dropped") throw new Error(`Goal ${goalId} is dropped; its manual tests cannot be changed.`);
    const plan = this.plan(goalId);
    plan.assignMissingIds();
    if (!plan.handTest(id)) throw new Error(`No manual test ${id} in Goal ${goalId}.`);
    plan.setHandTestNeedsDeveloper(id, on);
    this.markItems(plan, [id]);
    this.savePlan(plan);
    return plan.handTest(id)!;
  }

  /** Sets a manual test's priority and its try-now highlight (what is left out stays). Like a mark, it needs no Claim. */
  setHandTestRank(goalId: string, id: string, rank: HandRank): HandTest {
    const goal = this.roadmap().goal(goalId);
    if (!goal) throw new Error(`No Goal ${goalId} on the Roadmap.`);
    if (goal.status === "dropped") throw new Error(`Goal ${goalId} is dropped; its manual tests cannot be changed.`);
    const plan = this.plan(goalId);
    plan.assignMissingIds();
    if (!plan.handTest(id)) throw new Error(`No manual test ${id} in Goal ${goalId}.`);
    plan.setHandTestRank(id, rank);
    this.markItems(plan, [id]);
    this.savePlan(plan);
    return plan.handTest(id)!;
  }

  /** Untried manual tests the AI should try itself: waiting more than `afterDays`, not needing the Developer, oldest first. */
  overdueHandTests(afterDays: number): ({ goal: string } & UntriedTest)[] {
    const flat = this.untriedBacklog().flatMap((g) => g.tests.map((t) => ({ goal: g.id, ...t })));
    return overdueForAI(flat, afterDays, this.now());
  }

  /** Every goal that still has things to try by hand, with each untried thing, for the backlog view. Dropped goals are left out. */
  untriedBacklog(): { id: string; title: string; status: string; tests: UntriedTest[] }[] {
    const out: { id: string; title: string; status: string; tests: UntriedTest[] }[] = [];
    for (const g of this.roadmap().goals) {
      if (g.status === "dropped") continue;
      let plan: PlanFile;
      try {
        plan = this.plan(g.id);
      } catch {
        continue;
      }
      const tests = plan.handTests.filter((h) => h.result === "pending" && h.id).map((h) => ({ id: h.id!, text: h.text, ...(h.added?.at ? { at: h.added.at } : {}), needsDeveloper: h.needsDeveloper === true, priority: h.priority ?? "normal", tryNow: h.tryNow === true }));
      if (tests.length > 0) out.push({ id: g.id, title: g.title, status: g.status, tests });
    }
    return out;
  }

  /**
   * Marks untried things "won't test" in bulk: every one in `goals`, and/or every one untried for more
   * than `olderThanDays` (see backlog.ts). With neither, nothing is closed. A goal that waited only on
   * them finishes, as when they are marked one by one. Say how many were closed, in how many goals.
   */
  closeUntried(options: { goals?: string[]; olderThanDays?: number }): { closed: number; goals: number } {
    const flat = this.untriedBacklog().flatMap((g) => g.tests.map((t) => ({ goal: g.id, id: t.id, text: t.text, at: t.at })));
    const chosen = selectToClose(flat, { ...options, now: this.now() });
    for (const t of chosen) this.markHandTest(t.goal, t.id, "won't test", "Closed in bulk from the backlog.");
    return { closed: chosen.length, goals: new Set(chosen.map((t) => t.goal)).size };
  }

  /**
   * Notes that the Agent has been shown the Developer's marks on a claimed Goal, so the next status
   * calls only the later ones new. Nothing is written when there are none.
   */
  acknowledgeHandTests(goalId: string): void {
    const plan = this.plan(goalId);
    if (plan.markHandTestsSeen()) this.savePlan(plan);
  }

  // --- talking with the Developer ----------------------------------------------------

  /** Changes a claimed Goal's Plan File (with every item given an ID) and saves it. */
  /** Changes the talk of a claimed Goal (with every item given an ID) and saves it; `plan` is its Plan File, to check Task IDs. */
  private inClaimedTalk<T>(goalId: string | undefined, body: (talk: PlanFile, plan: PlanFile) => T): T {
    const { goal, plan } = this.requireClaim(goalId);
    const talk = this.talk(goal.id);
    talk.assignMissingIds();
    const result = body(talk, plan);
    this.saveTalk(talk);
    return result;
  }

  /** A Goal the Developer can write to from the dashboard: any Goal on the Roadmap that is not dropped, or the whole project. */
  private talkable(goalId: string): PlanFile {
    if (goalId === PROJECT_TALK) {
      const talk = this.talk(goalId);
      talk.assignMissingIds();
      return talk;
    }
    const goal = this.roadmap().goal(goalId);
    if (!goal) throw new Error(`No Goal ${goalId} on the Roadmap.`);
    if (goal.status === "dropped") throw new Error(`Goal ${goalId} is cancelled; it takes no messages.`);
    const talk = this.talk(goalId);
    talk.assignMissingIds();
    return talk;
  }

  /** A message from the Developer (this is what the dashboard calls), needing no Claim. */
  sendMessage(goalId: string, text: string): Message {
    const words = cutText(text);
    if (!words) throw new Error("The message is empty.");
    const talk = this.talkable(goalId);
    const message = talk.addMessage(words, this.now());
    this.saveTalk(talk);
    return message;
  }

  /** The Developer takes a message back, which they can only do while the Agent has not seen it. */
  deleteMessage(goalId: string, id: string): void {
    const talk = this.talkable(goalId);
    const message = talk.message(id);
    if (!message) throw new Error(`No message ${id} in Goal ${goalId}.`);
    if (message.state !== "new") throw new Error(`Your AI has already seen message ${id}, so it can't be taken back. Send another one instead.`);
    talk.removeMessage(id);
    this.saveTalk(talk);
  }

  /**
   * The Developer removes something from a conversation on the dashboard: a message they wrote (read
   * or not, with the AI's reply) or a question the AI asked that is answered or withdrawn. A question
   * still waiting for an answer cannot be removed, only answered. The AI is not told.
   */
  removeFromTalk(goalId: string, id: string): void {
    const talk = this.talkable(goalId);
    if (talk.message(id)) talk.removeMessage(id);
    else {
      const question = talk.question(id);
      if (!question) throw new Error(`No message ${id} in Goal ${goalId}.`);
      if (question.state === "open") throw new Error(`Your AI is still waiting for your answer to ${id}, so it can't be removed. Answer it instead.`);
      talk.removeQuestion(id);
    }
    this.saveTalk(talk);
  }

  /**
   * Removes every finished message from a conversation: the Developer's messages the AI has read or
   * answered, and questions that are answered (and the answer shown to the AI) or withdrawn. Messages
   * the AI has not read yet, open questions and answers it has not seen stay. Gives how many went.
   */
  clearFinishedTalk(goalId: string): number {
    const talk = this.talkable(goalId);
    const messages = talk.messages.filter((m) => m.state !== "new").map((m) => m.id!);
    const questions = talk.questions.filter((q) => q.state === "withdrawn" || (q.state === "answered" && q.seen)).map((q) => q.id!);
    for (const id of messages) talk.removeMessage(id);
    for (const id of questions) talk.removeQuestion(id);
    if (messages.length + questions.length > 0) this.saveTalk(talk);
    return messages.length + questions.length;
  }

  /** The Developer's answer to a question: one of its choices or their own words, kept as a decision too. */
  answerQuestion(goalId: string, id: string, answer: string): Question {
    const words = cutText(answer);
    if (!words) throw new Error("The answer is empty.");
    const talk = this.talkable(goalId);
    const question = talk.question(id);
    if (!question) throw new Error(`No question ${id} in Goal ${goalId}.`);
    // Alternatives the AI went ahead with can still be picked; the AI is told when the pick differs.
    if (question.state === "answered" && question.chosenBy !== "AI") throw new Error(`Question ${id} is already answered.`);
    if (question.state === "withdrawn") throw new Error(`Question ${id} was withdrawn by your AI; it no longer needs an answer.`);
    // The choice itself belongs to the plan (committed); the talk stays in the talk file.
    const plan = this.plan(goalId);
    const text = `${question.text} The Developer answered: ${words}`;
    const decision = question.decision && plan.decision(question.decision) ? plan.setDecision(question.decision, text) : plan.addDecision(text);
    this.savePlan(plan);
    const same = question.chosenBy === "AI" && question.wentAhead === words;
    const answered = talk.answerQuestion(id, words, this.now(), decision.id, same);
    this.saveTalk(talk);
    return answered;
  }

  /** The Developer asks for other options than the alternatives offered; the AI is told with a notice. */
  requestMoreAlternatives(goalId: string, id: string): Question {
    const talk = this.talkable(goalId);
    const question = talk.question(id);
    if (!question) throw new Error(`No question ${id} in Goal ${goalId}.`);
    if (question.alternatives.length === 0) throw new Error(`Question ${id} has no alternatives to replace.`);
    if (question.state === "withdrawn") throw new Error(`Question ${id} was withdrawn by your AI.`);
    if (question.moreRequested) throw new Error(`You already asked for other options to ${id}.`);
    const asked = talk.requestMore(id);
    talk.addMessage(`On the dashboard I asked for other options to question ${id} "${question.text}". Offer new ones with ask_developer.`, this.now());
    this.saveTalk(talk);
    return asked;
  }

  /** Open alternatives whose wait is over: the AI goes ahead with its pick (closeOverdue). */
  private overdue(talk: PlanFile): Question[] {
    const now = this.now().getTime();
    return talk.questions.filter((q) => q.state === "open" && q.recommended !== undefined && q.proceeds !== undefined && Date.parse(q.proceeds) <= now);
  }

  /**
   * Closes alternatives nobody picked in time: answered by the AI with its recommended option and
   * kept as a decision, not yet shown to it, so its next look tells it to go ahead.
   */
  private closeOverdue(goalId: string, talk: PlanFile, told = false): Question[] {
    const due = this.overdue(talk);
    if (due.length === 0) return [];
    const plan = this.plan(goalId);
    const closed = due.map((q) => {
      const pick = q.alternatives[(q.recommended ?? 1) - 1]?.title ?? q.choices[0];
      const decision = plan.addDecision(`${q.text} Your AI went ahead with its recommended option: ${pick}`);
      return talk.goAhead(q.id!, this.now(), decision.id, told);
    });
    this.savePlan(plan);
    return closed;
  }

  /**
   * The messages and answers from the Developer the Agent has not been shown yet on a Goal, marked
   * as shown. Nothing is written when there are none.
   */
  takeNewFromDeveloper(goalId: string): FromDeveloper {
    const talk = this.talk(goalId);
    const at = this.now();
    if (goalId !== PROJECT_TALK) this.closeOverdue(goalId, talk);
    const news = { messages: talk.takeNewMessages(at), answers: talk.takeNewAnswers(at) };
    if (news.messages.length > 0 || news.answers.length > 0) this.saveTalk(talk);
    return news;
  }

  /** For a status: messages not replied to, questions still open and answers not shown yet; empty when the talk cannot be read. */
  private talkStatus(goalId: string): Pick<Status, "messages" | "questions" | "answers"> {
    try {
      const talk = this.talk(goalId);
      return {
        messages: talk.messages.filter((m) => m.state !== "replied"),
        questions: talk.questions.filter((q) => q.state === "open"),
        answers: talk.questions.filter((q) => q.state === "answered" && !q.seen),
      };
    } catch {
      return { messages: [], questions: [], answers: [] };
    }
  }

  /** Whether a Goal has anything from the Developer the Agent has not been shown; only reads. */
  hasNewFromDeveloper(goalId: string): boolean {
    try {
      if (!existsSync(this.path(TALK_DIR, `${goalId}.md`))) return false;
      const talk = this.talk(goalId);
      return talk.messages.some((m) => m.state === "new") || talk.questions.some((q) => q.state === "answered" && !q.seen) || this.overdue(talk).length > 0;
    } catch {
      return false;
    }
  }

  /** The Agent's reply to one of the Developer's messages, on a claimed Goal. */
  replyToDeveloper(id: string, reply: string, goalId?: string): Message {
    const words = cutText(reply);
    if (!words) throw new Error("Write the reply: a sentence or two on what you did or will do.");
    return this.inClaimedTalk(goalId, (talk) => {
      if (!talk.message(id)) throw new Error(`No message ${id} in Goal ${talk.goalId}.`);
      return talk.replyToMessage(id, words, this.now());
    });
  }

  /** The Agent's reply to one of the Developer's messages to the whole project; any Session can give it. */
  replyToProjectMessage(id: string, reply: string): Message {
    const words = cutText(reply);
    if (!words) throw new Error("Write the reply: a sentence or two on what you did or will do.");
    const talk = this.talk(PROJECT_TALK);
    if (!talk.message(id)) throw new Error(`No message ${id} to the whole project.`);
    const message = talk.replyToMessage(id, words, this.now());
    this.saveTalk(talk);
    return message;
  }

  /** The Developer's messages to the whole project not replied to yet; empty when there are none or the file cannot be read. */
  projectMessages(): Message[] {
    try {
      if (!existsSync(this.path(TALK_DIR, `${PROJECT_TALK}.md`))) return [];
      return this.talk(PROJECT_TALK).messages.filter((m) => m.state !== "replied");
    } catch {
      return [];
    }
  }

  /** Asks the Developer a question with two to four choices, on a claimed Goal. */
  askDeveloper(text: string, choices: string[], options: { goal?: string; task?: string } = {}): Question {
    const words = cutText(text, 500);
    if (!words) throw new Error("Write the question.");
    const picks = choices.map((c) => cutText(c, 200)).filter(Boolean);
    if (picks.length < 2 || picks.length > 4) throw new Error("Give 2 to 4 choices, each a few words; the Developer can also answer in their own words.");
    if (new Set(picks.map((c) => c.toLowerCase())).size !== picks.length) throw new Error("Give different choices.");
    return this.inClaimedTalk(options.goal, (talk, plan) => {
      if (options.task && !plan.task(options.task)) throw new Error(`No Task ${options.task} in Goal ${plan.goalId}.`);
      return talk.addQuestion(words, picks, options.task || undefined, this.now());
    });
  }

  /**
   * Offers the Developer 2 to 4 alternatives, on a claimed Goal. Nothing waits on them: after
   * `waitMinutes` (at once when 0) the AI goes ahead with its recommended one, and a later pick of
   * another comes to it as news.
   */
  askAlternatives(text: string, alternatives: Alternative[], options: { recommended?: number; waitMinutes: number; goal?: string; task?: string }): Question {
    const words = cutText(text, 500);
    if (!words) throw new Error("Write the question.");
    const alts = alternatives.map((a) => ({ title: cutText(a.title, 200), about: cutText(a.about ?? "", 300) || undefined, picture: a.picture?.trim() || undefined }));
    if (alts.length < 2 || alts.length > 4 || alts.some((a) => !a.title)) throw new Error("Give 2 to 4 alternatives, each with a short title.");
    if (new Set(alts.map((a) => a.title.toLowerCase())).size !== alts.length) throw new Error("Give alternatives with different titles.");
    const recommended = options.recommended ?? 1;
    if (!Number.isInteger(recommended) || recommended < 1 || recommended > alts.length) throw new Error(`recommended must be 1 to ${alts.length}: the alternative you would pick.`);
    return this.inClaimedTalk(options.goal, (talk, plan) => {
      if (options.task && !plan.task(options.task)) throw new Error(`No Task ${options.task} in Goal ${plan.goalId}.`);
      const pictures = this.pictures(plan.goalId).map((p) => p.id);
      for (const a of alts) if (a.picture && !pictures.includes(a.picture)) throw new Error(`No picture ${a.picture} in Goal ${plan.goalId}; attach it first, or leave the picture out.`);
      const at = this.now();
      const q = talk.addAlternatives(words, alts, recommended, new Date(at.getTime() + Math.max(0, options.waitMinutes) * 60_000), options.task || undefined, at);
      if (options.waitMinutes > 0) return q;
      return this.closeOverdue(plan.goalId, talk, true).find((c) => c.id === q.id) ?? q;
    });
  }

  /** Withdraws a question that no longer needs an answer, on a claimed Goal. */
  withdrawQuestion(id: string, goalId?: string): Question {
    return this.inClaimedTalk(goalId, (talk) => {
      const q = talk.question(id);
      if (!q) throw new Error(`No question ${id} in Goal ${talk.goalId}.`);
      if (q.state === "answered") throw new Error(`Question ${id} is already answered (${q.answer}); it can't be withdrawn.`);
      return talk.withdrawQuestion(id);
    });
  }

  /** A Goal a note can go to: any Goal on the Roadmap that is not dropped, claimed or not. */
  private notable(goalId: string): PlanFile {
    const goal = this.roadmap().goal(goalId);
    if (!goal) throw new Error(`No Goal ${goalId} on the Roadmap.`);
    if (goal.status === "dropped") throw new Error(`Goal ${goalId} is dropped; put the note on another Goal.`);
    return this.plan(goalId);
  }

  /**
   * Notes something that belongs to a Goal, which may not be the one being worked on; then the
   * note says which Goal that was (when this Session holds just one).
   */
  addNote(goalId: string, text: string): Note {
    const plan = this.notable(goalId);
    const working = this.from ? undefined : this.claimedGoal();
    const note = plan.addNote(text, working && working.id !== goalId ? working.ref : undefined);
    this.markItems(plan, [note.id]);
    this.savePlan(plan);
    return plan.note(note.id!)!;
  }

  /** Rewords or resolves a note, or removes it when the text is empty; returns undefined when removed. */
  updateNote(goalId: string, id: string, changes: { text?: string; resolved?: boolean }): Note | undefined {
    // From another project, only adding a note is allowed on a Goal a running Session holds.
    if (this.from) this.changeable(goalId, { done: true });
    const plan = this.notable(goalId);
    plan.assignMissingIds();
    let result: Note | undefined;
    if (changes.text !== undefined && !changes.text.trim()) plan.removeNote(id);
    else {
      plan.updateNote(id, changes);
      this.markItems(plan, [id]);
      result = plan.note(id);
    }
    this.savePlan(plan);
    return result;
  }

  /**
   * The Developer rewords a goal's decision on the dashboard, or removes it with an empty text; no
   * Claim is needed. Undefined when removed.
   */
  editDecision(goalId: string, id: string, text: string): Decision | undefined {
    const plan = this.notable(goalId);
    plan.assignMissingIds();
    if (!plan.decision(id)) throw new Error(`No decision ${id} in Goal ${goalId}.`);
    let result: Decision | undefined;
    if (text.trim()) {
      this.markItems(plan, [plan.setDecision(id, text).id]);
      result = plan.decision(id);
    } else plan.removeDecision(id);
    this.savePlan(plan);
    return result;
  }

  // --- Ideas and Project rules --------------------------------------

  recordIdea(title: string, note?: string): Idea {
    const roadmap = this.roadmap();
    const idea = roadmap.addIdea(title, note);
    this.saveRoadmap(roadmap);
    return idea;
  }

  /** Turns an Idea into a Task in the claimed Goal, or into a new Goal on the Roadmap. */
  promoteIdea(ideaId: string, to: "task"): Task;
  promoteIdea(ideaId: string, to: "goal"): Goal;
  promoteIdea(ideaId: string, to: "task" | "goal"): Task | Goal;
  promoteIdea(ideaId: string, to: "task" | "goal"): Task | Goal {
    const idea = this.roadmap().idea(ideaId);
    if (!idea) throw new Error(`No Idea ${ideaId} on the Roadmap.`);
    if (idea.promotedTo) throw new Error(`Idea ${ideaId} was already promoted to ${idea.promotedTo}.`);
    let promoted: Task | Goal;
    if (to === "task") {
      const { plan } = this.requireClaim();
      promoted = plan.addTasks([{ title: idea.title }])[0]!;
      this.savePlan(plan);
    } else {
      promoted = this.addGoal(idea.title);
    }
    const roadmap = this.roadmap();
    roadmap.setPromotedTo(ideaId, promoted.ref!);
    this.saveRoadmap(roadmap);
    return promoted;
  }

  /** Adds a Project rule; with `helpersAtOnce`, it sets the project's subagent limit. */
  addStandingInstruction(text: string, hard = false, helpersAtOnce?: number, tags: string[] = []): StandingInstruction {
    const roadmap = this.roadmap();
    const instruction = roadmap.addStandingInstruction(text, hard, helpersAtOnce, tags);
    this.saveRoadmap(roadmap);
    return instruction;
  }

  /**
   * Rewords a Project rule and/or makes it a hard rule (or a preference again), or removes it
   * when the text is empty; returns undefined when removed.
   */
  updateStandingInstruction(id: string, changes: { text?: string; hard?: boolean; helpersAtOnce?: number; tags?: string[] }): StandingInstruction | undefined {
    if (changes.text === undefined && changes.hard === undefined && changes.helpersAtOnce === undefined && changes.tags === undefined)
      throw new Error("Give the new text or hard, or helpers_at_once.");
    const roadmap = this.roadmap();
    let result: StandingInstruction | undefined;
    if (changes.text !== undefined && !changes.text.trim()) roadmap.removeStandingInstruction(id);
    else result = roadmap.setStandingInstruction(id, changes);
    this.saveRoadmap(roadmap);
    return result;
  }

  // --- estimates, the subagent limit and the schedule ------------------------------

  /** Every open Goal with its Tasks, in Roadmap order; a Goal whose Plan File cannot be read has none. */
  private plannedGoals(roadmap: Roadmap): { goal: Goal; tasks: Task[] }[] {
    return roadmap.goals
      .filter((g) => g.status !== "done" && g.status !== "dropped")
      .map((goal) => {
        try {
          return { goal, tasks: this.plan(goal.id).tasks };
        } catch {
          return { goal, tasks: [] };
        }
      });
  }

  /**
   * How many subagents are at work now, against the subagent limit and the rule that sets it (none when there
   * is no limit). A subagent is a Task marked "with a helper" in a Goal that is not done or dropped, or a fresh
   * chat (liveSessions.ts) that is a subagent chat (in a git worktree, or `helper`); one whose branch or folder
   * matches a marked Task counts once, also when the app decorated the branch's name (isDecorated). Chats outside a worktree never count, however many are open. The limit is
   * the project's own when a rule of it sets one, else the lowest of the rules for everything (`global`). The hook, get_status and the
   * dashboard all ask this.
   */
  helperLoad(options: { chats?: readonly { session: string; worktree?: string; branch?: string; helper?: boolean; seen?: string }[]; global?: readonly GlobalRule[] } = {}): {
    busy: number;
    which: string[];
    limit: number | undefined;
    rule: { id: string; text: string } | undefined;
    chats: number | undefined;
  } {
    const roadmap = this.roadmap();
    const keys = helperKeys(this.plannedGoals(roadmap));
    const chats = options.chats?.length;
    const nowMs = this.now().getTime();
    const which = [...keys.values()].map((k) => k.label);
    // One entry per subagent chat; two connections of one chat share its branch or folder.
    const working = new Map<string, { label: string; branch?: string; folder?: string }>();
    for (const c of options.chats ?? []) {
      if (!c.worktree && !c.helper) continue;
      const seen = c.seen ? Date.parse(c.seen) : NaN;
      if (Number.isFinite(seen) && nowMs - seen > 5 * 60_000) continue;
      const key = c.branch ? `b:${c.branch}` : c.worktree ? `f:${c.worktree}` : `s:${c.session}`;
      if (!working.has(key))
        working.set(key, {
          label: c.branch ? `branch ${c.branch}` : c.worktree ? `folder ${c.worktree}` : `chat ${c.session}`,
          ...(c.branch ? { branch: c.branch } : {}),
          ...(c.worktree ? { folder: c.worktree } : {}),
        });
    }
    // Each marked Task's subagent takes the one chat that is its own, the surest match first.
    const marked = new Set(keys.values());
    const sameChat: ((k: Subagent, c: { branch?: string; folder?: string }) => boolean)[] = [
      (k, c) => !!k.branch && k.branch === c.branch,
      (k, c) => !!k.folder && !!c.folder && pathKey(k.folder) === pathKey(c.folder),
      (k, c) => !!k.branch && !!c.branch && isDecorated(c.branch, k.branch),
    ];
    for (const same of sameChat)
      for (const [key, c] of working)
        for (const k of marked)
          if (same(k, c)) {
            marked.delete(k);
            working.delete(key);
            break;
          }
    which.push(...[...working.values()].map((c) => c.label));
    const busy = which.length;
    const own = helperLimit(roadmap.standingInstructions);
    let found: { limit: number; rule: { id: string; text: string } } | undefined = own ? { limit: own.limit, rule: { id: own.rule.id ?? "", text: own.rule.text } } : undefined;
    // The project's own limit replaces the global one, higher or lower (the Developer's choice, 2026-12-25).
    for (const g of own ? [] : (options.global ?? [])) {
      const limit = ruleLimit(g);
      if (limit && (!found || limit < found.limit)) found = { limit, rule: g };
    }
    return { busy, which, limit: found?.limit, rule: found?.rule, chats };
  }

  /**
   * Warnings about subagent work left behind, across every Goal: a finished Task whose subagent branch
   * still has unmerged work, and a Task checked for more than a day. Only reads; never throws.
   */
  helperWarnings(): string[] {
    try {
      const candidates = this.roadmap().goals.filter((g) => g.status !== "done" && g.status !== "dropped").flatMap((g) => {
        try {
          return this.plan(g.id).tasks.map((task) => ({ goal: g.id, task }));
        } catch {
          return [];
        }
      });
      return orphanWarnings(candidates, () => gitBranches(this.root), this.now());
    } catch {
      return [];
    }
  }

  /** The schedule of the open work, from the estimates, the Roadmap's order and the subagent limit (see schedule.ts). */
  schedule(estimates?: EstimateSettings): Schedule {
    const roadmap = this.roadmap();
    return computeSchedule(this.plannedGoals(roadmap), helperLimit(roadmap.standingInstructions)?.limit, this.now(), this.calibration(estimates)?.factor);
  }

  /** How far finished Tasks ran from their estimates (see calibration in stats.ts); undefined when learning is off. */
  calibration(estimates?: EstimateSettings): Calibration | undefined {
    if (!estimates?.learn) return undefined;
    const goals = this.roadmap().goals.map((g) => {
      try {
        const plan = this.plan(g.id);
        return { id: g.id, title: g.title, status: g.status, tasks: plan.tasks, detours: plan.detours };
      } catch {
        return { id: g.id, title: g.title, status: g.status, tasks: [], detours: [] };
      }
    });
    return calibration(goals, this.now(), { window: estimates.window, min: MIN_SAMPLES });
  }

  // --- Project context -----------------------------------------------------

  /** The Project context, without the file's heading; empty when there is none. */
  context(): string {
    const text = this.readText(this.path(CONTEXT_FILE)) ?? "";
    return text.replace(/^\s*# Important context[^\S\n]*\n/, "").trim();
  }

  /** Replaces the Project context; empty text clears it. */
  setContext(text: string): string {
    const context = text.trim();
    if (context.length > MAX_CONTEXT_LENGTH)
      throw new Error(
        `The Project context is too long: ${context.length} characters, and the limit is ${MAX_CONTEXT_LENGTH}. ` +
          "Keep only what matters in every conversation, and shorten the rest.",
      );
    this.writeText(this.path(CONTEXT_FILE), context ? `${CONTEXT_HEADING}\n\n${context}\n` : `${CONTEXT_HEADING}\n`);
    return context;
  }

  // --- people -----------------------------------------------------------------

  /** The people the project's Tasks can wait on (see people.ts), in the file's order. */
  people(): Person[] {
    return parsePeople(this.readText(this.path(PEOPLE_FILE)) ?? "");
  }

  /** The person with this name or ID, added (without a role) when new. */
  private ensurePerson(nameOrId: string): Person {
    const people = this.people();
    const known = findPerson(people, nameOrId);
    if (known) return known;
    const name = personName(nameOrId);
    if (!name) throw new Error("Give the person a name.");
    const added: Person = { id: nextPersonId(people), name };
    this.writeText(this.path(PEOPLE_FILE), formatPeople([...people, added]));
    return added;
  }

  /** Adds a person, or sets the role of one already known (an empty role removes it). */
  addPerson(nameOrId: string, role?: string): Person {
    const person = this.ensurePerson(nameOrId);
    if (role === undefined) return person;
    const people = this.people();
    const p = people.find((x) => x.id === person.id)!;
    const text = role.replace(/\s+/g, " ").trim();
    if (text) p.role = text;
    else delete p.role;
    this.writeText(this.path(PEOPLE_FILE), formatPeople(people));
    return p;
  }

  // --- risks ------------------------------------------------------------------

  /** The project's risks (see risks.ts), in the file's order. */
  risks(): Risk[] {
    return parseRisks(this.readText(this.path(RISKS_FILE)) ?? "");
  }

  /** The linked goals by their real IDs, refusing any not on the Roadmap. */
  private riskGoals(ids: string[]): string[] {
    const roadmap = this.roadmap();
    return [
      ...new Set(
        ids.map((id) => {
          const goal = roadmap.goal(id.trim());
          if (!goal) throw new Error(`No Goal ${id.trim()} on the Roadmap; link a risk only to goals that are on it.`);
          return goal.id;
        }),
      ),
    ];
  }

  /** Adds a risk at the end of the list, open unless a status is given. */
  addRisk(risk: RiskChanges & { title: string; likelihood: Level; impact: Level }): Risk {
    const title = riskLine(risk.title);
    if (!title) throw new Error("Give the risk a title with words in it.");
    const risks = this.risks();
    const added: Risk = {
      id: nextRiskId(risks),
      title,
      likelihood: risk.likelihood,
      impact: risk.impact,
      ...(risk.mitigation && riskLine(risk.mitigation) ? { mitigation: riskLine(risk.mitigation) } : {}),
      ...(risk.owner && riskLine(risk.owner) ? { owner: riskLine(risk.owner) } : {}),
      goals: this.riskGoals(risk.goals ?? []),
      status: risk.status ?? "open",
    };
    this.writeText(this.path(RISKS_FILE), formatRisks([...risks, added]));
    return added;
  }

  /** Changes the fields given of a risk; an empty mitigation or owner removes it. */
  updateRisk(id: string, changes: RiskChanges): Risk {
    const risks = this.risks();
    const risk = risks.find((r) => r.id === id.trim().toLowerCase());
    if (!risk) throw new Error(`No risk ${id} on the risks list.`);
    if (changes.title !== undefined) {
      const title = riskLine(changes.title);
      if (!title) throw new Error("Give the risk a title with words in it.");
      risk.title = title;
    }
    if (changes.likelihood) risk.likelihood = changes.likelihood;
    if (changes.impact) risk.impact = changes.impact;
    if (changes.status) risk.status = changes.status;
    if (changes.goals) risk.goals = this.riskGoals(changes.goals);
    for (const key of ["mitigation", "owner"] as const)
      if (changes[key] !== undefined) {
        const text = riskLine(changes[key]!);
        if (text) risk[key] = text;
        else delete risk[key];
      }
    this.writeText(this.path(RISKS_FILE), formatRisks(risks));
    return risk;
  }

  // --- project notes (notes.ts) ------------------------------------------------

  /** The project's tagged notes and what its tags are about. */
  projectNotes(): NotesData {
    return parseNotes(this.readText(this.path(NOTES_FILE)) ?? "");
  }

  /** Every Task and decision with tags, in every Goal, finished and archived ones too. */
  taggedItems(): TaggedItem[] {
    return this.roadmap().goals.flatMap((g) => {
      try {
        // most plan files have no tags: only those that do are read in full
        const text = this.readText(this.path("goals", `${g.id}.md`)) ?? this.archivedEntry(g.id)?.goal.text;
        if (!text?.includes("- tags:")) return [];
        const plan = this.plan(g.id);
        const item = (kind: TaggedItem["kind"], i: { id: string | undefined; tags?: string[] }, words: string, state?: string): TaggedItem[] =>
          i.tags && i.id ? [{ kind, goal: g.id, goalTitle: g.title, id: i.id, text: words, ...(state ? { state } : {}), tags: i.tags }] : [];
        return [...plan.tasks.flatMap((t) => item("Task", t, t.title, t.status)), ...plan.decisions.flatMap((d) => item("decision", d, d.text))];
      } catch {
        return []; // a plan file that can't be read has no tags to find
      }
    });
  }

  /** The tags already in use, for the hint when a new one looks like one of them. */
  tagsInUse(): string[] {
    return tagCounts(this.projectNotes(), [...this.taggedItems(), ...this.roadmap().standingInstructions.map((r) => ({ tags: r.tags ?? [] }))]).map((t) => t.tag);
  }

  private noteGoal(id: string): string {
    const goal = this.roadmap().goal(id.trim());
    if (!goal) throw new Error(`No Goal ${id.trim()} on the Roadmap; leave the goal out, or give one that is on it.`);
    return goal.id;
  }

  private noteText(text: string): string {
    const line = noteLine(text);
    if (!line) throw new Error("Write the note first.");
    return line;
  }

  private noteTags(tags: string[]): string[] {
    const kept = normaliseTags(tags);
    if (kept.length === 0) throw new Error("Give the note at least one tag, such as tags: [\"buttons\"].");
    return kept;
  }

  /** Sets or, with an empty line, removes what tags are about. */
  private describeTags(data: NotesData, describe: Record<string, string>): void {
    for (const [name, about] of Object.entries(describe)) {
      const tag = normaliseTag(name);
      if (!tag) continue;
      const line = noteLine(about);
      if (line) data.descriptions[tag] = line;
      else delete data.descriptions[tag];
    }
  }

  /** The note `self` (a new one when left out) may replace: one that is there, not yet replaced, and not after it. */
  private replaceable(data: NotesData, id: string, self?: string): ProjectNote {
    const wanted = id.trim().toLowerCase();
    if (wanted === self) throw new Error("A note can't replace itself.");
    const old = data.notes.find((n) => n.id === wanted);
    if (!old) throw new Error(data.removed?.some((r) => r.id === wanted) ? `Note ${wanted} was removed, so nothing can replace it.` : `No note ${wanted} among the project notes.`);
    const seen = new Set<string>();
    for (let at: ProjectNote | undefined = old; at?.replaces && !seen.has(at.id); at = data.notes.find((n) => n.id === at!.replaces)) {
      if (at.replaces === self) throw new Error(`${wanted} already replaces ${self}, so that would go in a circle.`);
      seen.add(at.id);
    }
    const by = replacedBy(data.notes).get(wanted)?.filter((n) => n !== self);
    if (by?.length) throw new Error(`${wanted} is already replaced by ${by.join(", ")}; replace that one instead.`);
    return old;
  }

  /** Adds notes and tag descriptions; all or nothing. */
  saveProjectNotes(notes: NewProjectNote[], describe: Record<string, string> = {}): ProjectNote[] {
    const data = this.projectNotes();
    const stamp = { at: this.now().toISOString(), by: this.actor };
    const added = notes.map((n) => {
      const words = noteLine(n.words ?? "");
      const old = n.replaces?.trim() ? this.replaceable(data, n.replaces) : undefined;
      const goal = n.goal?.trim() ? this.noteGoal(n.goal) : old?.goal;
      const note: ProjectNote = {
        id: nextNoteId(data),
        text: this.noteText(n.text),
        tags: this.noteTags(n.tags.length || !old ? n.tags : old.tags),
        ...(words ? { words } : {}),
        ...(goal ? { goal } : {}),
        ...(old ? { replaces: old.id } : {}),
        added: stamp,
        updated: stamp,
      };
      data.notes.push(note);
      return note;
    });
    this.describeTags(data, describe);
    this.writeText(this.path(NOTES_FILE), formatNotes(data));
    return added;
  }

  /** Changes a note, or removes it when the text is empty; returns undefined when removed. */
  updateProjectNote(id: string, changes: ProjectNoteChanges, describe: Record<string, string> = {}): ProjectNote | undefined {
    const data = this.projectNotes();
    const note = data.notes.find((n) => n.id === id.trim().toLowerCase());
    if (!note) throw new Error(`No note ${id} among the project notes.`);
    const remove = changes.text !== undefined && !changes.text.trim();
    if (remove) {
      data.notes.splice(data.notes.indexOf(note), 1);
      (data.removed ??= []).push({ id: note.id, ...(note.added ? { added: note.added } : {}), removed: { at: this.now().toISOString(), by: this.actor } });
    } else {
      if (changes.replaces !== undefined) {
        if (changes.replaces.trim()) note.replaces = this.replaceable(data, changes.replaces, note.id).id;
        else delete note.replaces;
      }
      if (changes.text !== undefined) note.text = this.noteText(changes.text);
      if (changes.tags !== undefined) note.tags = this.noteTags(changes.tags);
      if (changes.words !== undefined) {
        if (noteLine(changes.words)) note.words = noteLine(changes.words);
        else delete note.words;
      }
      if (changes.goal !== undefined) {
        if (changes.goal.trim()) note.goal = this.noteGoal(changes.goal);
        else delete note.goal;
      }
      note.updated = { at: this.now().toISOString(), by: this.actor };
    }
    this.describeTags(data, describe);
    this.writeText(this.path(NOTES_FILE), formatNotes(data));
    return remove ? undefined : note;
  }

  // --- milestones -------------------------------------------------------------

  /** The project's milestones (see milestones.ts), in the file's order. */
  milestones(): Milestone[] {
    return parseMilestones(this.readText(this.path(MILESTONES_FILE)) ?? "");
  }

  /** A milestone's goals by their real IDs: each on the Roadmap and under no other milestone. */
  private milestoneGoals(ids: string[], milestones: Milestone[], self?: string): string[] {
    const roadmap = this.roadmap();
    return [
      ...new Set(
        ids.map((id) => {
          const goal = roadmap.goal(id.trim());
          if (!goal) throw new Error(`No Goal ${id.trim()} on the Roadmap; put only goals that are on it under a milestone.`);
          const other = milestones.find((m) => m.id !== self && m.goals.includes(goal.id));
          if (other) throw new Error(`Goal ${goal.id} is already under milestone ${other.id} ${other.title}; a goal belongs to one milestone. Take it out there first.`);
          return goal.id;
        }),
      ),
    ];
  }

  private milestoneTarget(target: string): string | undefined {
    const t = target.trim();
    if (!t) return undefined;
    if (!isDay(t)) throw new Error(`Give the target as a date, such as 2026-12-15, not "${target}".`);
    return t;
  }

  /** Adds a milestone at the end, open, keeping its target and goals as first planned today. */
  addMilestone(m: { title: string; why?: string; target?: string; goals?: string[] }): Milestone {
    const title = milestoneLine(m.title);
    if (!title) throw new Error("Give the milestone a title with words in it.");
    const milestones = this.milestones();
    const target = m.target !== undefined ? this.milestoneTarget(m.target) : undefined;
    const goals = this.milestoneGoals(m.goals ?? [], milestones);
    const why = m.why ? milestoneLine(m.why) : "";
    const added: Milestone = {
      id: nextMilestoneId(milestones),
      title,
      ...(why ? { why } : {}),
      ...(target ? { target } : {}),
      goals,
      status: "open",
      planned: { on: dayOf(this.now()), ...(target ? { target } : {}), goals },
      changes: [],
    };
    this.writeText(this.path(MILESTONES_FILE), formatMilestones([...milestones, added]));
    return added;
  }

  /**
   * Changes a milestone. On the day it was planned it is still being planned, so its first plan
   * changes with it; after that the first plan stays, and a change to its target, goals or status is
   * recorded with the reason, which is then needed.
   */
  updateMilestone(
    id: string,
    changes: { title?: string; why?: string; target?: string; goals?: string[]; status?: Milestone["status"]; reason?: string },
  ): Milestone {
    const milestones = this.milestones();
    const m = milestones.find((x) => x.id === id.trim().toLowerCase());
    if (!m) throw new Error(`No milestone ${id} on the roadmap.`);
    const before = { target: m.target, goals: [...m.goals], status: m.status };
    if (changes.title !== undefined) {
      const title = milestoneLine(changes.title);
      if (!title) throw new Error("Give the milestone a title with words in it.");
      m.title = title;
    }
    if (changes.why !== undefined) {
      const why = milestoneLine(changes.why);
      if (why) m.why = why;
      else delete m.why;
    }
    if (changes.target !== undefined) {
      const target = this.milestoneTarget(changes.target);
      if (target) m.target = target;
      else delete m.target;
    }
    if (changes.goals) m.goals = this.milestoneGoals(changes.goals, milestones, m.id);
    if (changes.status) m.status = changes.status;
    const what = changeWords(before, m);
    if (what) {
      const today = dayOf(this.now());
      if (!m.planned.on || m.planned.on === today) {
        m.planned = { on: m.planned.on ?? today, ...(m.target ? { target: m.target } : {}), goals: [...m.goals] };
      } else {
        const reason = changes.reason ? milestoneLine(changes.reason) : "";
        if (!reason) throw new Error(`Milestone ${m.id} was planned on ${m.planned.on}, so its first plan is kept and this change (${what}) is recorded: say why it changed (reason).`);
        m.changes.push({ on: today, what, why: reason });
      }
    }
    this.writeText(this.path(MILESTONES_FILE), formatMilestones(milestones));
    return m;
  }

  /** The milestones as first planned beside what happened (milestones.ts), with when open goals should be done from the schedule. */
  actualMilestones(estimates?: EstimateSettings): ActualMilestone[] {
    const milestones = this.milestones();
    if (milestones.length === 0) return [];
    const finishIn = new Map(this.schedule(estimates).goals.map((g) => [g.id, g.finish]));
    const facts = this.roadmap().goals.map((g) => {
      let tasks: { finishedAt?: string; updated?: { at: string } }[] = [];
      let sideTrips = 0;
      try {
        const plan = this.plan(g.id);
        tasks = plan.tasks;
        sideTrips = plan.detours.length;
      } catch {
        // a plan that cannot be read adds no dates or Detours
      }
      const times = tasks.flatMap((t) => (t.finishedAt ? [t.finishedAt] : [])).sort();
      const finishedAt = g.status === "done" || g.status === "testing" ? (times.at(-1) ?? g.updated?.at) : undefined;
      // no date for a Goal that is paused, or has nothing scheduled (a finish of 0 would read as "now")
      const left = g.status === "paused" ? undefined : finishIn.get(g.id);
      return { id: g.id, title: g.title, status: g.status, sideTrips, ...(finishedAt ? { finishedAt } : {}), ...(left !== undefined && left > 0 ? { finishIn: left } : {}) };
    });
    return actualRoadmap(milestones, facts, this.now());
  }

  // --- ideas ---------------------------------------------------------------

  /** The Developer's ideas (see wishlist.ts), in its order, each with the files attached to it. */
  wishes(): Wish[] {
    return parseWishlist(this.readText(this.path(WISHLIST_FILE)) ?? "").map((w) => {
      const attachments = this.attachments(w.id);
      return attachments.length > 0 ? { ...w, attachments } : w;
    });
  }

  /** The files attached to an idea, in the order they were attached; only those its index lists. */
  private attachments(wishId: string): Attachment[] {
    const index = this.attachmentIndex(wishId);
    return Object.entries(index)
      .flatMap(([file, name]) => {
        try {
          const size = statSync(this.path(ATTACHMENTS_DIR, wishId, file)).size;
          return [{ file, name, size, path: `${PROGRESSOR_DIR}/${ATTACHMENTS_DIR}/${wishId}/${file}` }];
        } catch {
          return []; // taken away by hand
        }
      })
      .sort((a, b) => attachmentNumber(a.file) - attachmentNumber(b.file));
  }

  /** Stored name -> the name the file came with, for one idea. */
  private attachmentIndex(wishId: string): Record<string, string> {
    if (!isWishId(wishId)) return {};
    try {
      const index: unknown = JSON.parse(this.readText(this.path(ATTACHMENTS_DIR, wishId, "index.json")) ?? "{}");
      return index && typeof index === "object" && !Array.isArray(index) ? (index as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  /**
   * Keeps a file the Developer attached to an idea in `.progressor/attachments/<idea>/` under a safe
   * name (1-logo.png), never the one it came with. The AI is told its path, not what is in it.
   */
  attachToWish(wishId: string, name: string, data: Buffer): Attachment {
    if (!this.wishes().some((w) => w.id === wishId)) throw new Error(`No idea ${wishId} in the Ideas.`);
    if (data.length === 0) throw new Error("That file is empty.");
    if (data.length > MAX_ATTACHMENT_BYTES)
      throw new Error(`That file is ${Math.ceil(data.length / 1024 / 1024)} MB; the limit is ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB.`);
    const original = name.split(/[\\/]/).pop()?.trim() || "file";
    const index = this.attachmentIndex(wishId);
    const next = Object.keys(index).reduce((n, f) => Math.max(n, attachmentNumber(f)), 0) + 1;
    const file = `${next}-${safeFileName(original)}`;
    this.ignoreLocal(ATTACHMENTS_DIR, "Files you attach to ideas stay on this computer");
    const dir = this.path(ATTACHMENTS_DIR, wishId);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, file), data);
    this.writeText(join(dir, "index.json"), `${JSON.stringify({ ...index, [file]: original }, null, 2)}\n`);
    return { file, name: original, size: data.length, path: `${PROGRESSOR_DIR}/${ATTACHMENTS_DIR}/${wishId}/${file}` };
  }

  /** The stored file of an attachment the idea lists, found by its stored name; undefined for anything else. */
  attachmentFile(wishId: string, file: string): { path: string; name: string; mime: string; inline: boolean } | undefined {
    // Only an idea that exists (w1, w2, ...) has a folder; nothing else builds a path, and it must stay inside the attachments folder.
    if (!isWishId(wishId) || !this.wishes().some((w) => w.id === wishId)) return undefined;
    const index = this.attachmentIndex(wishId);
    const path = this.path(ATTACHMENTS_DIR, wishId, file);
    const inside = relative(this.path(ATTACHMENTS_DIR), path);
    if (inside.startsWith("..") || isAbsolute(inside)) return undefined;
    if (!Object.hasOwn(index, file) || !existsSync(path)) return undefined;
    const name = index[file]!;
    const shown = SHOWN_ATTACHMENTS[extname(file)];
    return { path, name, mime: shown ?? "application/octet-stream", inline: shown !== undefined };
  }

  /** Takes an attachment away: removes its entry and its stored file. */
  removeAttachment(wishId: string, file: string): Attachment {
    const found = this.attachments(wishId).find((a) => a.file === file);
    if (!found) throw new Error(`No file ${file} on idea ${wishId}.`);
    const { [file]: _gone, ...rest } = this.attachmentIndex(wishId);
    this.writeText(this.path(ATTACHMENTS_DIR, wishId, "index.json"), `${JSON.stringify(rest, null, 2)}\n`);
    rmSync(this.path(ATTACHMENTS_DIR, wishId, file), { force: true });
    return found;
  }

  addWish(text: string): Wish {
    const wishes = this.wishes();
    const wish = { id: nextWishId(wishes), text: wishText(text), granted: false };
    this.writeText(this.path(WISHLIST_FILE), formatWishlist([...wishes, wish]));
    return wish;
  }

  /** Rewords an idea or ticks it off (granted) or back. */
  updateWish(id: string, changes: { text?: string; granted?: boolean }): Wish {
    const wishes = this.wishes();
    const wish = wishes.find((w) => w.id === id);
    if (!wish) throw new Error(`No idea ${id} in the Ideas.`);
    if (changes.text !== undefined) wish.text = wishText(changes.text);
    if (changes.granted !== undefined) wish.granted = changes.granted;
    this.writeText(this.path(WISHLIST_FILE), formatWishlist(wishes));
    return wish;
  }

  /** Removes an idea and answers with it. */
  removeWish(id: string): Wish {
    const wishes = this.wishes();
    const wish = wishes.find((w) => w.id === id);
    if (!wish) throw new Error(`No idea ${id} in the Ideas.`);
    this.writeText(this.path(WISHLIST_FILE), formatWishlist(wishes.filter((w) => w !== wish)));
    rmSync(this.path(ATTACHMENTS_DIR, id), { recursive: true, force: true });
    return wish;
  }

  // --- lookup ----------------------------------------------------------------

  /** Finds any item by its ref, such as `progressor://login/t2` or `progressor://roadmap/i1`; the `progressor://` may be left off. */
  getItem(ref: string): FoundItem {
    const m = /^(?:progressor:\/\/)?([^/\s:]+)(?:\/([^/\s]+))?\/?$/.exec(ref.trim());
    if (!m) throw new Error(`"${ref}" is not a ref; refs look like progressor://<goal>/<item>.`);
    const [, scope, id] = m as unknown as [string, string, string | undefined];
    const roadmapFile = `${PROGRESSOR_DIR}/${ROADMAP_FILE}`;
    const missing = () => new Error(`No item ${ref}.`);

    if (scope === ROADMAP_REF) {
      const roadmap = this.roadmap();
      const idea = id ? roadmap.idea(id) : undefined;
      if (idea) return { kind: "idea", ref, file: roadmapFile, line: idea.line, item: idea };
      const instruction = id ? roadmap.standingInstruction(id) : undefined;
      if (instruction) return { kind: "standing instruction", ref, file: roadmapFile, line: instruction.line, item: instruction };
      throw missing();
    }
    const goal = this.roadmap().goal(scope);
    const goalId = goal?.id ?? scope;
    if (!goal && !id) throw new Error(`No Goal ${scope}. Refs look like progressor://<goal>/<item>, such as progressor://login/t2.`);
    if (!goal) throw missing();
    if (!id) {
      let tasks: Task[] = [];
      try {
        tasks = this.plan(goalId).tasks;
      } catch {
        // a Goal whose Plan File cannot be read is still found
      }
      return { kind: "goal", ref, file: roadmapFile, line: goal.line, item: goal, planFile: this.planFilePath(goalId), tasks };
    }
    const plan = this.plan(goalId);
    const file = this.planFilePath(goalId);
    const task = plan.task(id);
    if (task) return { kind: "task", ref, file, line: task.line, item: task, reports: listReports(this, goalId, id) };
    const detour = plan.detour(id);
    if (detour) return { kind: "detour", ref, file, line: detour.line, item: detour };
    const decision = plan.decision(id);
    if (decision) return { kind: "decision", ref, file, line: decision.line, item: decision };
    const note = plan.note(id);
    if (note) return { kind: "note", ref, file, line: note.line, item: note };
    const handTest = plan.handTest(id);
    if (handTest) return { kind: "hand test", ref, file, line: handTest.line, item: handTest };
    if (/^r\d+$/.test(id)) {
      const { report, text } = readReport(this, goalId, id);
      return { kind: "report", ref, file: `${PROGRESSOR_DIR}/reports/${goalId}/${id}.md`, line: 1, item: report, text };
    }
    throw missing();
  }

  // --- status --------------------------------------------------------------

  /** The status of a Goal: the one named, else the one this Session holds (the first, if it holds several). */
  status(goalId?: string): Status {
    const roadmap = this.roadmap();
    return this.goalStatus(goalId ? roadmap.goal(goalId) : this.claimedGoals(roadmap)[0], roadmap);
  }

  /** Every Goal this Session holds, for get_status. */
  sessionStatus(): SessionStatus {
    const roadmap = this.tidyRoadmap();
    return {
      held: this.claimedGoals(roadmap).map((g) => this.goalStatus(g, roadmap)),
      standingInstructions: roadmap.standingInstructions,
      context: this.context(),
      wishes: this.wishes(),
      goals: roadmap.goals,
    };
  }

  /** Every open Goal (done and dropped left out), by state then roadmap order, with the Task it is at or comes next: get_status's overview for a Session holding none. */
  openGoals(): OpenGoal[] {
    const roadmap = this.tidyRoadmap();
    const order: OpenGoal["state"][] = ["in progress elsewhere", "paused", "waiting on manual tests", "planned"];
    const out: OpenGoal[] = [];
    for (const g of roadmap.goals) {
      const state: OpenGoal["state"] | undefined =
        g.status === "testing" ? "waiting on manual tests" : g.status === "planned" ? "planned" : g.status === "paused" ? "paused" : g.status === "active" ? (this.heldElsewhere(g) ? "in progress elsewhere" : "paused") : undefined;
      if (!state) continue;
      let s: Status | undefined;
      if (state !== "waiting on manual tests") {
        try {
          s = this.goalStatus(g, roadmap);
        } catch {
          // a Goal whose Plan File cannot be read still shows
        }
      }
      out.push({ id: g.id, title: g.title, state, hotfix: g.hotfix === true, current: s?.currentTask, next: s?.nextTask });
    }
    return out.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
  }

  /**
   * Every started Goal, split into the ones a running Session holds and the ones left part-way, for
   * readers that are not a Session themselves, such as the Claude Code hooks.
   */
  overview(): ProjectOverview {
    const roadmap = this.tidyRoadmap();
    const held = (g: Goal) => g.status === "active" && g.claim !== undefined && this.claimMayBeLive(g.claim, g);
    const started = roadmap.goals.filter((g) => g.status === "active" || g.status === "paused");
    return {
      active: started.filter(held).map((g) => this.goalStatus(g, roadmap)),
      paused: started.filter((g) => !held(g)).map((g) => this.goalStatus(g, roadmap)),
      planned: roadmap.goals.filter((g) => g.status === "planned"),
      standingInstructions: roadmap.standingInstructions,
      context: this.context(),
      wishes: this.wishes(),
      projectMessages: this.projectMessages(),
    };
  }

  private goalStatus(goal: Goal | undefined, roadmap: Roadmap): Status {
    const common = { standingInstructions: roadmap.standingInstructions, context: this.context(), goals: roadmap.goals };
    if (!goal)
      return {
        goal,
        planFile: undefined,
        currentTask: undefined,
        openDetour: undefined,
        nextTask: undefined,
        withHelper: [],
        waitingOnYou: [],
        waitingOnOthers: [],
        checked: [],
        done: 0,
        total: 0,
        decisions: [],
        notes: [],
        handTests: [],
        messages: [],
        questions: [],
        answers: [],
        updatedAt: undefined,
        ...common,
      };
    const plan = this.plan(goal.id);
    const live = plan.tasks.filter((t) => t.status !== "dropped");
    const inState = (status: TaskStatus) => plan.tasks.filter((t) => t.status === status);
    return {
      goal,
      planFile: this.planFilePath(goal.id),
      currentTask: plan.currentTask,
      openDetour: plan.openDetour,
      nextTask: plan.nextTask,
      withHelper: inState("with a helper"),
      waitingOnYou: inState("waiting on you"),
      waitingOnOthers: inState("waiting on someone"),
      checked: inState("checked"),
      done: live.filter((t) => t.status === "done" || t.status === "released").length,
      total: live.length,
      decisions: plan.decisions,
      notes: plan.notes.filter((n) => !n.resolved),
      handTests: plan.handTests,
      ...(goal.hotfix && plan.report ? { report: plan.report } : {}),
      ...(waitLine(waitTotals(plan.tasks, this.now())) ? { waited: waitLine(waitTotals(plan.tasks, this.now()))! } : {}),
      ...this.talkStatus(goal.id),
      updatedAt: this.changedAt(this.planFilePath(goal.id)) ?? this.changedAt(`${PROGRESSOR_DIR}/${ROADMAP_FILE}`),
      ...common,
    };
  }

  /** When a file of the project (path from the project folder) last changed, in ms since 1970. */
  private changedAt(file: string): number | undefined {
    try {
      return statSync(join(this.root, file)).mtimeMs;
    } catch {
      return undefined;
    }
  }
}
