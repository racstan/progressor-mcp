// A finished goal's restore point (restorePoints.ts): "Go back to here" behind a confirm step on the page
// itself that says in one sentence what will happen, then "Come forward again". A project not in git gets
// a plain warning and a "Start keeping history" button. Shows nothing while the feature is switched off
// (the server then refuses).
import { useCallback, useEffect, useState } from "react";
import { busyClass } from "./Loading.js";

interface Saved {
  branch: string;
  commit: string;
  at: string;
}
interface Look {
  git: boolean;
  head?: string;
  saved: Saved[];
  sentence?: string;
}

const base = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/restore`;

async function answer<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `The server answered ${res.status}.`);
  return body;
}
const look = (projectId: string, to?: string) => fetch(`${base(projectId)}${to ? `?to=${encodeURIComponent(to)}` : ""}`).then((r) => answer<Look>(r));
const post = <T,>(projectId: string, path: string, body: unknown) =>
  fetch(`${base(projectId)}${path}`, { method: "POST", headers: { "x-progressor": "restore", "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) =>
    answer<T>(r),
  );

/** What is being asked or was done: going to a goal's point or a saved branch, and its sentence. */
type Step = { kind: "ask"; to: string; sentence: string } | { kind: "done"; savedTo: string; changed: boolean; forward: boolean };

export function RestorePoint({ projectId, goal, onChanged }: { projectId: string; goal: { id: string; restorePoint?: string }; onChanged: () => void }) {
  const [state, setState] = useState<Look>();
  const [step, setStep] = useState<Step>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [started, setStarted] = useState(false);

  useEffect(() => {
    let live = true;
    look(projectId).then((l) => live && setState(l), () => live && setState(undefined));
    return () => {
      live = false;
    };
  }, [projectId, goal.id]);

  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  const ask = (to: string) => run(async () => setStep({ kind: "ask", to, sentence: (await look(projectId, to)).sentence ?? "" }));
  const go = (to: string) =>
    run(async () => {
      const r = await post<{ savedTo: string; changed: boolean; saved: Saved[] }>(projectId, "", { to });
      setStep({ kind: "done", savedTo: r.savedTo, changed: r.changed, forward: to !== goal.id });
      setState((s) => (s ? { ...s, saved: r.saved } : s));
      onChanged();
    });
  const startHistory = () =>
    run(async () => {
      await post(projectId, "/history", {});
      setStarted(true);
      setState(await look(projectId));
      onChanged();
    });

  if (!state) return null;
  if (!state.git)
    return (
      <section className="restore-point" aria-label="Restore point">
        <p>
          <b>This project is not kept in git,</b> so there is no restore point to go back to if something breaks.
        </p>
        <p className="quiet">Start keeping history and every goal finished from now on keeps one. Nothing leaves this computer.</p>
        <div className="restore-actions">
          <button className={busyClass("btn small", busy)} disabled={busy} onClick={() => void startHistory()}>Start keeping history</button>
        </div>
        {error && <div className="error" role="alert">{error}</div>}
      </section>
    );
  if (!goal.restorePoint)
    return started ? (
      <section className="restore-point" aria-label="Restore point" role="status">
        <p><b>Git now keeps this project's history.</b> Every goal finished from now on keeps a restore point to go back to.</p>
      </section>
    ) : null;
  const short = goal.restorePoint.slice(0, 7);
  return (
    <section className="restore-point" aria-label="Restore point">
      <div className="restore-row">
        <span>
          <b>Restore point</b> <span className="quiet">· how the code was when this goal was finished ·</span> <code title={goal.restorePoint}>{short}</code>
        </span>
        {step?.kind !== "ask" && (
          <button className={busyClass("btn ghost small", busy && !step)} disabled={busy} onClick={() => void ask(goal.id)}>Go back to here</button>
        )}
      </div>
      {step?.kind === "ask" && (
        <div className="confirm" role="group" aria-label="Go back?">
          <span>{step.sentence}</span>
          <button className={busyClass("btn small", busy)} disabled={busy} onClick={() => void go(step.to)}>{step.to === goal.id ? "Go back" : "Come forward"}</button>
          <button className="btn ghost small" disabled={busy} onClick={() => setStep(undefined)}>Cancel</button>
        </div>
      )}
      {step?.kind === "done" && (
        <div className="restore-done" role="status">
          <span>
            {step.changed ? (step.forward ? "Your code is forward again." : "Your code is back as it was.") : "Your code was already like that."} What you had is kept on the branch <code>{step.savedTo}</code>, and your AI was told.
          </span>
          {!step.forward && (
            <button className="btn ghost small" disabled={busy} onClick={() => void ask(step.savedTo)}>Come forward again</button>
          )}
        </div>
      )}
      {step === undefined && state.saved.length > 0 && (
        <details className="restore-saved">
          <summary className="quiet">Come forward again ({state.saved.length} saved)</summary>
          <ul>
            {state.saved.slice(0, 5).map((s) => (
              <li key={s.branch}>
                <code>{s.branch}</code>
                <button className="linkbtn" disabled={busy} onClick={() => void ask(s.branch)}>Come forward to this</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && <div className="error" role="alert">{error}</div>}
    </section>
  );
}
