// The "Share with your team" section of Settings (routes/sharing.ts; sharing.ts): whether the project's
// plan stays on this computer (the default) or goes in git for the team. Your AI can do the same with
// share_plan; nothing here is needed.
import { useEffect, useState } from "react";
import { getSharing, setSharing } from "../data.js";
import type { SettingsContext, SettingsSection } from "./types.js";

type Shown = { sharing: "private" | "shared"; on: boolean } | null | undefined;

function Sharing({ ctx }: { ctx: SettingsContext }) {
  const [shown, setShown] = useState<Shown>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setShown(undefined);
    if (ctx.projectId) void getSharing(ctx.projectId).then((v) => setShown(v ?? null), () => setShown(null));
  }, [ctx.projectId]);
  if (!ctx.projectId) return <p className="quiet">Open a project, then come back here to choose for it.</p>;
  if (shown === null) return <p className="quiet">This setting needs a newer dashboard server. Restart Progressor to use it.</p>;
  if (shown === undefined) return <p className="quiet">Loading…</p>;
  if (!shown.on) return <p className="quiet">Sharing with your team is switched off under Settings › Features, so the plan stays as it is.</p>;
  const choose = (shared: boolean) => {
    if ((shown.sharing === "shared") === shared) return;
    setBusy(true);
    void setSharing(ctx.projectId!, shared)
      .then((v) => {
        setShown(v);
        ctx.toast(shared ? "The plan is shared: commit .progressor/ so your team gets it." : "The plan is private: git ignores .progressor/ from now on.");
      }, (e: Error) => ctx.toast(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <label className="option">
        <input type="radio" name="plan-sharing" disabled={busy} checked={shown.sharing === "private"} onChange={() => choose(false)} />
        <span><b>Keep the plan on this computer</b><small>Git ignores the whole plan. The default.</small></span>
      </label>
      <label className="option">
        <input type="radio" name="plan-sharing" disabled={busy} checked={shown.sharing === "shared"} onChange={() => choose(true)} />
        <span><b>Share the plan with your team</b><small>The plan goes in git with the project, so everyone who pulls sees the same Goals, Tasks and Project rules.</small></span>
      </label>
      <p className="hint">
        Either way, each person's own things stay on their computer: messages with your AI, pictures, attachments, cost, the plan's history,
        the last health check and backups. Plan sync is different: it keeps your own plans the same on your own computers, through a private repo of yours.
      </p>
    </>
  );
}

export const sharingSection: SettingsSection = {
  id: "sharing",
  group: "connections", feature: "sharing",
  title: "Share with your team",
  Component: Sharing,
  // The choice is the project's own (its .gitignore, shared with the team), not this computer's setting.
  resettable: false,
  reset: () => undefined,
};
