// The backlog of manual tests to try by hand across a project's goals: which to close in bulk ("Won't test"
// for a whole goal, "Close old" for everything that has waited a long time), and when to nudge that it
// has grown. Pure, so it is tested; project.ts reads and marks, the dashboard shows it.
import { type Untried, summarizeUntried, thingsWords, ageWords } from "./untried.js";

const DAY = 86_400_000;
/** From this many untried things, the backlog counts as big. */
export const BACKLOG_BIG = 15;
/** Something untried for more than this many days counts as old. */
export const BACKLOG_OLD_DAYS = 21;
/** What "Close old" closes: untried for longer than this many days. */
export const CLOSE_OLD_DAYS = 30;

export interface BacklogTest {
  goal: string;
  id: string;
  text: string;
  /** When it was added (an ISO time), when known. */
  at?: string | undefined;
}

/**
 * The things to close: every one in `goals`, and/or every one untried for more than `olderThanDays`
 * (one with no date counts as old). With neither given, nothing: a bare request never closes everything.
 */
export function selectToClose(tests: readonly BacklogTest[], o: { goals?: readonly string[]; olderThanDays?: number; now: Date }): BacklogTest[] {
  if (!o.goals && o.olderThanDays === undefined) return [];
  return tests.filter((t) => {
    if (o.goals && !o.goals.includes(t.goal)) return false;
    if (o.olderThanDays === undefined) return true;
    const at = t.at ? Date.parse(t.at) : NaN;
    return Number.isNaN(at) || o.now.getTime() - at > o.olderThanDays * DAY;
  });
}

/** One plain line when the backlog is big or has waited long; undefined when it is small and fresh. */
export function backlogNudge(list: readonly Untried[], now: Date): string | undefined {
  const s = summarizeUntried(list);
  if (s.count === 0) return undefined;
  const oldDays = s.oldestAt ? Math.floor((now.getTime() - Date.parse(s.oldestAt)) / DAY) : 0;
  const big = s.count >= BACKLOG_BIG;
  const old = oldDays > BACKLOG_OLD_DAYS;
  if (!big && !old) return undefined;
  const oldest = s.oldestAt ? `; the oldest was added ${ageWords(s.oldestAt, now)}` : "";
  return `${thingsWords(s)}${oldest}. Your AI can try them itself, or you can close the ones you will not test.`;
}
