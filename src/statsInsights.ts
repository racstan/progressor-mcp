// The richer numbers on the Statistics pages (stats.ts has the basic ones): a time range with the change
// against the period before, steps per week, a calendar of active days, when in the day work happens,
// how steps came out against their estimates, and pace (how long goals take, how long steps wait).
// Pure: worked out on the hub per project and range, then added up across projects (combineInsights).
import { type StatsGoal, type StatsTask, activeMinutes, realTime, stepStretch, worked } from "./stats.js";
import { DEVELOPER, stepWaits } from "./waits.js";

export type StatsRange = 7 | 30 | 90 | "all";
export const RANGES: StatsRange[] = [7, 30, 90, "all"];
export const DEFAULT_RANGE: StatsRange = 30;

/** The range asked for in a request (`?range=7`), or 30 days when it is missing or not one of the four. */
export function parseRange(s: string | null | undefined): StatsRange {
  if (s === "all") return "all";
  const n = Number(s);
  return n === 7 || n === 30 || n === 90 ? n : DEFAULT_RANGE;
}

/** A number for the period and, when there is a period before it to compare with, for that one. */
export interface Pair {
  now: number;
  before?: number;
}

export const BUCKETS = ["much faster", "faster", "about right", "slower", "much slower"] as const;
export type Bucket = (typeof BUCKETS)[number];

/** One day on the daily chart: steps and goals finished, minutes of work going on, tokens used. */
export interface DayRow {
  day: string;
  steps: number;
  goals: number;
  minutes: number;
  tokens: number;
}

/** The longest stretch the daily chart shows for all time. */
const MAX_DAILY_DAYS = 366;

export interface Insights {
  range: StatsRange;
  tiles: { steps: Pair; time: Pair; goals: Pair };
  /** Steps finished in each of the last 12 weeks (Monday's date), oldest first. */
  weekly: { weekStart: string; count: number }[];
  /** Every day from the Monday 25 weeks ago to today: minutes of work going on, and steps finished. */
  calendar: { day: string; minutes: number; steps: number }[];
  /** Minutes of work going on in each hour of the day (0 to 23), over the period. */
  hours: number[];
  /** Every day of the period, oldest first, ending today (for all time: from the first day with anything, at most a year back): what happened each day. */
  daily: DayRow[];
  estimateFit: {
    total: number;
    buckets: { id: Bucket; count: number }[];
    /** The median of time spent over the estimate for each of the last 12 weeks; none for a week with under 2 steps. */
    weekly: { weekStart: string; factor: number | undefined; samples: number }[];
  };
  pace: {
    leadTime: { goals: number; median?: number; slowest?: { goal: string; title: string; minutes: number }; /** Each goal's minutes from first start to last finish. */ samples: number[] };
    waiting: { developer: number; others: number; by: { who: string; minutes: number }[] };
  };
}

const WEEKS = 12;
const CALENDAR_WEEKS = 25;
const DAY_MS = 86_400_000;
const SLOT_MS = 5 * 60_000;
const two = (n: number) => String(n).padStart(2, "0");
const dayOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const mondayOf = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7));
const FINISHED = ["done", "released"];

/** When a finished step finished, in ms; undefined for a step not finished or with no usable time. */
function finishedMs(t: StatsTask): number | undefined {
  if (!FINISHED.includes(t.status)) return undefined;
  const ms = Date.parse(t.finishedAt ?? t.updated?.at ?? "");
  return Number.isNaN(ms) ? undefined : ms;
}

/** The first start and last finish of a goal's steps, for how long the goal took; undefined when they are not both known. */
export function leadTimeOf(g: StatsGoal): { start: number; end: number } | undefined {
  const starts = g.tasks.map((t) => Date.parse(t.startedAt ?? "")).filter((n) => !Number.isNaN(n));
  const ends = g.tasks.flatMap((t) => {
    const e = finishedMs(t);
    return e === undefined ? [] : [e];
  });
  if (starts.length === 0 || ends.length === 0) return undefined;
  const start = Math.min(...starts);
  const end = Math.max(...ends);
  return end > start ? { start, end } : undefined;
}

/** Where a step's time over its estimate puts it. */
export function bucketOf(ratio: number): Bucket {
  if (ratio < 0.5) return "much faster";
  if (ratio < 0.8) return "faster";
  if (ratio <= 1.25) return "about right";
  if (ratio <= 2) return "slower";
  return "much slower";
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

/** Minutes of work inside [from, to): the steps' stretches clipped to it, with pauses left out when there are signs of activity. */
function timeBetween(stretches: [number, number][], activity: number[] | undefined, from: number, to: number): number {
  const clipped = stretches.flatMap(([a, b]) => (Math.min(b, to) > Math.max(a, from) ? [[Math.max(a, from), Math.min(b, to)] as [number, number]] : []));
  if (activity) return activeMinutes(clipped, activity);
  let ms = 0;
  let end = -Infinity;
  for (const [a, b] of clipped.sort((x, y) => x[0] - y[0])) {
    ms += Math.max(0, b - Math.max(a, end));
    end = Math.max(end, b);
  }
  return Math.round(ms / 60_000);
}

export function insights(goals: StatsGoal[], now: Date, activity: number[] | undefined, range: StatsRange, tokensPerDay?: Record<string, number>): Insights {
  const tomorrow = addDays(startOfDay(now), 1).getTime();
  const from = range === "all" ? -Infinity : addDays(startOfDay(now), -(range - 1)).getTime();
  const before = range === "all" ? undefined : { from: addDays(startOfDay(now), -(2 * range - 1)).getTime(), to: from };
  const within = (ms: number, a: number, b: number) => ms >= a && ms < b;
  const tasks = goals.flatMap((g) => g.tasks);

  const stretches = tasks.flatMap((t) => {
    const s = stepStretch(t, now);
    return s ? [s] : [];
  });
  const finishes = tasks.flatMap((t) => {
    const ms = finishedMs(t);
    return ms === undefined ? [] : [ms];
  });
  const goalEnds = goals.flatMap((g) => {
    if (g.status !== "done") return [];
    const ends = g.tasks.flatMap((t) => {
      const e = finishedMs(t);
      return e === undefined ? [] : [e];
    });
    return ends.length ? [Math.max(...ends)] : [];
  });
  const pair = (count: (a: number, b: number) => number): Pair => ({ now: count(from, tomorrow), ...(before ? { before: count(before.from, before.to) } : {}) });
  const tiles = {
    steps: pair((a, b) => finishes.filter((ms) => within(ms, a, b)).length),
    time: pair((a, b) => timeBetween(stretches, activity, Math.max(a, -8.64e15), b)),
    goals: pair((a, b) => goalEnds.filter((ms) => within(ms, a, b)).length),
  };

  const thisMonday = mondayOf(now);
  const weekStarts = Array.from({ length: WEEKS }, (_, i) => addDays(thisMonday, -7 * (WEEKS - 1 - i)));
  const weekKeys = new Map(weekStarts.map((d, i) => [dayOf(d), i]));
  /** Which of the 12 weeks a time is in, or -1. */
  const weekIndex = (ms: number) => weekKeys.get(dayOf(mondayOf(new Date(ms)))) ?? -1;
  const weekly = weekStarts.map((d) => ({ weekStart: dayOf(d), count: 0 }));
  for (const ms of finishes) {
    const i = weekIndex(ms);
    if (i >= 0 && i < WEEKS) weekly[i]!.count++;
  }

  // The calendar and the hours both count 5-minute slots, each once.
  const slots = new Set((activity ?? []).map((a) => Math.floor(a / SLOT_MS)));
  const calStart = addDays(thisMonday, -7 * CALENDAR_WEEKS);
  const calendar: Insights["calendar"] = [];
  const byDay = new Map<string, { day: string; minutes: number; steps: number }>();
  for (let d = calStart; d.getTime() < tomorrow; d = addDays(d, 1)) {
    const row = { day: dayOf(d), minutes: 0, steps: 0 };
    calendar.push(row);
    byDay.set(row.day, row);
  }
  const hours = Array<number>(24).fill(0);
  for (const slot of slots) {
    const ms = slot * SLOT_MS;
    const d = new Date(ms);
    const row = byDay.get(dayOf(d));
    if (row) row.minutes += 5;
    if (within(ms, from, tomorrow)) hours[d.getHours()]! += 5;
  }
  for (const ms of finishes) {
    const row = byDay.get(dayOf(new Date(ms)));
    if (row) row.steps++;
  }

  // The daily chart: each day of the period with its steps, goals, minutes (5-minute slots, as the calendar) and tokens.
  const tally = (times: Iterable<number>) => {
    const m = new Map<string, number>();
    for (const ms of times) m.set(dayOf(new Date(ms)), (m.get(dayOf(new Date(ms))) ?? 0) + 1);
    return m;
  };
  const stepDays = tally(finishes);
  const goalDays = tally(goalEnds);
  const minuteDays = tally([...slots].map((slot) => slot * SLOT_MS));
  const today = startOfDay(now);
  let firstDay = from;
  if (range === "all") {
    const known = [...stepDays.keys(), ...goalDays.keys(), ...minuteDays.keys(), ...Object.keys(tokensPerDay ?? {})].sort();
    const first = known[0] ? new Date(Number(known[0].slice(0, 4)), Number(known[0].slice(5, 7)) - 1, Number(known[0].slice(8, 10))) : today;
    firstDay = Math.max(first.getTime(), addDays(today, -(MAX_DAILY_DAYS - 1)).getTime());
  }
  const daily: DayRow[] = [];
  for (let d = new Date(firstDay); d.getTime() < tomorrow; d = addDays(d, 1)) {
    const key = dayOf(d);
    daily.push({ day: key, steps: stepDays.get(key) ?? 0, goals: goalDays.get(key) ?? 0, minutes: (minuteDays.get(key) ?? 0) * 5, tokens: Math.round(tokensPerDay?.[key] ?? 0) });
  }

  // Finished steps with an estimate and a time that says something.
  const compared = tasks.flatMap((t) => {
    const ms = finishedMs(t);
    if (ms === undefined || t.estimate === undefined || t.estimate <= 0 || worked(t, now) <= 0 || !realTime(t, now)) return [];
    return [{ ms, ratio: worked(t, now) / t.estimate }];
  });
  const inRange = compared.filter((c) => within(c.ms, from, tomorrow));
  const buckets = BUCKETS.map((id) => ({ id, count: inRange.filter((c) => bucketOf(c.ratio) === id).length }));
  const perWeek = weekStarts.map((d) => ({ weekStart: dayOf(d), ratios: [] as number[] }));
  for (const c of compared) {
    const i = weekIndex(c.ms);
    if (i >= 0 && i < WEEKS) perWeek[i]!.ratios.push(c.ratio);
  }

  const lead = goals.flatMap((g) => {
    const l = g.status === "done" ? leadTimeOf(g) : undefined;
    const end = l ? l.end : -1;
    return l && within(end, from, tomorrow) ? [{ goal: g.id, title: g.title, minutes: Math.round((l.end - l.start) / 60_000) }] : [];
  });
  const by = new Map<string, number>();
  for (const t of tasks)
    for (const w of stepWaits(t, now)) {
      const at = Date.parse(w.at);
      if (Number.isNaN(at) || !within(at, from, tomorrow)) continue;
      by.set(w.who, (by.get(w.who) ?? 0) + w.minutes);
    }
  const developer = by.get(DEVELOPER) ?? 0;
  const total = [...by.values()].reduce((n, m) => n + m, 0);
  const slowest = lead.reduce<(typeof lead)[number] | undefined>((b, l) => (!b || l.minutes > b.minutes ? l : b), undefined);

  return {
    range,
    tiles,
    weekly,
    calendar,
    hours,
    daily,
    estimateFit: {
      total: inRange.length,
      buckets,
      weekly: perWeek.map((w) => ({ weekStart: w.weekStart, factor: w.ratios.length >= 2 ? median(w.ratios) : undefined, samples: w.ratios.length })),
    },
    pace: {
      leadTime: { goals: lead.length, ...(lead.length ? { median: median(lead.map((l) => l.minutes)) } : {}), ...(slowest ? { slowest } : {}), samples: lead.map((l) => l.minutes) },
      waiting: {
        developer: Math.round(developer),
        others: Math.round(total - developer),
        by: [...by].map(([who, minutes]) => ({ who, minutes: Math.round(minutes) })).sort((a, b) => b.minutes - a.minutes),
      },
    },
  };
}

/** "up 30% on the 7 days before"; nothing to say for all time, or when both periods are empty. */
export function trendWords(p: Pair, range: StatsRange): string | undefined {
  if (range === "all" || p.before === undefined) return undefined;
  const period = `the ${range} days before`;
  if (p.now === 0 && p.before === 0) return undefined;
  if (p.before === 0) return `up from nothing in ${period}`;
  if (p.now === p.before) return `the same as ${period}`;
  const pct = Math.round((100 * Math.abs(p.now - p.before)) / p.before);
  if (pct === 0) return `about the same as ${period}`;
  return `${p.now > p.before ? "up" : "down"} ${pct}% on ${period}`;
}

/** Every project's insights added up (the calendar, hours and buckets are sums; the weekly steps are kept by project). */
export interface AllInsights extends Omit<Insights, "weekly" | "pace"> {
  weekly: { weekStart: string; total: number; parts: { id: string; name: string; count: number }[] }[];
  /** Each project's steps finished per week, oldest first. */
  projectWeeks: Record<string, number[]>;
  pace: Insights["pace"];
}

export function combineInsights(projects: { id: string; name: string; insights: Insights }[], range: StatsRange): AllInsights {
  const sumPair = (f: (i: Insights) => Pair): Pair => {
    const all = projects.map((p) => f(p.insights));
    return { now: all.reduce((n, p) => n + p.now, 0), ...(range !== "all" && all.every((p) => p.before !== undefined) ? { before: all.reduce((n, p) => n + p.before!, 0) } : {}) };
  };
  const first = projects[0]?.insights;
  const weekStarts = first ? first.weekly.map((w) => w.weekStart) : [];
  const weekly = weekStarts.map((weekStart, i) => {
    const parts = projects
      .map((p) => ({ id: p.id, name: p.name, count: p.insights.weekly[i]?.count ?? 0 }))
      .filter((p) => p.count > 0)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return { weekStart, total: parts.reduce((n, p) => n + p.count, 0), parts };
  });
  const days = new Map<string, { day: string; minutes: number; steps: number }>();
  for (const p of projects)
    for (const d of p.insights.calendar) {
      const row = days.get(d.day) ?? { day: d.day, minutes: 0, steps: 0 };
      row.minutes += d.minutes;
      row.steps += d.steps;
      days.set(d.day, row);
    }
  const dayRows = new Map<string, DayRow>();
  for (const p of projects)
    for (const d of p.insights.daily ?? []) {
      const row = dayRows.get(d.day) ?? { day: d.day, steps: 0, goals: 0, minutes: 0, tokens: 0 };
      row.steps += d.steps;
      row.goals += d.goals;
      row.minutes += d.minutes;
      row.tokens += d.tokens;
      dayRows.set(d.day, row);
    }
  const buckets = BUCKETS.map((id) => ({ id, count: projects.reduce((n, p) => n + (p.insights.estimateFit.buckets.find((b) => b.id === id)?.count ?? 0), 0) }));
  const factorWeeks = weekStarts.map((weekStart, i) => {
    const looked = projects.flatMap((p) => {
      const w = p.insights.estimateFit.weekly[i];
      return w && w.factor !== undefined ? [w] : [];
    });
    const samples = looked.reduce((n, w) => n + w.samples, 0);
    return { weekStart, factor: samples > 0 ? looked.reduce((n, w) => n + w.factor! * w.samples, 0) / samples : undefined, samples: projects.reduce((n, p) => n + (p.insights.estimateFit.weekly[i]?.samples ?? 0), 0) };
  });
  const samples = projects.flatMap((p) => p.insights.pace.leadTime.samples);
  const slowest = projects.flatMap((p) => (p.insights.pace.leadTime.slowest ? [p.insights.pace.leadTime.slowest] : [])).sort((a, b) => b.minutes - a.minutes)[0];
  const by = new Map<string, number>();
  for (const p of projects) for (const w of p.insights.pace.waiting.by) by.set(w.who, (by.get(w.who) ?? 0) + w.minutes);
  return {
    range,
    tiles: { steps: sumPair((i) => i.tiles.steps), time: sumPair((i) => i.tiles.time), goals: sumPair((i) => i.tiles.goals) },
    weekly,
    projectWeeks: Object.fromEntries(projects.map((p) => [p.id, p.insights.weekly.map((w) => w.count)])),
    calendar: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
    hours: Array.from({ length: 24 }, (_, h) => projects.reduce((n, p) => n + (p.insights.hours[h] ?? 0), 0)),
    daily: [...dayRows.values()].sort((a, b) => a.day.localeCompare(b.day)),
    estimateFit: { total: buckets.reduce((n, b) => n + b.count, 0), buckets, weekly: factorWeeks },
    pace: {
      leadTime: { goals: samples.length, ...(samples.length ? { median: median(samples) } : {}), ...(slowest ? { slowest } : {}), samples },
      waiting: {
        developer: projects.reduce((n, p) => n + p.insights.pace.waiting.developer, 0),
        others: projects.reduce((n, p) => n + p.insights.pace.waiting.others, 0),
        by: [...by].map(([who, minutes]) => ({ who, minutes })).sort((a, b) => b.minutes - a.minutes),
      },
    },
  };
}
