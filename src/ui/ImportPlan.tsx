// "Import a plan" on a project's Board (importPlan.ts, routes/import.ts): goals and tasks already planned
// in Spec Kit, Taskmaster or a tasks.md checklist, shown first as a preview, then added with one click.
// Your AI can do the same with its import_plan tool; this button is only for when you want to.
import { useEffect, useState } from "react";

interface Preview {
  source: "spec-kit" | "taskmaster" | "tasks.md";
  from: string;
  goals: { title: string; tasks: { title: string; done: boolean }[]; waitsOn?: string[] }[];
  skipped: { title: string; reason: string }[];
}
interface View {
  found: string[];
  preview?: Preview;
  error?: string;
}

const SOURCE: Record<Preview["source"], string> = { "spec-kit": "Spec Kit", taskmaster: "Taskmaster", "tasks.md": "a tasks.md checklist" };

export function ImportPlan({ projectId, toast }: { projectId: string; toast: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [view, setView] = useState<View>();
  const [busy, setBusy] = useState(false);
  const base = `/api/projects/${encodeURIComponent(projectId)}/import`;

  useEffect(() => {
    if (!open) return;
    let gone = false;
    setView(undefined);
    void fetch(from ? `${base}?from=${encodeURIComponent(from)}` : base)
      .then((r) => r.json() as Promise<View>)
      .then((v) => !gone && setView(v))
      .catch(() => !gone && setView({ found: [], error: "The dashboard could not be reached." }));
    return () => {
      gone = true;
    };
  }, [open, from, base]);

  const add = async () => {
    if (!view?.preview) return;
    setBusy(true);
    try {
      const res = await fetch(base, { method: "POST", headers: { "x-progressor": "import", "content-type": "application/json" }, body: JSON.stringify({ from: view.preview.from }) });
      const body = (await res.json().catch(() => ({}))) as { added?: string[]; skipped?: unknown[]; error?: string };
      if (!res.ok) return toast(body.error ?? "The plan could not be imported.");
      const n = body.added?.length ?? 0;
      toast(n ? `Added ${n} goal${n === 1 ? "" : "s"} from ${view.preview.from}.` : "Nothing new to add: those goals are already in the plan.");
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  if (!open)
    return (
      <button className="btn ghost small import-open" onClick={() => setOpen(true)} title="Add goals planned in Spec Kit, Taskmaster or a tasks.md">
        Import a plan
      </button>
    );
  const p = view?.preview;
  return (
    <section className="import-plan" aria-label="Import a plan">
      <h2>Import a plan</h2>
      <p className="quiet">Goals and tasks from GitHub's Spec Kit (<code>specs/</code>), Taskmaster (<code>.taskmaster/tasks/tasks.json</code>) or a <code>tasks.md</code> checklist in this project. You see what would be added first.</p>
      <form className="phone-actions" onSubmit={(e) => e.preventDefault()}>
        <input className="picker" list="import-found" aria-label="File or folder to import" placeholder={view?.found[0] ?? "tasks.md"} value={from} onChange={(e) => setFrom(e.target.value)} />
        <datalist id="import-found">{view?.found.map((f) => <option key={f} value={f} />)}</datalist>
      </form>
      {!view ? (
        <p className="quiet">Looking…</p>
      ) : view.error ? (
        <p className="phone-problem" role="alert">{view.error}</p>
      ) : !p ? (
        <p className="quiet">No Spec Kit, Taskmaster or tasks.md plan found in this project. Type the file or folder to import.</p>
      ) : (
        <>
          <p><b>From {p.from}</b> ({SOURCE[p.source]}): {p.goals.length} goal{p.goals.length === 1 ? "" : "s"}.</p>
          <ul className="import-goals">
            {p.goals.map((g) => {
              const done = g.tasks.filter((t) => t.done).length;
              return (
                <li key={g.title}>
                  <b>{g.title}</b> <span className="quiet">· {g.tasks.length} task{g.tasks.length === 1 ? "" : "s"}{done ? `, ${done} done` : ""}{g.waitsOn?.length ? ` · waits on ${g.waitsOn.join(", ")}` : ""}</span>
                </li>
              );
            })}
          </ul>
          {p.skipped.length > 0 && <p className="quiet">Left out: {p.skipped.map((s) => `${s.title} (${s.reason})`).join("; ")}.</p>}
          <p className="quiet">Goals already in the plan are skipped.</p>
        </>
      )}
      <div className="phone-actions">
        <button className="btn small" disabled={!p || busy} onClick={() => void add()}>{busy ? "Adding…" : p ? `Add ${p.goals.length} goal${p.goals.length === 1 ? "" : "s"}` : "Add"}</button>
        <button className="btn ghost small" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </section>
  );
}
