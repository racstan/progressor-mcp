// The settings for how Progressor works, kept on this computer for every project: one file,
// ~/.progressor/settings.json (next to the project list), with optional overrides for one project
// under `projects[<folder>]`. Every feature has its own section with defaults, so Progressor works
// fully when nobody ever opens Settings. Secrets (a notification token) live here and never in a
// project's .progressor/ folder.
//
// The file is read fresh each time it is needed. Keys this version does not know (written by a newer
// Progressor) are kept through reads and writes. Writes are whole-file, temp file then rename, under
// a hold keyed on the settings folder (lock.ts), so two Progressor processes take turns.
//
// A file that can't be read (broken JSON, or JSON that is not names and values) is never wiped: it is
// copied to settings.json.broken (or .broken-2, ... when an earlier, different copy is there), the
// defaults are used meanwhile, the dashboard warns, and every save refuses until the file is fixed or
// all settings are reset on purpose.
//
// How the page looks (theme, pop-ups, finished goals, editor) is not here: that stays in the browser.
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as z from "zod";
import { defaultRegistryFile, pathKey } from "./dashboard/registry.js";
import { keepBrokenCopy } from "./brokenCopy.js";
import { withLock } from "./lock.js";
import { isNewComputer, noteNewComputer } from "./newComputer.js";
import { DEFAULT_OFF, FEATURES, FEATURE_IDS, STARTS_OFF_WHEN_NEW, type FeatureId } from "./features.js";
import { INSIGHTS_DESTINATION, isDestination } from "./insights.js";
import { MAX_HOOKS, WEBHOOK_EVENTS, isWebhookUrl } from "./webhooks.js";

const flag = z.boolean();
const count = z.number().int().min(1);

/** Each feature's settings and what each value may be. A new feature adds one section here. */
const SCHEMA = {
  history: z.object({ enabled: flag, keepDays: count, maxEntries: count, maxMB: z.number().positive() }),
  evidence: z.object({ record: flag, warnUncommitted: flag }),
  estimates: z.object({ learn: flag, window: count }),
  checkup: z.object({ autoRepair: flag, onStatus: flag }),
  release: z.object({ files: z.array(z.string().min(1)), changelog: z.string().min(1) }),
  dependencies: z.object({ warnOnClaim: flag }),
  routines: z.object({ enabled: flag, createFromDashboard: flag }),
  ntfy: z.object({
    enabled: flag,
    server: z.string().url(),
    // ntfy's own rule for topic names: letters, digits, - and _, here 3 to 64 of them; empty means none yet
    topic: z.string().regex(/^(?:[A-Za-z0-9_-]{3,64})?$/),
    token: z.string(),
    events: z.object({ question: flag, handTest: flag, goalFinished: flag, hotfix: flag, alternatives: flag }),
    includeTitles: flag,
  }),
  alternatives: z.object({ wait: z.string().regex(/^\d+(?:\.\d+)?\s*(?:m|min|h|d)$/), offer: z.enum(["off", "big choices", "always"]) }),
  handoffs: z.object({ afterRelease: flag, keep: count }),
  claims: z.object({ idleHours: count }),
  // The AI tries manual tests that have waited longer than afterDays by itself (untried.ts): listed in
  // get_status and the per-message reminder. One marked as needing the Developer is never listed.
  handTests: z.object({ autoTry: flag, afterDays: count }),
  // Finished goals older than afterDays move their plan file into .progressor/archive/ by themselves (archive.ts).
  archive: z.object({ enabled: flag, afterDays: count }),
  // Prices per million tokens, to show what goals cost in money (cost.ts); 0 shows tokens only.
  cost: z.object({ inputPrice: z.number().min(0).max(1000), outputPrice: z.number().min(0).max(1000), monthlyLimit: z.number().min(0).max(1_000_000) }),
  // Looking up pull requests and CI checks for goals and Tasks (ci.ts); off asks git, gh and the network nothing.
  ci: z.object({ enabled: flag }),
  // Asking npm once a day whether a newer Progressor is out (updateCheck.ts); off asks nothing.
  updates: z.object({ check: flag }),
  // Keeping every project's plan in one private git repo, shared by the Developer's computers (sync/).
  // folder is a folder a cloud app keeps on every computer (sync/folder.ts), used in place of the repo when set.
  // repo is that repo's address; talk also syncs messages and screenshots, which stay local unless on;
  // projects are the sync keys of the projects to sync (empty = every project).
  // clash is how two changes to one thing are settled (sync/computers.ts), main the main computer's ID,
  // clashAt when that was chosen: the later choice wins between computers.
  sync: z.object({ enabled: flag, repo: z.string(), folder: z.string(), talk: flag, projects: z.array(z.string()), clash: z.enum(["newest", "main", "both"]), main: z.string(), clashAt: z.string() }),
  // The dashboard on this computer's network too, for a phone, tablet or other computer (dashboard/network.ts).
  // key is behind the sign-in link, the code and the device cookie; a new one signs every device out.
  network: z.object({ enabled: flag, key: z.string().regex(/^(?:[0-9a-f]{48})?$/) }),
  // Working on another project's plan from a session opened in a different folder (elsewhere.ts): on, a
  // session may also claim that project's goals and start a plan in a folder; off, only today's changes via `project`.
  anyFolder: z.object({ enabled: flag }),
  // Opt-in usage insights (insights.ts): send is off unless turned on; nothing is sent while destination is empty.
  insights: z.object({ send: flag, destination: z.string().refine(isDestination) }),
  // Webhooks (webhooks.ts): the addresses events are posted to, each with its secret and events. Nothing
  // is sent while hooks is empty; enabled reads as false while the Webhooks feature is switched off.
  webhooks: z.object({
    enabled: flag,
    hooks: z
      .array(
        z.object({
          id: z.string().regex(/^[0-9a-f]{8}$/),
          url: z.string().refine(isWebhookUrl, "A webhook address starts with https:// or http://"),
          secret: z.string().regex(/^[0-9a-f]{48}$/),
          events: z.object(Object.fromEntries(WEBHOOK_EVENTS.map((e) => [e, flag])) as Record<(typeof WEBHOOK_EVENTS)[number], z.ZodBoolean>),
        }),
      )
      .max(MAX_HOOKS),
  }),
  // Which features are on (features.ts); one off leaves out its AI tools and hides its dashboard pages.
  features: z.object(Object.fromEntries(FEATURE_IDS.map((id) => [id, flag])) as Record<FeatureId, z.ZodBoolean>),
};

export type SettingsSection = keyof typeof SCHEMA;
export type Settings = { [K in SettingsSection]: z.infer<(typeof SCHEMA)[K]> };

export const SETTINGS_DEFAULTS: Settings = {
  history: { enabled: true, keepDays: 30, maxEntries: 500, maxMB: 20 },
  evidence: { record: true, warnUncommitted: true },
  estimates: { learn: false, window: 20 },
  checkup: { autoRepair: true, onStatus: true },
  release: { files: ["package.json", "server.json"], changelog: "CHANGELOG.md" },
  dependencies: { warnOnClaim: true },
  routines: { enabled: true, createFromDashboard: true },
  ntfy: {
    enabled: false,
    server: "https://ntfy.sh",
    topic: "",
    token: "",
    events: { question: true, handTest: true, goalFinished: true, hotfix: true, alternatives: true },
    includeTitles: true,
  },
  alternatives: { wait: "0m", offer: "big choices" },
  handoffs: { afterRelease: true, keep: 50 },
  claims: { idleHours: 24 },
  handTests: { autoTry: true, afterDays: 3 },
  archive: { enabled: true, afterDays: 30 },
  cost: { inputPrice: 0, outputPrice: 0, monthlyLimit: 0 },
  ci: { enabled: true },
  updates: { check: true },
  sync: { enabled: false, repo: "", folder: "", talk: false, projects: [], clash: "newest", main: "", clashAt: "" },
  network: { enabled: false, key: "" },
  anyFolder: { enabled: true },
  insights: { send: false, destination: INSIGHTS_DESTINATION },
  webhooks: { enabled: true, hooks: [] },
  features: Object.fromEntries(FEATURE_IDS.map((id) => [id, !(DEFAULT_OFF as string[]).includes(id)])) as Record<FeatureId, boolean>,
};

export const SETTINGS_SECTIONS = Object.keys(SCHEMA) as SettingsSection[];

/** Settings that are never shown back, only whether they are set: "section.key". */
const SECRETS: [SettingsSection, string][] = [
  ["ntfy", "token"],
  ["network", "key"],
];

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const copy = <T>(v: T): T => structuredClone(v);

/** `settings.json` next to the project list, or the file named by `PROGRESSOR_SETTINGS`. */
export function settingsFileFor(registryFile: string): string {
  return process.env.PROGRESSOR_SETTINGS || join(dirname(registryFile), "settings.json");
}

export const defaultSettingsFile = () => settingsFileFor(defaultRegistryFile());

/**
 * Lays `value` over `base` following the schema: a known value that fits replaces the one under it,
 * one that does not fit is ignored, and unknown keys are kept.
 */
function layer(schema: z.ZodType, base: unknown, value: unknown): unknown {
  if (schema instanceof z.ZodObject) {
    const out: Json = { ...(isObject(base) ? base : {}), ...(isObject(value) ? value : {}) };
    const from = isObject(value) ? value : {};
    for (const [key, field] of Object.entries(schema.shape as Record<string, z.ZodType>))
      out[key] = layer(field, isObject(base) ? base[key] : undefined, from[key]);
    return out;
  }
  return value !== undefined && schema.safeParse(value).success ? copy(value) : copy(base);
}

/** A settings file that can't be read: where its copy is kept, and what to tell the Developer. */
export interface SettingsProblem {
  backup: string;
  message: string;
}

/** The stored settings, or, for a damaged file, nothing plus where its copy now is. */
function load(file: string): { data: Json; problem?: SettingsProblem } {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return { data: {} };
  }
  if (!text.trim()) return { data: {} };
  try {
    const data = JSON.parse(text) as unknown;
    if (isObject(data)) return { data };
  } catch {
    // damaged: kept below
  }
  const backup = keepBrokenCopy(file, text);
  return {
    data: {},
    problem: {
      backup,
      message: `The settings file ${file} can't be read, so the default settings are in use. A copy is kept in ${backup}. Fix the file, or reset all settings to start again; nothing is saved over it until then.`,
    },
  };
}

/**
 * Settings files carry `settingsVersion`. Version 1 is when Handoffs, Milestones, Release checklist,
 * Hotfixes, Shared things and Recurring goals began starting off: a file from before has every switch
 * written as "on" by default, never chosen, so the first load switched those six off, once. Since
 * 2026-12-15 those six start on (DEFAULT_OFF holds only newer ones), so for them this now only stamps the version; a
 * feature already switched off stays off until the Developer turns it on or resets to defaults. Plan data is never touched.
 */
export const SETTINGS_VERSION = 1;

/** Brings stored settings up to date in memory; whether anything changed. */
function migrate(data: Json): boolean {
  const version = typeof data.settingsVersion === "number" ? data.settingsVersion : 0;
  if (version >= SETTINGS_VERSION) return false;
  if (isObject(data.features)) for (const id of DEFAULT_OFF) if (id in data.features) data.features[id] = false;
  data.settingsVersion = SETTINGS_VERSION;
  return true;
}

function readRaw(file: string): Json {
  const { data, problem } = load(file);
  if (problem || Object.keys(data).length === 0) return data;
  if (migrate(data)) {
    // saved once, so a later choice is kept; a file that can't be written now is simply tried again next time
    try {
      hold(file, () => {
        const fresh = load(file);
        if (!fresh.problem && Object.keys(fresh.data).length > 0 && migrate(fresh.data)) writeRaw(file, fresh.data);
      });
    } catch {
      // read-only settings: the upgraded values are still used for this read
    }
  }
  return data;
}

/** The stored settings for a change; throws, leaving the file alone, when it can't be read. */
function readForChange(file: string): Json {
  const { data, problem } = load(file);
  if (problem) throw new Error(problem.message);
  if (Object.keys(data).length > 0) migrate(data);
  else data.settingsVersion = SETTINGS_VERSION;
  return data;
}

/** Whether the settings file can't be read (it is then copied to a .broken file). */
export function settingsProblem(file: string): SettingsProblem | undefined {
  return load(file).problem;
}

function writeRaw(file: string, data: Json): void {
  noteNewComputer(homeOf(file));
  mkdirSync(dirname(file), { recursive: true });
  const text = `${JSON.stringify(data, null, 2)}\n`;
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  try {
    renameSync(tmp, file);
  } catch {
    writeFileSync(file, text);
  }
}

const projectsOf = (data: Json): Json => (isObject(data.projects) ? data.projects : {});

/** The folder that says whether this computer is new to Progressor: the project list's, also when PROGRESSOR_SETTINGS keeps the settings elsewhere. */
const homeOf = (file: string): string => dirname(file === process.env.PROGRESSOR_SETTINGS ? defaultRegistryFile() : file);

/** The defaults of a section here: on a computer new to Progressor a few more features start off. */
function defaultsOf(section: SettingsSection, file: string, stored: unknown): unknown {
  if (section !== "features") return SETTINGS_DEFAULTS[section];
  const open = STARTS_OFF_WHEN_NEW.filter((id) => !isObject(stored) || typeof stored[id] !== "boolean");
  if (open.length === 0 || !isNewComputer(homeOf(file))) return SETTINGS_DEFAULTS.features;
  return { ...SETTINGS_DEFAULTS.features, ...Object.fromEntries(open.map((id) => [id, false])) };
}

function merged(file: string, data: Json, projectRoot?: string): Settings {
  const own = projectRoot ? projectsOf(data)[pathKey(projectRoot)] : undefined;
  const out: Json = {};
  for (const section of SETTINGS_SECTIONS) {
    const global = layer(SCHEMA[section], defaultsOf(section, file, data[section]), data[section]);
    out[section] = isObject(own) ? layer(SCHEMA[section], global, own[section]) : global;
  }
  return out as Settings;
}

/**
 * What a feature switched off under Features (features.ts) means for the rest: each setting it names
 * reads as its off value, so the background work and reminders that follow it stop. Nothing is stored.
 */
function withFeatures(settings: Settings): Settings {
  for (const f of FEATURES as readonly { id: FeatureId; off?: Record<string, unknown> }[]) {
    if (settings.features[f.id] !== false || !f.off) continue;
    for (const [path, value] of Object.entries(f.off)) {
      const [section, key] = path.split(".") as [SettingsSection, string];
      (settings[section] as Json)[key] = value;
    }
  }
  return settings;
}

/**
 * The settings in effect: the defaults, then the settings for every project, then this project's own,
 * with whatever a switched-off feature turns off read as off.
 */
export function readSettings(file: string, projectRoot?: string): Settings {
  return withFeatures(merged(file, readRaw(file), projectRoot));
}

/** The settings as kept, before switched-off features are applied: what Settings shows and edits. */
export function readStoredSettings(file: string, projectRoot?: string): Settings {
  return merged(file, readRaw(file), projectRoot);
}

function sectionOf(name: string): SettingsSection {
  if (!(SETTINGS_SECTIONS as string[]).includes(name)) throw new Error(`There are no settings called "${name}". There are: ${SETTINGS_SECTIONS.join(", ")}.`);
  return name as SettingsSection;
}

/** Checks each known value in a change, and says in words which one cannot be used. */
function check(schema: z.ZodType, values: unknown, where: string): void {
  if (!isObject(values)) throw new Error(`The ${where} settings must be given as names and values.`);
  if (!(schema instanceof z.ZodObject)) return;
  for (const [key, field] of Object.entries(schema.shape as Record<string, z.ZodType>)) {
    const v = values[key];
    if (v === undefined) continue;
    if (field instanceof z.ZodObject) check(field, v, `${where} ${key}`);
    else if (!field.safeParse(v).success) throw new Error(`"${key}" in the ${where} settings can't be ${JSON.stringify(v)}.`);
  }
}

/** Lays a change over what is stored, keeping nested values the change does not name. */
function deepMerge(base: unknown, change: Json): Json {
  const out: Json = { ...(isObject(base) ? base : {}) };
  for (const [k, v] of Object.entries(change)) out[k] = isObject(v) ? deepMerge(out[k], v) : copy(v);
  return out;
}

const hold = <T>(file: string, body: () => T): T => withLock(dirname(file), body);

/**
 * Saves a change to one section, for every project or, with `projectRoot`, for that project only.
 * Gives the settings now in effect there.
 */
export function writeSettings(file: string, section: string, values: Json, projectRoot?: string): Settings {
  const name = sectionOf(section);
  check(SCHEMA[name], values, name);
  // a choice of how clashes are settled is dated, so it wins over the older ones on other computers
  if (name === "sync" && !projectRoot && ("clash" in values || "main" in values) && !("clashAt" in values)) values = { ...values, clashAt: new Date().toISOString() };
  return hold(file, () => {
    const data = readForChange(file);
    let target = data;
    if (projectRoot) {
      const projects = projectsOf(data);
      const key = pathKey(projectRoot);
      if (!isObject(projects[key])) projects[key] = {};
      data.projects = projects;
      target = projects[key] as Json;
    }
    target[name] = deepMerge(target[name], values);
    // Phone notifications get a topic nobody can guess the first time they are turned on.
    if (name === "ntfy" && merged(file, data, projectRoot).ntfy.enabled && !merged(file, data, projectRoot).ntfy.topic) (target.ntfy as Json).topic = newTopic();
    // The dashboard on the network gets its sign-in key the first time it is turned on.
    if (name === "network" && merged(file, data, projectRoot).network.enabled && !merged(file, data, projectRoot).network.key) (target.network as Json).key = newNetworkKey();
    writeRaw(file, data);
    return merged(file, data, projectRoot);
  });
}

/** A key for signing devices in to the dashboard on the network (dashboard/network.ts). */
export const newNetworkKey = (): string => randomBytes(24).toString("hex");

/** Makes a new sign-in key, which signs every device out. Only for every project: the dashboard is one. */
export function renewNetworkKey(file: string): Settings {
  return writeSettings(file, "network", { key: newNetworkKey() });
}

/** A topic for phone notifications nobody can guess. */
export const newTopic = (): string => `progressor-${randomBytes(8).toString("hex")}`;

/** Gives phone notifications a new private topic, for every project ("Make a new private address"). */
export function renewTopic(file: string): Settings {
  let topic = newTopic();
  while (topic === readSettings(file).ntfy.topic) topic = newTopic();
  return writeSettings(file, "ntfy", { topic });
}

/**
 * Puts settings back to their defaults: one section, or everything when no section is named. Without
 * `projectRoot` that is for every project (their own overrides too); with it, only that project's own.
 */
export function resetSettings(file: string, section?: string, projectRoot?: string): Settings {
  const name = section === undefined ? undefined : sectionOf(section);
  return hold(file, () => {
    // Only a full reset may replace a file that can't be read; its copy is kept first (load).
    const whole = name === undefined && projectRoot === undefined;
    const data = whole ? readRaw(file) : readForChange(file);
    const projects = projectsOf(data);
    const own = projectRoot ? projects[pathKey(projectRoot)] : undefined;
    const chose = !projectRoot && (name === undefined || name === "sync") && isObject(data.sync) && !!data.sync.clashAt;
    if (projectRoot) {
      if (isObject(own)) {
        if (name) delete own[name];
        else delete projects[pathKey(projectRoot)];
      }
    } else if (name) {
      delete data[name];
      for (const p of Object.values(projects)) if (isObject(p)) delete p[name];
    } else {
      for (const key of Object.keys(data)) delete data[key];
    }
    // putting the choice back to its default is a choice too, or the other computers' would come back
    if (chose) data.sync = { clashAt: new Date().toISOString() };
    if (isObject(data.projects)) {
      for (const [k, p] of Object.entries(projects)) if (isObject(p) && Object.keys(p).length === 0) delete projects[k];
      if (Object.keys(projects).length === 0) delete data.projects;
    }
    writeRaw(file, data);
    return merged(file, data, projectRoot);
  });
}

/** What one project has changed for itself only (secrets left out), as stored. */
export function readOwnSettings(file: string, projectRoot: string): Json {
  const own = projectsOf(readRaw(file))[pathKey(projectRoot)];
  if (!isObject(own)) return {};
  const shown = copy(own);
  for (const [section, key] of SECRETS) if (isObject(shown[section])) delete (shown[section] as Json)[key];
  return shown;
}

/** Settings to show on the dashboard: secrets blanked, with the list of those that are set. */
export function maskSecrets(settings: Settings): { settings: Settings; secretsSet: string[] } {
  const shown = copy(settings);
  const secretsSet: string[] = [];
  for (const [section, key] of SECRETS) {
    const group = shown[section] as Json;
    if (typeof group[key] === "string" && group[key]) secretsSet.push(`${section}.${key}`);
    group[key] = "";
  }
  // each webhook's signing secret is shown only on Settings › Notifications › Webhooks (dashboard/routes/webhooks.ts)
  for (const hook of shown.webhooks.hooks) hook.secret = "";
  return { settings: shown, secretsSet };
}
