// Settings › Notifications › Webhooks (webhooks.ts, routes/webhooks.ts): the web addresses Progressor posts a signed
// JSON message to when something happens, which events go to each, its secret, and "Send a test".
// Nothing is sent until an address is added; the Webhooks feature (Settings › Features) switches it off.
import { useEffect, useState } from "react";
import { getJson } from "../data.js";
import type { SettingsContext, SettingsSection } from "./types.js";

type EventId = "goalFinished" | "taskStarted" | "question" | "checkFailed" | "handTest";
interface Hook {
  id: string;
  url: string;
  secret: string;
  events: Record<EventId, boolean>;
}
interface View {
  enabled: boolean;
  hooks: Hook[];
}

/** Each event, as Settings names it, with its name in the message. */
export const WEBHOOK_EVENT_LABELS: [EventId, string, string][] = [
  ["goalFinished", "A goal is finished", "goal.finished"],
  ["taskStarted", "A Task is started", "task.started"],
  ["question", "Your AI has a question waiting", "question.waiting"],
  ["checkFailed", "CI checks failed", "check.failed"],
  ["handTest", "A manual test needs you", "manual_test.waiting"],
];

async function call(path: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const res = await fetch(path, { method: "POST", headers: { "x-progressor": "webhooks", "content-type": "application/json" }, body: JSON.stringify(body) });
    return { ok: res.ok, data: ((await res.json().catch(() => ({}))) as Record<string, unknown>) ?? {} };
  } catch {
    return { ok: false, data: { error: "The dashboard could not be reached." } };
  }
}

function HookCard({ hook, set, toast }: { hook: Hook; set: (v: View) => void; toast: (t: string) => void }) {
  const [url, setUrl] = useState(hook.url);
  const [shown, setShown] = useState(false);
  const [result, setResult] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => setUrl(hook.url), [hook.url]);
  const change = async (path: string, body: Record<string, unknown>) => {
    const r = await call(path, { id: hook.id, ...body });
    if (r.ok) set(r.data as unknown as View);
    else toast(String(r.data.error ?? "That did not work."));
    return r.ok;
  };
  const test = async () => {
    setBusy(true);
    setResult(undefined);
    const r = await call("/api/webhooks/test", { id: hook.id });
    setBusy(false);
    setResult(r.ok ? "Test sent: the address answered OK." : `Not sent. ${String(r.data.error ?? "")}`.trim());
  };
  return (
    <div className="webhook" aria-label={`Webhook ${hook.url}`}>
      <label className="phone-field">
        <span>Address</span>
        <input className="picker" value={url} onChange={(e) => setUrl(e.target.value)}
          onBlur={() => url.trim() && url.trim() !== hook.url && void change("/api/webhooks/update", { url: url.trim() })} />
      </label>
      <h4>Send it when</h4>
      {WEBHOOK_EVENT_LABELS.map(([key, label, name]) => (
        <label key={key} className="option">
          <input type="checkbox" checked={hook.events[key]} onChange={(e) => void change("/api/webhooks/update", { events: { [key]: e.target.checked } })} />
          <span><b>{label}</b><small><code>{name}</code></small></span>
        </label>
      ))}
      <div className="phone-field">
        <span>Secret, for checking the <code>X-Progressor-Signature-256</code> header</span>
        <div className="phone-address-row">
          <code>{shown ? hook.secret : "•".repeat(24)}</code>
          <button className="btn ghost small" onClick={() => setShown(!shown)}>{shown ? "Hide" : "Show"}</button>
          <button className="btn ghost small" onClick={() => void navigator.clipboard?.writeText(hook.secret).then(() => toast("Secret copied."))}>Copy</button>
        </div>
      </div>
      <div className="phone-actions">
        <button className="btn small" disabled={busy} onClick={() => void test()}>{busy ? "Sending…" : "Send a test"}</button>
        <button className="btn ghost small" onClick={() => confirm("Make a new secret? The receiver must be given the new one, or it will reject the messages.") && void change("/api/webhooks/new-secret", {})}>Make a new secret</button>
        <button className="btn ghost small" onClick={() => confirm(`Stop sending to ${hook.url}?`) && void change("/api/webhooks/remove", {})}>Remove</button>
      </div>
      {result && <p className="quiet" role="status">{result}</p>}
    </div>
  );
}

function Webhooks({ ctx }: { ctx: SettingsContext }) {
  const [view, setView] = useState<View | null>();
  const [url, setUrl] = useState("");
  const featureOff = ctx.computer?.settings.features?.webhooks === false;
  useEffect(() => {
    let gone = false;
    void getJson<View>("/api/webhooks").then((v) => !gone && setView(v ?? null));
    return () => {
      gone = true;
    };
  }, [ctx.computer]);
  if (view === null) return <p className="muted">Webhooks need a newer dashboard, and can only be set up on the computer that runs Progressor.</p>;
  if (view === undefined) return <p className="quiet">Loading…</p>;
  const add = async () => {
    const r = await call("/api/webhooks/add", { url: url.trim() });
    if (!r.ok) return ctx.toast(String(r.data.error ?? "That address could not be added."));
    setView(r.data as unknown as View);
    setUrl("");
  };
  return (
    <div className="webhooks">
      <p className="hint">
        Progressor posts a small signed JSON message to each address below when something happens, so Slack, n8n, Zapier or your own script can
        react. Nothing is sent until you add an address. How to check the signature, with Slack and n8n examples:{" "}
        <a href="https://github.com/racstan/progressor-mcp/blob/main/docs/webhooks.md" target="_blank" rel="noreferrer">the webhooks guide</a>.
      </p>
      {featureOff && <p className="phone-warning" role="note">Webhooks are switched off under Features, so nothing is sent.</p>}
      {view.hooks.map((h) => <HookCard key={h.id} hook={h} set={setView} toast={ctx.toast} />)}
      <form className="phone-actions webhook-add" onSubmit={(e) => { e.preventDefault(); if (url.trim()) void add(); }}>
        <input className="picker" aria-label="New webhook address" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button className="btn small" type="submit" disabled={!url.trim()}>Add address</button>
      </form>
    </div>
  );
}

export const webhooksSection: SettingsSection = {
  id: "webhooks",
  group: "notifications", feature: "webhooks",
  title: "Webhooks",
  Component: Webhooks,
  reset: (ctx) => (ctx.computer === null ? undefined : ctx.resetComputer("webhooks")),
};
