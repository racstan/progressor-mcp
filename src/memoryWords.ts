// What the memory budget says in words (HARD RULE s11). No Node imports: the dashboard's page uses it too.

/** The budget and the absolute limit for all of Progressor together, in MB. */
export const MEMORY_BUDGET_MB = 50;
export const MEMORY_LIMIT_MB = 100;

/** "above the 50 MB budget" or "above the 100 MB limit" for a total in bytes; undefined while it fits. */
export function memoryNote(totalBytes: number): string | undefined {
  const mb = totalBytes / 1_048_576;
  if (mb > MEMORY_LIMIT_MB) return `above the ${MEMORY_LIMIT_MB} MB limit`;
  if (mb > MEMORY_BUDGET_MB) return `above the ${MEMORY_BUDGET_MB} MB budget`;
  return undefined;
}
