/**
 * The project's milestones: the roadmap above its goals. Each milestone has a title, why it matters,
 * a target date and the goals under it (a goal belongs to one milestone at most). It also keeps what
 * it was first planned as, on the day it was added, and every later change to its target or goals
 * with the reason, so the plan as first made can be set beside what really happened. Kept in
 * .progressor/milestones.md, one section per milestone:
 *
 *   # Milestones
 *
 *   ## m1 First public release
 *   - why: People can install it
 *   - target: 2026-12-15
 *   - goals: login, docs
 *   - status: open
 *   - planned on: 2026-11-01
 *   - planned target: 2026-12-01
 *   - planned goals: login
 *   - change: 2026-11-10: target 2026-12-01 to 2026-12-15 (why: Login took longer)
 *
 * The AI keeps it (save_milestone); the Developer only reads it. Not to be confused with the Roadmap,
 * which is the list of goals.
 */

export const MILESTONES_FILE = "milestones.md";
const HEADING = "# Milestones";

export const MILESTONE_STATUSES = ["open", "dropped"] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

/** A change made to a milestone after the day it was planned. */
export interface MilestoneChange {
  /** The day, such as 2026-11-10. */
  on: string;
  /** What changed, such as "target 2026-12-01 to 2026-12-15; added docs". */
  what: string;
  why: string;
}

export interface Milestone {
  /** Such as `m2`. */
  id: string;
  title: string;
  /** Why it matters. */
  why?: string;
  /** The day it should be reached by, such as 2026-12-15. */
  target?: string;
  /** The goals under it, by ID. */
  goals: string[];
  status: MilestoneStatus;
  /** What it was first planned as: the day it was added, and its target and goals at the end of that day. */
  planned: { on?: string; target?: string; goals: string[] };
  changes: MilestoneChange[];
}

const SECTION = /^##\s+(?:(m\d+)\s+)?(.*?)\s*$/;
const FIELD = /^\s*[-*]\s+([a-z ]+?)\s*:\s*(.*?)\s*$/i;
const CHANGE = /^(\d{4}-\d{2}-\d{2}):\s*(.*?)\s*\(why:\s*(.*)\)$/;
const NONE = "none";
const idNumber = (id: string) => Number(id.slice(1));

const list = (v: string | undefined): string[] =>
  !v || v.trim().toLowerCase() === NONE
    ? []
    : v
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean);
const listText = (ids: string[]) => (ids.length > 0 ? ids.join(", ") : NONE);

/** The milestones in a milestones file; a section written by hand without an ID gets the next free one. */
export function parseMilestones(text: string): Milestone[] {
  const raw: { id?: string; title: string; fields: Map<string, string>; changes: string[] }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const section = SECTION.exec(line);
    if (section) {
      if (section[2]) raw.push({ id: section[1], title: section[2], fields: new Map(), changes: [] });
      continue;
    }
    const field = FIELD.exec(line);
    const current = raw.at(-1);
    if (!field || !current) continue;
    const key = field[1]!.toLowerCase();
    if (key === "change") current.changes.push(field[2]!);
    else current.fields.set(key, field[2]!);
  }
  let next = Math.max(0, ...raw.flatMap((r) => (r.id ? [idNumber(r.id)] : []))) + 1;
  const seen = new Set<string>();
  return raw.map((r) => {
    const id = r.id && !seen.has(r.id) ? r.id : `m${next++}`;
    seen.add(id);
    const f = r.fields;
    const goals = list(f.get("goals"));
    const target = f.get("target") || undefined;
    const status = f.get("status")?.trim().toLowerCase() === "dropped" ? "dropped" : "open";
    const plannedOn = f.get("planned on") || undefined;
    const plannedTarget = f.has("planned target") ? f.get("planned target") || undefined : target;
    return {
      id,
      title: r.title,
      ...(f.get("why") ? { why: f.get("why")! } : {}),
      ...(target ? { target } : {}),
      goals,
      status,
      planned: {
        ...(plannedOn ? { on: plannedOn } : {}),
        ...(plannedTarget && plannedTarget !== NONE ? { target: plannedTarget } : {}),
        goals: f.has("planned goals") ? list(f.get("planned goals")) : goals,
      },
      changes: r.changes.flatMap((c) => {
        const m = CHANGE.exec(c.trim());
        return m ? [{ on: m[1]!, what: m[2]!, why: m[3]! }] : [];
      }),
    };
  });
}

export function formatMilestones(milestones: Milestone[]): string {
  if (milestones.length === 0) return `${HEADING}\n`;
  const section = (m: Milestone) =>
    [
      `## ${m.id} ${m.title}`,
      ...(m.why ? [`- why: ${m.why}`] : []),
      ...(m.target ? [`- target: ${m.target}`] : []),
      `- goals: ${listText(m.goals)}`,
      `- status: ${m.status}`,
      ...(m.planned.on ? [`- planned on: ${m.planned.on}`] : []),
      `- planned target: ${m.planned.target ?? NONE}`,
      `- planned goals: ${listText(m.planned.goals)}`,
      ...m.changes.map((c) => `- change: ${c.on}: ${c.what} (why: ${c.why})`),
    ].join("\n");
  return `${HEADING}\n\n${milestones.map(section).join("\n\n")}\n`;
}

export function nextMilestoneId(milestones: Milestone[]): string {
  return `m${Math.max(0, ...milestones.map((m) => idNumber(m.id))) + 1}`;
}

/** A text field as one line, so titles and reasons never break the file's layout. */
export const milestoneLine = (text: string): string => text.replace(/\s+/g, " ").replace(/\(why:/gi, "(why").trim();

/** A target date as written: YYYY-MM-DD and a real day. */
export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

/** The local day of a moment, such as 2026-11-29. */
export function dayOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** What changed between two versions of a milestone's target and goals, in words; empty when nothing did. */
export function changeWords(before: Pick<Milestone, "target" | "goals" | "status">, after: Pick<Milestone, "target" | "goals" | "status">): string {
  const parts: string[] = [];
  if ((before.target ?? "") !== (after.target ?? "")) parts.push(`target ${before.target ?? NONE} to ${after.target ?? NONE}`);
  const added = after.goals.filter((g) => !before.goals.includes(g));
  const removed = before.goals.filter((g) => !after.goals.includes(g));
  if (added.length) parts.push(`added ${added.join(", ")}`);
  if (removed.length) parts.push(`took out ${removed.join(", ")}`);
  if (before.status !== after.status) parts.push(after.status === "dropped" ? "cancelled" : "reopened");
  return parts.join("; ");
}

// --- planned beside actual ----------------------------------------------------

/** What the actual roadmap needs to know of a goal. */
export interface MilestoneGoalFacts {
  id: string;
  title: string;
  status: string;
  /** When its last Task finished, for a finished goal. */
  finishedAt?: string;
  /** Detours taken while working on it. */
  sideTrips: number;
  /** Minutes from now until it should be done (schedule.ts), for an open goal with estimates. */
  finishIn?: number;
}

export interface ActualMilestone {
  id: string;
  title: string;
  why?: string;
  status: MilestoneStatus;
  /** Part of the roadmap as first made (added on the first day milestones were planned), not added later. */
  inFirstPlan: boolean;
  planned: Milestone["planned"];
  target?: string;
  /** The goals under it now, with their titles and states (a goal no longer in the plan has neither). */
  goals: { id: string; title?: string; status?: string; finishedAt?: string }[];
  /** The goals it was first planned with, the same way. */
  plannedGoals: { id: string; title?: string; status?: string }[];
  /** Goals added to it after it was planned, and goals taken out of it. */
  added: string[];
  removed: string[];
  /** Goals under it that were cancelled; they count neither as done nor as left. */
  cancelled: string[];
  /** Goals under it that are built, out of those not cancelled. */
  finished: number;
  total: number;
  sideTrips: number;
  /** Every goal still in it is built; reachedAt is when the last one finished. */
  reached: boolean;
  reachedAt?: string;
  /** When it should be reached, from the schedule, while it is not yet; none while a goal in it is paused, or has nothing to schedule. */
  expected?: string;
  /** A goal still to build in it is paused, so no date is given. */
  paused?: boolean;
  /** Days late (positive) or early (negative) against the planned target: reached or expected. */
  driftDays?: number;
  changes: MilestoneChange[];
}

/** A goal whose work is built: finished, or waiting only on manual tests. */
const BUILT = ["done", "testing"];
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const utcDay = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

/**
 * Each milestone as planned beside what happened: goals added, taken out and cancelled, how many are
 * built, Detours, when it was reached or should be, and how far that is from the planned target.
 */
export function actualRoadmap(milestones: Milestone[], goals: MilestoneGoalFacts[], now: Date): ActualMilestone[] {
  const byId = new Map(goals.map((g) => [g.id, g]));
  const days = milestones.flatMap((m) => (m.planned.on ? [m.planned.on] : [])).sort();
  const firstDay = days[0];
  return milestones.map((m) => {
    const facts = m.goals.map((id) => ({ id, f: byId.get(id) }));
    const cancelled = facts.filter(({ f }) => f?.status === "dropped").map(({ id }) => id);
    const live = facts.filter(({ f }) => f?.status !== "dropped");
    const built = live.filter(({ f }) => f && BUILT.includes(f.status));
    const reached = live.length > 0 && built.length === live.length;
    const finishedTimes = built.flatMap(({ f }) => (f?.finishedAt ? [f.finishedAt] : [])).sort();
    const reachedAt = reached ? finishedTimes.at(-1) : undefined;
    const left = live.filter(({ f }) => !f || !BUILT.includes(f.status));
    // A paused goal is not being worked on, so no date is promised for it; a goal with nothing scheduled is unknown, not done now.
    const paused = left.some(({ f }) => f?.status === "paused");
    const known = !paused && left.every(({ f }) => f?.finishIn !== undefined);
    const expected = !reached && left.length > 0 && known ? new Date(now.getTime() + Math.max(...left.map(({ f }) => f!.finishIn!)) * MINUTE).toISOString() : undefined;
    const when = reachedAt ?? expected;
    const driftDays = m.planned.target && when ? Math.round((utcDay(when) - utcDay(m.planned.target)) / DAY) : undefined;
    return {
      id: m.id,
      title: m.title,
      ...(m.why ? { why: m.why } : {}),
      status: m.status,
      inFirstPlan: !m.planned.on || m.planned.on === firstDay,
      planned: m.planned,
      ...(m.target ? { target: m.target } : {}),
      goals: facts.map(({ id, f }) => (f ? { id, title: f.title, status: f.status, ...(f.finishedAt ? { finishedAt: f.finishedAt } : {}) } : { id })),
      plannedGoals: m.planned.goals.map((id) => {
        const f = byId.get(id);
        return f ? { id, title: f.title, status: f.status } : { id };
      }),
      added: m.goals.filter((g) => !m.planned.goals.includes(g)),
      removed: m.planned.goals.filter((g) => !m.goals.includes(g)),
      cancelled,
      finished: built.length,
      total: live.length,
      sideTrips: facts.reduce((n, { f }) => n + (f?.sideTrips ?? 0), 0),
      reached,
      ...(reachedAt ? { reachedAt } : {}),
      ...(expected ? { expected } : {}),
      ...(paused && !reached ? { paused: true } : {}),
      ...(driftDays !== undefined ? { driftDays } : {}),
      changes: m.changes,
    };
  });
}

/** The milestone being worked towards: the first open one not yet reached. */
export function currentMilestone(actual: ActualMilestone[]): ActualMilestone | undefined {
  return actual.find((m) => m.status === "open" && !m.reached);
}
