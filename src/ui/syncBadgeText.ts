// The small sync badge in the top bar: what it says for the state of plan sync (see SyncBadge.tsx).
import type { SyncView } from "../dashboard/routes/sync.js";

/** Where this browser remembers when Settings › Connections › Sync was last opened. */
export const SYNC_SEEN_KEY = "progressor-sync-seen";

export type BadgeKind = "ok" | "busy" | "clash" | "problem";
export interface Badge {
  text: string;
  kind: BadgeKind;
}

/** "just now", "3 min ago", "2 h ago", "3 days ago". */
export function agoText(at: number, now: number): string {
  const min = Math.floor(Math.max(0, now - at) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

/** What the badge says, or undefined (no badge) while sync is off. `seenAt` is when Settings › Connections › Sync was last opened. */
export function syncBadge(v: SyncView, seenAt: string | undefined, now: number): Badge | undefined {
  if (!v.enabled) return undefined;
  const { state } = v;
  if (v.syncing) return { text: "Syncing…", kind: "busy" };
  if (state.offline && state.problem) return { text: state.pending > 0 ? `Offline · ${state.pending} waiting` : "Offline", kind: "problem" };
  if (state.problem) return { text: "Sync problem", kind: "problem" };
  const since = seenAt ? Date.parse(seenAt) : 0;
  const fresh = state.conflicts.filter((c) => Date.parse(c.at) > (Number.isNaN(since) ? 0 : since)).length;
  if (fresh > 0) return { text: `${fresh} new clash${fresh === 1 ? "" : "es"}`, kind: "clash" };
  if (!state.lastSync) return { text: "Not synced yet", kind: "ok" };
  return { text: `Synced ${agoText(Date.parse(state.lastSync), now)}`, kind: "ok" };
}
