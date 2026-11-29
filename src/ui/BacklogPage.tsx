// Things to try: every untried thing to try by hand across a project's goals, oldest goal first, with
// bulk "Won't test" for one goal and "Close old" for everything that has waited a long time.
// All of it is optional: your AI can try them itself, and nothing here is needed for the plan to work.
import { useState } from "react";
import { type RoadmapView, closeBacklog, useBacklog } from "./data.js";
import { Icon } from "./Icon.js";
import { Loading, busyClass } from "./Loading.js";
import { ageWords } from "../untried.js";

const INTRO =
  "Everything your AI left for you to try by hand, across all goals, the goal that has waited longest first. Your AI can try these itself; mark the ones you will not test as Won't test, and a goal that was only waiting on them finishes.";

export function BacklogPage({ heading, projectId, roadmap, onOpenGoal, onChanged, toast }: {
  heading: string;
  projectId: string;
  roadmap: RoadmapView;
  onOpenGoal: (id: string) => void;
  onChanged: () => void;
  toast: (message: string) => void;
}) {
  const [view, reload] = useBacklog(projectId, roadmap);
  // What is being asked to confirm: "old", or a goal's ID.
  const [asking, setAsking] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const now = new Date();

  const close = async (what: { goals?: string[]; olderThanDays?: number }) => {
    setBusy(true);
    setError(undefined);
    try {
      const r = await closeBacklog(projectId, what);
      setAsking(undefined);
      toast(`Marked ${r.closed} ${r.closed === 1 ? "thing" : "things"} as won't test${r.closedGoals > 1 ? ` in ${r.closedGoals} goals` : ""}.`);
      reload();
      onChanged();
    } catch (e) {
      setError(`That did not save: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page backlog">
      <h1 className="page-title">{heading}</h1>
      <p className="page-sub">{INTRO}</p>
      {view === undefined ? (
        <Loading size="card" label="Looking for things to try" />
      ) : view === null ? (
        <p className="empty">The list could not be read. Try again in a moment.</p>
      ) : view.total === 0 ? (
        <p className="empty">Nothing to try by hand right now.</p>
      ) : (
        <>
          <div className="backlog-top">
            {!view.nudge && <p className="backlog-count" role="status">
              <b>{view.total}</b> {view.total === 1 ? "thing" : "things"} to try across <b>{view.goals.length}</b> {view.goals.length === 1 ? "goal" : "goals"}
              {view.oldestAt ? `; the oldest was added ${ageWords(view.oldestAt, now)}` : ""}.
            </p>}
            {view.nudge && <p className="backlog-nudge" role="status">{view.nudge}</p>}
            {view.oldCount > 0 &&
              (asking === "old" ? (
                <div className="backlog-confirm" role="group" aria-label="Close old">
                  <span>Mark {view.oldCount} {view.oldCount === 1 ? "thing" : "things"} older than {view.closeOldDays} days as won't test?</span>
                  <button type="button" disabled={busy} className={busyClass("btn small", busy)} onClick={() => void close({ olderThanDays: view.closeOldDays })}>Yes, close them</button>
                  <button type="button" disabled={busy} className="btn ghost small" onClick={() => setAsking(undefined)}>Cancel</button>
                </div>
              ) : (
                <button type="button" className="btn small" title={`Marks everything untried for more than ${view.closeOldDays} days as won't test. A goal waiting only on those finishes.`} onClick={() => setAsking("old")}>
                  Close old ({view.oldCount})
                </button>
              ))}
          </div>
          {error && <div className="error" role="alert">{error}</div>}
          <ul className="backlog-goals">
            {view.goals.map((g) => (
              <li key={g.id} className="backlog-goal">
                <div className="backlog-goal-head">
                  <button className="linkbtn backlog-goal-name" onClick={() => onOpenGoal(g.id)} title="Open this goal">{g.title}</button>
                  <span className="n">{g.count}</span>
                  <span className="muted small">{g.oldestAt ? `oldest ${ageWords(g.oldestAt, now)}` : "no date"}</span>
                  {asking === g.id ? (
                    <span className="backlog-confirm" role="group" aria-label={`Won't test ${g.title}`}>
                      <button type="button" disabled={busy} className={busyClass("btn small", busy)} onClick={() => void close({ goals: [g.id] })}>Yes, won't test {g.count === 1 ? "it" : "all"}</button>
                      <button type="button" disabled={busy} className="btn ghost small" onClick={() => setAsking(undefined)}>Cancel</button>
                    </span>
                  ) : (
                    <button type="button" className="btn ghost small" onClick={() => setAsking(g.id)} title="Marks everything untried in this goal as won't test"><Icon name="close" size={12} /> Won't test {g.count === 1 ? "it" : "all"}</button>
                  )}
                </div>
                <ul className="backlog-tests">
                  {g.tests.map((t) => (
                    <li key={t.id}>{t.text}{t.at && <span className="muted small"> · added {ageWords(t.at, now)}</span>}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
