// What the home page and the sidebar group together, and the few words that say why. Pure, so it is
// tested; the components only lay it out.

import { type UntriedSummary, summarizeUntried } from "../untried.js";

/** What a goal waits on the person for: a question from the AI, tasks to check, manual tests. */
export interface Needs {
  openQuestions?: number;
  untriedTests?: number;
  waitingSteps?: number;
}

interface GoalLike extends Needs {
  /** When the goal's oldest untried manual test was added (an ISO time). */
  oldestUntried?: string | undefined;
  id: string;
  title: string;
  status: string;
  done: number;
  total: number;
  waitingOnYou: boolean;
  updatedAt?: number | undefined;
}

/** A serious risk nothing is reducing (risks.ts): it shows in Inbox beside the goals. */
export interface RiskLine {
  id: string;
  title: string;
}

/** What Inbox says under a risk. */
export const RISK_WHY = "A serious risk has nothing reducing it";

/** What Inbox says under a goal whose latest CI checks failed (ci.ts). */
export const CHECKS_WHY = "Checks failed on its latest work";

interface ProjectLike<G extends GoalLike> {
  id: string;
  name: string;
  root: string;
  goals: G[];
  /** Missing from a server older than the Risks page. */
  seriousRisks?: RiskLine[] | undefined;
  /** Open goals whose latest CI checks failed (ci.ts); missing from a server older than that. */
  failedChecks?: { id: string; title: string }[] | undefined;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Why a goal needs the person, after what they put off; empty when it no longer does. */
export function needsWhy(g: GoalLike, putOff?: number): { why: string; canPutOff: boolean } {
  const left = stillNeeds(g, putOff);
  return left.needs ? { why: needsWords(left) || "Waiting on you", canPutOff: (left.untriedTests ?? 0) > 0 } : { why: "", canPutOff: false };
}

/** "A question for you · 1 task to check · 2 manual tests"; empty when nothing waits. */
export function needsWords(n: Needs): string {
  const q = n.openQuestions ?? 0;
  const s = n.waitingSteps ?? 0;
  const t = n.untriedTests ?? 0;
  return [
    q === 1 ? "A question for you" : q > 1 ? `${q} questions for you` : "",
    s > 0 ? count(s, "task to check", "tasks to check") : "",
    t > 0 ? count(t, "manual test", "manual tests") : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The untried manual tests across these goals: how many, in how many goals, and when the oldest was added. */
export function untriedAcross(goals: readonly Pick<GoalLike, "id" | "untriedTests" | "oldestUntried">[]): UntriedSummary {
  const mine = goals.filter((g) => (g.untriedTests ?? 0) > 0);
  const summary = summarizeUntried(mine.flatMap((g) => Array.from({ length: g.untriedTests! }, () => ({ goal: g.id }))));
  const dates = mine.flatMap((g) => (g.oldestUntried ? [g.oldestUntried] : [])).sort((a, b) => Date.parse(a) - Date.parse(b));
  return { ...summary, ...(dates[0] ? { oldestAt: dates[0] } : {}) };
}

/** "3 of 7 tasks", or "No tasks yet". */
export const progressWords = (g: { done: number; total: number }) => (g.total ? `${g.done} of ${count(g.total, "task", "tasks")}` : "No tasks yet");

/**
 * Manual tests that the person put off with "Not now", by goal: how many were untried then. Kept in
 * this browser only; the plan is unchanged. A goal comes back once more are untried than were put off.
 */
export type PutOff = Record<string, number>;

/** What still needs the person, with manual tests left out once put off. */
function stillNeeds(g: GoalLike, putOff: number | undefined, ignoreTests = false): Needs & { needs: boolean } {
  const untried = g.untriedTests ?? 0;
  const left = { openQuestions: g.openQuestions ?? 0, waitingSteps: g.waitingSteps ?? 0, untriedTests: ignoreTests || (putOff !== undefined && untried <= putOff) ? 0 : untried };
  // An older Progressor sends no reasons: trust its waitingOnYou.
  const noReasons = !g.openQuestions && !g.waitingSteps && !g.untriedTests;
  const needs = g.waitingOnYou && open(g) && (noReasons || left.openQuestions > 0 || left.waitingSteps > 0 || left.untriedTests > 0);
  return { ...left, needs };
}

/** A project whose plan changed within this many days counts its manual tests in Inbox; older ones fold into one line. */
export const RECENT_DAYS = 14;

/** Whether a project's plan changed in the last RECENT_DAYS days; one with no known change time counts as recent. */
export function recentlyChanged(goals: readonly Pick<GoalLike, "updatedAt">[], now: number): boolean {
  const last = Math.max(0, ...goals.map((g) => g.updatedAt ?? 0));
  return last === 0 || now - last <= RECENT_DAYS * 86_400_000;
}

/** The manual tests of projects not worked on for two weeks: nothing is deleted or marked, they only leave the Inbox count. */
export interface OlderTests<P, G> {
  count: number;
  projects: { project: P; count: number; goals: { goal: G; count: number; key: string }[] }[];
}

/** "809 manual tests in 32 projects, 261 of them in 11 projects not worked on for 2 weeks": the whole total first, then the part that is not in Inbox. */
function manualTestsWords(tests: number, testProjects: number, older: { count: number; projects: readonly unknown[] }): string {
  const total = tests + older.count;
  const projects = testProjects + older.projects.length;
  const split = older.count > 0 ? `, ${older.count} of them in ${count(older.projects.length, "project", "projects")} not worked on for 2 weeks` : "";
  return `${count(total, "manual test", "manual tests")}${projects > 1 ? ` in ${projects} projects` : ""}${split}`;
}

/** "Older projects: 712 manual tests in 21 projects not worked on for 2 weeks"; empty when there are none. */
export function olderLine(o: { count: number; projects: readonly unknown[] }): string {
  return o.count > 0 ? `Older projects: ${count(o.count, "manual test", "manual tests")} in ${count(o.projects.length, "project", "projects")} not worked on for 2 weeks` : "";
}

const open = (g: GoalLike) => g.status === "active" || g.status === "paused" || g.status === "testing" || g.status === "planned";
const newestFirst = (a: { goal: GoalLike }, b: { goal: GoalLike }) => (b.goal.updatedAt ?? 0) - (a.goal.updatedAt ?? 0);

/** The home page: what needs the person, what is being worked on, and every project with its counts. */
export function homeSections<G extends GoalLike, P extends ProjectLike<G>>(projects: P[], putOff: PutOff = {}, now?: number) {
  // With `now`, the manual tests of a project not changed for two weeks leave Inbox and its counts, into `older`.
  const older: OlderTests<P, G> = { count: 0, projects: [] };
  const all = projects.flatMap((project) => {
    const stale = now !== undefined && !recentlyChanged(project.goals, now);
    const folded: { goal: G; count: number; key: string }[] = [];
    const rows = project.goals.map((goal) => {
      const key = `${project.id}/${goal.id}`;
      if (stale && open(goal)) {
        const n = stillNeeds(goal, putOff[key]).untriedTests ?? 0;
        if (n > 0) folded.push({ goal, count: n, key });
      }
      return { project, goal, left: stillNeeds(goal, putOff[key], stale) };
    });
    if (folded.length > 0) {
      const total = folded.reduce((n, f) => n + f.count, 0);
      older.count += total;
      older.projects.push({ project, count: total, goals: folded });
    }
    return rows;
  });
  const failed = new Set(projects.flatMap((p) => (p.failedChecks ?? []).map((f) => `${p.id}/${f.id}`)));
  const needsYou = all
    .filter(({ left }) => left.needs)
    // In each project's plan order: the AI puts what to check first at the top (move_goal).
    .map(({ project, goal, left }) => ({
      project,
      goal,
      why: [needsWords(left) || "Waiting on you", failed.has(`${project.id}/${goal.id}`) ? CHECKS_WHY : ""].filter(Boolean).join(" · "),
      canPutOff: (left.untriedTests ?? 0) > 0,
      left,
      failed: failed.has(`${project.id}/${goal.id}`),
    }));
  // A goal already in Inbox for something else says it there instead.
  const failedChecks = all
    .filter(({ project, goal, left }) => !left.needs && failed.has(`${project.id}/${goal.id}`))
    .map(({ project, goal }) => ({ project, goal }));
  const seriousRisks = projects.flatMap((project) => (project.seriousRisks ?? []).map((risk) => ({ project, risk })));
  const inProgress = all
    .filter(({ project, goal, left }) => goal.status === "active" && !left.needs && !failed.has(`${project.id}/${goal.id}`))
    .map(({ project, goal }) => ({ project, goal }))
    .sort(newestFirst);
  // The line at the top counts what needs the person: questions, tasks to check, failed checks, risks,
  // then the manual tests themselves (not the goals they are in).
  const sum = (f: (x: (typeof needsYou)[number]) => number) => needsYou.reduce((n, x) => n + f(x), 0);
  const questions = sum((x) => x.left.openQuestions ?? 0);
  const toCheck = sum((x) => x.left.waitingSteps ?? 0);
  const tests = sum((x) => x.left.untriedTests ?? 0);
  const testProjects = new Set(needsYou.filter((x) => (x.left.untriedTests ?? 0) > 0).map((x) => x.project.id)).size;
  const unexplained = needsYou.filter((x) => !x.left.openQuestions && !x.left.waitingSteps && !x.left.untriedTests).length;
  const checksFailed = failedChecks.length + needsYou.filter((x) => x.failed).length;
  const summary =
    projects.length === 0
      ? "No projects yet"
      : [
          questions > 0 ? count(questions, "question for you", "questions for you") : "",
          toCheck > 0 ? count(toCheck, "task to check", "tasks to check") : "",
          unexplained > 0 ? count(unexplained, "goal waits on you", "goals wait on you") : "",
          checksFailed > 0 ? count(checksFailed, "goal with failed checks", "goals with failed checks") : "",
          seriousRisks.length > 0 ? count(seriousRisks.length, "serious risk", "serious risks") : "",
          tests + older.count > 0 ? manualTestsWords(tests, testProjects, older) : "",
          inProgress.length > 0 ? `${inProgress.length} in progress` : "",
          count(projects.length, "project", "projects"),
        ]
          .filter(Boolean)
          .join(" · ");
  return {
    summary,
    needsYou,
    seriousRisks,
    failedChecks,
    inProgress,
    older,
    projects: projects.map((p) => ({ ...p, open: p.goals.filter(open).length, finished: p.goals.filter((g) => g.status === "done").length })),
  };
}

/** The sidebar's groups of goals still open, each left out when empty. putOff is keyed by goal ID. */
export function sidebarSections<G extends GoalLike>(goals: G[], putOff: PutOff = {}): { label: string; goals: G[] }[] {
  const needs = goals.filter((g) => stillNeeds(g, putOff[g.id]).needs);
  const rest = goals.filter((g) => !needs.includes(g));
  return [
    { label: "Inbox", goals: needs },
    { label: "In progress", goals: rest.filter((g) => g.status === "active") },
    { label: "Up next", goals: rest.filter((g) => g.status === "planned" || g.status === "paused" || g.status === "testing") },
  ].filter((s) => s.goals.length > 0);
}

/** How tall Home's Inbox box is before it scrolls inside (Settings › Home page). */
export type NeedsBox = "short" | "medium" | "tall";
export const NEEDS_BOX_PX: Record<NeedsBox, number> = { short: 280, medium: 440, tall: 680 };
export const NEEDS_BOX_DEFAULT: NeedsBox = "medium";
/** Where this browser keeps the choice. */
export const NEEDS_BOX_KEY = "progressor.needs-box";
export const isNeedsBox = (v: unknown): v is NeedsBox => typeof v === "string" && v in NEEDS_BOX_PX;

/** One thing in Inbox: a goal (with why), a goal whose checks failed, or a serious risk. */
export interface NeedsItem {
  kind: "goal" | "checks" | "risk";
  key: string;
  /** The goal, or the risk's ID. */
  id: string;
  title: string;
  why: string;
  goal?: GoalLike & { untriedTests?: number };
  canPutOff?: boolean;
}

/**
 * Home's Inbox, calm: first what truly needs the person (questions, tasks to check, failed checks and
 * serious risks), by project; then the manual tests folded into one line per project, which opens to
 * show its goals. Both in the projects' order.
 */
export function inboxParts<P extends { id: string; name: string }>(s: {
  needsYou: { project: P; goal: GoalLike; left: Needs; failed: boolean }[];
  failedChecks: { project: P; goal: GoalLike }[];
  seriousRisks: { project: P; risk: RiskLine }[];
}): {
  urgent: { project: P; items: NeedsItem[] }[];
  tests: { project: P; count: number; goals: { goal: GoalLike; count: number; key: string }[] }[];
} {
  const urgent = new Map<string, { project: P; items: NeedsItem[] }>();
  const into = (project: P, item: NeedsItem) => {
    const g = urgent.get(project.id) ?? { project, items: [] };
    g.items.push(item);
    urgent.set(project.id, g);
  };
  for (const { project, goal, left, failed } of s.needsYou) {
    const why = needsWords({ openQuestions: left.openQuestions ?? 0, waitingSteps: left.waitingSteps ?? 0 });
    const unexplained = !left.openQuestions && !left.waitingSteps && !left.untriedTests;
    if (why || unexplained || failed)
      into(project, { kind: "goal", key: `${project.id}/${goal.id}`, id: goal.id, title: goal.title, why: [why || (unexplained ? "Waiting on you" : ""), failed ? CHECKS_WHY : ""].filter(Boolean).join(" · "), goal });
  }
  for (const { project, goal } of s.failedChecks) into(project, { kind: "checks", key: `checks/${project.id}/${goal.id}`, id: goal.id, title: goal.title, why: CHECKS_WHY, goal });
  for (const { project, risk } of s.seriousRisks) into(project, { kind: "risk", key: `risk/${project.id}/${risk.id}`, id: risk.id, title: risk.title, why: RISK_WHY });
  const tests = new Map<string, { project: P; count: number; goals: { goal: GoalLike; count: number; key: string }[] }>();
  for (const { project, goal, left } of s.needsYou) {
    const n = left.untriedTests ?? 0;
    if (n === 0) continue;
    const t = tests.get(project.id) ?? { project, count: 0, goals: [] };
    t.count += n;
    t.goals.push({ goal, count: n, key: `${project.id}/${goal.id}` });
    tests.set(project.id, t);
  }
  return { urgent: [...urgent.values()], tests: [...tests.values()] };
}

/** What a project's card on Home says: finished goals out of those not cancelled, what the AI is on now, and its last change. */
export function projectFacts(goals: readonly (GoalLike & { currentStep?: string | undefined })[]): {
  finished: number;
  of: number;
  working: { id: string; title: string; step?: string }[];
  lastChange?: number;
} {
  const counted = goals.filter((g) => g.status !== "dropped");
  const last = Math.max(0, ...goals.map((g) => g.updatedAt ?? 0));
  return {
    finished: counted.filter((g) => g.status === "done").length,
    of: counted.length,
    working: goals.filter((g) => g.status === "active").map((g) => ({ id: g.id, title: g.title, ...(g.currentStep ? { step: g.currentStep } : {}) })),
    ...(last > 0 ? { lastChange: last } : {}),
  };
}

/** "Now: Write the tests · 1 of 4 tasks", or only how far it is when no task is started. */
export const workingWords = (g: { done: number; total: number; currentStep?: string | undefined }): string =>
  g.currentStep ? `Now: ${g.currentStep} · ${progressWords(g)}` : progressWords(g);

/** A project's letter tile in the sidebar: the first letters of its first two words, else its first letter. */
export function projectInitials(name: string): string {
  const words = name.trim().split(/[\s\-_.]+/).filter(Boolean);
  if (words.length === 0) return "?";
  return words.slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
}

/** For each project in the sidebar: how many lines in Inbox are its (its manual tests fold into one), and whether the AI is working on it. */
export function sidebarFacts<G extends GoalLike, P extends ProjectLike<G>>(
  projects: readonly P[],
  sections: Parameters<typeof inboxParts<P>>[0],
): Map<string, { needs: number; working: boolean }> {
  const { urgent, tests } = inboxParts(sections);
  const needs = new Map<string, number>(urgent.map((u) => [u.project.id, u.items.length]));
  for (const t of tests) needs.set(t.project.id, (needs.get(t.project.id) ?? 0) + 1);
  return new Map(projects.map((p) => [p.id, { needs: needs.get(p.id) ?? 0, working: p.goals.some((goal) => goal.status === "active") }]));
}

/** The parts of Home a person can hide in Settings › Home page; Inbox always shows. */
export const HOME_PARTS = [
  { id: "working", label: "Active sessions", hint: "What your AI is on right now" },
  { id: "tries", label: "Manual tests", hint: "Every goal with something for you to try, the longest waiting first" },
  { id: "week", label: "This week", hint: "Tasks finished each day this week, across every project" },
  { id: "milestones", label: "Coming up", hint: "The next milestones across your projects, soonest first" },
  { id: "waiting", label: "Waiting on someone else", hint: "Goals held up by a person or another team" },
  { id: "projects", label: "Projects", hint: "A card for each project: how far it is, what's happening, Release checklist" },
  { id: "stats", label: "Dashboard for all your projects", hint: "Numbers across every project" },
] as const;
export type HomePart = (typeof HOME_PARTS)[number]["id"];
/** Where this browser keeps the hidden parts, as "stats,week". */
export const HOME_HIDDEN_KEY = "progressor.home-hidden";

/** The parts hidden, from what this browser kept; anything unknown is left out. */
export function hiddenParts(kept: string | undefined): Set<HomePart> {
  const known = new Set<string>(HOME_PARTS.map((p) => p.id));
  return new Set((kept ?? "").split(",").filter((id): id is HomePart => known.has(id)));
}

/** What to keep after showing or hiding one part; undefined once nothing is hidden. */
export function showPart(kept: string | undefined, id: HomePart, show: boolean): string | undefined {
  const hidden = hiddenParts(kept);
  if (show) hidden.delete(id);
  else hidden.add(id);
  return hidden.size > 0 ? [...hidden].join(",") : undefined;
}

const two = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const stepsWord = (n: number) => count(n, "task", "tasks");

/**
 * Home's This week: the tasks finished on each of the last seven days (today last), across every
 * project, set beside the seven days before. perDay is the Dashboard's (stats.ts), oldest first.
 */
export function weekProgress(perDay: readonly { day: string; count: number }[], now = new Date()): {
  days: { day: string; count: number }[];
  total: number;
  before: number;
  words: string;
} {
  const counts = new Map(perDay.map((d) => [d.day, d.count]));
  const back = (n: number) => {
    const d = new Date(now);
    d.setDate(now.getDate() - n);
    return dayKey(d);
  };
  const days = [6, 5, 4, 3, 2, 1, 0].map((n) => ({ day: back(n), count: counts.get(back(n)) ?? 0 }));
  const total = days.reduce((n, d) => n + d.count, 0);
  const before = [13, 12, 11, 10, 9, 8, 7].reduce((n, b) => n + (counts.get(back(b)) ?? 0), 0);
  const diff = total - before;
  const words =
    total === 0
      ? "Nothing finished in the last 7 days."
      : `${stepsWord(total)} finished in the last 7 days${before === 0 || diff === 0 ? "" : `, ${Math.abs(diff)} ${diff > 0 ? "more" : "fewer"} than the week before`}.`;
  return { days, total, before, words };
}

/** Home's Manual tests: each goal with something untried, the longest waiting first (undated ones last). */
export function triesBacklog<P, G extends { id: string; untriedTests?: number | undefined; oldestUntried?: string | undefined }>(
  items: readonly { project: P; goal: G }[],
): { project: P; goal: G; count: number; oldestAt?: string }[] {
  const at = (s: string | undefined) => (s ? Date.parse(s) : NaN);
  return items
    .filter((x) => (x.goal.untriedTests ?? 0) > 0)
    .map((x) => ({ project: x.project, goal: x.goal, count: x.goal.untriedTests!, ...(x.goal.oldestUntried ? { oldestAt: x.goal.oldestUntried } : {}) }))
    .sort((a, b) => {
      const x = at(a.oldestAt);
      const y = at(b.oldestAt);
      if (Number.isNaN(x) || Number.isNaN(y)) return Number.isNaN(x) ? (Number.isNaN(y) ? 0 : 1) : -1;
      return x - y;
    });
}

interface MilestoneLike {
  why?: string | undefined;
  id: string;
  title: string;
  status: string;
  reached: boolean;
  target?: string | undefined;
  expected?: string | undefined;
  paused?: boolean | undefined;
  finished: number;
  total: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dateWords = (day: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : day;
};
const dayNumber = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / 86_400_000;

/**
 * Home's Coming up: the open milestones not yet reached across every project, soonest target first
 * (ones with no date last), with how far each is: "Due in 6 days · expected 9 Dec 2026", "3 days late".
 */
export function upcomingMilestones<M extends MilestoneLike>(
  projects: readonly { projectId: string; projectName: string; milestones: readonly M[] }[],
  now = new Date(),
  limit = 5,
): { projectId: string; projectName: string; milestone: M; when: string; late: boolean }[] {
  const today = dayNumber(dayKey(now));
  const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
  return projects
    .flatMap((p) => p.milestones.filter((m) => m.status === "open" && !m.reached).map((m) => ({ projectId: p.projectId, projectName: p.projectName, milestone: m })))
    .sort((a, b) => (a.milestone.target ?? "9999").localeCompare(b.milestone.target ?? "9999"))
    .slice(0, limit)
    .map((x) => {
      const t = x.milestone.target;
      if (!t) return { ...x, when: x.milestone.expected ? `No date set · expected ${dateWords(x.milestone.expected)}` : "No date set", late: false };
      const left = dayNumber(t) - today;
      const due = left < 0 ? `${days(-left)} late` : left === 0 ? "Due today" : `Due in ${days(left)}`;
      const expected = x.milestone.expected && x.milestone.expected !== t ? ` · expected ${dateWords(x.milestone.expected)}` : x.milestone.paused ? " · paused, no date" : "";
      return { ...x, when: `${due}${expected}`, late: left < 0 || (!!x.milestone.expected && x.milestone.expected > t) };
    });
}
