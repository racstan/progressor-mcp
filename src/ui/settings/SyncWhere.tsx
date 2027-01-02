// Settings › Connections › Sync: where the plans are kept for all computers: a folder a cloud app syncs, or a GitHub repository.
import { useState } from "react";
import type { SyncView } from "../../dashboard/routes/sync.js";

export function SyncWhere({ shown, busy, choose }: { shown: SyncView; busy: boolean; choose: (folder: string) => void }) {
  const [typed, setTyped] = useState("");
  const inUse = (path: string) => shown.folder.startsWith(path);
  return (
    <>
      <p className="quiet">
        Pick a folder that an app such as Dropbox, OneDrive, MEGA, Proton Drive or Syncthing keeps on all your computers. Progressor makes a{" "}
        <code>Progressor plans</code> folder in it. Pick the same one on each computer.
      </p>
      {shown.places.length > 0 ? (
        <ol className="sync-projects numbered">
          {shown.places.map((p) => (
            <li key={p.path}>
              <b>{p.name}</b>
              {inUse(p.path) ? " · in use now" : p.used ? " · your plans are here" : ""}
              <br />
              <small>{p.path}</small>
              <br />
              {inUse(p.path) ? null : (
                <button type="button" disabled={busy} onClick={() => choose(p.path)}>
                  Use {p.name}
                </button>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="quiet">No such app was found on this computer. Install one first, or give the folder below.</p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.trim()) choose(typed.trim());
        }}
      >
        <label>
          Another folder{" "}
          <input type="text" value={typed} placeholder="Its full path" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
        </label>{" "}
        <button type="submit" disabled={busy || !typed.trim()}>
          Use this folder
        </button>
      </form>
      {shown.enabled && !shown.folder ? null : (
        <p className="quiet">
          Prefer a private GitHub repository? Ask your AI: <i>“Sync my plans through GitHub.”</i> It runs <code>npx progressor-mcp sync connect</code>.
        </p>
      )}
    </>
  );
}
