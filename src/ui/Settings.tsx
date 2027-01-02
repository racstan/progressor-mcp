// The Settings pages: one page per group (settings/groups.ts), each at #/settings/<group>, with a list of the
// pages on the left on a wide window and each section with "Reset this section"; the About page holds Support,
// "Reset all settings to defaults", where settings are kept, and the free notice.
import { useEffect, useRef, useState } from "react";
import { FreeNotice } from "./FreeNotice.js";
import { COMMERCIAL_URL, SPONSORS_URL, SUPPORT_URL } from "./feedback.js";
import { Icon } from "./Icon.js";
import { Loading } from "./Loading.js";
import { resetAll } from "./settings/reset.js";
import { SETTINGS_ABOUT as ABOUT, settingsPages, shownSections } from "./settings/groups.js";
import { SETTINGS_SECTIONS, type SettingsContext, type SettingsSection } from "./settings/index.js";
import { RESET_ALL, RESET_ALL_CONFIRM, RESET_ALL_DONE, RESET_SECTION, SETTINGS_WHERE, SUPPORT_LINE } from "./words.js";

function storage(): { removeItem(key: string): void } {
  try {
    return localStorage;
  } catch {
    return { removeItem: () => undefined };
  }
}

function ResetSection({ section, ctx }: { section: SettingsSection; ctx: SettingsContext }) {
  return (
    <button className="reset-section" title={`Put ${section.title} back to its default`}
      onClick={() =>
        void Promise.resolve()
          .then(() => section.reset(ctx))
          .then(() => ctx.toast(`${section.title} is back to its default.`))
          .catch((e: Error) => ctx.toast(e.message))
      }>
      {RESET_SECTION}
    </button>
  );
}

function Section({ section, ctx }: { section: SettingsSection; ctx: SettingsContext }) {
  const { Component } = section;
  return (
    <section className="settings-section" data-section={section.id}>
      <div className="settings-head">
        <h3>{section.title}</h3>
        {section.resettable !== false && <ResetSection section={section} ctx={ctx} />}
      </div>
      {/* while this computer's settings load, a placeholder: not "needs a newer dashboard", which is only
          true once the server has answered without them. Look is kept in this browser and needs none. */}
      {ctx.computer === undefined && section.group !== "look" ? <Loading /> : <Component ctx={ctx} />}
    </section>
  );
}

const FOLD_KEY = "progressor.settings-menu";

/** Whether the section menu was folded away, kept in this browser; open when storage can't be read. */
function storedFold(): boolean {
  try {
    return localStorage.getItem(FOLD_KEY) === "folded";
  } catch {
    return false;
  }
}

export function Settings({ ctx, page, section, onPage }: { ctx: SettingsContext; page: string | undefined; section?: string | undefined; onPage(id: string): void }) {
  const [resetting, setResetting] = useState(false);
  const pages = settingsPages(shownSections(SETTINGS_SECTIONS, ctx.computer?.settings.features));
  const current = pages.find((p) => p.id === page) ?? pages[0]!;
  const [folded, setFoldedState] = useState(storedFold);
  const setFolded = (f: boolean) => {
    setFoldedState(f);
    try {
      if (f) localStorage.setItem(FOLD_KEY, "folded");
      else localStorage.removeItem(FOLD_KEY);
    } catch {
      // not remembered; the menu still folds
    }
  };
  const resetEverything = async () => {
    if (!confirm(RESET_ALL_CONFIRM)) return;
    setResetting(true);
    try {
      await resetAll(
        SETTINGS_SECTIONS.map((s) => ({ id: s.title, reset: () => s.reset(ctx) })),
        storage(),
        // A dashboard server from before settings were kept on this computer has none to reset.
        () => (ctx.computer === null ? Promise.resolve() : ctx.resetComputer()),
      );
      ctx.toast(RESET_ALL_DONE);
    } catch (e) {
      ctx.toast((e as Error).message);
    } finally {
      setResetting(false);
    }
  };
  // The list of pages scrolls on its own: bring the open page into view when it changes.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    navRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [current.id, folded]);
  // An old page's address opens the page it became part of, at its section.
  const bodyRef = useRef<HTMLDivElement>(null);
  const loaded = ctx.computer !== undefined;
  useEffect(() => {
    const body = bodyRef.current;
    const target = section && loaded ? body?.querySelector<HTMLElement>(`[data-section="${section}"]`) : undefined;
    if (!body || !target) return;
    const goThere = () => target.scrollIntoView?.({ block: "start" });
    goThere();
    // The sections above it look things up and grow: stay at the section for a moment, until the person scrolls or clicks.
    if (typeof ResizeObserver === "undefined") return;
    const sizes = new ResizeObserver(goThere);
    for (const s of body.querySelectorAll("[data-section]")) if (s !== target) sizes.observe(s);
    const stop = () => sizes.disconnect();
    const timer = setTimeout(stop, 4000);
    const by = ["wheel", "pointerdown", "keydown", "touchstart"] as const;
    for (const e of by) window.addEventListener(e, stop, { once: true, passive: true });
    return () => {
      stop();
      clearTimeout(timer);
      for (const e of by) window.removeEventListener(e, stop);
    };
  }, [section, loaded, current.id]);
  return (
    <div className="page wide settings-page">
      <h1 className="page-title">Settings · {current.title}</h1>
      <p className="page-sub">Everything here is optional: Progressor and your AI work the same if you never open this page.</p>
      <div className={`settings-layout ${folded ? "folded" : ""}`}>
        <div className="settings-side">
          <button className="settings-fold iconbtn" aria-expanded={!folded} aria-controls="settings-nav"
            title={folded ? "Show the list of sections" : "Fold the list of sections away"} aria-label={folded ? "Show the list of sections" : "Fold the list of sections away"}
            onClick={() => setFolded(!folded)}>
            <Icon name={folded ? "chevronRight" : "chevronLeft"} size={16} />
            <span className="fold-words">{folded ? "Sections" : "Hide"}</span>
          </button>
          {!folded && (
            <nav className="settings-nav" id="settings-nav" aria-label="Settings sections" ref={navRef}>
              {pages.map((g) => (
                <button key={g.id} aria-current={current.id === g.id} onClick={() => onPage(g.id)}>{g.title}</button>
              ))}
            </nav>
          )}
        </div>
        <div className="settings-body" ref={bodyRef}>
          {current.id !== ABOUT.id && (
            <section id={`settings-${current.id}`} className="settings-group" aria-labelledby={`settings-${current.id}-title`}>
              <h2 id={`settings-${current.id}-title`}>{current.title}</h2>
              <p className="settings-blurb">{current.blurb}</p>
              {current.sections.map((sec) => (
                <Section key={sec.id} section={sec} ctx={ctx} />
              ))}
            </section>
          )}
          {current.id === ABOUT.id && <section id="settings-about" className="settings-group" aria-labelledby="settings-about-title">
            <h2 id="settings-about-title">{ABOUT.title}</h2>
            <p className="settings-blurb">{ABOUT.blurb}</p>
            <section className="settings-section">
              <h3>Support Progressor</h3>
              <a className="card" href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">
                Buy me a coffee
                <small>{SUPPORT_LINE}</small>
              </a>
              <a className="card" href={SPONSORS_URL} target="_blank" rel="noopener noreferrer">
                GitHub Sponsors
                <small>Sponsor Progressor on GitHub, once or every month.</small>
              </a>
              <a className="card" href={COMMERCIAL_URL} target="_blank" rel="noopener noreferrer">
                Using it for a business?
                <small>Using Progressor in or for a company, or selling, hosting or building a product on it, needs a commercial licence. Ask for one here.</small>
              </a>
            </section>
            <section className="settings-section reset-all">
              <h3>Start over</h3>
              <button className="btn ghost small" disabled={resetting} onClick={() => void resetEverything()}>
                {RESET_ALL}
              </button>
              <p className="hint">{SETTINGS_WHERE}</p>
            </section>
            <FreeNotice />
          </section>}
        </div>
      </div>
    </div>
  );
}
