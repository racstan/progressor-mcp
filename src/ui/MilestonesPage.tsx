// The Milestones page: the roadmap above the goals, as first planned beside what really happened.
// Your AI keeps the milestones (save_milestone); this page only reads them.
import { type MilestoneView, type RoadmapView, useMilestones } from "./data.js";
import { Loading } from "./Loading.js";
import { MILESTONES_EMPTY, MILESTONES_INTRO, dayWords, driftWords, expectedWords, isLate, milestoneStateWords } from "./milestones.js";
import { goalStateWords } from "./risks.js";

type GoalLink = { id: string; title?: string; status?: string };

function Goals({ goals, mark, onOpenGoal }: { goals: GoalLink[]; mark?: Record<string, string>; onOpenGoal: (id: string) => void }) {
  if (goals.length === 0) return <p className="ms-none">No goals</p>;
  return (
    <ul className="ms-goals">
      {goals.map((g) => (
        <li key={g.id} className={g.status === "done" || g.status === "testing" ? "built" : g.status === "dropped" ? "cancelled" : undefined}>
          {g.title ? (
            <button className="linkbtn" onClick={() => onOpenGoal(g.id)} title={`Open this goal. ${goalStateWords(g.status)}.`}>
              {g.title}
            </button>
          ) : (
            <span className="gone">{g.id}</span>
          )}{" "}
          <small>({goalStateWords(g.status)})</small>
          {mark?.[g.id] && <span className="ms-tag">{mark[g.id]}</span>}
        </li>
      ))}
    </ul>
  );
}

function MilestoneCard({ m, current, onOpenGoal }: { m: MilestoneView; current: boolean; onOpenGoal: (id: string) => void }) {
  const drift = driftWords(m);
  const expected = expectedWords(m);
  const mark: Record<string, string> = {};
  for (const id of m.added) mark[id] = "Added later";
  for (const id of m.cancelled) mark[id] = "Cancelled";
  const removed = m.plannedGoals.filter((g) => m.removed.includes(g.id));
  const classes = ["ms", current && "now", m.reached && "reached", m.status === "dropped" && "dropped", isLate(m) && "late"].filter(Boolean).join(" ");
  return (
    <li className={classes}>
      <div className="ms-head">
        <span className="ms-title">{m.title}</span>
        {current && <span className="ms-badge now">Working towards this now</span>}
        {!m.inFirstPlan && <span className="ms-badge">Added after the first plan</span>}
        <span className="ms-state">{milestoneStateWords(m)}</span>
        {drift && <span className={`ms-drift${isLate(m) ? " late" : ""}`}>{drift}</span>}
      </div>
      {m.why && <p className="ms-why">{m.why}</p>}
      <div className="ms-cols">
        <section className="ms-col planned" aria-label="Planned">
          <h3>
            Planned{m.planned.on ? <small> on {dayWords(m.planned.on)}</small> : null}
          </h3>
          <p className="ms-date">
            Target: <b>{m.planned.target ? dayWords(m.planned.target) : "No target date"}</b>
          </p>
          <Goals goals={m.plannedGoals} onOpenGoal={onOpenGoal} />
        </section>
        <section className="ms-col actual" aria-label="Actual">
          <h3>Actual</h3>
          <p className="ms-date">
            {m.reached ? (
              <>
                Reached: <b>{dayWords(m.reachedAt)}</b>
              </>
            ) : expected ? (
              <b>{expected}</b>
            ) : m.status === "dropped" ? (
              <b>Cancelled</b>
            ) : (
              <b>Nothing to build yet</b>
            )}
            {m.target && m.target !== m.planned.target && <> · target now {dayWords(m.target)}</>}
          </p>
          <Goals goals={m.goals} mark={mark} onOpenGoal={onOpenGoal} />
          {removed.length > 0 && <p className="ms-note">Taken out: {removed.map((g) => g.title ?? g.id).join(", ")}</p>}
          {m.sideTrips > 0 && (
            <p className="ms-note">
              {m.sideTrips} side trip{m.sideTrips === 1 ? "" : "s"} along the way
            </p>
          )}
          {m.changes.length > 0 && (
            <details className="ms-changes">
              <summary>What changed and why ({m.changes.length})</summary>
              <ul>
                {m.changes.map((c, i) => (
                  <li key={i}>
                    <b>{dayWords(c.on)}</b>: {c.what}. <span className="muted">{c.why}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      </div>
    </li>
  );
}

export function MilestonesPage({ heading, projectId, roadmap, onOpenGoal }: { heading: string; projectId: string; roadmap: RoadmapView; onOpenGoal: (id: string) => void }) {
  const milestones = useMilestones(projectId, roadmap);
  const current = milestones?.find((m) => m.status === "open" && !m.reached)?.id;
  return (
    <div className="page milestones">
      <h1 className="page-title">{heading}</h1>
      <p className="page-sub">{MILESTONES_INTRO}</p>
      {milestones === undefined ? (
        <Loading />
      ) : milestones === null ? (
        <p className="quiet">The milestones could not be loaded. Try Refresh.</p>
      ) : milestones.length === 0 ? (
        <p className="empty">{MILESTONES_EMPTY}</p>
      ) : (
        <ol className="ms-list">
          {milestones.map((m) => (
            <MilestoneCard key={m.id} m={m} current={m.id === current} onOpenGoal={onOpenGoal} />
          ))}
        </ol>
      )}
    </div>
  );
}
