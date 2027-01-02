// The "Manual tests" section of Settings (settings.ts, "handTests"): with the switch on, a manual test
// left untried for longer than the days chosen is handed to your AI to try itself (untried.ts). One
// marked as needing you (real accounts, another computer, a phone) always waits for you.
import { useEffect, useState } from "react";
import type { SettingsContext, SettingsSection } from "./types.js";

function HandTests({ ctx }: { ctx: SettingsContext }) {
  const c = ctx.computer?.settings.handTests;
  const [days, setDays] = useState(String(c?.afterDays ?? ""));
  useEffect(() => setDays(String(c?.afterDays ?? "")), [c?.afterDays]);
  if (!c) return <p className="quiet">This setting needs a newer dashboard server. Restart Progressor to use it.</p>;
  const save = () => {
    const n = Math.round(Number(days));
    if (Number.isFinite(n) && n >= 1 && n !== c.afterDays) void ctx.save("handTests", { afterDays: Math.min(n, 365) }).catch((e: Error) => ctx.toast(e.message));
    else setDays(String(c.afterDays));
  };
  return (
    <>
      <label className="option">
        <input type="checkbox" checked={c.autoTry} onChange={(ev) => void ctx.save("handTests", { autoTry: ev.target.checked })} />
        <span>
          <b>Your AI tries waiting things itself</b>
          <small>When a manual test has waited too long, your AI tries it in its own browser or tools and marks whether it works.</small>
        </span>
      </label>
      <label className="phone-field">
        <span>Hand it to your AI after</span>
        <input className="picker" type="number" min={1} max={365} value={days} disabled={!c.autoTry}
          onChange={(ev) => setDays(ev.target.value)} onBlur={save} onKeyDown={(ev) => ev.key === "Enter" && save()} />
        <small className="quiet">days untried</small>
      </label>
      <p className="hint">
        Things that only you can try, such as signing in with your own accounts or using another computer or your phone, are marked
        "Only you can try this" and always wait for you. The usual is 3 days.
      </p>
    </>
  );
}

export const handTestsSection: SettingsSection = {
  id: "hand-tests",
  group: "checks", feature: "autoTry",
  title: "Manual tests",
  Component: HandTests,
  reset: (ctx) => ctx.resetComputer("handTests"),
};
