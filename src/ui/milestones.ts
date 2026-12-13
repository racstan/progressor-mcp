// Words for the Milestones page. Pure, so they are tested; the page only lays them out.

export const MILESTONES_INTRO =
  "Where this project was meant to go, beside where it went. Each milestone shows its plan as first made on the left and what really happened on the right. Your AI keeps the milestones; you only read them.";
export const MILESTONES_EMPTY = "No milestones yet. Your AI plans them when the project's direction is set, and they show up here by themselves.";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A day or a moment as "15 Dec 2026". */
export function dayWords(iso: string | undefined): string {
  if (!iso) return "No date";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const d = iso.length > 10 ? new Date(iso) : undefined;
  const [y, mo, da] = d && !Number.isNaN(d.getTime()) ? [d.getFullYear(), d.getMonth(), d.getDate()] : [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  return `${da} ${MONTHS[mo]} ${y}`;
}

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

/** How far a milestone is from its planned target, reached or expected. */
export function driftWords(m: { driftDays?: number; reached: boolean; planned: { target?: string } }): string | undefined {
  if (!m.planned.target || m.driftDays === undefined) return undefined;
  const d = m.driftDays;
  if (d === 0) return m.reached ? "On time" : "On track";
  const late = d > 0;
  return m.reached ? `${days(Math.abs(d))} ${late ? "late" : "early"}` : `Running ${days(Math.abs(d))} ${late ? "late" : "early"}`;
}

/** Late by more than a day: shown heavier. */
export const isLate = (m: { driftDays?: number }): boolean => (m.driftDays ?? 0) > 0;

/** Where a milestone stands, in a few words. */
export function milestoneStateWords(m: { status: string; reached: boolean; reachedAt?: string; finished: number; total: number }): string {
  if (m.status === "dropped") return "Cancelled";
  if (m.reached) return m.reachedAt ? `Reached ${dayWords(m.reachedAt)}` : "Reached";
  if (m.total === 0) return "No goals yet";
  return `${m.finished} of ${m.total} goal${m.total === 1 ? "" : "s"} built`;
}

/** When it should be reached, or why that can't be said. */
export function expectedWords(m: { reached: boolean; expected?: string; total: number; status: string; paused?: boolean }): string | undefined {
  if (m.reached || m.status === "dropped") return undefined;
  if (m.expected) return `Expected ${dayWords(m.expected)}`;
  if (m.paused) return "Paused, no date";
  return m.total === 0 ? undefined : "Not enough estimates to say when";
}
