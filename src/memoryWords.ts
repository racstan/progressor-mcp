// What the memory budget says in words (HARD RULE s11). No Node imports: the dashboard's page uses it too.

/**
 * The budget and the absolute limit in MB for Progressor's core: the shared process, hooks and full servers.
 * The relay each connection of an app without HTTP starts is counted separately (the Developer, 2026-12-25).
 */
export const MEMORY_BUDGET_MB = 50;
export const MEMORY_LIMIT_MB = 100;

/** "above the 50 MB budget" or "above the 100 MB limit" for the core's memory in bytes (without relays); undefined while it fits. */
export function memoryNote(totalBytes: number): string | undefined {
  const mb = totalBytes / 1_048_576;
  if (mb > MEMORY_LIMIT_MB) return `above the ${MEMORY_LIMIT_MB} MB limit`;
  if (mb > MEMORY_BUDGET_MB) return `above the ${MEMORY_BUDGET_MB} MB budget`;
  return undefined;
}
