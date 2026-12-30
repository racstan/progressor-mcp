// Whether two plans are of one project, told by their goals (plan sync): folder names can be shared by
// unrelated projects, and a project's key changes when it gets a GitHub address.

/** The goals on a Roadmap, by ID, with when each was added ("" when it doesn't say). */
export function goalsOf(roadmap: string | undefined): Map<string, string> {
  const goals = new Map<string, string>();
  let id: string | undefined;
  for (const line of (roadmap ?? "").split(/\r?\n/)) {
    if (/^- \[.\] /.test(line)) {
      id = / \^([A-Za-z0-9_-]+)\s*$/.exec(line)?.[1];
      if (id) goals.set(id, "");
    } else if (id && !goals.get(id)) {
      const at = /^ {2}- added:\s*(\S+)/.exec(line)?.[1];
      if (at) goals.set(id, at);
    }
  }
  return goals;
}

/** Whether two Roadmaps share a goal: the same ID, added at the same time where both say when. */
export function samePlan(a: string | undefined, b: string | undefined): boolean {
  const [x, y] = [goalsOf(a), goalsOf(b)];
  return [...x].some(([id, at]) => {
    const other = y.get(id);
    return other !== undefined && (at === other || at === "" || other === "");
  });
}

/** How many goals must vanish at once, and be more than half of them, for a sync to put them back instead of removing them. */
const MANY = 3;

/** How many of `before`'s goals are gone from `after`, when that is too many to be meant; else 0. */
export function massLoss(before: string | undefined, after: string | undefined): number {
  const had = goalsOf(before);
  const has = goalsOf(after);
  const gone = [...had.keys()].filter((id) => !has.has(id)).length;
  return gone >= MANY && gone * 2 > had.size ? gone : 0;
}
