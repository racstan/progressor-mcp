// What to check on a finished goal (roadmap.ts GOAL_CHECK) and the decisions shown on the Task they shaped.
// What to check is a reading guide for the person, written by the AI; manual tests are things to try,
// which the AI tries itself. The two stay apart on the page.

/** Decisions by the Task they shaped; those made outside any Task are under undefined. */
export function decisionsByTask<D extends { task?: string | undefined }>(decisions: D[]): Map<string | undefined, D[]> {
  const byTask = new Map<string | undefined, D[]>();
  for (const d of decisions) byTask.set(d.task, [...(byTask.get(d.task) ?? []), d]);
  return byTask;
}

/** A Board card's few words, or nothing when the AI gave no list (old goals). */
export function checkCountWords(check: string[] | undefined): string | undefined {
  const n = check?.length ?? 0;
  if (n === 0) return undefined;
  return `${n} ${n === 1 ? "thing" : "things"} to check`;
}

export const WHAT_TO_CHECK_HINT =
  "A few things your AI suggests you look at or click to see what changed. Not tests: your AI tries the manual tests itself.";
