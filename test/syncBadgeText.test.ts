import { describe, expect, it } from "vitest";
import type { SyncView } from "../src/dashboard/routes/sync.js";
import { SYNC_SEEN_KEY, agoText, syncBadge } from "../src/ui/syncBadgeText.js";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const view = (over: Partial<SyncView> = {}, state: Partial<SyncView["state"]> = {}): SyncView => ({
  clash: "newest",
  main: "",
  computers: [],
  enabled: true,
  folder: "", places: [], repo: "r",
  talk: false,
  all: true,
  projects: [],
  state: { ok: true, offline: false, pending: 0, conflicts: [], skipped: [], elsewhere: [], lastSync: new Date(NOW - 3 * 60_000).toISOString(), ...state },
  ...over,
});
const clash = (at: string) => ({ file: "f", section: "", id: "", kept: "ours" as const, lost: "", project: "p", host: "h", at, short: at, usable: false });

describe("agoText", () => {
  it("says it in plain words", () => {
    expect(agoText(NOW - 10_000, NOW)).toBe("just now");
    expect(agoText(NOW - 3 * 60_000, NOW)).toBe("3 min ago");
    expect(agoText(NOW - 2 * 3_600_000, NOW)).toBe("2 h ago");
    expect(agoText(NOW - 3 * 86_400_000, NOW)).toBe("3 days ago");
  });
});

describe("syncBadge", () => {
  it("shows nothing when sync is off", () => {
    expect(syncBadge(view({ enabled: false }), undefined, NOW)).toBeUndefined();
  });
  it("Synced 3 min ago", () => {
    expect(syncBadge(view(), undefined, NOW)).toEqual({ text: "Synced 3 min ago", kind: "ok" });
  });
  it("Syncing… while a round runs", () => {
    expect(syncBadge(view({ syncing: true }), undefined, NOW)?.text).toBe("Syncing…");
  });
  it("Offline with how many changes wait", () => {
    expect(syncBadge(view({}, { ok: false, offline: true, pending: 2, problem: "x" }), undefined, NOW)).toEqual({ text: "Offline · 2 waiting", kind: "problem" });
    expect(syncBadge(view({}, { ok: false, offline: true, pending: 0, problem: "x" }), undefined, NOW)?.text).toBe("Offline");
  });
  it("Sync problem", () => {
    expect(syncBadge(view({}, { ok: false, problem: "bad" }), undefined, NOW)).toEqual({ text: "Sync problem", kind: "problem" });
  });
  it("counts clashes since the last look at Settings › Sync", () => {
    const conflicts = [clash("2026-12-01T10:00:00Z"), clash("2026-12-01T11:30:00Z")];
    expect(syncBadge(view({}, { conflicts }), "2026-12-01T11:00:00Z", NOW)).toEqual({ text: "1 new clash", kind: "clash" });
    expect(syncBadge(view({}, { conflicts }), undefined, NOW)?.text).toBe("2 new clashes");
    expect(syncBadge(view({}, { conflicts }), "2026-12-01T11:45:00Z", NOW)?.kind).toBe("ok");
  });
  it("says not synced yet before the first round", () => {
    expect(syncBadge(view({}, { lastSync: undefined, ok: false }), undefined, NOW)?.text).toBe("Not synced yet");
  });
  it("has a key for the last look", () => {
    expect(SYNC_SEEN_KEY).toMatch(/sync/);
  });
});
