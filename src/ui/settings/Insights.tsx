// "Usage insights" on Settings › Advanced › Usage insights (insights.ts, routes/insights.ts): an anonymous weekly count
// of which features are used, off until turned on, with exactly what would be sent shown below the switch.
import { useEffect, useState } from "react";
import { getJson } from "../data.js";
import type { SettingsContext, SettingsSection } from "./types.js";

interface InsightsView {
  send: boolean;
  destination: string;
  preview: Record<string, unknown>;
  lastSent?: Record<string, unknown>;
  lastSentAt?: number;
  nextAt?: number;
}

const NEVER = "Never sent: project names, folder paths, file names, Goal or Task titles, messages, or any other text from your plans.";

function Insights({ ctx }: { ctx: SettingsContext }) {
  const send = (ctx.computer?.settings as { insights?: { send: boolean } } | undefined)?.insights?.send;
  const featureOff = ctx.computer?.settings.features?.insights === false;
  const [view, setView] = useState<InsightsView | null>();
  useEffect(() => {
    let gone = false;
    void getJson<InsightsView>("/api/insights").then((v) => !gone && setView(v ?? null));
    return () => {
      gone = true;
    };
  }, [send, ctx.computer]);
  if (ctx.computer === null || send === undefined || view === null)
    return <p className="muted">Usage insights need a newer dashboard. Restart Progressor to get it.</p>;
  const save = (on: boolean) => ctx.save("insights", { send: on }).catch((e: Error) => ctx.toast(e.message));
  return (
    <div className="insights">
      <label className="option">
        <input type="checkbox" checked={send} disabled={featureOff} onChange={(e) => void save(e.target.checked)} />
        <span>
          <b>Send an anonymous count of what I use, once a week</b>
          <small>
            {featureOff
              ? "Usage insights are switched off under Features above, so nothing is sent."
              : send
                ? "On. The counts below go out at most once a week."
                : "Off (the default). Nothing is sent."}
          </small>
        </span>
      </label>
      <p className="hint">
        It helps Progressor's maker learn which features people keep on. {NEVER}
      </p>
      <p className="quiet">
        {view?.destination ? (
          <>Sent to <code>{view.destination}</code>.</>
        ) : (
          <>No destination is set in this version of Progressor, so nothing is sent even when this is on.</>
        )}
        {view?.lastSentAt ? ` Last sent ${new Date(view.lastSentAt).toLocaleString()}.` : ""}
        {view?.nextAt ? ` Next no sooner than ${new Date(view.nextAt).toLocaleString()}.` : ""}
      </p>
      <p><b>Exactly what would be sent now</b></p>
      {view ? <pre aria-label="What would be sent">{JSON.stringify(view.preview, null, 2)}</pre> : <p className="quiet">Loading…</p>}
      <p className="quiet">
        <code>apps</code> are the AI apps seen connecting this week, <code>features</code> the features switched on, and the two counts the Goals and Tasks
        finished in the last 7 days across all your projects.
      </p>
    </div>
  );
}

export const insightsSection: SettingsSection = {
  id: "insights",
  group: "advanced", feature: "insights",
  title: "Usage insights",
  Component: Insights,
  reset: (ctx) => (ctx.computer === null ? undefined : ctx.resetComputer("insights")),
};
