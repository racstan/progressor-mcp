// "Setup incomplete" and the Set up button (routes/setup.ts, setupFolder.ts): a project whose folder is
// missing the hooks or the note to the AI gets the same changes `init` makes, shown first, then applied.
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

/** One project's banner (its page) or Home's "Set up all" (several): a button, then the preview, then Apply. */
export function SetupBanner({ items, all = false, onDone, toast }: { items: SetupProject[]; all?: boolean; onDone: () => void; toast: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (items.length === 0) return null;
  const label = all ? "Set up all" : "Set up";
  const apply = async () => {
    setBusy(true);
    try {
      await post(all ? "/api/setup" : `/api/projects/${encodeURIComponent(items[0]!.id)}/setup`);
      toast(all ? `Set up ${items.length} project${items.length === 1 ? "" : "s"}.` : `${items[0]!.name} is set up.`);
      setOpen(false);
      onDone();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="setup-banner" aria-label="Setup incomplete">
      <div className="setup-head">
        <b>Setup incomplete</b>
        <span className="quiet">
          {all ? `${items.length} project${items.length === 1 ? " is" : "s are"} missing the hooks or the note to your AI.` : "This project's folder is missing the hooks or the note to your AI, so your messages reach it late."}
        </span>
        {!open && <button className="btn small" onClick={() => setOpen(true)}>{label}</button>}
      </div>
      {open && (
        <>
          <p className="quiet">Set up will make these changes, the same as <code>init</code>. Nothing else is touched.</p>
          <Preview items={items} />
          <div className="phone-actions">
            <button className="btn small" disabled={busy} onClick={() => void apply()}>{busy ? "Setting up…" : `Apply: ${label}`}</button>
            <button className="btn ghost small" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </>
      )}
    </section>
  );
}
