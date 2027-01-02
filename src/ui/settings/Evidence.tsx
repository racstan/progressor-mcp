// The Evidence section of Settings: whether a finished task records what git says about its work
// (settings.ts, "evidence"), and whether your AI is warned about files not saved in git.
import type { SettingsContext, SettingsSection } from "./types.js";

function Evidence({ ctx }: { ctx: SettingsContext }) {
  const e = ctx.computer?.settings.evidence;
  if (!e) return <p className="quiet">These settings need a newer dashboard server. Restart Progressor to use them.</p>;
  return (
    <>
      <label className="option">
        <input type="checkbox" checked={e.record} onChange={(ev) => void ctx.save("evidence", { record: ev.target.checked })} />
        <span><b>Link finished tasks to their commits and tests</b><small>Each finished task shows its commits, branch and test run.</small></span>
      </label>
      <label className="option">
        <input type="checkbox" checked={e.warnUncommitted} disabled={!e.record} onChange={(ev) => void ctx.save("evidence", { warnUncommitted: ev.target.checked })} />
        <span><b>Warn about work not saved in git</b><small>Finished tasks with unsaved files are marked, and your AI is told.</small></span>
      </label>
    </>
  );
}

export const evidenceSection: SettingsSection = {
  id: "evidence",
  group: "checks",
  title: "Commits and tests",
  Component: Evidence,
  reset: (ctx) => ctx.resetComputer("evidence"),
};
