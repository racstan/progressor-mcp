// What is stuck across all projects: Tasks waiting on the Developer or on someone else, goals waiting on
// other goals, failed checks, claims held by chats that have closed, open questions and untried things to
// try. Pure, so it is tested; it reads only the small summaries the overview already keeps for each project
// (one at a time, cached), so no project's whole plan is held in memory for it.
import { CHECKS_WHY } from "./ui/home.js";
import { type WaitLine, waitingLine } from "./ui/others.js";

export type StuckKind = "your-step" | "question" | "untried" | "others" | "blocked" | "checks" | "claim";

/** The part of a goal's overview line that says what it waits for. */
export interface StuckGoal {
  id: string;
  title: string;
  status: string;
  openQuestions?: number | undefined;
  untriedTests?: number | undefined;
  /** When the oldest untried thing to try was added. */
  oldestUntried?: string | undefined;
  waitingSteps?: number | undefined;
  /** When the oldest Task waiting on the Developer began to wait. */
  oldestWaiting?: string | undefined;
  blocked?: boolean | undefined;
  /** The titles of the goals it waits for. */
  blockedOn?: string[] | undefined;
  /** Held by a chat that has closed. */
  staleClaim?: boolean | undefined;
  updatedAt?: number | undefined;
}

export interface StuckProject {
  id: string;
  name: string;
  goals: StuckGoal[];
  failedChecks?: { id: string; title: string }[] | undefined;
  waitingOnOthers?: (WaitLine & { since?: string | undefined })[] | undefined;
}

export interface StuckItem {
  kind: StuckKind;
  goal: string;
  goalTitle: string;
  why: string;
  /** Since when it has waited, if known (an ISO time). */
  since?: string;
}

export interface StuckGroup {
  projectId: string;
  projectName: string;
  items: StuckItem[];
}

export interface Stuck {
  count: number;
  groups: StuckGroup[];
}

const open = (status: string) => status === "active" || status === "paused" || status === "testing" || status === "planned";
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const time = (iso: string | undefined) => (iso && !Number.isNaN(Date.parse(iso)) ? Date.parse(iso) : undefined);
const iso = (ms: number | undefined) => (ms ? new Date(ms).toISOString() : undefined);
const andList = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** The titles of the goals a goal still waits for, from its waits (project.waitingOn); a goal with no title shows its reference. */
export function blockedOnTitles(waiting: readonly { raw: string; state: string; title?: string | undefined }[]): string[] {
  return waiting.filter((w) => w.state === "open").map((w) => w.title ?? w.raw);
}

/** What is stuck in each project, the project with the oldest wait first and each project's oldest first. */
export function stuckAcross(projects: readonly StuckProject[], options: { questions?: boolean } = {}): Stuck {
  const groups: StuckGroup[] = [];
  for (const p of projects) {
    const items: StuckItem[] = [];
    const add = (kind: StuckKind, g: { id: string; title: string }, why: string, since?: string) =>
      items.push({ kind, goal: g.id, goalTitle: g.title, why, ...(time(since) !== undefined && since ? { since } : {}) });
    const byId = new Map(p.goals.map((g) => [g.id, g]));
    for (const g of p.goals) {
      if (!open(g.status)) continue;
      if ((g.waitingSteps ?? 0) > 0) add("your-step", g, `${count(g.waitingSteps!, "task", "tasks")} waiting on you`, g.oldestWaiting);
      if (options.questions !== false && (g.openQuestions ?? 0) > 0) add("question", g, g.openQuestions === 1 ? "A question for you" : `${g.openQuestions} questions for you`, iso(g.updatedAt));
      if ((g.untriedTests ?? 0) > 0) add("untried", g, count(g.untriedTests!, "manual test to try", "manual tests to try"), g.oldestUntried);
      if (g.blocked && g.blockedOn?.length) add("blocked", g, `Waits for ${andList(g.blockedOn)}`, iso(g.updatedAt));
      if (g.staleClaim) add("claim", g, "Held by a chat that has closed", iso(g.updatedAt));
    }
    for (const f of p.failedChecks ?? []) {
      const g = byId.get(f.id);
      if (g && !open(g.status)) continue;
      add("checks", { id: f.id, title: g?.title ?? f.title }, CHECKS_WHY, iso(g?.updatedAt));
    }
    for (const w of p.waitingOnOthers ?? []) add("others", { id: w.goal, title: w.goalTitle }, waitingLine(w.waitingFor, w.need), w.since);
    if (items.length === 0) continue;
    // Oldest first; what has no date goes last, in the order found.
    items.sort((a, b) => (time(a.since) ?? Infinity) - (time(b.since) ?? Infinity));
    groups.push({ projectId: p.id, projectName: p.name, items });
  }
  const oldest = (g: StuckGroup) => time(g.items[0]?.since) ?? Infinity;
  groups.sort((a, b) => (oldest(a) === oldest(b) ? a.projectName.localeCompare(b.projectName) : oldest(a) - oldest(b)));
  return { count: groups.reduce((n, g) => n + g.items.length, 0), groups };
}

/** "Nothing is stuck", "1 thing is stuck in 1 project", "5 things are stuck across 2 projects". */
export function stuckWords(s: Stuck): string {
  if (s.count === 0) return "Nothing is stuck";
  const n = s.groups.length;
  return s.count === 1 ? `1 thing is stuck in ${count(n, "project", "projects")}` : `${s.count} things are stuck ${n === 1 ? "in" : "across"} ${count(n, "project", "projects")}`;
}
