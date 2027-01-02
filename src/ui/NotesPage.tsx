// The Notes page: the project's tagged notes one under another, numbered, with the tags beside them and a
// search. Your AI keeps them (save_note); the Developer may add, reword or remove one here, and the AI
// hears of it. The heading, search and tag list stay put; only the lists scroll.
import { useState } from "react";
import { type ProjectNote, currentNotes, replacedBy } from "../notes.js";
import { type RoadmapView, addProjectNote, changeProjectNote, removeProjectNote, useNotes, useStored } from "./data.js";
import { Icon } from "./Icon.js";
import { Loading } from "./Loading.js";
import { NOTES_EMPTY, NOTES_INTRO, NOTES_NONE_MATCH, shownNotes, shownTagged, tagsOpen, typedTags } from "./projectNotes.js";

type Fields = { text: string; tags: string[]; words: string; goal: string };

/** Add a note, or reword one. */
function NoteForm({ note, tags, goals, onSave, onClose }: { note?: ProjectNote; tags: string[]; goals: { id: string; title: string }[]; onSave: (f: Fields) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState(note?.text ?? "");
  const [tagText, setTagText] = useState(note ? note.tags.join(", ") : tags.join(", "));
  const [words, setWords] = useState(note?.words ?? "");
  const [goal, setGoal] = useState(note?.goal ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await onSave({ text, tags: typedTags(tagText), words, goal });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <form className="note-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <label className="field">Note
        <textarea autoFocus rows={2} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <label className="field"><span>Tags <span className="muted">(separated by commas)</span></span>
        <input value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="Such as: buttons, colours" />
      </label>
      <label className="field"><span>Your own words <span className="muted">(optional)</span></span>
        <input value={words} onChange={(e) => setWords(e.target.value)} />
      </label>
      <label className="field"><span>Goal <span className="muted">(optional)</span></span>
        <select value={goal} onChange={(e) => setGoal(e.target.value)}>
          <option value="">No goal</option>
          {goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
        </select>
      </label>
      <div className="buttons">
        {error && <span className="error" role="alert">{error}</span>}
        <button type="submit" className="btn small" disabled={busy || !text.trim() || typedTags(tagText).length === 0}>{note ? "Save" : "Add note"}</button>
        <button type="button" className="btn ghost small" disabled={busy} onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

export function NotesPage({ heading, projectId, roadmap, onOpenGoal }: { heading: string; projectId: string; roadmap: RoadmapView; onOpenGoal: (id: string) => void }) {
  const [changed, setChanged] = useState(0);
  const view = useNotes(projectId, roadmap, changed);
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string>();
  const [removing, setRemoving] = useState<string>();
  const [error, setError] = useState<string>();
  const [stored, setStored] = useStored<"open" | "closed">("progressor.notes-tags", undefined);
  const open = tagsOpen(stored, matchMedia("(max-width: 760px)").matches);
  const goalTitle = (id: string) => roadmap.goals.find((g) => g.id === id)?.title;
  const goals = roadmap.goals.map((g) => ({ id: g.id, title: g.title }));
  const again = () => setChanged((n) => n + 1);
  // a tag whose last note went is no longer chosen
  const chosen = picked.filter((t) => view?.tags.some((x) => x.tag === t));
  const [replaced, setReplaced] = useState(false);
  const newer = replacedBy(view?.notes ?? []);
  const current = view ? currentNotes(view.notes).length : 0;
  const total = view ? (replaced ? view.notes.length : current) : 0;
  const textOf = (id: string) => view?.notes.find((n) => n.id === id)?.text;
  const list = view ? shownNotes(view.notes, chosen, query, goalTitle, replaced) : [];
  const work = view ? shownTagged(view.tagged, chosen, query) : [];
  const toggle = (tag: string) => setPicked(chosen.includes(tag) ? chosen.filter((t) => t !== tag) : [...chosen, tag]);
  const remove = async (id: string) => {
    setError(undefined);
    try {
      await removeProjectNote(projectId, id);
      setRemoving(undefined);
      again();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="page notes-page">
      <h1 className="page-title">{heading}</h1>
      <p className="page-sub">{NOTES_INTRO}</p>
      <div className="notes-bar">
        <button type="button" className="btn ghost" aria-expanded={open} onClick={() => setStored(open ? "closed" : "open")}>
          <Icon name={open ? "chevronDown" : "chevronRight"} size={14} /> Tags
        </button>
        <input type="search" value={query} placeholder="Search notes" aria-label="Search notes" onChange={(e) => setQuery(e.target.value)} />
        <button type="button" className="btn" disabled={adding} onClick={() => { setAdding(true); setEditing(undefined); }}>Add a note</button>
      </div>
      {view === undefined ? (
        <Loading />
      ) : view === null ? (
        <p className="quiet">The notes could not be loaded. Try Refresh.</p>
      ) : (
        <div className={`notes-frame${open ? "" : " no-tags"}`}>
          {open && (
            <nav className="notes-tags" aria-label="Tags">
              <button type="button" aria-pressed={chosen.length === 0} onClick={() => setPicked([])}>
                <span>All notes</span> <span className="n">{current}</span>
              </button>
              {view.tags.map((t) => (
                <button type="button" key={t.tag} aria-pressed={chosen.includes(t.tag)} onClick={() => toggle(t.tag)}>
                  <span>{t.tag}</span> <span className="n">{t.count}</span>
                  {t.description && <small>{t.description}</small>}
                </button>
              ))}
            </nav>
          )}
          <div className="notes-scroll">
            <p className="quiet notes-count" role="status">
              {list.length === total ? `${list.length} ${list.length === 1 ? "note" : "notes"}` : `${list.length} of ${total} notes`}
              {work.length > 0 && `, ${work.length} ${work.length === 1 ? "Task or decision" : "Tasks and decisions"}`}
              {chosen.length > 0 && ` tagged ${chosen.join(" or ")}`}
              {newer.size > 0 && (
                <label className="notes-replaced">
                  <input type="checkbox" checked={replaced} onChange={(e) => setReplaced(e.target.checked)} /> Show replaced notes ({newer.size})
                </label>
              )}
            </p>
            {adding && <NoteForm tags={chosen} goals={goals} onClose={() => setAdding(false)} onSave={async (f) => { await addProjectNote(projectId, f); again(); }} />}
            {view.notes.length === 0 && work.length === 0 ? (
              !adding && <p className="empty">{NOTES_EMPTY}</p>
            ) : list.length === 0 && work.length === 0 ? (
              <p className="empty">{NOTES_NONE_MATCH}</p>
            ) : (
              <ol className="notes-list">
                {list.map((n, i) => (
                  <li key={n.id} className={newer.has(n.id) ? "replaced" : undefined}>
                    <span className="serial">{i + 1}</span>
                    {editing === n.id ? (
                      <NoteForm note={n} tags={n.tags} goals={goals} onClose={() => setEditing(undefined)} onSave={async (f) => { await changeProjectNote(projectId, n.id, f); again(); }} />
                    ) : (
                      <div className="note-body">
                        <p className="note-text">{n.text}</p>
                        {n.words && <p className="note-words">In your words: “{n.words}”</p>}
                        {newer.has(n.id) && (
                          <p className="note-link"><span className="note-kind">Replaced</span> Now: {newer.get(n.id)!.map(textOf).join("; ")}</p>
                        )}
                        {replaced && n.replaces && (
                          <p className="note-link muted">Replaces: {textOf(n.replaces) ?? "a note since removed"}</p>
                        )}
                        <p className="note-facts">
                          {n.tags.map((t) => <button type="button" key={t} className="note-tag" aria-pressed={chosen.includes(t)} onClick={() => toggle(t)}>{t}</button>)}
                          {n.goal && (goalTitle(n.goal)
                            ? <button type="button" className="linkbtn" title="Open this goal" onClick={() => onOpenGoal(n.goal!)}>{goalTitle(n.goal)}</button>
                            : <span className="muted">{n.goal} (no longer in the plan)</span>)}
                          {n.updated && <span className="muted">{n.updated.by === "Developer" ? "You" : "Your AI"}, {new Date(n.updated.at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>}
                          <span className="note-actions">
                            <button type="button" className="linkbtn" onClick={() => { setEditing(n.id); setAdding(false); setRemoving(undefined); }}>Edit</button>
                            <button type="button" className="linkbtn" onClick={() => setRemoving(n.id)}>Remove</button>
                          </span>
                        </p>
                        {removing === n.id && (
                          <div className="confirm" role="group" aria-label="Remove this note?">
                            <span>Remove this note?</span>
                            <button type="button" className="btn small" onClick={() => void remove(n.id)}>Remove</button>
                            <button type="button" className="btn ghost small" onClick={() => setRemoving(undefined)}>Keep</button>
                            {error && <span className="error" role="alert">{error}</span>}
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                ))}
                {work.map((w, i) => (
                  <li key={`${w.goal}/${w.id}`}>
                    <span className="serial">{list.length + i + 1}</span>
                    <div className="note-body">
                      <p className="note-text">{w.text}</p>
                      <p className="note-facts">
                        <span className="note-kind">{w.kind === "Task" ? `Task · ${w.state}` : "Decision"}</span>
                        {w.tags.map((t) => <button type="button" key={t} className="note-tag" aria-pressed={chosen.includes(t)} onClick={() => toggle(t)}>{t}</button>)}
                        <button type="button" className="linkbtn" title="Open this goal" onClick={() => onOpenGoal(w.goal)}>{w.goalTitle}</button>
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
