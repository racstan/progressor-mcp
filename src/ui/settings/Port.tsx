// "Port" on the Advanced page of Settings: the port Progressor answers on, for the dashboard and every AI
// app (src/port.ts). After a change this page opens at the new address, with its look carried along, and
// what still uses the old one is listed, with a button to move it (src/addresses.ts).
import { useEffect, useState } from "react";
import { type PortView, changePort, getJson, movePortUses } from "../data.js";
import type { SettingsContext, SettingsSection } from "./types.js";

const names = (list: string[]) => (list.length > 6 ? `${list.slice(0, 5).join(", ")} and ${list.length - 5} more` : list.join(", "));

function Port({ ctx }: { ctx: SettingsContext }) {
  const [view, setView] = useState<PortView>();
  const [text, setText] = useState<string>();
  const [busy, setBusy] = useState<"port" | "move">();
  const [note, setNote] = useState<{ bad: boolean; text: string }>();
  useEffect(() => {
    void getJson<PortView>("/api/port").then((v) => v && setView(v));
  }, []);
  if (!view?.port) return <p className="muted">Loading…</p>;
  const typed = text ?? String(view.port);
  const change = async (port: number) => {
    setBusy("port");
    setNote(undefined);
    try {
      await changePort(port);
    } catch (e) {
      setNote({ bad: true, text: (e as Error).message });
      setBusy(undefined);
    }
  };
  const move = async () => {
    if (!confirm("Put the new address in your AI apps' and projects' settings? Files kept in git will show up as changed.")) return;
    setBusy("move");
    try {
      const { moved, failed, view: next } = await movePortUses();
      setView(next);
      setNote({
        bad: failed.length > 0,
        text: `${moved} moved. Restart your AI apps to use the new address.${failed.length > 0 ? ` Not moved, and still working at the old address: ${failed.join(" ")}` : ""}`,
      });
    } catch (e) {
      ctx.toast((e as Error).message);
    }
    setBusy(undefined);
  };
  const locked = view.forced || !view.here;
  const used = view.others.filter((o) => o.usedBy.length > 0);
  return (
    <div className="port-setting">
      <p>Progressor runs at <code>http://localhost:{view.port}</code>, for this dashboard and your AI apps.</p>
      <form
        className="port-form"
        onSubmit={(e) => {
          e.preventDefault();
          void change(Number(typed));
        }}
      >
        <label>
          Port <input type="number" min={1024} max={65535} value={typed} disabled={locked || !!busy} onChange={(e) => setText(e.target.value)} />
        </label>
        <button type="submit" className="btn small" disabled={locked || !!busy || typed === String(view.port) || typed === ""}>{busy === "port" ? "Changing…" : "Change port"}</button>
        {view.suggestion && !locked && (
          <button type="button" className="btn ghost small" disabled={!!busy} onClick={() => setText(String(view.suggestion))}>Suggest a free one</button>
        )}
      </form>
      {view.forced && view.here && <p className="muted">The PROGRESSOR_PORT environment variable sets the port on this computer, so it can't be changed here.</p>}
      {!view.here && <p className="muted">You are on another device. This can only be changed on the computer that runs Progressor.</p>}
      {!locked && <p className="muted">Your AI apps keep working after a change. Phones, tablets and bookmarks need the new address.</p>}
      {used.map((o) => (
        <p key={o.port} className="port-old">
          {o.answering ? (
            <>Also answering at port <code>{o.port}</code>, because this still connects there: {names(o.usedBy)}.</>
          ) : (
            <><b>Another program uses port <code>{o.port}</code>,</b> so this can't reach Progressor there: {names(o.usedBy)}.</>
          )}
        </p>
      ))}
      {used.length > 0 && (
        <button className="btn ghost small" disabled={!!busy} onClick={() => void move()}>{busy === "move" ? "Moving…" : `Move them to port ${view.port}`}</button>
      )}
      {note && <p className={note.bad ? "switch-note failed" : "switch-note done"} role={note.bad ? "alert" : "status"}>{note.text}</p>}
    </div>
  );
}

export const portSection: SettingsSection = {
  id: "port",
  group: "advanced",
  title: "Port",
  Component: Port,
  reset: () => undefined,
  // other programs and AI apps depend on it, so "Reset all settings" leaves it
  resettable: false,
};
