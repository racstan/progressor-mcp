import { useState } from "react";
import { sayDuration } from "../estimate.js";
import { CheckupCard } from "./CheckupCard.js";
import { SinceLook } from "./SinceLook.js";
import { costSummary } from "./costStats.js";
import { costWords, moneyWords, tokenWords } from "../costWords.js";
import type { CostLine } from "../dashboard/routes/cost.js";
import { WaitingOnOthers } from "./WaitingOnOthers.js";
import { type RoadmapView, type StatsView, useCost, useStats } from "./data.js";
import { GOAL_SORTS, type GoalSort, readGoalSort, sortGoals } from "./goalSort.js";
import { SIDE_TRIP_HINT, driftWords, estimateQuality, estimateWords } from "./words.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "28 Oct" from "2026-10-28". */
const dayWords = (day: string) => {
  const [, m, d] = day.split("-").map(Number);
  return `${d} ${MONTHS[m! - 1]}`;
};
/** How side trips ended, in a few words after their count. */
const ENDING = { "merged back": "went back to the plan as it was", returned: "added steps to the plan", recalibrated: "changed the plan", open: "still under way" } as const;
export const time = (minutes: number | undefined) => (minutes ? sayDuration(minutes) : "–");
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * A project's statistics, worked out from its plan: a few headline numbers, what was finished each
 * day, how the time taken compares with the estimates, how often work drifted, the longest steps and
 * a line per goal. Read-only; it follows the plan as it changes.
 */
export function StatsPage({ projectId, roadmap, onOpenGoal, heading }: { projectId: string; heading: string; roadmap: RoadmapView; onOpenGoal: (id: string) => void }) {
  const stats = useStats(projectId, roadmap);
  return (
    <div className="page stats">
      <h1 className="page-title">{heading}</h1>
      <p className="page-sub">Worked out from this project's plan: how long steps take, how often the work stepped off the plan, and what was finished each day.</p>
      <SinceLook key={projectId} projectId={projectId} version={roadmap} onOpenGoal={onOpenGoal} />
      <WaitingOnOthers showProject={false} onOpen={(_project, goal) => onOpenGoal(goal)}
        blocks={[{ projectId, projectName: heading, lines: roadmap.waitingOnOthers ?? [], people: roadmap.people ?? [] }]} />
      {stats === undefined ? (
        <p className="quiet">Working them out…</p>
      ) : stats === null ? (
        <p className="quiet">The numbers could not be loaded. Try Refresh.</p>
      ) : (
        <>
          <Stats stats={stats} onOpenGoal={onOpenGoal} onOpenLongest={(l) => onOpenGoal(l.goal)} />
          <GoalCosts projectId={projectId} roadmap={roadmap} onOpenGoal={onOpenGoal} />
        </>
      )}
      <CheckupCard projectId={projectId} />
    </div>
  );
}

const costText = (l: CostLine) => `${tokenWords(l.tokens)}${l.money !== undefined ? ` · about ${moneyWords(l.money)}` : ""}`;

/** What goals cost (cost.ts): hidden until the hooks have counted some tokens. */
function GoalCosts({ projectId, roadmap, onOpenGoal }: { projectId: string; roadmap: RoadmapView; onOpenGoal: (id: string) => void }) {
  const cost = useCost(projectId, roadmap);
  const s = costSummary(cost, roadmap.goals.map((g) => ({ id: g.id, title: g.title, done: g.done })));
  if (!s) return null;
  return (
    <section className="section goal-costs">
      <h2>What goals cost</h2>
      <p className="stat-lead">{costWords(s.total)} on this project's goals, counted by your AI's hooks as it works.</p>
      {s.perStep && <p className="quiet">About {costText(s.perStep)} per finished step.</p>}
      <ol className="stat-list">
        {s.ranked.map((r) => (
          <li key={r.id}>
            <button className="linkrow" onClick={() => onOpenGoal(r.id)} title={`Open the goal "${r.title}"`}>
              <span className="t">{r.title}{r.perStep && <small>{costText(r.perStep)} per finished step</small>}</span>
              <span className="v">{costText(r)}</span>
            </button>
          </li>
        ))}
      </ol>
      {cost && !cost.priced && <p className="quiet">To see money too, put your AI's prices in Settings, under What goals cost.</p>}
    </section>
  );
}

/** What the numbers need: a project's StatsView, or every project's (which has no goal list, and says which project each long step is in). */
export type ShownStats = Omit<StatsView, "perGoal" | "longest"> & { perGoal?: StatsView["perGoal"]; longest: (StatsView["longest"][number] & { project?: string; projectId?: string })[] };

export function Stats({ stats: s, onOpenGoal, onOpenLongest, scope = "goal" }: { stats: ShownStats; onOpenGoal?: (id: string) => void; onOpenLongest?: (l: ShownStats["longest"][number]) => void; scope?: "goal" | "project" }) {
  const fortnight = s.perDay.reduce((n, d) => n + d.count, 0);
  return (
    <>
      <div className="stat-tiles">
        <Tile value={String(s.steps.done)} label="Steps done" sub={`${s.steps.open} to go · ${s.steps.cancelled} cancelled`} />
        <Tile value={time(s.time.spent)} label="Time worked" sub={scope === "project" ? "Added up per project; overlaps once in each" : "While work was going on; overlaps once"} />
        <Tile value={String(s.goals.finished)} label="Goals finished" sub={`${s.goals.open} open · ${s.goals.cancelled} cancelled`} />
        <Tile value={String(s.drift.sideTrips)} label={s.drift.sideTrips === 1 ? "Side trip" : "Side trips"} sub={`In ${s.drift.goalsWithSideTrips} of ${plural(s.drift.goals, "goal")}`} />
      </div>

      <section className="section">
        <h2>Finished each day</h2>
        <p className="stat-lead">{fortnight === 0 ? "Nothing finished in the last two weeks." : `${plural(fortnight, "step")} finished in the last two weeks.`}</p>
        <Bars days={s.perDay} />
      </section>

      <section className="section">
        <h2>How good the estimates are</h2>
        {estimateQuality(s.estimates).map((line, i) => (
          <p key={line} className={i === 0 ? "stat-lead" : "quiet"}>{line}</p>
        ))}
        <p className="stat-lead">{estimateWords(s.time.compared)}</p>
      </section>

      <section className="section">
        <h2>Side trips</h2>
        <p className="stat-lead">{driftWords(s.drift)}</p>
        {s.drift.sideTrips > 0 && (
          <ul className="stat-chips">
            {(["merged back", "returned", "recalibrated", "open"] as const).filter((k) => s.drift.endings[k] > 0).map((k) => (
              <li key={k} title={SIDE_TRIP_HINT[k]}><b>{s.drift.endings[k]}</b> {ENDING[k]}</li>
            ))}
          </ul>
        )}
        <p className="quiet">
          {plural(s.drift.stepsAdded, "step")} added after a side trip · {plural(s.drift.stepsCancelled, "step")} cancelled
        </p>
      </section>

      {s.longest.length > 0 && (
        <section className="section">
          <h2>Longest steps</h2>
          <ol className="stat-list">
            {s.longest.map((l) => (
              <li key={`${l.goal}/${l.id}`}>
                <button className="linkrow" onClick={() => onOpenLongest?.(l)} title={`Open the goal "${l.goalTitle}"${l.project ? ` in ${l.project}` : ""}`}>
                  <span className="t">{l.title}<small>{l.project ? `${l.project} · ` : ""}{l.goalTitle}</small></span>
                  <span className="v">{time(l.spent)}{l.estimate !== undefined && <small>estimated {time(l.estimate)}</small>}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}

      {s.perGoal && s.perGoal.length > 0 && onOpenGoal && <EachGoal goals={s.perGoal} onOpenGoal={onOpenGoal} />}
    </>
  );
}

const SORT_KEY = "progressor.goal-sort";

function storedSort(): GoalSort {
  try {
    return readGoalSort(localStorage.getItem(SORT_KEY));
  } catch {
    return "newest";
  }
}

/** A line per goal, in the order picked (kept in this browser), in a box that scrolls on its own. */
function EachGoal({ goals, onOpenGoal }: { goals: StatsView["perGoal"]; onOpenGoal: (id: string) => void }) {
  const [sort, setSortState] = useState<GoalSort>(storedSort);
  const setSort = (v: GoalSort) => {
    setSortState(v);
    try {
      localStorage.setItem(SORT_KEY, v);
    } catch {
      // not remembered, but the list still sorts
    }
  };
  const chosen = GOAL_SORTS.find((x) => x.id === sort)!;
  return (
    <section className="section">
      <div className="section-head">
        <h2>Each goal <span className="quiet">· {chosen.heading}</span></h2>
        <label className="sort-pick">
          <span>Sort by</span>
          <select className="picker" value={sort} onChange={(e) => setSort(readGoalSort(e.target.value))} aria-label="Sort the goals by">
            {GOAL_SORTS.map((o) => (
              <option key={o.id} value={o.id}>{o.label}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="table-wrap goal-scroll" tabIndex={0} aria-label="Each goal">
        <table className="stat-table">
          <thead>
            <tr><th>Goal</th><th>Steps</th><th>Time</th><th>Estimated</th><th>Side trips</th></tr>
          </thead>
          <tbody>
            {sortGoals(goals, sort).map((g) => (
              <tr key={g.id} className={g.status === "done" ? "finished" : undefined}>
                <td><button className="linkbtn" onClick={() => onOpenGoal(g.id)}>{g.title}</button></td>
                <td>{g.done}/{g.total}</td>
                <td>{time(g.spent)}</td>
                <td>{time(g.estimate)}</td>
                <td>{g.sideTrips || "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Tile({ value, label, sub }: { value: string; label: string; sub: string }) {
  return (
    <div className="stat-tile">
      <div className="v">{value}</div>
      <div className="l">{label}</div>
      <div className="s">{sub}</div>
    </div>
  );
}

/** One bar per day, oldest first, with the count above the busiest day and today; hover any bar for its day and count. */
export function Bars({ days }: { days: StatsView["perDay"] }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  const busiest = days.reduce((b, d, i) => (d.count > days[b]!.count ? i : b), 0);
  const last = days.length - 1;
  return (
    <div className="bars" role="img" aria-label={days.map((d) => `${dayWords(d.day)}: ${d.count}`).join(", ")}>
      {days.map((d, i) => {
        const words = `${i === last ? "Today" : dayWords(d.day)}: ${plural(d.count, "step")} finished`;
        return (
          <div key={d.day} className={`bar-col ${i === last ? "today" : ""}`} title={words}>
            <span className="n">{d.count > 0 && (i === busiest || i === last) ? d.count : ""}</span>
            <span className="track"><span className="bar" style={{ height: `${(100 * d.count) / max}%`, animationDelay: `${i * 25}ms` }} data-empty={d.count === 0 || undefined} /></span>
            <span className="d">{i === last ? "Today" : i === 0 || i === 7 ? dayWords(d.day) : ""}</span>
          </div>
        );
      })}
    </div>
  );
}
