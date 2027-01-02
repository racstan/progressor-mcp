// "Usage insights" on Settings › Advanced (insights.ts): an anonymous weekly count of what is used, off until turned on.
import type { SettingsContext, SettingsSection } from "./types.js";

function Insights({ ctx }: { ctx: SettingsContext }) {
  const insights = ctx.computer?.settings.insights;
  if (!insights) return <p className="quiet">This setting needs a newer dashboard server. Restart Progressor to use it.</p>;
  return (
    <label className="option">
      <input type="checkbox" checked={insights.send} onChange={(e) => void ctx.save("insights", { send: e.target.checked }).catch((err: Error) => ctx.toast(err.message))} />
      <span>
        <b>Send anonymous usage statistics</b>
        <small>Off by default. Once a week: your system, version, AI apps, features used and how many goals and tasks you finished. Never names or text from your plans.</small>
      </span>
    </label>
  );
}

export const insightsSection: SettingsSection = {
  id: "insights",
  group: "advanced", feature: "insights",
  title: "Usage insights",
  Component: Insights,
  reset: (ctx) => (ctx.computer === null ? undefined : ctx.resetComputer("insights")),
};
