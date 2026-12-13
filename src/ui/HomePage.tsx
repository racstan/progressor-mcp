import { type ProjectLayout, arrange } from "../projectLayout.js";
import { useState } from "react";
import { type OverviewView, type SearchView, type WorkspaceEntry, useAllMilestones, useAllStats, useReadiness, useStored } from "./data.js";
import { NEEDS_BOX_DEFAULT, NEEDS_BOX_KEY, NEEDS_BOX_PX, type NeedsBox, type PutOff, HOME_HIDDEN_KEY, hiddenParts, homeSections, inboxParts, isNeedsBox, needsWhy, olderLine, projectFacts, triesBacklog, untriedAcross, upcomingMilestones, weekProgress, workingWords } from "./home.js";
import { TryOneByOne, Walkthrough } from "./TryOneByOne.js";
import { dashboardLine } from "../untried.js";
import { Icon, Ring } from "./Icon.js";
import { milestoneStateWords } from "./milestones.js";
import { sortProjects } from "./projectList.js";
import { Bars, Tile, plural, time } from "./StatsPage.js";
import { ago, driftWords, estimateWords } from "./words.js";
import { Loading } from "./Loading.js";
import { WaitingOnOthers } from "./WaitingOnOthers.js";

/** How many goals Manual tests lists before "and N more". */
const TRIES_SHOWN = 5;

/**
 * The page the dashboard opens on, across every project: on the left what needs the person and the
 * manual tests, on the right what is being worked on, this week's progress and the milestones coming
 * up; the projects and the numbers for all of them below. The frame shows at once and each part fills
 * in as its answer comes: the overview first, then the week and the milestones. "Not now" puts off
 * manual tests on one goal, in this browser only.
 */
export function Home({ overview, layout, workspaces, only, query, hits, putOff, onPutOff, onOpen, onOpenStats, onOpenRisks, onOpenMilestones, onShowAll }: {
  overview: OverviewView | undefined;
  workspaces: WorkspaceEntry[];
  /** The Workspace the page was opened on, if any. */
  only: string | undefined;
  /** The search typed in the top bar, and its results; the projects narrow to the ones with a result. */
  query: string;
  hits: SearchView | undefined;
  putOff: PutOff;
  /** The groups and order the person chose for their projects (projectLayout.ts). */
  layout: ProjectLayout;
  onPutOff: (key: string, untried: number) => void;
  onOpen: (projectId: string, goalId?: string) => void;
  /** Opens a project's Dashboard page; none while Statistics is switched off under Features. */
  onOpenStats?: (projectId: string) => void;
  /** Opens a project's Risks page. */
  onOpenRisks: (projectId: string) => void;
  /** Opens a project's Milestones page. */
  onOpenMilestones: (projectId: string) => void;
  onShowAll: () => void;
}) {
  const [walking, setWalking] = useState(false);
  // The projects whose manual tests are unfolded in Inbox.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  // Whether the folded line of manual tests from older projects is open.
  const [olderOpen, setOlderOpen] = useState(false);
  const toggle = (id: string) => setOpened((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [boxChoice] = useStored<NeedsBox>(NEEDS_BOX_KEY, undefined);
  const needsBox = isNeedsBox(boxChoice) ? boxChoice : NEEDS_BOX_DEFAULT;
  const [hiddenKept] = useStored<string>(HOME_HIDDEN_KEY, undefined);
  const hidden = hiddenParts(hiddenKept);
  const workspace = only ? workspaces.find((w) => w.id === only) : undefined;
  const title = workspace ? workspace.name : "Home";
  if (!overview)
    return (
      <div className="page wide">
        <h1 className="page-title">{title}</h1>
        <p className="page-sub">Looking at your projects…</p>
        <div className="home-grid">
          <div className="home-col"><section className="section"><h2>Inbox</h2><Loading size="card" label="Loading what needs you" /></section></div>
          <div className="home-col"><section className="section"><h2>Active sessions</h2><Loading size="card" label="Loading what's being worked on" /></section></div>
        </div>
      </div>
    );
  const inWorkspace = only ? overview.filter((p) => p.workspace === only) : overview;
  const s = homeSections(sortProjects(inWorkspace), putOff, Date.now());
  const inbox = inboxParts(s);
  // The goals in Inbox with something untried (not the ones put off with "Not now").
  const tryGoals = s.needsYou.filter((x) => x.canPutOff);
  const untried = untriedAcross(tryGoals.map((x) => ({ id: `${x.project.id}/${x.goal.id}`, untriedTests: x.goal.untriedTests, oldestUntried: x.goal.oldestUntried })));
  const backlog = triesBacklog(tryGoals);
  const found = query.trim() && hits ? new Set(hits.map((h) => h.project.id)) : undefined;
  const projects = found ? s.projects.filter((p) => found.has(p.id)) : s.projects;
  const searching = !!query.trim();
  const shownIds = new Set(inWorkspace.map((p) => p.id));
  return (
    <div className="page wide">
      <h1 className="page-title">{title}</h1>
      <p className="page-sub">{s.summary}</p>
      {only && overview.length > inWorkspace.length && (
        <button className="linkbtn" onClick={onShowAll}>Show all {overview.length} projects</button>
      )}

      {!searching && (
        <div className="home-grid">
          <div className="home-col">
            <section className="section needs">
              <h2>Inbox</h2>
              {inbox.urgent.length === 0 && inbox.tests.length === 0 ? (
                <p className="quiet">Nothing needs you right now. Anything your AI asks you, or wants you to check, shows up here.</p>
              ) : (
                <div className="needs-box" style={{ maxHeight: NEEDS_BOX_PX[needsBox] }} tabIndex={0} aria-label="Everything that needs you; scroll for more">
                  {inbox.urgent.map(({ project, items }) => (
                    <div key={project.id} className="needs-project">
                      {inbox.urgent.length > 1 || inbox.tests.length > 0 || inWorkspace.length > 1 ? (
                        <h3 className="needs-project-name">
                          <button className="linkbtn" onClick={() => onOpen(project.id)} title={`Open ${project.name}`}>{project.name}</button> <span className="n">{items.length}</span>
                        </h3>
                      ) : null}
                      <ul className="list">
                        {items.map((item) => (
                          <li key={item.key}>
                            <button className="list-row" onClick={() => (item.kind === "risk" ? onOpenRisks(project.id) : onOpen(project.id, item.id))}
                              title={item.kind === "risk" ? "Open this project's Risks page" : item.kind === "checks" ? "Open this goal to see which pull request or commit failed its checks" : undefined}>
                              {item.kind === "risk" ? <Icon name="warning" /> : <Ring done={item.goal!.done} total={item.goal!.total} />}
                              <span className="t">{item.title}</span>
                              <span className="sub you">{item.why}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  {inbox.tests.length > 0 && (
                    <div className="needs-project needs-tests">
                      <h3 className="needs-project-name">Manual tests waiting on you <span className="n">{inbox.tests.reduce((n, t) => n + t.count, 0) + s.older.count}</span></h3>
                      <ul className="list">
                        {inbox.tests.map(({ project, count, goals }) => {
                          const isOpen = opened.has(project.id);
                          return (
                            <li key={project.id} className="tests-fold">
                              <div className="with-action">
                                <button className="list-row" aria-expanded={isOpen} onClick={() => toggle(project.id)} title={isOpen ? "Fold these manual tests away" : "Show the goals these manual tests are in"}>
                                  <Icon name={isOpen ? "chevronDown" : "chevronRight"} />
                                  <span className="t">{project.name}</span>
                                  <span className="sub you">{count === 1 ? "1 manual test" : `${count} manual tests`}{goals.length > 1 ? ` in ${goals.length} goals` : ""}</span>
                                </button>
                                <button className="linkbtn put-off" title="Takes these manual tests out of Inbox until your AI adds something new to try. The plan is unchanged; only this browser remembers."
                                  onClick={() => goals.forEach((x) => onPutOff(x.key, x.count))}>
                                  Not now
                                </button>
                              </div>
                              {isOpen && (
                                <ul className="list tests-goals">
                                  {goals.map(({ goal, count: n, key }) => (
                                    <li key={key} className="with-action">
                                      <button className="list-row" onClick={() => onOpen(project.id, goal.id)}>
                                        <Ring done={goal.done} total={goal.total} />
                                        <span className="t">{goal.title}</span>
                                        <span className="sub">{n === 1 ? "1 manual test" : `${n} manual tests`}</span>
                                      </button>
                                      <button className="linkbtn put-off" title="Takes this goal out of Inbox until your AI adds something new to try. The plan is unchanged; only this browser remembers."
                                        onClick={() => onPutOff(key, n)}>
                                        Not now
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>
              )}
              {s.older.count > 0 && (
                <div className="needs-project needs-older">
                  <h3 className="needs-project-name">Older projects <span className="n">{s.older.projects.length}</span></h3>
                  <button className="list-row" aria-expanded={olderOpen} onClick={() => setOlderOpen((o) => !o)} title={olderOpen ? "Fold the older projects away" : "Show these projects. Nothing is deleted or marked."}>
                    <Icon name={olderOpen ? "chevronDown" : "chevronRight"} />
                    <span className="t sub">{olderLine(s.older)}</span>
                  </button>
                  {olderOpen && (
                    <ul className="list tests-goals">
                      {s.older.projects.map(({ project, count: n, goals }) => (
                        <li key={project.id}>
                          <button className="list-row" onClick={() => onOpen(project.id)} title={`Open ${project.name}`}>
                            <span aria-hidden="true" />
                            <span className="t">{project.name}</span>
                            <span className="sub">{n === 1 ? "1 manual test" : `${n} manual tests`}{goals.length > 1 ? ` in ${goals.length} goals` : ""}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>

            {backlog.length > 0 && !hidden.has("tries") && (
              <section className="section tries">
                <h2>Manual tests <span className="n">{untried.count}</span></h2>
                <div className="try-card">
                  <span className="try-line">{dashboardLine(untried, new Date())}</span>
                  <TryOneByOne count={untried.count} onClick={() => setWalking(true)} />
                </div>
                <ul className="list">
                  {backlog.slice(0, TRIES_SHOWN).map(({ project, goal, count, oldestAt }) => (
                    <li key={`${project.id}/${goal.id}`}>
                      <button className="list-row" onClick={() => onOpen(project.id, goal.id)}>
                        <Ring done={goal.done} total={goal.total} />
                        <span className="t">{goal.title}</span>
                        <span className="end">{project.name}</span>
                        <span className="sub">{count === 1 ? "1 manual test" : `${count} manual tests`}{oldestAt ? ` · waiting since ${ago(Date.parse(oldestAt))}` : ""}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {backlog.length > TRIES_SHOWN && (
                  <p className="quiet">And {plural(backlog.length - TRIES_SHOWN, "more goal")}; Try them one by one goes through them all.</p>
                )}
              </section>
            )}
          </div>

          <div className="home-col">
            {!hidden.has("working") && (
              <section className="section working-now">
                <h2>Active sessions</h2>
                {s.inProgress.length === 0 ? (
                  <p className="quiet">Your AI isn't working on anything right now.</p>
                ) : (
                  <ul className="list">
                    {s.inProgress.map(({ project, goal }) => (
                      <li key={`${project.id}/${goal.id}`}>
                        <button className="list-row working" onClick={() => onOpen(project.id, goal.id)}>
                          <Ring done={goal.done} total={goal.total} />
                          <span className="t">{goal.title}</span>
                          <span className="end">{project.name}</span>
                          <span className="sub">{workingWords(goal)}{putOffNote(goal, putOff[`${project.id}/${goal.id}`])}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            {!hidden.has("week") && <ThisWeek version={overview} only={shownIds} />}
            {!hidden.has("milestones") && <ComingUp version={overview} only={shownIds} onOpen={onOpenMilestones} />}
          </div>
        </div>
      )}

      {walking && (
        <Walkthrough showProject goals={tryGoals.map((x) => ({ projectId: x.project.id, projectName: x.project.name, goalId: x.goal.id, goalTitle: x.goal.title }))}
          onClose={() => setWalking(false)} onChanged={() => undefined} />
      )}

      {!hidden.has("waiting") && !searching && (
        <WaitingOnOthers showProject onOpen={onOpen}
          blocks={inWorkspace.map((p) => ({ projectId: p.id, projectName: p.name, lines: p.waitingOnOthers ?? [], people: p.people ?? [] }))} />
      )}

      {(!hidden.has("projects") || searching) && <section className="section">
        <h2>Projects</h2>
        {inWorkspace.length === 0 ? (
          <p className="quiet">Nothing here yet. Tell your AI what you want to build: a project shows up here as soon as it plans the first goal.</p>
        ) : projects.length === 0 ? (
          <p className="quiet">No project matches “{query.trim()}”.</p>
        ) : (
          arrange(projects, layout).filter((sec) => sec.projects.length > 0).map((sec) => (
            <div key={sec.group?.id ?? "-"} className="project-group">
              {sec.group && <h3 className="project-group-name">{sec.group.name} <span className="n">{sec.projects.length}</span></h3>}
              <div className="project-grid">
                {sec.projects.map((p) => (
                  <ProjectCard key={p.id} project={p} you={s.needsYou.filter((x) => x.project.id === p.id).length} onOpen={onOpen} />
                ))}
              </div>
            </div>
          ))
        )}
      </section>}

      {overview.length > 0 && !searching && !hidden.has("stats") && onOpenStats && <AllStats version={overview} onOpen={onOpen} onOpenStats={onOpenStats} />}
    </div>
  );
}

/** This week: the tasks finished on each of the last seven days, across the projects shown, beside the week before. */
function ThisWeek({ version, only }: { version: unknown; only: Set<string> }) {
  const s = useAllStats(version);
  if (s === null) return null;
  const busy = s ? s.perProject.filter((p) => only.has(p.id) && p.lastWeek > 0).sort((a, b) => b.lastWeek - a.lastWeek).slice(0, 3) : [];
  const w = s ? weekProgress(s.perDay) : undefined;
  return (
    <section className="section this-week">
      <h2>This week</h2>
      {!w ? (
        <Loading size="inline" label="Adding up the week" />
      ) : (
        <>
          <p className="stat-lead">{w.words}</p>
          <Bars days={w.days} />
          {busy.length > 0 && <p className="quiet">Most of it in {busy.map((p) => `${p.name} (${p.lastWeek})`).join(", ")}.</p>}
        </>
      )}
    </section>
  );
}

/** Coming up: the next milestones across the projects shown, soonest first; left out while there are none. */
function ComingUp({ version, only, onOpen }: { version: unknown; only: Set<string>; onOpen: (projectId: string) => void }) {
  const all = useAllMilestones(version);
  if (all === null) return null;
  const list = all ? upcomingMilestones(all.filter((p) => only.has(p.projectId))) : undefined;
  if (list && list.length === 0) return null;
  return (
    <section className="section coming-up">
      <h2>Coming up</h2>
      {!list ? (
        <Loading size="inline" label="Loading milestones" />
      ) : (
        <ul className="list">
          {list.map(({ projectId, projectName, milestone: m, when, late }) => (
            <li key={`${projectId}/${m.id}`}>
              <button className="list-row" onClick={() => onOpen(projectId)} title={m.why ?? "Open this project's Milestones page"}>
                <Icon name="flag" />
                <span className="t">{m.title}</span>
                <span className="end">{projectName}</span>
                <span className={`sub${late ? " late" : ""}`}>{when} · {milestoneStateWords(m)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The Dashboard numbers across every project: the headline numbers, each day's finished tasks, estimates and detours, and a line per project. */
function AllStats({ version, onOpen, onOpenStats }: { version: unknown; onOpen: (projectId: string, goalId?: string) => void; onOpenStats: (projectId: string) => void }) {
  const s = useAllStats(version);
  if (!s) return null;
  const fortnight = s.perDay.reduce((n, d) => n + d.count, 0);
  return (
    <section className="section stats">
      <h2>Dashboard <span className="quiet">· all your projects</span></h2>
      <div className="stat-tiles">
        <Tile value={String(s.steps.done)} label="Tasks done" sub={`${s.steps.open} to go · ${s.steps.cancelled} cancelled`} />
        <Tile value={time(s.time.spent)} label="Time worked" sub="On every task, so far" />
        <Tile value={String(s.goals.finished)} label="Goals finished" sub={`${s.goals.open} open · ${s.goals.cancelled} cancelled`} />
        <Tile value={String(s.drift.sideTrips)} label={s.drift.sideTrips === 1 ? "Detour" : "Detours"} sub={`In ${s.drift.goalsWithSideTrips} of ${plural(s.drift.goals, "goal")}`} />
      </div>
      <h3 className="stat-h">Finished each day</h3>
      <p className="stat-lead">{fortnight === 0 ? "Nothing finished in the last two weeks." : `${plural(fortnight, "task")} finished in the last two weeks.`}</p>
      {s.perDay.length > 0 && <Bars days={s.perDay} />}
      <p className="stat-lead stat-gap">{estimateWords(s.time.compared)} {driftWords(s.drift)}</p>
      {s.perProject.length > 1 && (
        <div className="table-wrap">
          <table className="stat-table">
            <thead>
              <tr><th>Project</th><th title="Tasks finished in the last two weeks">Last two weeks</th><th>Tasks done</th><th>Time</th><th>Detours</th><th /></tr>
            </thead>
            <tbody>
              {s.perProject.map((p) => (
                <tr key={p.id}>
                  <td><button className="linkbtn" onClick={() => onOpen(p.id)}>{p.name}</button></td>
                  <td>{p.lastTwoWeeks || "–"}</td>
                  <td>{p.done}/{p.done + p.open}</td>
                  <td>{time(p.spent)}</td>
                  <td>{p.sideTrips || "–"}</td>
                  <td><button className="linkbtn" onClick={() => onOpenStats(p.id)}>Dashboard</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** " · 2 manual tests, put off", so a put-off goal still says so quietly. */
/**
 * A project on Home: how far it is (finished goals), what the AI is on now, when it last changed
 * something, and its Release checklist verdict, which loads on its own so Home never waits for it.
 */
function ProjectCard({ project: p, you, onOpen }: { project: OverviewView[number] & { open: number; finished: number }; you: number; onOpen: (projectId: string, goalId?: string) => void }) {
  const facts = projectFacts(p.goals);
  // Asked again only when something in the project changed, not on every refresh of Home.
  const ready = useReadiness(p.id, facts.lastChange);
  const now = facts.working[0];
  return (
    <button className={`project-card${facts.working.length > 0 ? " working" : ""}`} onClick={() => onOpen(p.id)} title={p.root}>
      <span className="t">{p.name}</span>
      {facts.of === 0 ? (
        <span className="c">No goals yet</span>
      ) : (
        <>
          <span className="card-bar" role="progressbar" aria-valuemin={0} aria-valuemax={facts.of} aria-valuenow={facts.finished} aria-label="Goals finished">
            <i style={{ width: `${(100 * facts.finished) / facts.of}%` }} />
          </span>
          <span className="c">{facts.finished} of {facts.of} goals finished · {p.open} open</span>
        </>
      )}
      {now && (
        <span className="card-now">
          {now.step ? `Now: ${now.step}` : `Working on ${now.title}`}
          {facts.working.length > 1 ? ` · and ${facts.working.length - 1} more` : ""}
        </span>
      )}
      {you > 0 && <span className="you">{you === 1 ? "1 goal needs you" : `${you} goals need you`}</span>}
      {ready && <span className={`card-ready${ready.ready ? " ready" : ""}`}>{ready.verdict}</span>}
      {facts.lastChange !== undefined && <span className="c">Last change {ago(facts.lastChange)}</span>}
    </button>
  );
}

function putOffNote(goal: Parameters<typeof needsWhy>[0], putOff: number | undefined): string {
  if (putOff === undefined || !goal.untriedTests || needsWhy(goal, putOff).why) return "";
  return ` · ${goal.untriedTests === 1 ? "1 manual test" : `${goal.untriedTests} manual tests`} put off`;
}
