// The "Finished goals" section of Settings (settings.ts, "archive"): finished goals move their long plan
// file into a yearly archive by themselves; this says when, and has a button to do it now (archive.ts).
import { useEffect, useState } from "react";
import { archiveNow, getArchiveCount } from "../data.js";
import type { SettingsContext, SettingsSection } from "./types.js";

function Archive({ ctx }: { ctx: SettingsContext }) {
  const c = ctx.computer?.settings.archive;
  const [days, setDays] = useState(String(c?.afterDays ?? ""));
  const [count, setCount] = useState<number | undefined>();
  useEffect(() => setDays(String(c?.afterDays ?? "")), [c?.afterDays]);
  useEffect(() => {
    if (ctx.projectId) void getArchiveCount(ctx.projectId).then(setCount);
  }, [ctx.projectId]);
  if (!c) return <p className="quiet">This setting needs a newer dashboard server. Restart Progressor to use it.</p>;
  const save = () => {
    const n = Math.round(Number(days));
    if (Number.isFinite(n) && n >= 1 && n !== c.afterDays) void ctx.save("archive", { afterDays: Math.min(n, 3650) }).catch((e: Error) => ctx.toast(e.message));
    else setDays(String(c.afterDays));
  };
  const now = () =>
    ctx.projectId &&
    archiveNow(ctx.projectId).then(
      (r) => {
        setCount(r.archived);
        ctx.toast(r.moved === 0 ? "Nothing to archive yet." : `Archived ${r.moved} finished goal${r.moved === 1 ? "" : "s"}.`);
      },
      (e: Error) => ctx.toast(e.message),
    );
  return (
    <>
      <label className="option">
        <input type="checkbox" checked={c.enabled} onChange={(ev) => void ctx.save("archive", { enabled: ev.target.checked })} />
        <span><b>Archive finished goals by themselves</b><small>Your AI does it at the start of a chat. Nothing is deleted: a goal is still found and shown, and comes back when it is changed.</small></span>
      </label>
      <label className="phone-field">
        <span>Archive a goal after</span>
        <input className="picker" type="number" min={1} max={3650} value={days}
          onChange={(ev) => setDays(ev.target.value)} onBlur={save} onKeyDown={(ev) => ev.key === "Enter" && save()} />
        <small className="quiet">days finished</small>
      </label>
      {ctx.projectId && (
        <p className="hint">
          {count === undefined ? "" : `${count} goal${count === 1 ? " is" : "s are"} in the archive. `}
          <button type="button" className="picker" onClick={() => void now()}>Archive now</button>
        </p>
      )}
    </>
  );
}

export const archiveSection: SettingsSection = {
  id: "archive",
  group: "checks", feature: "archive",
  title: "Finished goals",
  Component: Archive,
  reset: (ctx) => ctx.resetComputer("archive"),
};
