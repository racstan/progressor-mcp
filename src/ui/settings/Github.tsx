// The "GitHub" page of Settings: whether the gh tool is installed and signed in on this computer, and whether the
// project's git remote is on GitHub, with the steps to connect it (src/githubStatus.ts). It looks only when the page
// is opened or "Check again" is pressed, never in the background. GitHub is optional: it is used for pull requests and
// checks on goals, and for Plan sync's private repository.
import { useEffect, useState } from "react";
import { type GithubView, checkGithub } from "../data.js";
import type { SettingsContext, SettingsSection } from "./types.js";

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

/** A command to run in a terminal, with a Copy button that says "Copied" for a moment. */
function Command({ label, command }: { label?: string; command: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <div className="github-command">
      {label ? <small>{label}</small> : null}
      <div>
        <code>{command}</code>{" "}
        <button className="btn small" aria-live="polite" onClick={() => void copyText(command).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>
      </div>
    </div>
  );
}

function Row({ ok, title, detail }: { ok: boolean | undefined; title: string; detail: string }) {
  return (
    <li className="github-row">
      <b>{ok === undefined ? "–" : ok ? "✓" : "✗"} {title}</b>
      <small>{detail}</small>
    </li>
  );
}

function Github({ ctx }: { ctx: SettingsContext }) {
  const [view, setView] = useState<GithubView>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const look = () => {
    setBusy(true);
    setFailed(false);
    checkGithub(ctx.projectId)
      .then(setView)
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  useEffect(look, [ctx.projectId]);

  return (
    <>
      <p>
        GitHub is optional. Progressor uses it for <b>pull requests and checks</b> on your goals, and for <b>Plan sync</b>, which keeps your plans in a
        private GitHub repository. Everything else works without it. It uses GitHub's own tool, <code>gh</code>, and its sign-in, so Progressor never
        sees or keeps a password or token.
      </p>
      {failed ? <p className="quiet">GitHub could not be checked. Restart Progressor and try again.</p> : null}
      {!view && !failed ? <p className="quiet">Looking…</p> : null}
      {view ? (
        <>
          <ul className="github-status">
            <Row ok={view.installed} title="The gh tool is installed" detail={view.installed ? `Version ${view.version}.` : "Not found on this computer."} />
            <Row ok={view.installed ? view.signedIn : undefined} title="Signed in to GitHub"
              detail={view.signedIn ? (view.account ? `As ${view.account}.` : "Signed in.") : view.installed ? "Not signed in." : "Install gh first."} />
            <Row ok={view.remote.state === "github" ? true : view.remote.state === "none" ? undefined : false} title="This project is on GitHub"
              detail={view.remote.state === "github" ? `Its git remote is ${view.remote.repo}.` : view.remote.state === "other" ? "Its git remote is on another host, so pull requests and checks come from there." : "This project has no git remote yet. Only pull requests and checks need one."} />
          </ul>
          {view.ready ? (
            <p className="quiet">GitHub is connected. Plan sync and pull requests and checks can use it.</p>
          ) : (
            <>
              <h4>To connect</h4>
              {!view.installed ? (
                <>
                  <p>1. Install gh. Run the one for your computer in a terminal:</p>
                  {view.install.map((s) => <Command key={s.command} label={s.label} command={s.command} />)}
                  <p className="hint">Other systems: <a href="https://cli.github.com" target="_blank" rel="noreferrer">cli.github.com</a>. Open a new terminal afterwards.</p>
                </>
              ) : null}
              <p>{view.installed ? "1." : "2."} Sign in. Run this in a terminal and follow its questions:</p>
              <Command command={view.login} />
              <p>{view.installed ? "2." : "3."} Come back here and press Check again.</p>
            </>
          )}
          <button className="btn ghost small" disabled={busy} onClick={look}>{busy ? "Checking…" : "Check again"}</button>
        </>
      ) : null}
    </>
  );
}

export const githubSection: SettingsSection = {
  id: "github",
  group: "connections",
  title: "Connect GitHub",
  Component: Github,
  // nothing is kept here: it only looks at this computer
  reset: () => undefined,
  resettable: false,
};
