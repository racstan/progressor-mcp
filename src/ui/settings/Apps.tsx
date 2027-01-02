// Settings › Connections (routes/setup.ts, connectedApps.ts): each AI app `init` knows, as connected, older setup or not
// connected for the project shown, with Connect, which makes the same changes init makes for that app.
import { useCallback, useEffect, useState } from "react";
import type { SettingsContext, SettingsSection } from "./types.js";

type AppState = "connected" | "old" | "not connected" | "not found" | "elsewhere";
interface AppStatus {
  app: string;
  name: string;
  state: AppState;
  canConnect: boolean;
  note?: string;
}

const LABEL: Record<AppState, string> = {
  connected: "Connected",
  old: "Older setup",
  "not connected": "Not connected",
  "not found": "Not found",
  elsewhere: "Another project",
};
const BUTTON: Partial<Record<AppState, string>> = { old: "Upgrade", "not connected": "Connect", elsewhere: "Use this project" };

function Apps({ ctx }: { ctx: SettingsContext }) {
  const id = ctx.projectId;
  const [apps, setApps] = useState<AppStatus[] | undefined>();
  const [busy, setBusy] = useState<string>();
  const load = useCallback(() => {
    if (!id) return;
    void fetch(`/api/projects/${encodeURIComponent(id)}/apps`)
      .then((r) => (r.ok ? (r.json() as Promise<{ apps: AppStatus[] }>) : { apps: [] }))
      .then((v) => setApps(v.apps))
      .catch(() => setApps([]));
  }, [id]);
  useEffect(load, [load]);
  if (!id) return <p className="quiet">Open a project to see which AI apps are connected to it.</p>;
  if (!apps) return <p className="quiet">Loading…</p>;
  if (apps.length === 0) return <p className="quiet">This needs a newer dashboard server. Restart Progressor to use it.</p>;

  const connect = async (a: AppStatus) => {
    setBusy(a.app);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(id)}/apps/${a.app}/connect`, {
        method: "POST",
        headers: { "x-progressor": "setup", "content-type": "application/json" },
        body: "{}",
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; failed?: string[] };
      if (!res.ok) throw new Error(body.error ?? "Connect did not work.");
      ctx.toast(body.failed?.length ? body.failed.join(" ") : `${a.name} is connected. Restart it (or reload its MCP servers) to use Progressor.`);
    } catch (e) {
      ctx.toast((e as Error).message);
    } finally {
      setBusy(undefined);
      load();
    }
  };

  return (
    <>
      <p className="hint">
        Connect gives an app Progressor's address, the same change <code>progressor-mcp init</code> makes. An older setup starts a Progressor process for every chat, which uses more memory; Upgrade switches it to the address.
      </p>
      <ul className="app-list">
        {apps.map((a) => (
          <li key={a.app} className={`app-row app-${a.state.replace(" ", "-")}`}>
            <span className="app-name"><b>{a.name}</b>{a.note && <small>{a.note}</small>}</span>
            <span className="app-state">{LABEL[a.state]}</span>
            {a.canConnect && BUTTON[a.state] ? (
              <button className="btn small" disabled={busy !== undefined} onClick={() => void connect(a)}>
                {busy === a.app ? "Connecting…" : BUTTON[a.state]}
              </button>
            ) : (
              <span />
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export const appsSection: SettingsSection = {
  id: "ai-apps",
  group: "connections",
  title: "Connected apps",
  Component: Apps,
  reset: () => undefined,
  resettable: false,
};
