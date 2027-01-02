// What is running: Progressor itself with the AI chats connected to it, and any process started apart
// from it (a `progressor-mcp dashboard` command, a chat with a server of its own), each with a Stop
// button behind a confirm.
import { useState } from "react";
import { type InfoView, type ServersView, stopServer } from "./data.js";
import { Loading } from "./Loading.js";
import { runningList } from "./runningList.js";

type Server = ServersView["servers"][number];

const megabytes = (bytes: number) => `${Math.round(bytes / 1_048_576)} MB`;

function age(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.floor(hours / 24)} d ago`;
}

const workingOn = (s: Server) => (s.goals.length > 0 ? `Working on: ${s.goals.map((g) => g.title).join(", ")}` : "Not working on a goal");

const processName = (s: Server) => (s.kind === "background" ? "Progressor" : s.name);

function confirmText(s: Server, chats: number, others: number): string {
  const what =
    s.kind === "background"
      ? `Stop Progressor?${chats > 0 ? ` ${chats === 1 ? "The AI chat" : `The ${chats} AI chats`} connected to it ${chats === 1 ? "loses" : "lose"} Progressor until it starts again.` : ""} If it starts at login, it starts again next time you log in.`
      : s.kind === "dashboard"
      ? `Stop the dashboard command for ${s.root}?`
      : `Stop the Progressor server for ${s.name}? That AI chat loses Progressor until it starts again.`;
  if (!s.serving) return what;
  return others > 0
    ? `${what}\n\nThis one serves the dashboard; another running Progressor takes it over within a few seconds.`
    : `${what}\n\nThis is the only one running, so the dashboard goes away until Progressor starts again.`;
}

export function ServersPanel({ servers, hub, reload, toast }: {
  servers: ServersView | "unsupported" | undefined;
  /** The process serving this page, as /api/info describes it. */
  hub: InfoView | undefined;
  reload: () => void;
  toast: (m: string) => void;
}) {
  const [stopping, setStopping] = useState<Set<number>>(new Set());
  if (servers === "unsupported")
    return (
      <section>
        <p className="empty">
          This page is served by an older Progressor{hub?.version ? ` (${hub.version})` : ""}, which cannot list servers. Close that
          process and a newer one takes the dashboard over within a few seconds: end any <code>progressor-mcp dashboard</code> command
          you left running, and restart the Claude Code conversations that started before you updated.
        </p>
      </section>
    );
  const list = runningList(servers?.servers ?? []);
  const stop = async (s: Server, chats: number) => {
    if (!confirm(confirmText(s, chats, list.length - 1))) return;
    try {
      await stopServer(s.pid);
      setStopping((prev) => new Set(prev).add(s.pid));
      toast(`Asked ${processName(s)} to stop.`);
      setTimeout(reload, 1500);
    } catch (e) {
      toast(`Could not stop it: ${(e as Error).message}`);
    }
  };
  return (
    <section>
      {!servers && <Loading size="inline" label="Looking for what is running" />}
      {servers && list.length === 0 && <p className="empty">Nothing is running.</p>}
      {list.map(({ process: s, chats }) => (
        <div key={s.pid} className={`server ${stopping.has(s.pid) ? "stopping" : ""}`}>
          <div className="server-head">
            <b>{processName(s)}</b>
            <span className="sp" />
            <button className="stop" disabled={stopping.has(s.pid)} onClick={() => void stop(s, chats.length)} aria-label={`Stop ${processName(s)}`}>
              {stopping.has(s.pid) ? "Stopping…" : "Stop"}
            </button>
          </div>
          <div className="server-meta" title={`${s.root} · pid ${s.pid}`}>
            <span>{s.kind === "background" ? "The dashboard and every AI chat, for all your projects" : s.kind === "dashboard" ? "Dashboard command" : workingOn(s)}</span>
            <span>{megabytes(s.memory)}</span>
            <span title={new Date(s.startedAt).toLocaleString()}>started {age(s.startedAt)}</span>
          </div>
          {chats.length > 0 && (
            <>
              <p className="server-chats-title">{chats.length} AI {chats.length === 1 ? "chat" : "chats"} connected, with no process of {chats.length === 1 ? "its" : "their"} own</p>
              <ol className="server-chats">
                {chats.map((c) => (
                  <li key={c.session} title={c.root}>
                    <b>{c.name}</b> <span>{workingOn(c)} · connected {age(c.startedAt)}</span>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      ))}
    </section>
  );
}
