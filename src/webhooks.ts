// Webhooks: Progressor posts a small signed JSON message to the web addresses set in Settings ›
// Webhooks when something happens (a goal finished, a Task started, a question waiting, CI checks
// failed, a manual test waiting), so Slack, n8n, Zapier or a script can react. Nothing is sent until an
// address is set, and the Webhooks feature (Settings › Features) switches it all off.
//
// What is sent: POST, content-type application/json, a body like
//   { "event": "goal.finished", "id": "<delivery id>", "sentAt": "...", "text": "A goal is finished: ...",
//     "project": { "id", "name" }, "goal": { "id", "title", "url" }, "task"?: { "id", "title" } }
// with these headers:
//   X-Progressor-Event          the event's name, as in the body
//   X-Progressor-Delivery       a UUID, the same on every try of one delivery, so a repeat can be dropped
//   X-Progressor-Signature-256  "sha256=" + hex HMAC-SHA256 of the raw body with the address's secret
//                               (the same scheme as GitHub's webhooks)
//
// Like phone notifications (ntfy.ts), only the dashboard's hub sends, a moment after the plan changes,
// from the same diff (events.ts), and a ledger next to settings.json stops a repeat when a newer hub
// takes over. Each request runs in a short-lived child process (childFetch.ts), so the long-lived process
// never loads DNS or TLS (memory rule s11). A failed try (network error, 408, 429 or 5xx) is tried again
// after 2, 10 and 30 seconds; any other answer is final.
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fetchInChild } from "./childFetch.js";
import type { EventKind, PlanEvent } from "./events.js";
import { withLock } from "./lock.js";

/** The events an address can get, in the order Settings shows them. */
export const WEBHOOK_EVENTS = ["goalFinished", "taskStarted", "question", "checkFailed", "handTest"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/** Each event's name in the body and the X-Progressor-Event header. */
export const EVENT_NAMES: Record<WebhookEvent, string> = {
  goalFinished: "goal.finished",
  taskStarted: "task.started",
  question: "question.waiting",
  checkFailed: "check.failed",
  handTest: "manual_test.waiting",
};

export interface Webhook {
  id: string;
  url: string;
  /** For the signature; made by Progressor, 48 hex characters. */
  secret: string;
  events: Record<WebhookEvent, boolean>;
}

export interface WebhookSettings {
  /** False only while the Webhooks feature is switched off. */
  enabled: boolean;
  hooks: Webhook[];
}

/** At most this many addresses. */
export const MAX_HOOKS = 10;
/** How many sent keys the ledger keeps. */
export const LEDGER_KEEP = 1000;
/** The waits before each try after the first. */
export const RETRY_DELAYS_MS = [2_000, 10_000, 30_000];

/** Only http and https: an address on this computer's network (n8n at home) is allowed, file: and the like never. */
export function isWebhookUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (u.protocol === "https:" || u.protocol === "http:") && u.hostname !== "";
  } catch {
    return false;
  }
}

export const newSecret = (): string => randomBytes(24).toString("hex");

/** A new address with its own secret and every event switched on. */
export function newWebhook(url: string): Webhook {
  return { id: randomBytes(4).toString("hex"), url, secret: newSecret(), events: Object.fromEntries(WEBHOOK_EVENTS.map((e) => [e, true])) as Webhook["events"] };
}

export const signature = (secret: string, body: string): string => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

const trim = (s: string) => s.replace(/\/+$/, "");
const goalUrl = (dashboardUrl: string, projectId: string, goalId: string) =>
  `${trim(dashboardUrl)}/?project=${encodeURIComponent(projectId)}#/goal/${encodeURIComponent(goalId)}`;

export interface WebhookPayload {
  event: string;
  sentAt: string;
  text: string;
  project?: { id: string; name: string };
  goal?: { id: string; title: string; url: string };
  task?: { id: string; title: string };
}

/** The line of text for each event, which Slack and chat tools show as it is. */
function textFor(event: PlanEvent): string {
  const where = `"${event.goal.title}" in ${event.project.name}`;
  switch (event.kind) {
    case "goalFinished":
      return `A goal is finished: ${where}.`;
    case "taskStarted":
      return `Task started: "${event.task?.title ?? "a Task"}" in ${where}.`;
    case "question":
      return `Your AI has a question waiting for you in ${where}.`;
    case "checkFailed":
      return `CI checks failed for ${where}.`;
    case "handTest":
      return `Something is ready to try by hand in ${where}.`;
    default:
      return `Something happened in ${where}.`;
  }
}

const isWebhookEvent = (kind: EventKind): kind is WebhookEvent => (WEBHOOK_EVENTS as readonly string[]).includes(kind);

export function webhookPayload(event: PlanEvent, dashboardUrl: string, now: Date = new Date()): WebhookPayload {
  return {
    event: isWebhookEvent(event.kind) ? EVENT_NAMES[event.kind] : event.kind,
    sentAt: now.toISOString(),
    text: textFor(event),
    project: event.project,
    goal: { ...event.goal, url: goalUrl(dashboardUrl, event.project.id, event.goal.id) },
    ...(event.task ? { task: event.task } : {}),
  };
}

export type Sleep = (ms: number) => Promise<void>;
export type PostFn = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number }>;

export interface DeliverOptions {
  sleep?: Sleep;
  /** How requests are made; a short-lived child process when left out. */
  post?: PostFn;
  /** How many tries at most; 1 + the retries when left out. */
  tries?: number;
}

export interface Delivered {
  ok: boolean;
  attempts: number;
  status?: number;
  /** What went wrong, in plain words. */
  error?: string;
}

const realSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms).unref());
const childPost: PostFn = (url, init) => fetchInChild(url, { ...init, redirect: "error", timeoutMs: 10_000 });
const worthRetrying = (status: number) => status === 408 || status === 429 || status >= 500;

/** Posts one payload to one address, trying again after a failure; never throws. */
export async function deliver(hook: Webhook, payload: WebhookPayload, options: DeliverOptions = {}): Promise<Delivered> {
  const sleep = options.sleep ?? realSleep;
  const post = options.post ?? childPost;
  const id = randomUUID();
  const { event, ...rest } = payload;
  const body = JSON.stringify({ event, id, ...rest });
  const headers = {
    "content-type": "application/json",
    "user-agent": "Progressor-Webhooks",
    "x-progressor-event": payload.event,
    "x-progressor-delivery": id,
    "x-progressor-signature-256": signature(hook.secret, body),
  };
  let last: Delivered = { ok: false, attempts: 0 };
  for (let attempt = 1; attempt <= Math.min(options.tries ?? Infinity, RETRY_DELAYS_MS.length + 1); attempt++) {
    if (attempt > 1) await sleep(RETRY_DELAYS_MS[attempt - 2]!);
    try {
      const res = await post(hook.url, { method: "POST", headers, body });
      if (res.status >= 200 && res.status < 300) return { ok: true, attempts: attempt, status: res.status };
      last = { ok: false, attempts: attempt, status: res.status, error: `The address answered ${res.status}.` };
      if (!worthRetrying(res.status)) return last;
    } catch {
      last = { ok: false, attempts: attempt, error: "Could not reach the address." };
    }
  }
  return last;
}

/** The "Send a test" button: sent whatever the event switches say. */
export function sendTestWebhook(hook: Webhook, dashboardUrl: string, options: DeliverOptions = {}): Promise<Delivered> {
  return deliver(hook, { event: "test", sentAt: new Date().toISOString(), text: `A test from Progressor. It works: this address will get a message when something happens. ${trim(dashboardUrl)}/` }, options);
}

/** The ledger of what was sent, next to settings.json. */
export const webhookLedgerFor = (settingsFile: string) => join(dirname(settingsFile), "webhooks-sent.json");

function readLedger(file: string): string[] {
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return Array.isArray(data) ? data.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

function writeLedger(file: string, keys: string[]): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(keys.slice(-LEDGER_KEEP))}\n`);
    renameSync(tmp, file);
  } catch {
    // a ledger that cannot be written only risks a repeated message
  }
}

/**
 * Sends each address the new events switched on for it, each once (the ledger). Gives how many went out.
 * Addresses are sent to one after another, so one slow address delays the others by its retries only.
 */
export async function sendWebhooks(settingsFile: string, settings: WebhookSettings, events: readonly PlanEvent[], dashboardUrl: string, options: DeliverOptions = {}): Promise<number> {
  if (!settings.enabled || settings.hooks.length === 0 || events.length === 0) return 0;
  const file = webhookLedgerFor(settingsFile);
  const dir = dirname(file);
  let sent = 0;
  for (const hook of settings.hooks) {
    for (const event of events) {
      if (!isWebhookEvent(event.kind) || !hook.events[event.kind]) continue;
      const key = `${hook.id}/${event.key}`;
      if (withLock(dir, () => readLedger(file)).includes(key)) continue;
      // written first: a slow retry must not let a newer hub send the same event meanwhile
      withLock(dir, () => writeLedger(file, [...readLedger(file), key]));
      if ((await deliver(hook, webhookPayload(event, dashboardUrl), options)).ok) sent++;
    }
  }
  return sent;
}
