// The optional Set up hint (routes/setup.ts, setupFolder.ts): a project whose folder is missing the hooks or
// the note to the AI can get the same changes `init` makes, shown first, then applied, or be ignored.
import { useCallback, useEffect, useState } from "react";

export interface SetupChange {
  file: string;
  what: string;
}
export interface SetupProject {
  id: string;
  name: string;
  /** The project's folder, shown to tell projects with the same name apart. */
  root: string;
  changes: SetupChange[];
}

/** The projects that need Set up, read again when the plan changes or the page is focused. */
export function useSetupNeeds(): { needs: Map<string, SetupProject>; reload: () => void } {
  const [list, setList] = useState<SetupProject[]>([]);
  const reload = useCallback(() => {
    void fetch("/api/setup")
      .then((r) => r.json() as Promise<{ projects: SetupProject[]; scanning?: boolean }>)
      .then((v) => {
        setList(v.projects ?? []);
        // the first reading of every project's folder is still going: ask again shortly
        if (v.scanning) setTimeout(reload, 1500);
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    reload();
    const again = () => document.visibilityState === "visible" && reload();
    document.addEventListener("visibilitychange", again);
    const timer = setInterval(again, 30_000);
    return () => {
      document.removeEventListener("visibilitychange", again);
      clearInterval(timer);
    };
  }, [reload]);
  return { needs: new Map(list.map((p) => [p.id, p])), reload };
}

const post = async (path: string): Promise<void> => {
  const res = await fetch(path, { method: "POST", headers: { "x-progressor": "setup", "content-type": "application/json" }, body: "{}" });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Set up did not work.");
};

function Preview({ items }: { items: SetupProject[] }) {
  // Projects with the same name show their folder too.
  const same = (p: SetupProject) => items.filter((o) => o.name === p.name).length > 1;
  return (
    <ul className="setup-changes">
      {items.map((p) => (
        <li key={p.id}>
          {(items.length > 1 || same(p)) && <b>{p.name}</b>}
          {same(p) && <span className="quiet"> ({p.root})</span>}
          <ul>{p.changes.map((c) => <li key={c.file}><code>{c.file}</code>: {c.what}</li>)}</ul>
        </li>
      ))}
    </ul>
  );
}

/** A project page's quiet, optional hint (Set up is never needed: the AI reads the plan through Progressor
 * either way): Set up shows the changes first, Ignore hides the hint for that project (Settings › Folder setup undoes it). */
export function SetupHint({ item, onDone, toast }: { item: SetupProject; onDone: () => void; toast: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (path: string, done: string) => {
    setBusy(true);
    try {
      await post(path);
      toast(done);
      setOpen(false);
      onDone();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const base = `/api/projects/${encodeURIComponent(item.id)}/setup`;
  return (
    <section className="setup-hint" aria-label="Optional setup">
      <div className="setup-head">
        <span className="quiet">Optional: set up this folder so your AI gets the plan and your messages a little sooner.</span>
        {!open && <button className="btn ghost small" onClick={() => setOpen(true)}>Set up</button>}
        {!open && <button className="btn ghost small" disabled={busy} onClick={() => void run(`${base}/ignore`, `Won't suggest Set up for ${item.name} again.`)}>Ignore</button>}
      </div>
      {open && (
        <>
          <p className="quiet">Set up will make these changes, the same as <code>init</code>. Nothing else is touched.</p>
          <Preview items={[item]} />
          <div className="phone-actions">
            <button className="btn small" disabled={busy} onClick={() => void run(base, `${item.name} is set up.`)}>{busy ? "Setting up…" : "Apply"}</button>
            <button className="btn ghost small" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </>
      )}
    </section>
  );
}

/** Settings › Folder setup: the projects whose Set up hint was ignored, each with Show again. */
export function IgnoredSetups() {
  const [items, setItems] = useState<SetupProject[] | undefined>();
  const load = useCallback(() => {
    void fetch("/api/setup").then((r) => r.json() as Promise<{ ignored?: SetupProject[] }>).then((v) => setItems(v.ignored ?? [])).catch(() => setItems([]));
  }, []);
  useEffect(load, [load]);
  if (!items) return <p className="quiet">Loading…</p>;
  if (items.length === 0) return <p className="quiet">No project's Set up hint is ignored.</p>;
  return (
    <ul className="setup-changes">
      {items.map((p) => (
        <li key={p.id}>
          <b>{p.name}</b> <span className="quiet">({p.root})</span>{" "}
          <button className="btn ghost small" onClick={() => void post(`/api/projects/${encodeURIComponent(p.id)}/setup/unignore`).then(load)}>Show again</button>
        </li>
      ))}
    </ul>
  );
}

/** Show again for every ignored project ("Reset this section"). */
export async function showAllSetups(): Promise<void> {
  const v = (await fetch("/api/setup").then((r) => r.json())) as { ignored?: SetupProject[] };
  for (const p of v.ignored ?? []) await post(`/api/projects/${encodeURIComponent(p.id)}/setup/unignore`);
}
