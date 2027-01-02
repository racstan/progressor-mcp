// A small grey badge in the top bar while plan sync is on ("Synced 3 min ago", "Offline · 2 waiting"…).
// Clicking it opens Settings › Connections › Sync. It follows the server's `sync` event and looks again every minute.
import { useEffect, useState } from "react";
import type { SyncView } from "../dashboard/routes/sync.js";
import { getJson, live } from "./data.js";
import { sampleOn } from "./sample.js";
import { SYNC_SEEN_KEY, syncBadge } from "./syncBadgeText.js";

const SEEN_EVENT = "progressor-sync-seen";

function readSeen(): string | undefined {
  try {
    return localStorage.getItem(SYNC_SEEN_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Remembers that Settings › Connections › Sync was just looked at, so its clashes stop counting as new. */
export function markSyncSeen(): void {
  try {
    localStorage.setItem(SYNC_SEEN_KEY, new Date().toISOString());
  } catch {
    // no storage: the clashes just stay counted as new
  }
  dispatchEvent(new Event(SEEN_EVENT));
}

export function SyncBadge({ onOpen }: { onOpen: () => void }) {
  const [view, setView] = useState<SyncView>();
  const [seen, setSeen] = useState(readSeen);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (sampleOn()) return;
      getJson<SyncView>("/api/sync?light=1")
        .then((v) => alive && v && setView(v))
        .catch(() => undefined);
    };
    load();
    const stop = live.on({ sync: (e) => { try { if (alive) setView(JSON.parse(e.data) as SyncView); } catch { load(); } }, open: () => load() });
    const timer = setInterval(() => { load(); setNow(Date.now()); }, 60_000);
    const looked = () => setSeen(readSeen());
    addEventListener(SEEN_EVENT, looked);
    return () => {
      alive = false;
      stop();
      clearInterval(timer);
      removeEventListener(SEEN_EVENT, looked);
    };
  }, []);
  const badge = view && syncBadge(view, seen, now);
  if (!badge) return null;
  return (
    <button type="button" className={`sync-badge ${badge.kind}`} onClick={onOpen} title="Plan sync: click for details in Settings › Connections › Sync">
      {badge.text}
    </button>
  );
}
