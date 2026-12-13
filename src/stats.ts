import type { DetourStatus, TaskStatus } from "./planFile.js";
import type { GoalStatus } from "./roadmap.js";
import { type AllInsights, type Insights, type StatsRange, combineInsights } from "./statsInsights.js";
import type { Wait } from "./waits.js";

/** What the statistics need of a Task. */
export interface StatsTask {
  id: string | undefined;
  title: string;
  status: TaskStatus;
  estimate?: number;
  spent: number;
  timingSince?: string;
  startedAt?: string;
  finishedAt?: string;
  updated?: { at: string };
  /** The Detour that added it, or that dropped it. */
  addedBy?: string;
  droppedBy?: string;
  /** The stretches it waited on someone, and the one running now (waits.ts). */
  waits?: Wait[];
  waitingSince?: { who: string; at: string };
}

export interface StatsGoal {
  id: string;
  title: string;
  status: GoalStatus;
  tasks: StatsTask[];
  detours: { status: DetourStatus }[];
}

export interface ProjectStats {
  goals: { finished: number; open: number; cancelled: number };
  steps: { done: number; open: number; cancelled: number };
  time: {
    /** Minutes worked on every task, a task still running counted up to now. */
    spent: number;
    /** The finished tasks that have both an estimate and a time that says something (realTime, under 10 times the estimate): their sums, and how many took no longer than estimated. */
    compared: { steps: number; estimated: number; spent: number; withinEstimate: number };
  };
  /** Over the goals that were not cancelled. */
  drift: { sideTrips: number; goalsWithSideTrips: number; goals: number; endings: Record<DetourStatus, number>; stepsAdded: number; stepsCancelled: number };
  /** Tasks finished on each of the last 14 days, oldest first; `day` is the local date. */
  perDay: { day: string; count: number }[];
  /** The finished tasks that took longest, longest first. */
  longest: { goal: string; goalTitle: string; id: string | undefined; title: string; spent: number; estimate: number | undefined }[];
  /** One line per goal that was not cancelled, in plan order. */
  perGoal: { id: string; title: string; status: GoalStatus; done: number; total: number; spent: number; estimate: number | undefined; sideTrips: number }[];
}

const DAYS = 14;
/** A time over this many times the estimate is a clock that was left running, not work. */
const MAX_OVER = 10;
const LONGEST = 5;
const FINISHED: TaskStatus[] = ["done", "released"];

const two = (n: number) => String(n).padStart(2, "0");
const dayOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

/** Minutes worked on a task, a stretch still running counted up to now. */
export const worked = (t: StatsTask, now: Date) => {
  const since = t.timingSince ? Date.parse(t.timingSince) : NaN;
  return t.spent + (Number.isNaN(since) ? 0 : Math.max(0, Math.round((now.getTime() - since) / 60_000)));
};

/** A gap longer than this with nothing going on (no reply from the AI, no change to the plan) is idle. */
export const IDLE_MS = 20 * 60_000;
/** How long one sign of activity covers: a 5-minute mark of replies, or a change to the plan. */
const MARK_MS = 5 * 60_000;
const FINISHED_STATES: TaskStatus[] = ["done", "released", "dropped"];
const WORKING: TaskStatus[] = ["in progress", "with a helper"];

/**
 * When a task was being worked on, as one stretch [start, end] in ms: from its start until it finished,
 * up to now while the AI or a subagent works on it, or until its last change when it waits or was set
 * back. Undefined for a task that never started. Pauses inside are found by activeMinutes.
 */
export function stepStretch(t: StatsTask, now: Date): [number, number] | undefined {
  const at = (s: string | undefined) => (s ? Date.parse(s) : NaN);
  const finished = at(t.finishedAt);
  const updated = at(t.updated?.at);
  let start = at(t.startedAt);
  if (Number.isNaN(start)) {
    // older plans: no start, only the time spent and when it finished
    const end = Number.isNaN(finished) ? updated : finished;
    if (t.spent <= 0 || Number.isNaN(end)) return undefined;
    start = end - t.spent * 60_000;
  }
  let end: number;
  if (FINISHED_STATES.includes(t.status)) end = Number.isNaN(finished) ? (Number.isNaN(updated) ? start + t.spent * 60_000 : updated) : finished;
  else if (WORKING.includes(t.status) && t.timingSince) end = now.getTime();
  else end = Number.isNaN(updated) ? start + t.spent * 60_000 : updated;
  return end > start ? [start, end] : undefined;
}

/** Overlapping or touching ranges merged into one, sorted. */
function merged(ranges: [number, number][], join = 0): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && a - last[1] <= join) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/**
 * Minutes worked: the time inside the tasks' stretches (overlaps counted once) when work was going on.
 * Each sign of activity (ms) covers 5 minutes; a gap of up to 20 minutes between them still counts,
 * a longer one (a night, a weekend, a task left waiting) does not.
 */
export function activeMinutes(stretches: [number, number][], activity: number[], idleMs = IDLE_MS): number {
  const busy = merged(
    activity.map((a) => [a, a + MARK_MS] as [number, number]),
    idleMs,
  );
  let ms = 0;
  let i = 0;
  for (const [a, b] of merged(stretches)) {
    while (i < busy.length && busy[i]![1] <= a) i++;
    for (let j = i; j < busy.length && busy[j]![0] < b; j++) ms += Math.min(b, busy[j]![1]) - Math.max(a, busy[j]![0]);
  }
  return Math.round(ms / 60_000);
}

/** Under this many minutes, a recorded time says nothing about how long the work took. */
const MIN_REAL_MINUTES = 2;

/**
 * Whether a finished task's time can be trusted for learning: not a task finished without ever being
 * started, nor one started and done within 2 minutes, nor one whose worked time is under 2 minutes.
 * Older plans that recorded neither time are given the benefit of the doubt.
 */
export function realTime(t: StatsTask, now: Date): boolean {
  if (worked(t, now) < MIN_REAL_MINUTES) return false;
  const done = Date.parse(t.finishedAt ?? "");
  if (Number.isNaN(done)) return true;
  const began = Date.parse(t.startedAt ?? "");
  if (Number.isNaN(began)) return false;
  return done - began >= MIN_REAL_MINUTES * 60_000;
}

/**
 * Statistics worked out from the plan: how long tasks take against their estimates, how often work
 * drifts, what was finished day by day, the longest tasks and a line per goal. Reads only.
 */
export function projectStats(goals: StatsGoal[], now: Date, activity?: number[]): ProjectStats {
  // With signs of activity, time worked is the time work was going on (overlaps once); without, every task's clock added up.
  const timeOn = (ts: StatsTask[]) =>
    activity
      ? activeMinutes(
          ts.flatMap((t) => {
            const s = stepStretch(t, now);
            return s ? [s] : [];
          }),
          activity,
        )
      : ts.reduce((n, t) => n + worked(t, now), 0);
  const tasks = goals.flatMap((g) => g.tasks.map((t) => ({ goal: g, t })));
  const kept = goals.filter((g) => g.status !== "dropped");
  const isDone = (t: StatsTask) => FINISHED.includes(t.status);

  // Only times that say something: not one recorded in a batch or never started (realTime), nor one over 10 times its estimate (a clock left running).
  const compared = tasks.filter(({ t }) => isDone(t) && t.estimate !== undefined && t.spent > 0 && realTime(t, now) && t.spent <= MAX_OVER * t.estimate);
  const endings: Record<DetourStatus, number> = { "merged back": 0, returned: 0, recalibrated: 0, open: 0 };
  for (const g of kept) for (const d of g.detours) endings[d.status]++;

  const days = Array.from({ length: DAYS }, (_, i) => dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (DAYS - 1 - i))));
  const perDay = new Map(days.map((d) => [d, 0]));
  for (const { t } of tasks) {
    const at = isDone(t) ? (t.finishedAt ?? t.updated?.at) : undefined;
    const when = at ? new Date(at) : undefined;
    if (!when || Number.isNaN(when.getTime())) continue;
    const day = dayOf(when);
    if (perDay.has(day)) perDay.set(day, perDay.get(day)! + 1);
  }

  return {
    goals: {
      finished: goals.filter((g) => g.status === "done").length,
      open: goals.filter((g) => g.status !== "done" && g.status !== "dropped").length,
      cancelled: goals.filter((g) => g.status === "dropped").length,
    },
    steps: {
      done: tasks.filter(({ t }) => isDone(t)).length,
      open: tasks.filter(({ t }) => !isDone(t) && t.status !== "dropped").length,
      cancelled: tasks.filter(({ t }) => t.status === "dropped").length,
    },
    time: {
      spent: timeOn(tasks.map(({ t }) => t)),
      compared: {
        steps: compared.length,
        estimated: compared.reduce((n, { t }) => n + t.estimate!, 0),
        spent: compared.reduce((n, { t }) => n + t.spent, 0),
        withinEstimate: compared.filter(({ t }) => t.spent <= t.estimate!).length,
      },
    },
    drift: {
      sideTrips: kept.reduce((n, g) => n + g.detours.length, 0),
      goalsWithSideTrips: kept.filter((g) => g.detours.length > 0).length,
      goals: kept.length,
      endings,
      stepsAdded: tasks.filter(({ t }) => t.addedBy).length,
      stepsCancelled: tasks.filter(({ t }) => t.status === "dropped").length,
    },
    perDay: days.map((day) => ({ day, count: perDay.get(day)! })),
    // each task's working time (as time worked counts it), not the clock from start to finish, which runs through nights
    longest: tasks
      .filter(({ t }) => isDone(t) && t.spent > 0)
      .map(({ goal, t }) => ({ goal, t, spent: timeOn([t]) }))
      .filter((x) => x.spent > 0)
      .sort((a, b) => b.spent - a.spent)
      .slice(0, LONGEST)
      .map(({ goal, t, spent }) => ({ goal: goal.id, goalTitle: goal.title, id: t.id, title: t.title, spent, estimate: t.estimate })),
    perGoal: kept.map((g) => {
      const live = g.tasks.filter((t) => t.status !== "dropped");
      const estimates = live.filter((t) => t.estimate !== undefined);
      return {
        id: g.id,
        title: g.title,
        status: g.status,
        done: live.filter(isDone).length,
        total: live.length,
        spent: timeOn(g.tasks),
        estimate: estimates.length > 0 ? estimates.reduce((n, t) => n + t.estimate!, 0) : undefined,
        sideTrips: g.detours.length,
      };
    }),
  };
}

/** How far the estimates have been off, as a factor to multiply an estimate by; see calibration(). */
export interface Calibration {
  /** Median of time spent over the estimate (below 1: tasks take less time than estimated), kept between 0.5 and 3; undefined with too few tasks to say. */
  factor: number | undefined;
  /** How many finished tasks with both an estimate and a time were looked at (at most the window). */
  samples: number;
}

/**
 * How long tasks really take against their estimates: the median of time spent over estimate across
 * the most recent `window` finished tasks that have both. Without `min` such tasks there is no factor.
 */
export function calibration(goals: StatsGoal[], now: Date, { window, min }: { window: number; min: number }): Calibration {
  const stamp = (t: StatsTask) => {
    const at = Date.parse(t.finishedAt ?? t.updated?.at ?? "");
    return Number.isNaN(at) ? -Infinity : at;
  };
  const recent = goals
    .flatMap((g) => g.tasks)
    .filter((t) => FINISHED.includes(t.status) && t.estimate !== undefined && t.estimate > 0 && worked(t, now) > 0 && realTime(t, now))
    .sort((a, b) => stamp(b) - stamp(a))
    .slice(0, window);
  if (recent.length < min || recent.length === 0) return { factor: undefined, samples: recent.length };
  const ratios = recent.map((t) => worked(t, now) / t.estimate!).sort((a, b) => a - b);
  const mid = Math.floor(ratios.length / 2);
  const median = ratios.length % 2 === 1 ? ratios[mid]! : (ratios[mid - 1]! + ratios[mid]!) / 2;
  return { factor: Math.min(3, Math.max(0.5, median)), samples: recent.length };
}

/** How a project's estimates are learned and how far they run off (calibration). */
export interface Estimates {
  learn: boolean;
  window: number;
  factor: number | undefined;
  samples: number;
}

/** What a project's AI work cost (cost.ts), counted by the hooks. */
export interface ProjectCost {
  tokens: number;
  money?: number;
}

/** Every project's statistics added up, for Home and the Statistics page for every project. */
export interface AllStats extends Omit<ProjectStats, "longest" | "perGoal"> {
  /** How far estimates have run off across the projects: each project's factor weighed by the tasks it looked at. */
  estimates: Estimates;
  /** The richer numbers for the range asked for (statsInsights.ts); missing when a project's hub is older. */
  insights?: AllInsights;
  /** Tokens (and money, when prices are set) the projects used; none until the hooks counted some. */
  cost?: ProjectCost;
  longest: (ProjectStats["longest"][number] & { project: string; projectId: string })[];
  /** One line per project, the busiest of the last two weeks first. */
  perProject: { id: string; name: string; done: number; open: number; goalsFinished: number; goalsOpen: number; spent: number; sideTrips: number; lastTwoWeeks: number; /** Tasks finished in the last seven days. */ lastWeek: number; /** Tasks finished in each of the last 12 weeks, oldest first (empty from an older hub). */ trend: number[]; cost?: ProjectCost }[];
}

export function combineStats(projects: { id: string; name: string; stats: ProjectStats & { estimates?: Estimates; insights?: Insights; cost?: ProjectCost } }[], range: StatsRange = 30): AllStats {
  const withInsights = projects.flatMap((p) => (p.stats.insights ? [{ id: p.id, name: p.name, insights: p.stats.insights }] : []));
  const costs = projects.flatMap((p) => (p.stats.cost ? [p.stats.cost] : []));
  const money = costs.filter((c) => c.money !== undefined);
  const looked = projects.flatMap((p) => (p.stats.estimates ? [p.stats.estimates] : []));
  const weighed = looked.filter((e) => e.factor !== undefined && e.samples > 0);
  const weight = weighed.reduce((n, e) => n + e.samples, 0);
  const sum = (f: (s: ProjectStats) => number) => projects.reduce((n, p) => n + f(p.stats), 0);
  const days = new Map<string, number>();
  for (const p of projects) for (const d of p.stats.perDay) days.set(d.day, (days.get(d.day) ?? 0) + d.count);
  const endings: Record<DetourStatus, number> = { "merged back": 0, returned: 0, recalibrated: 0, open: 0 };
  for (const p of projects) for (const k of Object.keys(endings) as DetourStatus[]) endings[k] += p.stats.drift.endings[k];
  return {
    estimates: {
      learn: looked.some((e) => e.learn),
      window: Math.max(0, ...looked.map((e) => e.window)),
      factor: weight > 0 ? weighed.reduce((n, e) => n + e.factor! * e.samples, 0) / weight : undefined,
      samples: looked.reduce((n, e) => n + e.samples, 0),
    },
    ...(withInsights.length > 0 ? { insights: combineInsights(withInsights, range) } : {}),
    ...(costs.length > 0 ? { cost: { tokens: costs.reduce((n, c) => n + c.tokens, 0), ...(money.length > 0 ? { money: money.reduce((n, c) => n + c.money!, 0) } : {}) } } : {}),
    goals: { finished: sum((s) => s.goals.finished), open: sum((s) => s.goals.open), cancelled: sum((s) => s.goals.cancelled) },
    steps: { done: sum((s) => s.steps.done), open: sum((s) => s.steps.open), cancelled: sum((s) => s.steps.cancelled) },
    time: {
      spent: sum((s) => s.time.spent),
      compared: {
        steps: sum((s) => s.time.compared.steps),
        estimated: sum((s) => s.time.compared.estimated),
        spent: sum((s) => s.time.compared.spent),
        withinEstimate: sum((s) => s.time.compared.withinEstimate),
      },
    },
    drift: {
      sideTrips: sum((s) => s.drift.sideTrips),
      goalsWithSideTrips: sum((s) => s.drift.goalsWithSideTrips),
      goals: sum((s) => s.drift.goals),
      endings,
      stepsAdded: sum((s) => s.drift.stepsAdded),
      stepsCancelled: sum((s) => s.drift.stepsCancelled),
    },
    perDay: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, count })),
    longest: projects
      .flatMap((p) => p.stats.longest.map((l) => ({ ...l, project: p.name, projectId: p.id })))
      .sort((a, b) => b.spent - a.spent)
      .slice(0, LONGEST),
    perProject: projects
      .map(({ id, name, stats: s }) => ({
        id,
        name,
        done: s.steps.done,
        open: s.steps.open,
        goalsFinished: s.goals.finished,
        goalsOpen: s.goals.open,
        spent: s.time.spent,
        sideTrips: s.drift.sideTrips,
        lastTwoWeeks: s.perDay.reduce((n, d) => n + d.count, 0),
        lastWeek: s.perDay.slice(-7).reduce((n, d) => n + d.count, 0),
        trend: s.insights?.weekly.map((w) => w.count) ?? [],
        ...(s.cost ? { cost: s.cost } : {}),
      }))
      .sort((a, b) => b.lastTwoWeeks - a.lastTwoWeeks || b.done - a.done),
  };
}
