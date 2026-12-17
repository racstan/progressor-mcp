import { useState } from "react";
import { type GoalView, type HandMark, markHandTest, rankHandTest } from "./data.js";
import { byRank } from "../handRank.js";
import { Dates } from "./Dates.js";
import { Icon } from "./Icon.js";
import { type PictureItem, Pictures } from "./Pictures.js";
import { RichText } from "./RichText.js";
import { HAND_WORD, handTestsLine } from "./words.js";
import { busyClass } from "./Loading.js";
import { useAddShot } from "./AddShot.js";

type Test = GoalView["handTests"][number];

interface Props {
  projectId: string;
  goalId: string;
  view: Pick<GoalView, "handTests" | "graph" | "pictures">;
  /** Loads the plan again now, so a mark shows before the server's change notice arrives. */
  onChanged: () => void;
}

/** The ones still to try first, to try now and high priority at the top; the marked ones after, as they came. */
const inOrder = (tests: Test[]): Test[] => [...byRank(tests.filter((t) => t.result === "pending")), ...tests.filter((t) => t.result !== "pending")];

/** The title of a task, for "About: ...". */
function stepTitle(view: Props["view"], id: string | undefined): string | undefined {
  const node = id ? view.graph.nodes.find((n) => n.kind === "task" && n.id === id) : undefined;
  return node?.title;
}

/** The pictures attached to a manual test. */
const picturesOf = (view: Props["view"], id: string | undefined): PictureItem[] => view.pictures.filter((p) => p.handTest === id);

/** The manual tests not marked yet, for where the goal says what needs the person. */
export function UntriedTests({ projectId, goalId, view, onChanged }: Props) {
  return (
    <>
      {byRank(view.handTests.filter((t) => t.result === "pending")).map((t) => (
        <Item key={t.id} test={t} about={stepTitle(view, t.task)} added={undefined} pictures={picturesOf(view, t.id)} projectId={projectId} goalId={goalId} onChanged={onChanged} needs />
      ))}
    </>
  );
}

/**
 * The things only the person can try by hand, with the AI's reason for each. They mark each one
 * themselves: works, doesn't work (with a short note, which adds a task for the AI) or won't test,
 * and can undo a mark.
 */
export function HandTests({ projectId, goalId, view, onChanged }: Props) {
  const tests = view.handTests;
  if (tests.length === 0) return null;
  return (
    <section className="notes-block">
      <h3>Manual tests <span className="quiet">· {handTestsLine(tests)}</span></h3>
      <ul className="hand-list">
        {inOrder(tests).map((t) => (
          <Item key={t.id} test={t} about={stepTitle(view, t.task)} added={stepTitle(view, t.taskAdded)} pictures={picturesOf(view, t.id)} projectId={projectId} goalId={goalId} onChanged={onChanged} />
        ))}
      </ul>
    </section>
  );
}

function Item({ test, about, added, pictures, projectId, goalId, onChanged, needs }: { test: Test; about: string | undefined; added: string | undefined; pictures: PictureItem[]; needs?: boolean } & Pick<Props, "projectId" | "goalId" | "onChanged">) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const shot = useAddShot({ projectId, goalId, testId: test.id }, onChanged);

  const mark = async (m: HandMark, text?: string) => {
    setBusy(true);
    setError(undefined);
    try {
      await markHandTest(projectId, goalId, test.id!, m, text);
      setAsking(false);
      setNote("");
      onChanged();
    } catch (e) {
      setError(`That did not save: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const rank = async (change: { priority?: "high" | "normal" | "low"; tryNow?: boolean }) => {
    setBusy(true);
    setError(undefined);
    try {
      await rankHandTest(projectId, goalId, test.id!, change);
      onChanged();
    } catch (e) {
      setError(`That did not save: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const marked = test.result !== "pending";
  const now = test.tryNow === true && !marked;
  const priority = test.priority ?? "normal";
  return (
    <li className={`hand ${test.result.replace(/[' ]/g, "-")} ${needs ? "needs-item" : ""} ${now ? "try-now" : ""}`}>
      {needs && <div className="kind">Try this by hand</div>}
      {!marked && (now || priority !== "normal") && (
        <div className="hand-tags">
          {now && <span className="try-now-tag">Try now</span>}
          {priority !== "normal" && <span className={`prio-tag ${priority}`}>{priority === "high" ? "High priority" : "Low priority"}</span>}
        </div>
      )}
      <RichText className="text" text={test.text} />
      {about && <div className="about">About the task: {about}</div>}
      {test.needsDeveloper && !marked && <div className="needs-you"><span className="by-ai">Only you can try this</span> <span className="quiet">your AI leaves it to you</span></div>}
      <Pictures pictures={pictures} />
      <Dates item={test} className="origin" />
      {marked ? (
        <div className="result">
          <span className="badge">{HAND_WORD[test.result]}</span>
          {test.by === "AI" && <span className="by-ai">Tried by the AI</span>}
          {test.note && <span className="note">“{test.note}”</span>}
          {test.result === "doesn't work" && added && <span className="added">Added a task for your AI: {added}</span>}
          <button type="button" className="linkbtn undo" disabled={busy} onClick={() => void mark("clear")}>Undo</button>
        </div>
      ) : asking ? (
        <form className="ask" onSubmit={(e) => { e.preventDefault(); void mark("doesn't work", note.trim()); }}>
          <label>
            What went wrong? <span className="quiet">(a few words; your AI reads this)</span>
            <input autoFocus value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} onPaste={shot.onPaste} placeholder="For example: it asked twice, then froze (you can paste a screenshot)" />
          </label>
          <div className="buttons">
            <button type="submit" disabled={busy || shot.busy} className={busyClass("btn", busy)}>Doesn't work, add a task</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
            {shot.picker}
          </div>
        </form>
      ) : (
        <>
          <div className="buttons">
            <button type="button" disabled={busy} className="btn ghost" onClick={() => void mark("works", note.trim())}><Icon name="check" /> Works</button>
            <button type="button" disabled={busy} className="btn ghost"
              onClick={() => (note.trim() ? void mark("doesn't work", note.trim()) : setAsking(true))}><Icon name="close" /> Doesn't work</button>
            <button type="button" disabled={busy} className="btn ghost" onClick={() => void mark("won't test", note.trim())}><Icon name="skip" /> Won't test</button>
          </div>
          <div className="hand-rank">
            <label>
              Priority{" "}
              <select value={priority} disabled={busy} aria-label="Priority" onChange={(e) => void rank({ priority: e.target.value as "high" | "normal" | "low" })}>
                <option value="high">High</option>
                <option value="normal">Normal</option>
                <option value="low">Low</option>
              </select>
            </label>
            <button type="button" className="btn ghost small" disabled={busy} aria-pressed={now} title="Highlights it at the top of every list, as the one to try now" onClick={() => void rank({ tryNow: !now })}>
              {now ? "Clear try now" : "Try now"}
            </button>
          </div>
          <div className="hand-note">
            <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} onPaste={shot.onPaste}
              aria-label="A note for your AI" placeholder="Add a note for your AI (optional): it goes with the button you press" />
            {shot.picker}
          </div>
        </>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      {shot.error && <div className="error" role="alert">{shot.error}</div>}
    </li>
  );
}
