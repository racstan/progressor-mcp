// A project's first page: its goals on a board, in Planned, Under way, Inbox and Done (board.ts).
// A card shows the goal's title, its tasks done out of all, the task under way and what waits; it
// opens the goal. Done shows the latest few, with Show all. On a phone the columns sit side by side
// and scroll sideways one column at a time, with a row of column names to jump between them.
import { type ReactNode, useRef, useState } from "react";
import { checkCountWords } from "./whatToCheck.js";
import { BOARD_COLUMNS, type BoardColumn, type BoardGoal, type BoardOptions, COLUMN_HINT, COLUMN_TITLE, DONE_SHOWN, boardColumns, cardWaits, doneList } from "./board.js";
import { progressWords } from "./home.js";

type Card = BoardGoal & { hotfix?: boolean };

export function BoardPage<G extends Card>({ heading, goals, options, working, onOpenGoal, extra }: {
  heading: string;
  goals: G[];
  options: BoardOptions;
  /** Whether an AI is working on the goal right now: its card and its task under way are highlighted and gently animated. */
  working: (g: G) => boolean;
  onOpenGoal: (id: string) => void;
  /** Shown under the page's heading, such as the Import a plan button. */
  extra?: ReactNode;
}) {
  const board = boardColumns(goals, options);
  const [allDone, setAllDone] = useState(false);
  const columns = useRef<Partial<Record<BoardColumn, HTMLElement | null>>>({});
  const done = doneList(board.done, allDone);
  // Scrolls the columns sideways to one, leaving the page where it is.
  const jump = (c: BoardColumn) => {
    const col = columns.current[c];
    const row = col?.parentElement;
    if (col && row) row.scrollTo({ left: col.offsetLeft - parseFloat(getComputedStyle(row).paddingLeft), behavior: "smooth" });
  };

  const card = (g: G, column: BoardColumn) => {
    const now = working(g);
    const waits = cardWaits(g, options.putOff[g.id]);
    const share = g.total ? Math.round((g.done / g.total) * 100) : 0;
    return (
      <li key={g.id}>
        <button className={`board-card ${column} ${now ? "working" : ""}`} onClick={() => onOpenGoal(g.id)} title={`Open the goal "${g.title}"`}>
          <span className="t">
            {g.hotfix && g.status !== "done" && <span className="hotfix-tag" title="A bug to fix before anything else">Hotfix</span>}
            {g.title}
            {board.fresh.has(g.id) && <span className="fresh" role="img" aria-label="finished, not looked at yet" />}
          </span>
          <span className="board-bar" aria-hidden="true"><i style={{ width: `${share}%` }} /></span>
          <span className="c">{progressWords(g)}</span>
          {g.currentStep && column !== "done" && (
            <span className={`board-now ${now ? "on" : ""}`} title={now ? "The task your AI is on right now" : "The task under way when work stopped"}>
              {now && <span className="board-pulse" aria-hidden="true" />}
              Now: {g.currentStep}
            </span>
          )}
          {waits && <span className={`board-waits ${column === "needs" ? "you" : ""}`}>{waits}</span>}
          {(column === "done" || g.status === "testing") && checkCountWords(g.check) && (
            <span className="board-check" title={g.check!.map((c) => `• ${c}`).join("\n")}>{checkCountWords(g.check)}</span>
          )}
        </button>
      </li>
    );
  };

  const count = (c: BoardColumn) => board[c].length;
  return (
    <div className="page board-page">
      <h1 className="page-title">{heading}</h1>
      <p className="page-sub">Every goal in this project, by where it stands. Click a card to open the goal.</p>
      {extra}
      <nav className="board-jump" aria-label="Columns">
        {BOARD_COLUMNS.map((c) => (
          <button key={c} className={`board-jump-btn ${c}`} onClick={() => jump(c)}>
            {COLUMN_TITLE[c]} <span className="n">{count(c)}</span>
          </button>
        ))}
      </nav>
      <div className="board" role="list" aria-label="Goals by where they stand">
        {BOARD_COLUMNS.map((c) => {
          const cards = c === "done" ? done.shown : board[c];
          return (
            <section key={c} role="listitem" className={`board-col ${c}`} ref={(el) => { columns.current[c] = el; }} aria-labelledby={`board-${c}`}>
              <h2 id={`board-${c}`}>{COLUMN_TITLE[c]} <span className="n">{count(c)}</span></h2>
              <p className="board-hint">{COLUMN_HINT[c]}</p>
              {cards.length === 0 ? (
                <p className="board-empty">Nothing here</p>
              ) : (
                <ul className="board-cards">{cards.map((g) => card(g, c))}</ul>
              )}
              {c === "done" && board.done.length > DONE_SHOWN && (
                <button className="btn ghost board-more" aria-expanded={allDone} onClick={() => setAllDone(!allDone)}>
                  {allDone ? "Show the latest only" : `Show all ${board.done.length}`}
                </button>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
