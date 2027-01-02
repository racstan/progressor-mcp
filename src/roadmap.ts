import { normaliseTags } from "./notes.js";
import {
  type ItemBlock,
  type Marker,
  type MarkdownDoc,
  addDetail,
  appendToSection,
  getDetail,
  getDetails,
  itemsIn,
  newHeading,
  newItem,
  nextId,
  parseMarkdown,
  serialiseMarkdown,
  setDetail,
} from "./markdown.js";
import { formatDuration, parseDuration } from "./estimate.js";
import { ADDED, type Stamp, UPDATED, withDates } from "./dates.js";
import { ORIGIN_KEY, type Origin, formatOrigin, parseOrigin } from "./origin.js";
import type { Routine } from "./routines.js";

/**
 * What the checkbox says; whether a started Goal is active or paused depends on its Claim. A started
 * Goal nobody holds whose work is built but whose hand tests the Developer has not all marked is
 * "testing": a `waiting on: hand tests` line says so, which an older Progressor reads as paused.
 */
export type GoalMarker = "planned" | "started" | "done" | "dropped";
export type GoalStatus = "planned" | "active" | "paused" | "testing" | "done" | "dropped";

/** The detail line on a Goal that is built and waiting on the Developer's hand tests. */
const WAITING_ON = "waiting on";
const HAND_TESTS = "hand tests";
/** The detail line on a hotfix: a bug that jumps the queue (see Roadmap.addGoal). */
const HOTFIX = "hotfix";
/** Goal details later features write: what it waits on, the release it is and the goals it bundles, and the routine that made it. */
export const GOAL_WAITS_ON = "waits on";
export const GOAL_RELEASE = "release";
export const GOAL_BUNDLES = "bundles";
export const GOAL_FROM_ROUTINE = "from routine";
/** A goal needed for the launch (readiness.ts). */
export const GOAL_FOR_LAUNCH = "for launch";
/** The git commit the code was at when the goal was finished (restorePoints.ts). */
export const GOAL_RESTORE_POINT = "restore point";
/** What to check: the AI's short reading guide for the person, one line each (complete_goal check). */
export const GOAL_CHECK = "check";
/** Known Goal details, in this order, when one is written with setGoalDetail; unknown ones follow as they were. */
/** A routine's details (routines.ts). */
const ROUTINE_EVERY = "every";
const ROUTINE_NEXT = "next";
const ROUTINE_STEP = "step";
const ROUTINE_LAST = "last goal";
const ROUTINE_PAUSED = "paused";
const GOAL_DETAIL_ORDER = ["outcome", "estimate", HOTFIX, GOAL_FOR_LAUNCH, GOAL_WAITS_ON, GOAL_RELEASE, GOAL_BUNDLES, GOAL_FROM_ROUTINE, GOAL_RESTORE_POINT, GOAL_CHECK, WAITING_ON, "claimed by", "reason", "note", ORIGIN_KEY, ADDED, UPDATED];

export interface Claim {
  session: string;
  pid: number | undefined;
  since: string | undefined;
  /** The computer the claiming chat runs on; its pid means nothing on another computer (plan sync). */
  host?: string;
}

export interface Goal {
  id: string;
  ref: string;
  title: string;
  status: GoalStatus;
  line: number;
  claim: Claim | undefined;
  /** What done looks like: once it is true, the Goal can be completed. */
  outcome: string | undefined;
  /** Why the Goal was dropped. */
  reason: string | undefined;
  /**
   * The Goal's own estimate in minutes, when one is set. Without one, its estimate is the sum of its
   * open Tasks' (see schedule.ts); with one, it covers the open Tasks that have none of their own.
   */
  estimate?: number;
  /** A hotfix: a bug to fix before any other work. Hotfixes stay at the top of the Roadmap. */
  hotfix?: true;
  /** Needed for the launch: Ready to launch? counts it (readiness.ts). */
  forLaunch?: true;
  /** The goals it waits on, as written: `login` here, or `api/ship-v2` in another project (dependencies.ts). */
  waitsOn?: string[];
  /** A release goal: the version it releases (facts.ts). */
  release?: string;
  /** The finished goals a release goal bundles, by ID. */
  bundles?: string[];
  /** The routine that made it, by ID (routines.ts). */
  fromRoutine?: string;
  /** The git commit the project's code was at when it was finished: a point to go back to (restorePoints.ts). */
  restorePoint?: string;
  /**
   * What to check: 2 or 3 plain things the person could look at or click to see the change, written by
   * the AI when it finished the goal. A reading guide for the person, unlike manual tests, which the AI tries.
   */
  check?: string[];
  /** Set when the Goal was last added or changed from another project. */
  updatedFrom?: Origin;
  /** When it was added and last changed, and by whom; unknown in plans from before dates. */
  added?: Stamp;
  updated?: Stamp;
}

export interface Idea {
  id: string | undefined;
  ref: string | undefined;
  title: string;
  line: number;
  notes: string[];
  promotedTo: string | undefined;
}

export interface StandingInstruction {
  id: string | undefined;
  ref: string | undefined;
  text: string;
  line: number;
  /** A hard rule must never be broken; any other Standing Instruction is a preference. */
  hard: boolean;
  /** The most Tasks that may be with a helper at once in this project, when this rule sets that limit. */
  helpersAtOnce?: number;
  /** Its topics (ruleTopics.ts). */
  tags?: string[];
}

export const GOALS = "Goals";
export const IDEAS = "Ideas";
export const STANDING_INSTRUCTIONS = "Standing Instructions";
export const ROUTINES = "Routines";
export const ROADMAP_REF = "roadmap";

const GOAL_MARKER: Record<GoalMarker, Marker> = { planned: " ", started: "/", done: "x", dropped: "-" };
const LINK = /^\[(.*)\]\((.*)\)$/;
const CLAIM = /^(\S+)(?:\s+\(pid (\d+)\))?(?:\s+on\s+(\S+))?(?:\s+since\s+(\S+))?/;
/** A Goal ID chosen by the Agent: the end of every ref into the Goal, so short and URL-safe. */
const GOAL_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export function slugify(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");
  return slug || "goal";
}

const HARD_VALUES = ["yes", "true"];
const isYes = (value: string | undefined) => HARD_VALUES.includes(value?.trim().toLowerCase() ?? "");
const isHard = (b: ItemBlock) => isYes(getDetail(b, "hard"));
/** The detail line on a Standing Instruction that sets the project's helper limit. */
export const HELPERS_AT_ONCE = "helpers at once";
function helpersAtOnce(b: ItemBlock): number | undefined {
  const value = getDetail(b, HELPERS_AT_ONCE)?.trim();
  return value && /^\d+$/.test(value) && Number(value) > 0 ? Number(value) : undefined;
}

const tagsOf = (b: ItemBlock) => normaliseTags((getDetail(b, "tags") ?? "").split(","));

/** Hard rules first, each group in its own order: how rules are shown to the Agent and the Developer. */
export function hardFirst<T extends { hard: boolean }>(rules: T[]): T[] {
  return [...rules.filter((r) => r.hard), ...rules.filter((r) => !r.hard)];
}

/** A rule as the Agent reads it in a list: `s1 text`, or `HARD RULE s3: text` for a hard rule. */
export const ruleText = (r: Pick<StandingInstruction, "id" | "text" | "hard"> & { helpersAtOnce?: number }) =>
  (r.hard ? `HARD RULE ${r.id}: ${r.text}` : `${r.id} ${r.text}`) + (r.helpersAtOnce ? ` (limit: at most ${r.helpersAtOnce} Tasks with a subagent at once)` : "");

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1, single: 1 };
const LIMITING_BEFORE = /\b(only|at most|no more than|up to|max(?:imum)?(?: of)?)\s+$/i;
const LIMITING_AFTER = /^[^.;]*?\b(at a time|at once|at the same time|in parallel|concurrently|simultaneously)\b/i;

/**
 * The helper limit a rule states in words when it sets no number ("Only one helper session may work
 * at a time" is 1). The number needs a limiting word before it (only, at most, up to...) or after the
 * helpers (at a time, at once, in parallel...), so "Two helpers reviewed it" sets nothing.
 */
export function limitFromWords(text: string): number | undefined {
  const re = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|a|single)\s+(?:[a-z-]+\s+){0,2}?(?:helpers?|subagents?)\b/gi;
  for (const m of text.matchAll(re)) {
    const word = m[1] ?? "";
    const n = /^\d+$/.test(word) ? Number(word) : NUMBER_WORDS[word.toLowerCase()];
    if (!n || n < 1) continue;
    const before = text.slice(0, m.index);
    const after = text.slice(m.index + m[0].length);
    if (LIMITING_BEFORE.test(before) || LIMITING_AFTER.test(after)) return n;
  }
  return undefined;
}

/** A rule's helper limit: the number set on it, or else the one its words state. */
export const ruleLimit = (r: { text: string; helpersAtOnce?: number }): number | undefined => r.helpersAtOnce ?? limitFromWords(r.text);

/** The project's helper limit and the rule that sets it: the lowest, if several do. */
export function helperLimit(rules: StandingInstruction[]): { limit: number; rule: StandingInstruction } | undefined {
  let found: { limit: number; rule: StandingInstruction } | undefined;
  for (const rule of rules) {
    const limit = ruleLimit(rule);
    if (limit && (!found || limit < found.limit)) found = { limit, rule };
  }
  return found;
}

/**
 * Hotfixes nobody is working on: not started, or started and let go. A hotfix a Session holds is
 * being fixed; one built and waiting on hand tests is fixed.
 */
export const waitingHotfixes = (goals: Goal[]): Goal[] => goals.filter((g) => g.hotfix && (g.status === "planned" || g.status === "paused"));

/** What a Session is told while a hotfix waits: finish the step in hand, then take the oldest one. */
export function hotfixLine(goals: Goal[]): string | undefined {
  const [first, ...more] = waitingHotfixes(goals);
  if (!first) return undefined;
  return `HOTFIX waiting: ${first.id} "${first.title}"${more.length > 0 ? ` (and ${more.length} more)` : ""}. Finish the Task you are on, then claim it (claim_goal) and fix it test first: a test that shows the bug, then the fix.`;
}

function parseClaim(value: string | undefined): Claim | undefined {
  const m = value ? CLAIM.exec(value.trim()) : null;
  if (!m) return undefined;
  return { session: m[1]!, pid: m[2] ? Number(m[2]) : undefined, since: m[4], ...(m[3] ? { host: m[3] } : {}) };
}

function formatClaim(c: Claim): string {
  return `${c.session}${c.pid !== undefined ? ` (pid ${c.pid})` : ""}${c.host ? ` on ${c.host}` : ""}${c.since ? ` since ${c.since}` : ""}`;
}

/** roadmap.md: the Goals, Ideas and Standing Instructions of a project. */
export class Roadmap {
  /** Goals read differently from how their marker says, without the file changing (see settle). */
  private readonly settled = new Map<string, GoalStatus>();

  constructor(private readonly doc: MarkdownDoc) {}

  /**
   * Reads a Goal as `status` from now on, whatever its marker says. Used for a Goal left paused with
   * every step done, which is built and waiting on tests (or finished), not part-way. The file is not
   * touched; the marker changes only when the Goal is claimed or completed.
   */
  settle(id: string, status: GoalStatus): void {
    this.settled.set(id, status);
  }

  /** Whether a Goal is read differently from its marker (see settle): it is not really finished, only seems so. */
  isSettled(id: string): boolean {
    return this.settled.has(id);
  }

  private goalBlocks(): ItemBlock[] {
    return itemsIn(this.doc, GOALS).filter((b) => b.marker !== undefined && b.id);
  }

  private ideaBlocks(): ItemBlock[] {
    return itemsIn(this.doc, IDEAS);
  }

  private instructionBlocks(): ItemBlock[] {
    return itemsIn(this.doc, STANDING_INSTRUCTIONS);
  }

  private routineBlocks(): ItemBlock[] {
    return itemsIn(this.doc, ROUTINES).filter((b) => b.marker === undefined);
  }

  get goals(): Goal[] {
    return this.goalBlocks().map((b) => {
      const claim = parseClaim(getDetail(b, "claimed by"));
      const origin = parseOrigin(getDetail(b, ORIGIN_KEY));
      const estimate = parseDuration(getDetail(b, "estimate") ?? "");
      const link = LINK.exec(b.text);
      const status: GoalStatus =
        b.marker === "x"
          ? "done"
          : b.marker === "-"
            ? "dropped"
            : claim
              ? "active"
              : b.marker === "/"
                ? getDetail(b, WAITING_ON) === HAND_TESTS
                  ? "testing"
                  : "paused"
                : "planned";
      return {
        id: b.id!,
        ref: `progressor://${b.id}`,
        title: link ? link[1]! : b.text,
        status: status === "paused" ? (this.settled.get(b.id!) ?? status) : status,
        line: b.line,
        claim,
        outcome: getDetail(b, "outcome"),
        reason: getDetail(b, "reason"),
        ...(estimate !== undefined ? { estimate } : {}),
        ...(isYes(getDetail(b, HOTFIX)) ? { hotfix: true as const } : {}),
        ...(isYes(getDetail(b, GOAL_FOR_LAUNCH)) ? { forLaunch: true as const } : {}),
        ...(getDetails(b, GOAL_WAITS_ON).length > 0 ? { waitsOn: getDetails(b, GOAL_WAITS_ON) } : {}),
        ...(getDetail(b, GOAL_RELEASE) ? { release: getDetail(b, GOAL_RELEASE)! } : {}),
        ...(getDetails(b, GOAL_BUNDLES).length > 0 ? { bundles: getDetails(b, GOAL_BUNDLES) } : {}),
        ...(getDetail(b, GOAL_FROM_ROUTINE) ? { fromRoutine: getDetail(b, GOAL_FROM_ROUTINE)!.replace(/^\^/, "") } : {}),
        ...(getDetail(b, GOAL_RESTORE_POINT) ? { restorePoint: getDetail(b, GOAL_RESTORE_POINT)! } : {}),
        ...(getDetails(b, GOAL_CHECK).length > 0 ? { check: getDetails(b, GOAL_CHECK) } : {}),
        ...(origin ? { updatedFrom: origin } : {}),
        ...withDates(b),
      };
    });
  }

  get ideas(): Idea[] {
    return this.ideaBlocks().map((b) => ({
      id: b.id,
      ref: b.id ? `progressor://${ROADMAP_REF}/${b.id}` : undefined,
      title: b.text,
      line: b.line,
      notes: getDetails(b, "note"),
      promotedTo: getDetail(b, "promoted to"),
    }));
  }

  get standingInstructions(): StandingInstruction[] {
    return this.instructionBlocks().map((b) => {
      const limit = helpersAtOnce(b);
      return {
        id: b.id,
        ref: b.id ? `progressor://${ROADMAP_REF}/${b.id}` : undefined,
        text: b.text,
        line: b.line,
        hard: isHard(b),
        ...(limit ? { helpersAtOnce: limit } : {}),
        ...(tagsOf(b).length ? { tags: tagsOf(b) } : {}),
      };
    });
  }

  /** The routines that bring goals back (routines.ts), in the order written. */
  get routines(): Routine[] {
    return this.routineBlocks()
      .filter((b) => b.id)
      .map((b) => ({
        id: b.id!,
        ref: `progressor://${ROADMAP_REF}/${b.id}`,
        title: b.text,
        every: getDetail(b, ROUTINE_EVERY) ?? "",
        next: getDetail(b, ROUTINE_NEXT),
        outcome: getDetail(b, "outcome"),
        steps: getDetails(b, ROUTINE_STEP),
        lastGoal: getDetail(b, ROUTINE_LAST),
        paused: isYes(getDetail(b, ROUTINE_PAUSED)),
        line: b.line,
      }));
  }

  routine(id: string): Routine | undefined {
    return this.routines.find((r) => r.id === id);
  }

  private routineBlock(id: string): ItemBlock {
    const b = this.routineBlocks().find((r) => r.id === id);
    if (!b) throw new Error(`No routine ${id} on the Roadmap.`);
    return b;
  }

  /** Adds a routine at the end of the Routines section (made when missing). */
  addRoutine(fields: { title: string; every: string; next: string; outcome?: string; steps: string[]; lastGoal?: string }): Routine {
    this.ensureTitle();
    this.assignMissingIds();
    const id = nextId(this.routineBlocks().map((r) => r.id), "r");
    const b = newItem({ marker: undefined, text: oneLine(fields.title), id });
    addDetail(b, ROUTINE_EVERY, fields.every);
    addDetail(b, ROUTINE_NEXT, fields.next);
    if (fields.outcome?.trim()) addDetail(b, "outcome", oneLine(fields.outcome));
    for (const step of fields.steps) if (step.trim()) addDetail(b, ROUTINE_STEP, oneLine(step));
    if (fields.lastGoal) addDetail(b, ROUTINE_LAST, fields.lastGoal);
    appendToSection(this.doc, ROUTINES, [b]);
    return this.routine(id)!;
  }

  /** Moves a routine on (its next time and last goal) or pauses it. */
  updateRoutine(id: string, changes: { next?: string; lastGoal?: string; paused?: boolean }): Routine {
    const b = this.routineBlock(id);
    if (changes.next !== undefined) setDetail(b, ROUTINE_NEXT, changes.next);
    if (changes.lastGoal !== undefined) setDetail(b, ROUTINE_LAST, changes.lastGoal);
    if (changes.paused !== undefined) setDetail(b, ROUTINE_PAUSED, changes.paused ? "yes" : undefined);
    return this.routine(id)!;
  }

  /** Takes a routine off the Roadmap; the goals it made stay. */
  removeRoutine(id: string): void {
    this.doc.blocks.splice(this.doc.blocks.indexOf(this.routineBlock(id)), 1);
  }

  /** A Goal by its ID, typed in any case: IDs are lowercase, so LOGIN finds login. */
  goal(id: string): Goal | undefined {
    return this.goals.find((g) => g.id === id) ?? this.goals.find((g) => g.id === id.toLowerCase());
  }

  idea(id: string): Idea | undefined {
    return this.ideas.find((i) => i.id === id);
  }

  standingInstruction(id: string): StandingInstruction | undefined {
    return this.standingInstructions.find((s) => s.id === id);
  }

  private goalBlock(id: string): ItemBlock {
    const b = this.goalBlocks().find((g) => g.id === id);
    if (!b) throw new Error(`No Goal ${id} on the Roadmap.`);
    return b;
  }

  /** Every value of one detail line on a Goal, such as its `waits on`; for features with details of their own. */
  goalDetail(id: string, key: string): string[] {
    return getDetails(this.goalBlock(id), key);
  }

  /**
   * Replaces one detail line on a Goal (none, one, or several with the same key) and puts the Goal's
   * details in their usual order (GOAL_DETAIL_ORDER); unknown details keep their place after the known ones.
   */
  setGoalDetail(id: string, key: string, values: string | string[] | undefined): void {
    const b = this.goalBlock(id);
    b.children = b.children.filter((c) => !("key" in c && c.key === key));
    for (const v of typeof values === "string" ? [values] : (values ?? [])) if (v.trim()) addDetail(b, key, oneLine(v));
    const rank = (c: ItemBlock["children"][number]) => {
      const i = "key" in c ? GOAL_DETAIL_ORDER.indexOf(c.key) : -1;
      return i < 0 ? GOAL_DETAIL_ORDER.length : i;
    };
    b.children = b.children
      .map((c, i) => ({ c, i }))
      .sort((x, y) => rank(x.c) - rank(y.c) || x.i - y.i)
      .map((x) => x.c);
  }

  /** Gives every Idea and Standing Instruction typed by hand without an ID the next free one. */
  assignMissingIds(): void {
    for (const b of itemsIn(this.doc, GOALS)) if (b.marker !== undefined && !b.id) b.id = this.freeGoalId(b.text);
    for (const b of this.ideaBlocks()) if (!b.id) b.id = nextId(this.ideaBlocks().map((i) => i.id), "i");
    for (const b of this.instructionBlocks())
      if (!b.id) b.id = nextId(this.instructionBlocks().map((i) => i.id), "s");
    for (const b of this.routineBlocks()) if (!b.id) b.id = nextId(this.routineBlocks().map((i) => i.id), "r");
  }

  private ensureTitle(): void {
    if (this.doc.blocks.length === 0) {
      this.doc.blocks.push(newHeading(1, "Roadmap"));
      this.doc.finalNewline = true;
    }
  }

  private freeGoalId(title: string): string {
    const base = slugify(LINK.exec(title)?.[1] ?? title);
    const taken = new Set([ROADMAP_REF, ...itemsIn(this.doc, GOALS).map((b) => b.id)]);
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    return id;
  }

  /**
   * Adds a Goal at the end of the Roadmap, under the given ID or one made from its title. A hotfix goes
   * at the top instead, after any hotfixes already there, so the oldest bug is fixed first.
   */
  addGoal(title: string, options: { id?: string; outcome?: string; estimate?: number; hotfix?: boolean } = {}): Goal {
    this.ensureTitle();
    this.assignMissingIds();
    const id = options.id ?? this.freeGoalId(title);
    if (options.id !== undefined) {
      if (!GOAL_ID.test(id)) throw new Error(`Goal ID "${id}" must be up to 48 lowercase letters, digits and dashes, such as "web-ui".`);
      if (id === ROADMAP_REF) throw new Error(`Goal ID "${id}" is reserved; pick another.`);
      if (itemsIn(this.doc, GOALS).some((b) => b.id === id)) throw new Error(`Goal ID "${id}" is already used; pick another.`);
    }
    const b = newItem({ marker: " ", text: `[${oneLine(title)}](goals/${id}.md)`, id });
    if (options.outcome?.trim()) addDetail(b, "outcome", oneLine(options.outcome));
    if (options.estimate !== undefined) addDetail(b, "estimate", formatDuration(options.estimate));
    if (options.hotfix) {
      addDetail(b, HOTFIX, "yes");
      const first = this.goalBlocks().find((g) => !isYes(getDetail(g, HOTFIX)));
      if (first) {
        b.section = GOALS;
        this.doc.blocks.splice(this.doc.blocks.indexOf(first), 0, b);
        return this.goal(id)!;
      }
    }
    appendToSection(this.doc, GOALS, [b]);
    return this.goal(id)!;
  }

  /**
   * Changes a Goal's title (its ID and Plan File stay), its Outcome (empty removes it) or its estimate
   * in minutes (null removes it).
   */
  updateGoal(id: string, changes: { title?: string; outcome?: string; estimate?: number | null }): void {
    const b = this.goalBlock(id);
    if (changes.title?.trim()) {
      const link = LINK.exec(b.text);
      b.text = `[${oneLine(changes.title)}](${link ? link[2] : `goals/${id}.md`})`;
    }
    if (changes.outcome !== undefined) setDetail(b, "outcome", changes.outcome.trim() ? oneLine(changes.outcome) : undefined);
    if (changes.estimate !== undefined) setDetail(b, "estimate", changes.estimate === null ? undefined : formatDuration(changes.estimate));
  }

  /** Moves a Goal, with its details, right before or after another Goal. */
  moveGoal(id: string, to: { before?: string; after?: string }): void {
    const target = to.before ?? to.after;
    if (!target || (to.before && to.after)) throw new Error("Say where the Goal goes: before or after another Goal.");
    if (target === id) throw new Error("A Goal cannot move before or after itself.");
    const moving = this.goalBlock(id);
    this.goalBlock(target);
    this.doc.blocks.splice(this.doc.blocks.indexOf(moving), 1);
    const at = this.doc.blocks.indexOf(this.goalBlock(target));
    this.doc.blocks.splice(to.before ? at : at + 1, 0, moving);
  }

  setGoalReason(id: string, reason: string | undefined): void {
    setDetail(this.goalBlock(id), "reason", reason && oneLine(reason));
  }

  setGoalStatus(id: string, status: GoalMarker): void {
    this.goalBlock(id).marker = GOAL_MARKER[status];
  }

  /** Marks a started Goal as built and waiting on the Developer's hand tests, or takes the mark off. */
  setWaitingOnTests(id: string, waiting: boolean): void {
    setDetail(this.goalBlock(id), WAITING_ON, waiting ? HAND_TESTS : undefined);
  }

  /** Marks a Goal as last changed from another project (an `updated from` line). */
  setGoalOrigin(id: string, origin: Origin): void {
    setDetail(this.goalBlock(id), ORIGIN_KEY, formatOrigin(origin));
  }

  setClaim(id: string, claim: Claim | undefined): void {
    setDetail(this.goalBlock(id), "claimed by", claim && formatClaim(claim));
  }

  addIdea(title: string, note?: string): Idea {
    this.ensureTitle();
    this.assignMissingIds();
    const id = nextId(this.ideaBlocks().map((i) => i.id), "i");
    const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
    if (!oneLine(title)) throw new Error("An idea needs a title with words in it.");
    const b = newItem({ marker: undefined, text: oneLine(title), id });
    if (note?.trim()) addDetail(b, "note", oneLine(note));
    appendToSection(this.doc, IDEAS, [b]);
    return this.idea(id)!;
  }

  setPromotedTo(ideaId: string, ref: string): void {
    const b = this.ideaBlocks().find((i) => i.id === ideaId);
    if (!b) throw new Error(`No Idea ${ideaId} on the Roadmap.`);
    setDetail(b, "promoted to", ref);
  }

  /** Adds a Standing Instruction; with `helpersAtOnce`, it also sets the project's helper limit. */
  addStandingInstruction(text: string, hard = false, helpersAtOnce?: number, tags: string[] = []): StandingInstruction {
    this.ensureTitle();
    this.assignMissingIds();
    const id = nextId(this.instructionBlocks().map((i) => i.id), "s");
    const b = newItem({ marker: undefined, text: oneLine(text), id });
    if (hard) addDetail(b, "hard", "yes");
    if (normaliseTags(tags).length) addDetail(b, "tags", normaliseTags(tags).join(", "));
    appendToSection(this.doc, STANDING_INSTRUCTIONS, [b]);
    if (helpersAtOnce !== undefined) this.setHelperLimit(id, helpersAtOnce);
    return this.standingInstruction(id)!;
  }

  /**
   * Makes a Standing Instruction the one that sets the helper limit (taking the limit off any other, so
   * there is one), or with 0 takes the limit off it.
   */
  private setHelperLimit(id: string, limit: number): void {
    if (!Number.isInteger(limit) || limit < 0) throw new Error("The subagent limit must be a whole number: 1 or more, or 0 to remove it.");
    const own = this.instructionBlock(id);
    if (limit > 0) for (const b of this.instructionBlocks()) if (b !== own) setDetail(b, HELPERS_AT_ONCE, undefined);
    setDetail(own, HELPERS_AT_ONCE, limit > 0 ? String(limit) : undefined);
  }

  private instructionBlock(id: string): ItemBlock {
    const b = this.instructionBlocks().find((i) => i.id === id);
    if (!b) throw new Error(`No Project rule ${id} on the Roadmap.`);
    return b;
  }

  /** Rewords a Standing Instruction or makes it a hard rule (or a preference again); it keeps its ID. */
  setStandingInstruction(id: string, changes: { text?: string; hard?: boolean; helpersAtOnce?: number; tags?: string[] }): StandingInstruction {
    const b = this.instructionBlock(id);
    if (changes.text !== undefined) b.text = oneLine(changes.text);
    if (changes.hard !== undefined) setDetail(b, "hard", changes.hard ? "yes" : undefined);
    if (changes.helpersAtOnce !== undefined) this.setHelperLimit(id, changes.helpersAtOnce);
    if (changes.tags !== undefined) setDetail(b, "tags", normaliseTags(changes.tags).join(", ") || undefined);
    return this.standingInstruction(id)!;
  }

  /** Takes a Standing Instruction off the Roadmap; its ID is not given out again while a higher one exists. */
  removeStandingInstruction(id: string): void {
    this.doc.blocks.splice(this.doc.blocks.indexOf(this.instructionBlock(id)), 1);
  }

  toString(): string {
    return serialiseMarkdown(this.doc);
  }
}

export function parseRoadmap(source: string): Roadmap {
  return new Roadmap(parseMarkdown(source));
}
