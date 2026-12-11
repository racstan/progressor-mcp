import { useMemo } from "react";
import { type StuckKind, stuckAcross, stuckWords } from "../stuck.js";
import type { OverviewView } from "./data.js";
import { Loading } from "./Loading.js";
import { StepIcon } from "./Steps.js";
import { ago } from "./words.js";

/** What kind of wait each line is, in a few plain words. */
const KIND_WORDS: Record<StuckKind, string> = {
  "your-step": "Waiting on you",
  question: "Question",
  untried: "To try",
  others: "Someone else",
  blocked: "Another goal",
  checks: "Failed checks",
  claim: "Closed chat",
};

/**
 * What is stuck, across every project: steps waiting on you or on someone else, goals waiting on other
 * goals, failed checks, goals held by a chat that has closed, questions and things to try. Grouped by
 * project, oldest first; each line opens the goal where it waits. Read only, and worked out from the
 * overview the page already holds, so it reads nothing more from the projects.
 */
export function StuckPage({ overview, questions, onOpen }: { overview: OverviewView | undefined; questions: boolean; onOpen: (projectId: string, goalId: string) => void }) {
  const stuck = useMemo(() => (overview ? stuckAcross(overview, { questions }) : undefined), [overview, questions]);
  const now = Date.now();
  return (
    <div className="page">
      <h1 className="page-title">What's stuck</h1>
      <p className="page-sub">Everything that waits across all your projects, oldest first, so you can see what blocks progress anywhere.</p>
      {!stuck ? (
        <Loading size="card" />
      ) : stuck.count === 0 ? (
        <p className="empty">Nothing is stuck. No project is waiting on anything right now.</p>
      ) : (
        <section className="section stuck">
          <h2>{stuckWords(stuck)}</h2>
          {stuck.groups.map((g) => (
            <div key={g.projectId} className="needs-project">
              <h3 className="needs-project-name">{g.projectName}</h3>
              <ul className="list">
                {g.items.map((item) => (
                  <li key={`${item.kind}/${item.goal}/${item.why}`}>
                    <button className="list-row" onClick={() => onOpen(g.projectId, item.goal)} title="Open the goal where this waits">
                      <StepIcon status={item.kind === "your-step" || item.kind === "question" || item.kind === "untried" ? "waiting on you" : item.kind === "others" ? "waiting on someone" : "pending"} />
                      <span className="t">{item.goalTitle}</span>
                      <span className="end">{KIND_WORDS[item.kind]}{item.since ? ` · ${ago(Date.parse(item.since), now)}` : ""}</span>
                      <span className="sub">{item.why}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
