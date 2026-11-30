import { useState } from "react";
import { Loading } from "./Loading.js";
import { moneyWords, tokenWords } from "../costWords.js";
import { Sparkline } from "./StatsCharts.js";
import { Stats, time } from "./StatsPage.js";
import { keepRange, storedRange, tokensShort } from "./statsView.js";
import { useAllStats } from "./data.js";
import { PROJECT_COLUMNS, type ProjectSort, nextSort, sortProjects } from "./projectSort.js";

/**
 * Statistics across every project: what a project's own Dashboard shows (time worked, steps per day,
 * how estimates held up, side trips, the longest steps), added up, and a table with a line per project
 * that can be sorted and opens each project's own page. Read-only.
 */
export function AllStatsPage({ version, onOpenProject, onOpenGoal }: { version: unknown; onOpenProject: (projectId: string) => void; onOpenGoal: (projectId: string, goalId: string) => void }) {
  const [range, setRange] = useState(storedRange);
  const s = useAllStats(version, range);
  return (
    <div className="page stats">
      <h1 className="page-title">Statistics</h1>
      <p className="page-sub">Every project's numbers added up: how long steps take, how often work stepped off the plan, and what was finished each day.</p>
      {s === undefined ? (
        <Loading size="card" />
      ) : s === null ? (
        <p className="quiet">The numbers could not be loaded. Try Refresh.</p>
      ) : s.perProject.length === 0 ? (
        <p className="empty">No projects on the dashboard yet.</p>
      ) : (
        <>
          <Stats stats={s} scope="project" range={range} onRange={(r) => { setRange(r); keepRange(r); }} onOpenLongest={(l) => l.projectId && onOpenGoal(l.projectId, l.goal)} />
          <EachProject projects={s.perProject} onOpen={onOpenProject} />
        </>
      )}
    </div>
  );
}

const SORT_KEY = "progressor.project-sort";
const FIRST: ProjectSort = { key: "lastTwoWeeks", dir: "desc" };

function storedSort(): ProjectSort {
  try {
    const v = JSON.parse(localStorage.getItem(SORT_KEY) ?? "null") as ProjectSort | null;
    if (v && PROJECT_COLUMNS.some((c) => c.key === v.key) && (v.dir === "asc" || v.dir === "desc")) return v;
  } catch {
    // none kept
  }
  return FIRST;
}

type Row = NonNullable<ReturnType<typeof useAllStats>>["perProject"][number];

/** A line per project; a column header sorts by it (kept in this browser), the name opens the project's own Statistics. */
function EachProject({ projects, onOpen }: { projects: Row[]; onOpen: (projectId: string) => void }) {
  const [sort, setSortState] = useState<ProjectSort>(storedSort);
  const pick = (key: ProjectSort["key"]) => {
    const next = nextSort(sort, key);
    setSortState(next);
    try {
      localStorage.setItem(SORT_KEY, JSON.stringify(next));
    } catch {
      // not remembered, but the table still sorts
    }
  };
  const hasTrend = projects.some((p) => (p.trend ?? []).length > 1);
  return (
    <section className="section">
      <h2>Each project</h2>
      <div className="table-wrap" tabIndex={0} aria-label="Each project">
        <table className="stat-table project-table">
          <thead>
            <tr>
              {PROJECT_COLUMNS.map((c) => (
                <th key={c.key} aria-sort={sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
                  <button className="sort-head" onClick={() => pick(c.key)} title={c.hint}>
                    {c.label}<span aria-hidden="true">{sort.key === c.key ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}</span>
                  </button>
                </th>
              ))}
              {hasTrend && <th scope="col" title="Steps finished in each of the last 12 weeks">Last 12 weeks</th>}
            </tr>
          </thead>
          <tbody>
            {sortProjects(projects, sort).map((p) => (
              <tr key={p.id}>
                <td><button className="linkbtn" onClick={() => onOpen(p.id)} title={`Open ${p.name}'s own Statistics`}>{p.name}</button></td>
                <td>{p.done}</td>
                <td>{p.open || "–"}</td>
                <td>{time(p.spent)}</td>
                <td>{p.lastTwoWeeks || "–"}</td>
                <td>{p.sideTrips || "–"}</td>
                <td title={p.cost ? `${tokenWords(p.cost.tokens)}${p.cost.money !== undefined ? `, about ${moneyWords(p.cost.money)}` : ""}` : undefined}>{p.cost ? tokensShort(p.cost.tokens) : "–"}</td>
                {hasTrend && <td><Sparkline values={p.trend ?? []} label={`${p.name}: steps finished per week over 12 weeks: ${(p.trend ?? []).join(", ")}`} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
