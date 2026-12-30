// One round of plan sync, and running it in the background (plan sync).
//
// The plans repo is a git clone in ~/.progressor/plans with one folder per project (its sync key). A
// round never uses git's own merge: it keeps a straight history and merges the plan files itself.
//   BASE   = the files as they were when this computer last agreed with the repo, noted per project (what
//            the last finished round that included the project merged, so neither a change still waiting to
//            be pushed, nor one fetched by a round that then stopped or left the project out, is mistaken
//            for agreed); none when the repo's history no longer holds that commit,
//   LOCAL  = the project's own plan files,
//   THEIRS = the repo's files after fetching.
// merge.ts merges the three goal by goal; the result is written to the clone and, where it differs,
// back into the project; then it is committed and pushed. Offline, the round still merges and commits,
// and the push happens in a later round. Nothing is ever lost silently: what lost a clash is kept in
// sync-state.json (the last 50). A plan whose files are missing on one side is put back, never deleted on the other.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { hostname } from "node:os";
import { withLock, withLockAsync } from "../lock.js";
import { PRIVATE_GITIGNORE, PROGRESSOR_DIR, ROADMAP_FILE } from "../project.js";
import { readSettings, writeSettings } from "../settings.js";
import { HISTORY_DIR, recordEntry, tracked } from "../history.js";
import { isArchivePath, mergeArchives, renameNew } from "./archives.js";
import { type Run, isRefused, realRun } from "./connect.js";
import { isChosen } from "./choice.js";
import { type ClashChoice, computerId, computerName, giveChoice, readComputers, takeChoice, writeComputer } from "./computers.js";
import { GOAL_FOLDERS, renameSameIds } from "./sameId.js";
import { parsePlanFile } from "../planFile.js";
import type { Actor } from "../dates.js";
import { isLinked, oldKeys, syncKey, validKey } from "./identity.js";
import { goalsOf, massLoss, samePlan } from "./match.js";
import { type MergeOptions, mergePlanFolder } from "./merge.js";

export interface SyncDeps {
  settingsFile: string;
  plansDir: string;
  /** Every registered project's folder, including ones with no .progressor yet. */
  projects: string[];
  host: string;
  run?: Run;
  now?: () => number;
  linksFile?: string;
  /** The rules for every project; `global.json` beside the settings file unless set. */
  globalFile?: string;
  stateFile?: string;
  remote?: (root: string) => string | undefined;
  /** Project folders on this computer that may have no plan yet (find.ts); asked only when the repo holds a plan no project here has. */
  find?: () => string[];
  /** A project with no plan here got its plan from the repo. */
  onFound?: (root: string) => void;
  /** Called just before a merged plan is written into a project; only tests set it, to act out a change made in between. */
  beforeWrite?: (root: string) => void;
}

export interface SyncResult {
  ok: boolean;
  offline: boolean;
  /** Whether this round changed anything (the repo or a project). */
  changed: boolean;
  pushed: boolean;
  conflicts: number;
  problem?: string;
}

export interface StoredConflict {
  file: string;
  section: string;
  id: string;
  kept: "ours" | "theirs";
  /** The text that lost; "" when it was a deletion or a picture. */
  lost: string;
  /** What happened, when it was not two changes to one thing (many goals missing at once). */
  note?: string;
  /** The loser was added to the plan (keep both), so there is nothing to bring back. */
  copied?: boolean;
  project: string;
  host: string;
  at: string;
}

/** A project on this computer that is left out of sync, and why. */
export interface Skipped {
  root: string;
  key: string;
  why: string;
}

export interface SyncState {
  lastSync?: string;
  lastAttempt?: string;
  ok: boolean;
  problem?: string;
  offline: boolean;
  /** Commits made here that are not on GitHub yet. */
  pending: number;
  conflicts: StoredConflict[];
  /** Projects here that the last finished round left out, though they are chosen. */
  skipped: Skipped[];
  /** Plans in the repo with no project on this computer, by key. */
  elsewhere: string[];
}

/** How many clashes the state file lists; every one of them is kept in CLASHES_FILE. */
const KEEP_CONFLICTS = 50;
/** Beside the state file: every clash there ever was, one JSON object a line. */
export const CLASHES_FILE = "sync-clashes.jsonl";
/** Beside the state file: messages and pictures that lost a clash, by time and project. */
const KEPT_DIR = "sync-kept";
/** In the folder of a key that a project moved away from: the key it has now. */
const MOVED_FILE = "moved.json";
/** How often a plan that changed while it was being merged is merged again before the round is left for later. */
const MERGE_TRIES = 5;
const GLOBAL_KEY = ".global";
const GLOBAL_NAME = "global.json";
/** The repo's commit each project here was last merged with, by key, kept inside the clone's .git folder. */
const SYNCED_FILE = "progressor-synced.json";
const NOT_SET_UP = "Plan sync isn't set up on this computer. Run: progressor-mcp sync connect";
const OFFLINE = "Can't reach GitHub; your changes will sync when you're back online.";
const REFUSED =
  "GitHub didn't let this computer into your plans repository. Sign in with `gh auth login`, then `gh auth setup-git`, and sync again. " +
  "If you are signed in, check that the repository still exists and that this account may change it.";

export const syncStateFileFor = (settingsFile: string) => join(dirname(settingsFile), "sync-state.json");

export function readSyncState(file: string): SyncState {
  try {
    const d = JSON.parse(readFileSync(file, "utf8")) as Partial<SyncState>;
    return {
      lastSync: typeof d.lastSync === "string" ? d.lastSync : undefined,
      lastAttempt: typeof d.lastAttempt === "string" ? d.lastAttempt : undefined,
      ok: d.ok === true,
      problem: typeof d.problem === "string" ? d.problem : undefined,
      offline: d.offline === true,
      pending: typeof d.pending === "number" ? d.pending : 0,
      conflicts: Array.isArray(d.conflicts) ? (d.conflicts as StoredConflict[]).slice(-KEEP_CONFLICTS) : [],
      skipped: Array.isArray(d.skipped) ? d.skipped : [],
      elsewhere: Array.isArray(d.elsewhere) ? d.elsewhere : [],
    };
  } catch {
    return { ok: false, offline: false, pending: 0, conflicts: [], skipped: [], elsewhere: [] };
  }
}

/** Runs `body` while no other round or command changes the state file; when it stays busy, runs it anyway. */
export function holdState<T>(file: string, body: () => T): T {
  let ran = false;
  try {
    return withLock(file, () => {
      ran = true;
      return body();
    });
  } catch (e) {
    if (ran) throw e;
    return body();
  }
}

export function writeState(file: string, state: SyncState): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const text = `${JSON.stringify(state, null, 2)}\n`;
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, text);
    try {
      renameSync(tmp, file);
    } catch {
      writeFileSync(file, text);
    }
  } catch {
    // the state file is only for showing; a round does not fail over it
  }
}

// ---- files -------------------------------------------------------------------------------------

type Files = Map<string, Buffer>;

/**
 * Whether a path inside .progressor/ is shared: plan files, the archive, reports and handoffs always; messages,
 * screenshots and attachments when `talk` is on. Without `more`: what versions before 1.6.6 shared.
 */
export function syncable(rel: string, talk: boolean, more = true): boolean {
  if (rel.includes(".tmp") || rel.endsWith(".lock")) return false;
  const parts = rel.split("/");
  if (parts.length === 1) return rel.endsWith(".md");
  if (parts.length === 2 && parts[0] === "goals") return rel.endsWith(".md");
  if (parts[0] === "archive") return more && isArchivePath(rel);
  if (parts[0] === "handoffs") return more && parts.length === 2 && rel.endsWith(".md");
  if (parts[0] === "reports") return more && parts.length === 3 && rel.endsWith(".md");
  return talk && ["talk", "pictures", "attachments"].includes(parts[0]!);
}

const isText = (rel: string) => rel.endsWith(".md") && (!rel.includes("/") || rel.startsWith("goals/"));

function walk(dir: string, sub: string, out: string[]): void {
  let entries;
  try {
    entries = readdirSync(join(dir, sub), { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const rel = sub ? `${sub}/${e.name}` : e.name;
    if (e.isDirectory()) walk(dir, rel, out);
    else if (e.isFile()) out.push(rel);
  }
}

/** The shared files in a folder, by path inside it. */
function collect(dir: string, talk: boolean, more = true): { files: Files; times: Map<string, number> } {
  const names: string[] = [];
  walk(dir, "", names);
  const files: Files = new Map();
  const times = new Map<string, number>();
  for (const rel of names) {
    if (!syncable(rel, talk, more)) continue;
    try {
      files.set(rel, readFileSync(join(dir, rel)));
      times.set(rel, statSync(join(dir, rel)).mtimeMs);
    } catch {
      // gone while reading
    }
  }
  return { files, times };
}

export function writeWhole(path: string, data: Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  try {
    renameSync(tmp, path);
  } catch {
    writeFileSync(path, data);
    rmSync(tmp, { force: true });
  }
}

/** Whether two readings of a folder hold the same files with the same text. */
const sameFiles = (a: Files, b: Files): boolean => a.size === b.size && [...a].every(([rel, data]) => b.get(rel)?.equals(data) === true);

const same = (a: Buffer | undefined, b: Buffer | undefined) => (a === undefined || b === undefined ? a === b : a.equals(b));

// ---- one round ---------------------------------------------------------------------------------

interface Round {
  offline: boolean;
  changed: boolean;
  pushed: boolean;
  rejected: boolean;
  pending: number;
  conflicts: StoredConflict[];
  skipped: Skipped[];
  elsewhere: string[];
  problem?: string;
}

/** The remote branch to use: main, else the only one there is. */
function pickBranch(refs: Map<string, string>): string {
  if (refs.has("main")) return "main";
  const names = [...refs.keys()];
  return names.length === 1 ? names[0]! : "main";
}

async function remoteRefs(g: (args: string[]) => Promise<string>): Promise<Map<string, string>> {
  const refs = new Map<string, string>();
  const out = await g(["for-each-ref", "--format=%(refname:short) %(objectname)", "refs/remotes/origin"]).catch(() => "");
  for (const line of out.split("\n")) {
    const m = /^origin\/(\S+) ([0-9a-f]+)$/.exec(line.trim());
    if (m && m[1] !== "HEAD") refs.set(m[1]!, m[2]!);
  }
  return refs;
}

interface Synced {
  /** By key, the repo's commit it was last merged with; "" when noted by an older version, which kept no commit per key. */
  agreed: Map<string, string>;
  /** The keys whose messages and screenshots were merged too; for the others, one missing here never arrived, so it wasn't deleted. */
  talk: Set<string>;
  /** The same for the archive, reports and handoffs, which older versions did not share. */
  more: Set<string>;
}

const strings = (list: unknown): string[] => (Array.isArray(list) ? list.filter((k): k is string => typeof k === "string") : []);

function readSynced(plansDir: string): Synced {
  try {
    const d = JSON.parse(readFileSync(join(plansDir, ".git", SYNCED_FILE), "utf8")) as unknown;
    if (Array.isArray(d)) return { agreed: new Map(strings(d).map((k) => [k, ""])), talk: new Set(), more: new Set() };
    const { agreed, talk, more } = d as { agreed?: unknown; talk?: unknown; more?: unknown };
    const commits = new Map(Object.entries(agreed && typeof agreed === "object" ? agreed : {}).filter((e): e is [string, string] => /^[0-9a-f]{40,64}$/.test(String(e[1]))));
    return { agreed: commits, talk: new Set(strings(talk)), more: new Set(strings(more)) };
  } catch {
    return { agreed: new Map(), talk: new Set(), more: new Set() };
  }
}

/** Whether a set of files holds a plan: without a Roadmap (or with an empty one) its files are missing, not deleted on purpose. */
const hasPlan = (files: Files): boolean => (files.get(ROADMAP_FILE)?.toString("utf8").trim() ?? "") !== "";

const textOf = (files: Files | undefined, rel: string): string => files?.get(rel)?.toString("utf8") ?? "";

function readRoadmap(plan: string): string {
  try {
    return readFileSync(join(plan, ROADMAP_FILE), "utf8");
  } catch {
    return "";
  }
}

/** The folders in a plan where one side having nothing left, of several files, means they were lost there. */
const GROUPS = ["reports/", "handoffs/", "talk/", "pictures/", "attachments/"];
const MANY_FILES = 3;

/** The commits this clone made itself, newest first, with the files each changed. One pass for every key: its own log grows by a few lines a round, so a search per key took half a minute each. */
async function madeHere(g: (args: string[]) => Promise<string>): Promise<{ sha: string; files: string[] }[]> {
  const out = await g(["log", "-g", "--format=%x00%H", "--name-only", "--grep-reflog=^commit", "HEAD"]).catch(() => "");
  return out.split("\0").slice(1).map((c) => {
    const [sha = "", ...files] = c.split("\n").filter(Boolean);
    return { sha, files };
  });
}

/** Whether a folder is a main checkout (its .git is a folder), not a git worktree (its .git is a file). */
function isMainCheckout(root: string): boolean {
  try {
    return statSync(join(root, ".git")).isDirectory();
  } catch {
    return false;
  }
}

/** Notes in the plan's history what sync is about to change, so it can be undone on the History page. */
export function keepBefore(settingsFile: string, plan: string, was: Files, changing: string[], at: Date, label = "sync", actor: Actor = "AI"): void {
  const history = readSettings(settingsFile).history;
  const files = Object.fromEntries(changing.filter(tracked).map((rel) => [rel, was.get(rel)?.toString("utf8") ?? null]));
  if (!history.enabled || !hasPlan(was) || !Object.keys(files).length) return;
  const ignore = join(plan, ".gitignore");
  const lines = existsSync(ignore) ? readFileSync(ignore, "utf8") : "";
  if (!/^(\*|\/?history\/?)\s*$/m.test(lines)) writeWhole(ignore, Buffer.from(`${lines && !lines.endsWith("\n") ? `${lines}\n` : lines}${HISTORY_DIR}/\n`));
  recordEntry(join(plan, HISTORY_DIR), { at, actor, label, files }, history);
}

/** The computer a commit says it was made on. */
const COMPUTER_LINE = /^Computer: ([a-f0-9]{8,32})\s*$/m;

/** Of two folders with one key (a repo and its worktrees) the one to use: the main checkout, else the shorter path. */
export function preferred(a: string, b: string): string {
  const ma = isMainCheckout(a);
  if (ma !== isMainCheckout(b)) return ma ? a : b;
  return b.length < a.length ? b : a;
}

async function oneRound(deps: SyncDeps, talk: boolean, chosen: string[], host: string, now: () => number, stateFile: string): Promise<Round> {
  const run = deps.run ?? realRun;
  const plansDir = deps.plansDir;
  const g = (args: string[]) => run("git", ["-c", "core.autocrlf=false", "-c", "core.safecrlf=false", ...args], plansDir);
  const globalFile = deps.globalFile ?? join(dirname(deps.settingsFile), GLOBAL_NAME);
  const at = new Date(now()).toISOString();

  // Every chosen project, by key. A project that is not chosen is left out entirely: its folder in the clone stays as it is.
  const skipped: Skipped[] = [];
  const roots = new Map<string, string[]>();
  const synced = readSynced(plansDir);
  for (const root of deps.projects) {
    if (!existsSync(root)) continue; // moved, deleted or on a drive that is not there: its plan stays as it is
    const key = syncKey(root, { links: deps.linksFile, remote: deps.remote });
    if (!isChosen(chosen, key)) {
      // chosen under the key it had before it got its GitHub address
      const old = isLinked(root, deps.linksFile) ? undefined : oldKeys(root, key).find((k) => chosen.includes(k) && synced.agreed.has(k));
      if (!old) continue;
      chosen = chosen.map((k) => (k === old ? key : k));
      writeSettings(deps.settingsFile, "sync", { projects: chosen });
    }
    roots.set(key, [...(roots.get(key) ?? []), root]);
  }
  const keyDir = (key: string) => join(plansDir, ...key.split("/"));
  const cloneGlobal = (): Buffer | undefined => {
    const f = join(keyDir(GLOBAL_KEY), GLOBAL_NAME);
    return existsSync(f) ? readFileSync(f) : undefined;
  };
  /** Puts the clone's files as they are in a commit; with none, there are no files. */
  const checkout = async (sha: string | undefined): Promise<void> => {
    if (sha) await g(["reset", "--hard", "-q", sha]);
    else await g(["rm", "-r", "-f", "-q", "--ignore-unmatch", "."]).catch(() => "");
    await g(["clean", "-f", "-d", "-q"]).catch(() => "");
  };

  // THEIRS: the repo as it is now, or as last fetched when it can't be reached.
  const before = await remoteRefs(g);
  let offline = false;
  let refused = false;
  try {
    await g(["fetch", "--quiet", "origin"]);
  } catch (e) {
    offline = true;
    refused = isRefused((e as Error).message);
  }
  const refs = offline ? before : await remoteRefs(g);
  const branch = pickBranch(refs);
  const theirsSha = refs.get(branch);
  await checkout(theirsSha);

  // Who this computer is, who else there is, and how a clash is settled; the later choice wins.
  const me = computerId(deps.settingsFile);
  const myName = computerName(host);
  const computers = readComputers(plansDir);
  const choice: ClashChoice = takeChoice(deps.settingsFile, plansDir, now());

  // Which folder each key is here. A folder's name is no proof: two projects can share one, and then the
  // plan of one must not be merged into the other, so they have to have a goal in common.
  const byKey = new Map<string, string>();
  const planHere = (root: string) => readRoadmap(join(root, PROGRESSOR_DIR));
  const planThere = (key: string) => readRoadmap(keyDir(key));
  for (const [key, all] of roots) {
    let fits = all;
    if (key.startsWith("folder/")) {
      const there = planThere(key);
      const related = (root: string): boolean => {
        if (isLinked(root, deps.linksFile) || goalsOf(there).size === 0 || samePlan(planHere(root), there)) return true;
        return synced.agreed.has(key) && goalsOf(planHere(root)).size === 0; // lost here, and put back
      };
      fits = all.filter(related);
      for (const root of all) {
        if (fits.includes(root)) continue;
        skipped.push({ root, key, why: `Your plans repository already holds the plan of a different project whose folder has the same name. Give this project a GitHub address, or run \`progressor-mcp sync link folder/<another name>\` in its folder. If it is the same project, run \`progressor-mcp sync link ${key}\`.` });
      }
    }
    if (!fits.length) continue;
    const root = fits.reduce(preferred);
    byKey.set(key, root);
    for (const other of fits) {
      // a worktree with no plan of its own is not left out: it uses the main folder's
      if (other === root || !planHere(other).trim()) continue;
      const why = key.startsWith("folder/") ? `Another folder with the same name syncs instead: ${root}. Run \`progressor-mcp sync link folder/<another name>\` in this one to sync it too.` : `Another folder of the same repository syncs instead: ${root}`;
      skipped.push({ root: other, key, why });
    }
  }

  // A project whose key changed (it got a GitHub address, or its address is read better now) takes the
  // plan kept under the old key along. The old folder stays in the repo, with a note of where the plan
  // went: a computer with an older version, or without the address, may still be using it.
  const movedTo = (key: string): string | undefined => {
    try {
      const { to } = JSON.parse(readFileSync(join(keyDir(key), MOVED_FILE), "utf8")) as { to?: unknown };
      return typeof to === "string" && validKey(to) && to !== key ? to : undefined;
    } catch {
      return undefined;
    }
  };
  const from = new Map<string, string>();
  for (const [key, root] of [...byKey]) {
    if (isLinked(root, deps.linksFile)) continue;
    const to = movedTo(key);
    if (to && !byKey.has(to) && samePlan(planHere(root), planThere(to) || planThere(key))) {
      byKey.delete(key);
      byKey.set(to, root);
      from.set(to, key);
    } else if (!synced.agreed.has(key)) {
      const old = oldKeys(root, key).find((k) => !byKey.has(k) && samePlan(planHere(root), planThere(k)));
      if (old) from.set(key, old);
    }
  }
  /** Where a key's files are in the repo: under its old key until it has a folder of its own. */
  const theirDir = (key: string): string => (from.has(key) && !planThere(key).trim() ? from.get(key)! : key);

  // Plans in the repo that no project here has: a folder with that git address and no plan yet gets it.
  const found = new Set<string>();
  const plans = !theirsSha ? [] : (await g(["ls-files", "-z", "--", `:(glob)**/${ROADMAP_FILE}`])).split("\0").map((f) => f.slice(0, -ROADMAP_FILE.length - 1)).filter((key) => key && !movedTo(key));
  if (deps.find) {
    // never by a folder's name alone: two unrelated projects can share one
    const without = new Set(plans.filter((key) => !key.startsWith("folder/") && !byKey.has(key) && isChosen(chosen, key)));
    if (without.size) for (const root of deps.find()) {
      const key = syncKey(root, { links: deps.linksFile, remote: deps.remote });
      if (!without.has(key)) continue;
      byKey.set(key, byKey.has(key) ? preferred(byKey.get(key)!, root) : root);
      found.add(key);
    }
  }
  const elsewhere = plans.filter((key) => !byKey.has(key) && !roots.has(key) && ![...from.values()].includes(key) && isChosen(chosen, key)).sort();

  // BASE: per key, the repo as it was when this computer last merged it. A key never merged here, or
  // whose commit the repo's history no longer holds (a replaced repo), has none: what the repo holds and
  // what is here are then merged as two versions, so neither side is overwritten or deleted.
  const inHistory = async (sha: string) => theirsSha !== undefined && (sha === theirsSha || (await g(["merge-base", "--is-ancestor", sha, theirsSha]).then(() => true, () => false)));
  const good = new Map<string, boolean>();
  let made: { sha: string; files: string[] }[] | undefined;
  const bases = new Map<string, string[]>();
  /** The key a project's base is kept under: its old one in the round that moves it. */
  const baseKey = (key: string): string => (synced.agreed.has(key) ? key : (from.get(key) ?? key));
  for (const key of [...byKey.keys(), GLOBAL_KEY]) {
    let sha = synced.agreed.get(baseKey(key));
    // An older version noted no commit per key: the last one this clone made for it is one both sides had.
    if (sha === "") sha = (made ??= await madeHere(g)).find((c) => c.files.some((f) => f.startsWith(`${baseKey(key)}/`)))?.sha;
    if (!sha) continue;
    if (!good.has(sha)) good.set(sha, await inHistory(sha));
    if (good.get(sha)) bases.set(sha, [...(bases.get(sha) ?? []), key]);
  }
  const base = new Map<string, Files>();
  let globalBase: Buffer | undefined;
  const baseFiles = (key: string): Files => collect(keyDir(baseKey(key)), talk && synced.talk.has(baseKey(key)), synced.more.has(baseKey(key))).files;
  const baseSha = new Map([...bases].flatMap(([sha, keys]) => keys.map((key) => [key, sha] as const)));
  const older = [...bases].filter(([sha]) => sha !== theirsSha);
  for (const [sha, keys] of older) {
    await checkout(sha);
    for (const key of keys) {
      if (key === GLOBAL_KEY) globalBase = cloneGlobal();
      else base.set(key, baseFiles(key));
    }
  }
  if (older.length) await checkout(theirsSha);
  const globalTheirs = cloneGlobal();
  const theirs = new Map<string, Files>();
  for (const key of byKey.keys()) theirs.set(key, collect(keyDir(theirDir(key)), talk).files);
  for (const key of bases.get(theirsSha ?? "") ?? []) {
    // the same files as theirs, so not read (and held) twice
    if (key === GLOBAL_KEY) globalBase = globalTheirs;
    else if (baseKey(key) !== theirDir(key)) base.set(key, baseFiles(key));
    else base.set(key, new Map([...theirs.get(key)!].filter(([rel]) => syncable(rel, synced.talk.has(baseKey(key)), synced.more.has(baseKey(key))))));
  }
  const theirDirs = new Map([...byKey.keys()].map((key) => [key, theirDir(key)])); // as they are now: a merge fills the new folder
  const theirTime = new Map<string, number>();
  const timeOfTheirs = async (key: string, rel: string): Promise<number | undefined> => {
    const id = `${key === GLOBAL_KEY ? key : theirDirs.get(key)}/${rel}`;
    if (theirTime.has(id)) return theirTime.get(id);
    const out = await g(["log", "-1", "--format=%ct", theirsSha!, "--", id]).catch(() => "");
    const t = Number(out.trim()) * 1000;
    if (t > 0) theirTime.set(id, t);
    return t > 0 ? t : undefined;
  };

  const repoPath = (key: string, rel: string): string => `${key === GLOBAL_KEY ? key : theirDirs.get(key)}/${rel}`;
  /** Which side wins a clash in this file whatever the times: the main computer's, when it has one here. */
  const preferFor = async (key: string, rel: string): Promise<MergeOptions["prefer"]> => {
    if (choice.clash !== "main" || !choice.main) return undefined;
    if (choice.main === me) return "ours";
    if (!theirsSha) return undefined;
    const since = baseSha.get(key);
    const log = await g(["log", "--format=%B%x00", since ? `${since}..${theirsSha}` : theirsSha, "--", repoPath(key, rel)]).catch(() => "");
    return log.split("\0").some((body) => COMPUTER_LINE.exec(body)?.[1] === choice.main) ? "theirs" : undefined;
  };
  /** Who last changed a file in the repo, by name. */
  const nameOfTheirs = async (key: string, rel: string): Promise<string> => {
    const body = theirsSha ? await g(["log", "-1", "--format=%B", theirsSha, "--", repoPath(key, rel)]).catch(() => "") : "";
    return computers.get(COMPUTER_LINE.exec(body)?.[1] ?? "") ?? "another computer";
  };

  /** The goals that got a new ID here because another computer's had theirs, by project key. */
  const newIds = new Map<string, Map<string, string>>();

  /** Merges one folder's three versions; the clone's folder is then made to match and the project's is returned. */
  const conflicts: StoredConflict[] = [];
  async function merge(key: string, local: Files, oursTimes: Map<string, number>): Promise<Files> {
    const t = present(theirs.get(key)!);
    const agreed = base.get(key);
    const known = conflicts.length;
    // Without a goal in common, this is not the plan that was merged before: nothing missing from it was deleted.
    const b: Files = agreed && (!hasPlan(agreed) || (hasPlan(local) && hasPlan(t) && (samePlan(textOf(local, ROADMAP_FILE), textOf(agreed, ROADMAP_FILE)) || !goalsOf(textOf(agreed, ROADMAP_FILE)).size))) ? agreed : new Map();
    let out = await mergeWith(key, b, present(local), t, oursTimes);
    // Many goals gone at once are more likely lost than deleted: everything both sides have is kept.
    const road = (files: Files) => textOf(files, ROADMAP_FILE);
    const lost = Math.max(massLoss(road(local), road(out)), massLoss(road(t), road(out)));
    if (lost) {
      conflicts.length = known;
      out = await mergeWith(key, new Map(), present(local), t, oursTimes);
      conflicts.push({ file: ROADMAP_FILE, section: "Goals", id: "", kept: massLoss(road(local), road(t)) ? "ours" : "theirs", lost: "", note: `${lost} goals were missing on one computer, more than half of the plan, so they were put back instead of removed.`, project: key, host, at });
    }
    // make the clone's folder match
    const dir = keyDir(key);
    const have = collect(dir, talk).files;
    for (const rel of have.keys()) if (!out.has(rel)) rmSync(join(dir, rel), { force: true });
    for (const [rel, data] of out) if (!same(have.get(rel), data)) writeWhole(join(dir, rel), data);
    const old = from.get(key);
    if (old && existsSync(keyDir(old)) && movedTo(old) !== key) writeWhole(join(keyDir(old), MOVED_FILE), Buffer.from(`${JSON.stringify({ to: key })}\n`));
    return out;
  }

  /** Without what is empty and must not be: an empty Roadmap or goal's file is a lost one. */
  function present(files: Files): Files {
    return new Map([...files].filter(([rel, data]) => !(rel === ROADMAP_FILE || rel.startsWith("goals/")) || data.toString("utf8").trim() !== ""));
  }

  async function mergeWith(key: string, agreed: Files, local: Files, t: Files, oursTimes: Map<string, number>): Promise<Files> {
    const b: Files = new Map(agreed);
    const apart = renameSameIds(b, local, t);
    newIds.set(key, apart.ids);
    for (const [id, to] of apart.ids) {
      const at = oursTimes.get(`goals/${id}.md`);
      if (at !== undefined) oursTimes.set(`goals/${to}.md`, at);
    }
    const ours = renameNew(b, apart.files, t);
    const prefers = new Map<string, MergeOptions["prefer"]>();
    for (const rel of new Set([...ours.keys(), ...t.keys()])) {
      const [o, th, was] = [ours.get(rel), t.get(rel), b.get(rel)];
      if (!same(o, th) && !same(o, was) && !same(th, was)) prefers.set(rel, await preferFor(key, rel));
    }
    const archive = mergeArchives(b, ours, t, (rel) => prefers.get(rel));
    // A goal's file that is missing though the Roadmap there still lists the goal, and that is in no archive, was lost.
    const listed = [goalsOf(textOf(ours, ROADMAP_FILE)), goalsOf(textOf(t, ROADMAP_FILE))];
    for (const rel of [...b.keys()]) {
      const id = /^goals\/(.+)\.md$/.exec(rel)?.[1];
      if (id && !archive.has(id) && ((!ours.has(rel) && listed[0]!.has(id)) || (!t.has(rel) && listed[1]!.has(id)))) b.delete(rel);
    }
    for (const group of GROUPS) {
      const count = (files: Files) => [...files.keys()].filter((rel) => rel.startsWith(group)).length;
      if (count(b) >= MANY_FILES && (!count(ours) || !count(t))) for (const rel of [...b.keys()]) if (rel.startsWith(group)) b.delete(rel);
    }
    const label = key;
    const out: Files = new Map();
    const both = new Map<string, true>();
    const textB = new Map<string, string>();
    const textO = new Map<string, string>();
    const textT = new Map<string, string>();
    for (const rel of [...new Set([...ours.keys(), ...t.keys()])].sort()) {
      if (isArchivePath(rel)) continue; // below
      const o = ours.get(rel);
      const th = t.get(rel);
      const bb = b.get(rel);
      if (same(o, th)) {
        if (o) out.set(rel, o);
      } else if (same(o, bb)) {
        if (th) out.set(rel, th); // only they changed it (or deleted it)
      } else if (same(th, bb)) {
        if (o) out.set(rel, o); // only we changed it (or deleted it)
      } else if (o && th && isText(rel)) {
        both.set(rel, true);
        textO.set(rel, o.toString("utf8"));
        textT.set(rel, th.toString("utf8"));
        if (bb) textB.set(rel, bb.toString("utf8"));
      } else if (o && th) {
        // two different versions of a message or picture: the newer file wins
        const tt = await timeOfTheirs(key, rel);
        const prefer = prefers.get(rel);
        const keepOurs = prefer ? prefer === "ours" : (oursTimes.get(rel) ?? 0) >= (tt ?? 0);
        out.set(rel, keepOurs ? o : th);
        writeWhole(join(dirname(stateFile), KEPT_DIR, at.replace(/[:.]/g, "-"), ...key.split("/"), ...rel.split("/")), keepOurs ? th : o);
        conflicts.push({ file: rel, section: "", id: "", kept: keepOurs ? "ours" : "theirs", lost: "", project: label, host, at });
      } else {
        // deleted on one side and changed on the other: keep the changed one
        const kept = o ?? th!;
        out.set(rel, kept);
        conflicts.push({ file: rel, section: "", id: "", kept: o ? "ours" : "theirs", lost: "", project: label, host, at });
      }
    }
    if (both.size) {
      const oursTimesMap = new Map<string, number>();
      const theirsTimes = new Map<string, number>();
      for (const rel of both.keys()) {
        oursTimesMap.set(rel, oursTimes.get(rel) ?? 0);
        const tt = await timeOfTheirs(key, rel);
        if (tt !== undefined) theirsTimes.set(rel, tt);
      }
      const names = new Map<string, string>();
      if (choice.clash === "both") for (const rel of both.keys()) names.set(rel, await nameOfTheirs(key, rel));
      const each = (rel: string): MergeOptions => ({
        prefer: prefers.get(rel),
        ...(choice.clash === "both" ? { both: { ours: myName, theirs: names.get(rel)!, freeText: rel === "context.md" } } : {}),
      });
      const merged = mergePlanFolder(textB, textO, textT, { oursTimes: oursTimesMap, theirsTimes, each });
      for (const [rel, text] of merged.files) out.set(rel, Buffer.from(text, "utf8"));
      for (const { goal, ...c } of merged.conflicts) {
        const from = c.kept === "ours" ? names.get(c.file)! : myName;
        const copied = c.copied || (goal !== undefined && noteOtherGoal(out, goal, from));
        conflicts.push({ ...c, ...(copied ? { copied } : {}), project: label, host, at });
      }
    }
    // a goal with a live file again (changed after it was archived) leaves the archive
    for (const [rel, data] of archive.files((id) => out.has(`goals/${id}.md`))) out.set(rel, data);
    for (const c of archive.clashes) if (!out.has(`goals/${c.id}.md`)) conflicts.push({ file: "archive", section: "", id: c.id, kept: c.kept, lost: c.lost, project: label, host, at });
    return out;
  }

  let changedProject = false;
  for (const [key, root] of byKey) {
    const plan = join(root, PROGRESSOR_DIR);
    // The plan is read here and written only after git was asked for times, so an AI may have changed it
    // in between: it is read again under its lock, and merged again when it did, so no change is lost.
    for (let tries = 1; ; tries++) {
      const local = collect(plan, talk);
      if (!local.files.size && !theirs.get(key)!.size) break;
      const known = conflicts.length;
      const out = await merge(key, local.files, local.times);
      const writes = [...out].filter(([rel, data]) => !same(local.files.get(rel), data));
      const deletes = [...local.files.keys()].filter((rel) => !out.has(rel));
      if (!writes.length && !deletes.length) break;
      deps.beforeWrite?.(root);
      const written = withLock(root, () => {
        if (!sameFiles(collect(plan, talk).files, local.files)) return false;
        // a plan new to this folder stays out of the project's git until the Developer shares it
        if (!hasPlan(local.files) && !existsSync(join(plan, ".gitignore"))) writeWhole(join(plan, ".gitignore"), Buffer.from(PRIVATE_GITIGNORE));
        keepBefore(deps.settingsFile, plan, local.files, [...writes.map(([rel]) => rel), ...deletes], new Date(now()));
        for (const [rel, data] of writes) writeWhole(join(plan, ...rel.split("/")), data);
        for (const rel of deletes) rmSync(join(plan, ...rel.split("/")), { force: true });
        // messages and pictures that stay on this computer follow their goal to its new ID
        if (!talk) for (const [id, to] of newIds.get(key) ?? []) moveLocal(plan, id, to);
        return true;
      });
      if (written) {
        changedProject = true;
        if (found.has(key)) deps.onFound?.(root);
        break;
      }
      conflicts.length = known; // what that merge found is found again
      // Nothing is committed yet, so the next round starts from the same base and merges it all.
      if (tries >= MERGE_TRIES) throw new Error(`the plan in ${root} kept changing while it was being merged.`);
    }
  }

  // The rules for every project: one file, so whichever side changed it wins; both changed, the newer wins.
  {
    const ours: Files = new Map();
    const times = new Map<string, number>();
    if (existsSync(globalFile)) {
      ours.set(GLOBAL_NAME, readFileSync(globalFile));
      times.set(GLOBAL_NAME, statSync(globalFile).mtimeMs);
    }
    const dir = keyDir(GLOBAL_KEY);
    // the rules file is not a plan file: compare it whole
    const o = ours.get(GLOBAL_NAME);
    const t = globalTheirs;
    const b = globalBase;
    let result = o;
    if (!same(o, t)) {
      // a missing or empty file is a lost one: removing the last rule leaves a file with none in it
      if (!o?.toString("utf8").trim()) result = t;
      else if (!t?.toString("utf8").trim()) result = o;
      else if (same(o, b)) result = t;
      else if (same(t, b)) result = o;
      else {
        const tt = (await timeOfTheirs(GLOBAL_KEY, GLOBAL_NAME)) ?? 0;
        const prefer = await preferFor(GLOBAL_KEY, GLOBAL_NAME);
        const keepOurs = prefer ? prefer === "ours" : (times.get(GLOBAL_NAME) ?? 0) >= tt;
        result = keepOurs ? o : t;
        conflicts.push({ file: GLOBAL_NAME, section: "", id: "", kept: keepOurs ? "ours" : "theirs", lost: (keepOurs ? t : o)!.toString("utf8"), project: "Global rules", host, at });
      }
    }
    const have = cloneGlobal();
    if (result && !same(have, result)) writeWhole(join(dir, GLOBAL_NAME), result);
    if (!result && have) rmSync(join(dir, GLOBAL_NAME), { force: true });
    if (result && !same(o, result)) {
      // changed while git was asked for a time: left as it is, and merged from the start next round
      if (!same(existsSync(globalFile) ? readFileSync(globalFile) : undefined, o)) throw new Error("the global rules changed while they were being merged.");
      changedProject = true;
      writeWhole(globalFile, result);
    }
  }

  // Every key here is merged with this commit now, so it is their base from here on. Keys left out of
  // this round keep theirs.
  const agree = (sha: string | undefined): void => {
    for (const key of [...byKey.keys(), GLOBAL_KEY]) {
      if (sha) synced.agreed.set(key, sha);
      else synced.agreed.delete(key);
      if (talk) synced.talk.add(key);
      else synced.talk.delete(key);
      synced.more.add(key);
    }
    try {
      writeWhole(join(plansDir, ".git", SYNCED_FILE), Buffer.from(JSON.stringify({ agreed: Object.fromEntries([...synced.agreed].filter(([, sha]) => sha)), talk: [...synced.talk], more: [...synced.more] })));
    } catch {
      // without the note the next round merges with an older base or none, which loses nothing
    }
  };
  agree(theirsSha);

  writeComputer(plansDir, me, myName);
  giveChoice(plansDir, choice, now());

  // Commit what changed in the clone.
  let committed = false;
  await g(["add", "-A"]);
  if ((await g(["status", "--porcelain"])).trim()) {
    await g(["-c", "user.name=Progressor", "-c", "user.email=progressor@localhost", "commit", "-q", "-m", `Sync from ${host}`, "-m", `Computer: ${me}`]);
    committed = true;
  }

  // Push, unless offline.
  const unpushed = async (): Promise<number> => {
    const range = theirsSha ? `origin/${branch}..HEAD` : "HEAD";
    const n = await g(["rev-list", "--count", range]).catch(() => "0");
    return Number(n.trim()) || 0;
  };
  let pushed = false;
  let rejected = false;
  let problem: string | undefined;
  let pending = await unpushed();
  if (offline) problem = refused ? REFUSED : OFFLINE;
  else if (pending > 0) {
    try {
      await g(["push", "--quiet", "origin", `HEAD:${branch}`]);
      pushed = true;
      pending = 0;
      agree((await g(["rev-parse", "HEAD"])).trim());
    } catch (e) {
      rejected = !isRefused((e as Error).message);
      problem = !rejected ? REFUSED : "Couldn't upload your plan changes just now; Progressor will try again shortly.";
    }
  }
  return { offline: offline && !refused, changed: committed || changedProject, pushed, rejected, pending, conflicts, skipped, elsewhere, problem };
}

/** Keep both, for a goal: the other name and outcome as a note in its plan. False when it has no plan file. */
function noteOtherGoal(files: Files, goal: { id: string; title: string; outcome: string }, from: string): boolean {
  const rel = `goals/${goal.id}.md`;
  const data = files.get(rel);
  if (!data) return false;
  const plan = parsePlanFile(data.toString("utf8"), goal.id);
  const text = `Other wording from ${from}: ${goal.title}.${goal.outcome ? ` Done when: ${goal.outcome}` : ""}`;
  if (!plan.notes.some((n) => n.text === text)) {
    plan.addNote(text);
    files.set(rel, Buffer.from(plan.toString(), "utf8"));
  }
  return true;
}

/** Renames a goal's messages and pictures in a project, when nothing is there under the new ID. */
function moveLocal(plan: string, id: string, to: string): void {
  for (const [from, next] of [[`talk/${id}.md`, `talk/${to}.md`], ...GOAL_FOLDERS.map((f) => [`${f}/${id}`, `${f}/${to}`])] as [string, string][]) {
    const [a, b] = [join(plan, from), join(plan, next)];
    try {
      if (existsSync(a) && !existsSync(b)) renameSync(a, b);
    } catch {
      // held open: it stays where it is, and nothing is lost
    }
  }
}

// ---- the round, with its lock, retry and state file ----------------------------------------------

const turns = new Map<string, Promise<unknown>>();

/** One sync round. Rounds in one process take turns, and so do processes (the plans folder is locked). */
export function syncOnce(deps: SyncDeps): Promise<SyncResult> {
  const next = (turns.get(deps.plansDir) ?? Promise.resolve()).then(() => round(deps));
  turns.set(deps.plansDir, next.catch(() => undefined));
  return next;
}

/** Adds clashes to the full list; the state file lists only the last ones. */
function logClashes(stateFile: string, conflicts: StoredConflict[]): void {
  if (!conflicts.length) return;
  try {
    appendFileSync(join(dirname(stateFile), CLASHES_FILE), conflicts.map((c) => `${JSON.stringify(c)}\n`).join(""));
  } catch {
    // the last ones are in the state file too
  }
}

async function round(deps: SyncDeps): Promise<SyncResult> {
  const now = deps.now ?? Date.now;
  const stateFile = deps.stateFile ?? syncStateFileFor(deps.settingsFile);
  const prior = readSyncState(stateFile);
  const attemptAt = new Date(now()).toISOString();
  const settings = readSettings(deps.settingsFile).sync;
  const finish = (r: SyncResult, pending: number, conflicts: StoredConflict[], left: Pick<SyncState, "skipped" | "elsewhere"> = prior): SyncResult => {
    logClashes(stateFile, conflicts);
    // the clashes are read again: one may have been brought back (clashes.ts) since the round began
    holdState(stateFile, () =>
      writeState(stateFile, {
        lastSync: r.ok ? attemptAt : prior.lastSync,
        lastAttempt: attemptAt,
        ok: r.ok,
        problem: r.problem,
        offline: r.offline,
        pending,
        conflicts: [...readSyncState(stateFile).conflicts, ...conflicts].slice(-KEEP_CONFLICTS),
        skipped: left.skipped,
        elsewhere: left.elsewhere,
      }),
    );
    return r;
  };
  if (!settings.enabled || !existsSync(join(deps.plansDir, ".git"))) {
    return finish({ ok: false, offline: false, changed: false, pushed: false, conflicts: 0, problem: NOT_SET_UP }, prior.pending, []);
  }
  const host = deps.host || hostname();
  try {
    const last = await withLockAsync(
      deps.plansDir,
      async () => {
        let r = await oneRound(deps, settings.talk, readSettings(deps.settingsFile).sync.projects, host, now, stateFile);
        const found = [...r.conflicts];
        const seen = new Set(found.map((c) => `${c.project}|${c.file}|${c.section}|${c.id}|${c.lost}`));
        let changed = r.changed;
        if (r.rejected) {
          // another computer pushed between our fetch and our push: merge with what it pushed and try once more
          r = await oneRound(deps, settings.talk, readSettings(deps.settingsFile).sync.projects, host, now, stateFile);
          found.push(...r.conflicts.filter((c) => !seen.has(`${c.project}|${c.file}|${c.section}|${c.id}|${c.lost}`)));
          changed ||= r.changed;
        }
        return { ...r, conflicts: found, changed };
      },
      { timeoutMs: 120_000, staleMs: 600_000 },
    );
    const result: SyncResult = {
      ok: !last.problem,
      offline: last.offline,
      changed: last.changed,
      pushed: last.pushed,
      conflicts: last.conflicts.length,
      problem: last.problem,
    };
    return finish(result, last.pending, last.conflicts, last);
  } catch (e) {
    const problem = `Plan sync hit a problem and will try again shortly: ${(e as Error).message}`;
    return finish({ ok: false, offline: false, changed: false, pushed: false, conflicts: 0, problem }, prior.pending, []);
  }
}

// ---- in the background ---------------------------------------------------------------------------

export interface BackgroundOptions extends Omit<SyncDeps, "projects" | "host"> {
  projects: () => string[];
  host?: string;
  /** How long after the last plan change to sync (default 5 s). */
  debounceMs?: number;
  /** How often to look for other computers' changes (default 5 minutes). */
  everyMs?: number;
  onRound?: (result: SyncResult) => void;
  /** A round is about to start. */
  onStart?: () => void;
}

export interface Background {
  /** A plan changed: sync soon. */
  changed(): void;
  /** Syncs now, without waiting for the quiet moment. */
  now(): Promise<void>;
  /** Resolves when no round is running or waiting. */
  idle(): Promise<void>;
  stop(): void;
}

export function startBackgroundSync(options: BackgroundOptions): Background {
  const debounceMs = options.debounceMs ?? 5000;
  const everyMs = options.everyMs ?? 5 * 60_000;
  let stopped = false;
  let debounce: NodeJS.Timeout | undefined;
  let inflight: Promise<void> = Promise.resolve();

  const go = (): Promise<void> => {
    inflight = inflight.then(async () => {
      if (stopped) return;
      try {
        // settings are read each round, so `sync off` and `sync connect` take effect with no restart
        if (!readSettings(options.settingsFile).sync.enabled) return;
        options.onStart?.();
        const result = await syncOnce({ ...options, host: options.host ?? hostname(), projects: options.projects() });
        options.onRound?.(result);
      } catch {
        // never into the hub; syncOnce has already put the problem in the state file
      }
    });
    return inflight;
  };

  const every = setInterval(() => void go(), everyMs);
  every.unref();
  void go();

  return {
    changed() {
      if (stopped) return;
      clearTimeout(debounce);
      debounce = setTimeout(() => void go(), debounceMs);
      debounce.unref();
    },
    now: () => go(),
    idle: async () => {
      let seen: Promise<void>;
      do {
        seen = inflight;
        await seen;
      } while (seen !== inflight);
    },
    stop() {
      stopped = true;
      clearInterval(every);
      clearTimeout(debounce);
    },
  };
}
