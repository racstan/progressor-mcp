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

export interface MemoryFigures {
  /** Progressor's own memory in bytes: every process but the relays. */
  core: number;
  /** The relays of apps without HTTP (the dashboard calls them app connectors), counted separately. */
  relays: number;
  relayCount: number;
  total: number;
  level: "fits" | "over budget" | "over limit";
}

/** What the running servers use, split the way the budget counts it. Chats inside the shared process have no memory of their own. */
export function memoryFigures(servers: readonly { kind?: string; memory: number }[]): MemoryFigures {
  const relayed = servers.filter((s) => s.kind === "relay");
  const sum = (list: readonly { memory: number }[]) => list.reduce((n, s) => n + s.memory, 0);
  const relays = sum(relayed);
  const total = sum(servers);
  const mb = wholeMb(total - relays);
  return { core: total - relays, relays, relayCount: relayed.length, total, level: mb > MEMORY_LIMIT_MB ? "over limit" : mb > MEMORY_BUDGET_MB ? "over budget" : "fits" };
}

export const wholeMb = (bytes: number): number => Math.round(bytes / 1_048_576);

/** What the level means, after the number: "48 MB" + this. */
export const memorySentence = (f: MemoryFigures): string =>
  f.level === "fits" ? `within its ${MEMORY_BUDGET_MB} MB budget` : f.level === "over budget" ? `above its ${MEMORY_BUDGET_MB} MB budget right now` : `above its ${MEMORY_LIMIT_MB} MB limit`;
