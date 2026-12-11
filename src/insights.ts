// Opt-in usage insights: once a week, an anonymous count of what is used, so the Developer of
// Progressor learns which features people keep on. Off unless the person turns it on (Settings ›
// Features › Usage insights), and nothing is sent while the destination is empty, which it is until a
// destination is chosen for a release (INSIGHTS_DESTINATION). What is sent is only: the Progressor
// version, the operating system, the AI apps seen connecting, which features are on, and how many
// Goals and Tasks were finished in the last 7 days. Never a project name, a path or any text from a
// plan; every field is a number or one of a fixed list of IDs (insightsPayload checks each).
//
// The dashboard's hub calls maybeSendInsights about once an hour; it reads nothing while the switch is
// off or the destination empty. A send goes through a short-lived child process (childFetch.ts), so
// the long-lived process never loads networking (memory rule s11). insights.json beside the project
// list keeps when it was last sent, the apps seen since, and what was sent last.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AppId } from "./apps.js";
import { fetchInChild } from "./childFetch.js";
import { FEATURE_IDS, type FeatureId, type FeatureSwitches, featureOn } from "./features.js";

/** Where the counts go. Empty until the Developer chooses one: while it is empty nothing is ever sent. */
export const INSIGHTS_DESTINATION = "";

export const SEND_EVERY_MS = 7 * 24 * 60 * 60 * 1000;
export const RETRY_AFTER_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = SEND_EVERY_MS;

const APP_IDS: readonly AppId[] = ["claude-code", "claude-desktop", "cursor", "vscode", "windsurf", "codex", "other"];
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,30})?$/;

/** Exactly what is sent: numbers and IDs from fixed lists, nothing else. */
export interface InsightsPayload {
  /** The shape of this payload, so the receiver can tell versions apart. */
  schema: 1;
  version: string;
  os: "windows" | "macos" | "linux" | "other";
  apps: AppId[];
  features: FeatureId[];
  goalsFinished: number;
  tasksFinished: number;
}

export function osName(platform: string): InsightsPayload["os"] {
  if (platform === "win32") return "windows";
  if (platform === "darwin") return "macos";
  if (platform === "linux") return "linux";
  return "other";
}

const whole = (n: number) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
const knownApps = (apps: readonly string[]) => [...new Set(apps.filter((a): a is AppId => (APP_IDS as readonly string[]).includes(a)))].sort();

export function insightsPayload(input: {
  version: string;
  platform: string;
  apps: readonly AppId[];
  features: Partial<FeatureSwitches>;
  counts: { goals: number; tasks: number };
}): InsightsPayload {
  return {
    schema: 1,
    version: VERSION.test(input.version) ? input.version : "unknown",
    os: osName(input.platform),
    apps: knownApps(input.apps),
    features: FEATURE_IDS.filter((id) => featureOn(input.features, id)).sort(),
    goalsFinished: whole(input.counts.goals),
    tasksFinished: whole(input.counts.tasks),
  };
}

/** What the weekly counts need of a Goal and its Tasks. */
export interface CountGoal {
  status: string;
  tasks: { status: string; finishedAt?: string; updated?: { at: string } }[];
}

const FINISHED = ["done", "released"];

/** Tasks finished in the last 7 days, and finished Goals whose last Task was finished then. */
export function weeklyCounts(goals: readonly CountGoal[], now: Date): { goals: number; tasks: number } {
  const since = now.getTime() - WEEK_MS;
  const when = (t: CountGoal["tasks"][number]) => {
    const at = Date.parse(t.finishedAt ?? t.updated?.at ?? "");
    return Number.isNaN(at) ? undefined : at;
  };
  let tasks = 0;
  let done = 0;
  for (const g of goals) {
    let last: number | undefined;
    for (const t of g.tasks) {
      if (!FINISHED.includes(t.status)) continue;
      const at = when(t);
      if (at === undefined) continue;
      if (at > since && at <= now.getTime()) tasks++;
      if (last === undefined || at > last) last = at;
    }
    if (g.status === "done" && last !== undefined && last > since) done++;
  }
  return { goals: done, tasks };
}

/** An https address, or http on this computer (for testing against a local stub). Empty means none. */
export function isDestination(v: string): boolean {
  if (v === "") return true;
  try {
    const u = new URL(v);
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  } catch {
    return false;
  }
}

/** What insights.json keeps. */
export interface InsightsState {
  sentAt?: number;
  failedAt?: number;
  /** The AI apps seen connecting since the last send. */
  apps: AppId[];
  /** What was sent last, to show on Settings. */
  lastSent?: InsightsPayload;
}

export const insightsFileFor = (registryFile: string) => join(dirname(registryFile), "insights.json");

export function readInsightsState(file: string): InsightsState {
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const out: InsightsState = { apps: Array.isArray(data.apps) ? knownApps(data.apps.filter((a): a is string => typeof a === "string")) : [] };
    for (const key of ["sentAt", "failedAt"] as const) if (typeof data[key] === "number") out[key] = data[key];
    if (data.lastSent && typeof data.lastSent === "object") out.lastSent = data.lastSent as InsightsPayload;
    return out;
  } catch {
    return { apps: [] };
  }
}

function writeInsightsState(file: string, state: InsightsState): void {
  mkdirSync(dirname(file), { recursive: true });
  const text = `${JSON.stringify(state, null, 2)}\n`;
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  try {
    renameSync(tmp, file);
  } catch {
    writeFileSync(file, text);
  }
}

/** Adds the AI apps connected now to those seen since the last send; writes only when one is new. */
export function noteApps(file: string, apps: readonly string[]): void {
  const state = readInsightsState(file);
  const next = knownApps([...state.apps, ...apps]);
  if (next.length === state.apps.length) return;
  try {
    writeInsightsState(file, { ...state, apps: next });
  } catch {
    // a folder we can't write to: the apps are seen again next time
  }
}

export type InsightsPost = (url: string, body: string) => Promise<{ ok: boolean }>;

/** Posts from a short-lived child process (childFetch.ts); a redirect is refused. */
const postInChild: InsightsPost = (url, body) =>
  fetchInChild(url, { method: "POST", headers: { "content-type": "application/json" }, body, redirect: "error", timeoutMs: 10_000 });

export type InsightsResult = "off" | "no destination" | "not due" | "sent" | "failed";

/** When the next send may go, or undefined when it may go now. */
export function nextSendAt(state: InsightsState): number | undefined {
  const after = Math.max(state.sentAt !== undefined ? state.sentAt + SEND_EVERY_MS : 0, state.failedAt !== undefined ? state.failedAt + RETRY_AFTER_MS : 0);
  return after > 0 ? after : undefined;
}

/**
 * Sends the counts when the switch is on, a destination is set, and the last send is a week old (or a
 * failure a day old). Builds the payload only then, so nothing is read while it is off.
 */
export async function maybeSendInsights(opts: {
  settings: { send: boolean; destination: string };
  file: string;
  build: () => InsightsPayload;
  post?: InsightsPost;
  now?: number;
}): Promise<InsightsResult> {
  if (!opts.settings.send) return "off";
  const destination = opts.settings.destination.trim();
  if (!destination || !isDestination(destination)) return "no destination";
  const now = opts.now ?? Date.now();
  const state = readInsightsState(opts.file);
  const next = nextSendAt(state);
  if (next !== undefined && now < next) return "not due";
  const payload = opts.build();
  let ok = false;
  try {
    ok = (await (opts.post ?? postInChild)(destination, JSON.stringify(payload))).ok;
  } catch {
    ok = false;
  }
  const after = readInsightsState(opts.file);
  try {
    writeInsightsState(opts.file, ok ? { sentAt: now, apps: [], lastSent: payload } : { ...after, failedAt: now });
  } catch {
    // a folder we can't write to: try again at the next look
  }
  return ok ? "sent" : "failed";
}
