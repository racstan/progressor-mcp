// The "Features" section of Settings (settings.ts, "features"; features.ts): a switch for each feature.
// A feature that is off hides its pages here and leaves its tools out of what your AI reads. Nothing is deleted.
import { FEATURES, PRESETS, currentPreset, presetSwitches } from "../../features.js";
import type { SettingsContext, SettingsSection } from "./types.js";

/** Features with a page or AI tools of their own, and those that are only background work and reminders. */
const hasPart = (f: (typeof FEATURES)[number]) => f.pages.length > 0 || f.tools.length > 0;
const GROUPS = [
  { title: "Pages and AI tools", parts: true },
  { title: "Background work and reminders", parts: false },
];

function Features({ ctx }: { ctx: SettingsContext }) {
  const c = ctx.computer?.settings.features;
  if (!c) return <p className="quiet">This setting needs a newer dashboard server. Restart Progressor to use it.</p>;
  const now = currentPreset(c);
  return (
    <>
      <p className="hint">Switch off what you don't use: its pages and its settings disappear from this dashboard, its background work stops, and your AI reads less. Your plan and its data stay, and switching a feature on again brings it back.</p>
      <div className="presets" role="radiogroup" aria-label="Preset">
        {PRESETS.map((p) => (
          <label key={p.id} className="option">
            <input type="radio" name="feature-preset" checked={now === p.id} onChange={() => void ctx.save("features", presetSwitches(p.id)).catch((e: Error) => ctx.toast(e.message))} />
            <span><b>{p.name}</b><small>{p.blurb}</small></span>
          </label>
        ))}
        <label className="option">
          <input type="radio" name="feature-preset" checked={now === "custom"} disabled />
          <span><b>Custom</b><small>Your own mix: shown when you change a single switch below.</small></span>
        </label>
      </div>
      {GROUPS.map((g) => (
        <section key={g.title} className="feature-group">
          <h3>{g.title}</h3>
          {FEATURES.filter((f) => hasPart(f) === g.parts).map((f) => (
            <label key={f.id} className="option">
              <input type="checkbox" checked={c[f.id] !== false} onChange={(ev) => void ctx.save("features", { [f.id]: ev.target.checked }).catch((e: Error) => ctx.toast(e.message))} />
              <span><b>{f.name}</b><small>{f.blurb}</small></span>
            </label>
          ))}
        </section>
      ))}
    </>
  );
}

export const featuresSection: SettingsSection = {
  id: "features",
  group: "features",
  title: "Features",
  Component: Features,
  reset: (ctx) => ctx.resetComputer("features"),
};
