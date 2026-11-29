// A short goal list for get_status on a big plan: the goals built and waiting on the Developer's tests
// are many once a project has run a while (one project had 90), and listing each one on every call
// costs more than it tells. Past a few, only the oldest are listed and the rest are counted.

/** Up to this many waiting goals are all listed. */
export const WAITING_KEEP_ALL = 8;
/** Past that, this many (the oldest) are listed and the rest only counted. */
export const WAITING_SHOWN = 4;

interface Listed {
  status: string;
  updated?: { at: string };
}

/**
 * The goals to list: every one that is not waiting on tests, in plan order, then the waiting ones —
 * all of them when there are few, else the oldest few (by last change; an undated one counts as oldest).
 * `hidden` is how many waiting goals were left out.
 */
export function collapseWaiting<G extends Listed>(goals: G[]): { shown: G[]; hidden: number } {
  const waiting = goals.filter((g) => g.status === "testing");
  if (waiting.length <= WAITING_KEEP_ALL) return { shown: goals, hidden: 0 };
  const oldest = new Set(
    waiting
      .map((g, i) => ({ g, i }))
      .sort((a, b) => (a.g.updated?.at ?? "").localeCompare(b.g.updated?.at ?? "") || a.i - b.i)
      .slice(0, WAITING_SHOWN)
      .map((x) => x.g),
  );
  return { shown: goals.filter((g) => g.status !== "testing" || oldest.has(g)), hidden: waiting.length - WAITING_SHOWN };
}
