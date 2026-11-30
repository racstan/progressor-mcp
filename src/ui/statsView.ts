// The words and small sums behind the Statistics charts. Pure, so they are tested.
import { sayDuration } from "../estimate.js";
import { BUCKETS, type Bucket, type DayRow, type StatsRange } from "../statsInsights.js";

/** How dark a calendar day is, 0 (nothing) to 4, by the minutes of work against the busiest day; a day with only finished steps is 1. */
export function levelOf(minutes: number, steps: number, busiest: number): 0 | 1 | 2 | 3 | 4 {
  if (minutes <= 0) return steps > 0 ? 1 : 0;
  const r = minutes / Math.max(1, busiest);
  return r < 0.25 ? 1 : r < 0.5 ? 2 : r < 0.75 ? 3 : 4;
}

/** A stretch of time as a person says it: "45 m", "5 h 20 m", "4 days". */
export function spanWords(minutes: number): string {
  if (minutes < 48 * 60) return sayDuration(Math.max(0, Math.round(minutes)));
  const days = minutes / 1440;
  return `${days < 10 ? Math.round(days * 10) / 10 : Math.round(days)} days`;
}

const clock = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "am" : "pm"}`;
const PARTS = [
  { name: "night", from: 0, to: 6 },
  { name: "morning", from: 6, to: 12 },
  { name: "afternoon", from: 12, to: 18 },
  { name: "evening", from: 18, to: 24 },
];

/** Where the day's work sits: the part of the day with most of it and the busiest hour. */
export function hoursWords(hours: number[]): string {
  const total = hours.reduce((n, m) => n + m, 0);
  if (total <= 0) return "No work was recorded in this range.";
  const sums = PARTS.map((p) => ({ ...p, sum: hours.slice(p.from, p.to).reduce((n, m) => n + m, 0) }));
  const top = sums.reduce((b, p) => (p.sum > b.sum ? p : b));
  const busiest = hours.indexOf(Math.max(...hours));
  return `Most of the work happens in the ${top.name} (${Math.round((100 * top.sum) / total)}%), busiest from ${clock(busiest)} to ${clock((busiest + 1) % 24)}.`;
}

/** How the finished steps came out against their estimates, in one line. */
export function fitWords(buckets: { id: Bucket; count: number }[]): string {
  const n = (id: Bucket) => buckets.find((b) => b.id === id)?.count ?? 0;
  const total = BUCKETS.reduce((s, id) => s + n(id), 0);
  if (total === 0) return "No finished steps with an estimate in this range.";
  const faster = n("much faster") + n("faster");
  const slower = n("slower") + n("much slower");
  return `Of ${total} ${total === 1 ? "step" : "steps"}, ${n("about right")} finished about right, ${faster} faster and ${slower} slower than estimated.`;
}

export const RANGE_LABEL: Record<string, string> = { "7": "7 days", "30": "30 days", "90": "90 days", all: "All time" };
/** "in the last 30 days", "over all time". */
export const inRange = (r: StatsRange) => (r === "all" ? "over all time" : `in the last ${r} days`);

/** A big count of tokens in a few characters: "3.2M", "4B", "12K". */
export function tokensShort(n: number): string {
  const f = (v: number, unit: string) => `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10}${unit}`;
  return n >= 1e9 ? f(n / 1e9, "B") : n >= 1e6 ? f(n / 1e6, "M") : n >= 1e3 ? f(n / 1e3, "K") : String(n);
}

export const rangeWords = (r: StatsRange) => (r === "all" ? "all time" : `the last ${r} days`);

const KEY = "progressor.stats-range";
/** The range kept in this browser, or 30 days. */
export function storedRange(): StatsRange {
  try {
    const v = localStorage.getItem(KEY);
    return v === "all" ? "all" : v === "7" ? 7 : v === "90" ? 90 : 30;
  } catch {
    return 30;
  }
}
export function keepRange(r: StatsRange): void {
  try {
    localStorage.setItem(KEY, String(r));
  } catch {
    // not remembered, but the page still follows it
  }
}

/** What the daily chart can show for each day. */
export type DailyShow = "steps" | "goals" | "time" | "tokens";
export const DAILY_SHOWS: { id: DailyShow; label: string }[] = [
  { id: "steps", label: "Steps finished" },
  { id: "goals", label: "Goals finished" },
  { id: "time", label: "Time worked" },
  { id: "tokens", label: "Tokens used" },
];

const plain = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** One bar: the number it stands for, how it reads on hover, and the short form above the tallest bars. */
export interface DailyValue {
  day: string;
  value: number;
  words: string;
  short: string;
}

/** Each day's number for the choice made, with the words for it. */
export function dailyValues(rows: readonly DayRow[], show: DailyShow): DailyValue[] {
  return rows.map((r) => {
    switch (show) {
      case "steps":
        return { day: r.day, value: r.steps, words: `${plain(r.steps, "step")} finished`, short: String(r.steps) };
      case "goals":
        return { day: r.day, value: r.goals, words: `${plain(r.goals, "goal")} finished`, short: String(r.goals) };
      case "time":
        return { day: r.day, value: r.minutes, words: `${r.minutes ? spanWords(r.minutes) : "no time"} worked`, short: spanWords(r.minutes) };
      case "tokens":
        return { day: r.day, value: r.tokens, words: `${tokensShort(r.tokens)} tokens used`, short: tokensShort(r.tokens) };
    }
  });
}

export const dailySum = (rows: readonly DayRow[], show: DailyShow): number => dailyValues(rows, show).reduce((n, d) => n + d.value, 0);

/** The line above the daily chart; `when` is "in the last 30 days" or "over all time". */
export function dailyLead(rows: readonly DayRow[], show: DailyShow, when: string): string {
  const n = dailySum(rows, show);
  switch (show) {
    case "steps":
      return n === 0 ? `No steps finished ${when}.` : `${plain(n, "step")} finished ${when}.`;
    case "goals":
      return n === 0 ? `No goals finished ${when}.` : `${plain(n, "goal")} finished ${when}.`;
    case "time":
      return n === 0 ? `No work recorded ${when}.` : `${spanWords(n)} of work ${when}.`;
    case "tokens":
      return n === 0 ? `No tokens used ${when}.` : `${tokensShort(n)} tokens used ${when}.`;
  }
}

const SHOW_KEY = "progressor.stats-show";
/** A kept choice read back; anything else is steps. */
export const readShow = (v: string | null | undefined): DailyShow => (v === "goals" || v === "time" || v === "tokens" ? v : "steps");
/** The choice kept in this browser. */
export function storedShow(): DailyShow {
  try {
    return readShow(localStorage.getItem(SHOW_KEY));
  } catch {
    return "steps";
  }
}
export function keepShow(show: DailyShow): void {
  try {
    localStorage.setItem(SHOW_KEY, show);
  } catch {
    // not remembered, but the page still follows it
  }
}
