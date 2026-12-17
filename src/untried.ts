// Manual tests by hand that are still untried: how many, across how many goals, and how old the
// oldest is, in plain words. Pure, so it is tested; the AI's reminder (server.ts) and the dashboard's
// Inbox card (ui/home.ts) both read it.

import { compareRank } from "./handRank.js";
import type { HandPriority } from "./planFile.js";

const DAY = 86_400_000;

/** One untried thing to try, with the goal it is in and when it was added (an ISO time, if known). */
export interface Untried {
  goal: string;
  at?: string | undefined;
}

export interface UntriedSummary {
  count: number;
  goals: number;
  /** When the oldest one was added; left out when no date is known. */
  oldestAt?: string;
}

export function summarizeUntried(list: readonly Untried[]): UntriedSummary {
  let oldest: { t: number; at: string } | undefined;
  for (const u of list) {
    const t = u.at ? Date.parse(u.at) : NaN;
    if (!Number.isNaN(t) && (!oldest || t < oldest.t)) oldest = { t, at: u.at! };
  }
  return { count: list.length, goals: new Set(list.map((u) => u.goal)).size, ...(oldest ? { oldestAt: oldest.at } : {}) };
}

/** "today", "yesterday" or "4 days ago". */
export function ageWords(iso: string, now: Date): string {
  const days = Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / DAY));
  return days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

/** "7 manual tests to try across 3 goals", "1 manual test to try", "2 manual tests to try in 1 goal". */
export function thingsWords(s: Pick<UntriedSummary, "count" | "goals">): string {
  const things = `${s.count} ${s.count === 1 ? "manual test" : "manual tests"} to try`;
  return s.count === 1 ? things : s.goals === 1 ? `${things} in 1 goal` : `${things} across ${s.goals} goals`;
}

/** The one line the AI is told, once in a while; undefined when nothing is untried. */
export function reminderLine(s: UntriedSummary, now: Date): string | undefined {
  if (s.count === 0) return undefined;
  const oldest = s.oldestAt ? `, the oldest from ${ageWords(s.oldestAt, now)}` : "";
  return `The Developer has ${thingsWords(s)}${oldest}; mention them once when you next report, and point to the dashboard's Try them one by one.`;
}

/** What the dashboard's Inbox card says; undefined when nothing is untried. */
export function dashboardLine(s: UntriedSummary, now: Date): string | undefined {
  if (s.count === 0) return undefined;
  return s.oldestAt ? `${thingsWords(s)} · the oldest was added ${ageWords(s.oldestAt, now)}` : thingsWords(s);
}

/** Lets a line through at most once a day (by the clock given); asking with nothing does not use the day up. */
export function oncePerDay(clock: () => Date): (line: string | undefined) => string | undefined {
  let last: number | undefined;
  return (line) => {
    if (!line) return undefined;
    const t = clock().getTime();
    if (last !== undefined && t - last < DAY) return undefined;
    last = t;
    return line;
  };
}

/** A manual test still waiting, as the AI's overdue list reads it. */
export interface WaitingTest {
  goal: string;
  id: string;
  text: string;
  /** When it was added (an ISO time), when known. */
  at?: string | undefined;
  /** Marked as needing the Developer: never handed to the AI. */
  needsDeveloper?: boolean | undefined;
  priority?: HandPriority | undefined;
  tryNow?: boolean | undefined;
}

/** How many overdue tests the line names; the rest are counted. */
const OVERDUE_NAMED = 5;

/**
 * The waiting manual tests the AI should try itself: untried for more than `afterDays` (one with no date
 * counts as old), leaving out those that need the Developer, oldest first.
 */
export function overdueForAI<T extends WaitingTest>(tests: readonly T[], afterDays: number, now: Date): T[] {
  const time = (t: WaitingTest) => (t.at ? Date.parse(t.at) : NaN);
  return tests
    .filter((t) => !t.needsDeveloper)
    .filter((t) => {
      const at = time(t);
      return Number.isNaN(at) || now.getTime() - at > afterDays * DAY;
    })
    // The ones to try now and the high priority first, then the oldest.
    .sort((a, b) => compareRank(a, b) || (time(a) || 0) - (time(b) || 0));
}

const short = (text: string) => (text.length > 90 ? `${text.slice(0, 89)}…` : text);

/** The line that asks the AI to try the overdue tests itself; undefined when there are none. */
export function overdueLine(overdue: readonly WaitingTest[], afterDays: number, now: Date): string | undefined {
  if (overdue.length === 0) return undefined;
  const named = overdue.slice(0, OVERDUE_NAMED).map((t) => `${t.goal}/${t.id} "${short(t.text)}"${t.at ? ` (${ageWords(t.at, now)})` : ""}`);
  const rest = overdue.length > OVERDUE_NAMED ? `, and ${overdue.length - OVERDUE_NAMED} more` : "";
  return (
    `Manual tests untried for more than ${afterDays} ${afterDays === 1 ? "day" : "days"}: ${named.join("; ")}${rest}. ` +
    "Try each yourself now (the dashboard in the browser pane, the tools, the CLI) and mark it with save_hand_test (goal, id, result, note). " +
    "One that truly needs the Developer (their real accounts, another computer, a phone) gets needs_developer: true instead and is left to them."
  );
}

/**
 * The waiting manual tests that show in the Developer's Inbox, in their order: those marked as needing
 * the Developer, and, while the AI tries tests itself (Settings' auto-try), only those it has left for
 * more than `afterDays`; with auto-try off, every one.
 */
export function forDeveloper<T extends WaitingTest>(tests: readonly T[], handTests: { autoTry: boolean; afterDays: number }, now: Date): T[] {
  if (!handTests.autoTry) return [...tests];
  const overdue = new Set(overdueForAI(tests, handTests.afterDays, now));
  return tests.filter((t) => t.needsDeveloper || overdue.has(t));
}
