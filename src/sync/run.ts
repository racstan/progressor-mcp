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
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { hostname } from "node:os";
import { withLock, withLockAsync } from "../lock.js";
import { ARCHIVE_DIR } from "../archive.js";
import { PRIVATE_GITIGNORE, PROGRESSOR_DIR, ROADMAP_FILE } from "../project.js";
import { readSettings } from "../settings.js";
import { type Run, realRun } from "./connect.js";
import { isChosen } from "./choice.js";
import { syncKey } from "./identity.js";
import { mergePlanFolder } from "./merge.js";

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
  project: string;
  host: string;
  at: string;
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
}

const KEEP_CONFLICTS = 50;
/** How often a plan that changed while it was being merged is merged again before the round is left for later. */
const MERGE_TRIES = 5;
const GLOBAL_KEY = ".global";
const GLOBAL_NAME = "global.json";
/** The repo's commit each project here was last merged with, by key, kept inside the clone's .git folder. */
const SYNCED_FILE = "progressor-synced.json";
const NOT_SET_UP = "Plan sync isn't set up on this computer. Run: progressor-mcp sync connect";
const OFFLINE = "Can't reach GitHub; your changes will sync when you're back online.";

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
    };
  } catch {
    return { ok: false, offline: false, pending: 0, conflicts: [] };
  }
}

function writeState(file: string, state: SyncState): void {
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

/** Whether a path inside .progressor/ is shared: plan files always; messages, screenshots and attachments when `talk` is on. */
export function syncable(rel: string, talk: boolean): boolean {
  if (rel.includes(".tmp") || rel.endsWith(".lock")) return false;
  const parts = rel.split("/");
  if (parts.length === 1) return rel.endsWith(".md");
  if (parts.length === 2 && parts[0] === "goals") return rel.endsWith(".md");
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
function collect(dir: string, talk: boolean): { files: Files; times: Map<string, number> } {
  const names: string[] = [];
  walk(dir, "", names);
  const files: Files = new Map();
  const times = new Map<string, number>();
  for (const rel of names) {
    if (!syncable(rel, talk)) continue;
    try {
      files.set(rel, readFileSync(join(dir, rel)));
      times.set(rel, statSync(join(dir, rel)).mtimeMs);
    } catch {
      // gone while reading
    }
  }
  return { files, times };
}

function writeWhole(path: string, data: Buffer): void {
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
}

function readSynced(plansDir: string): Synced {
  try {
    const d = JSON.parse(readFileSync(join(plansDir, ".git", SYNCED_FILE), "utf8")) as unknown;
    if (Array.isArray(d)) return { agreed: new Map(d.filter((k): k is string => typeof k === "string").map((k) => [k, ""])), talk: new Set() };
    const { agreed, talk } = d as { agreed?: unknown; talk?: unknown };
    const commits = new Map(Object.entries(agreed && typeof agreed === "object" ? agreed : {}).filter((e): e is [string, string] => /^[0-9a-f]{40,64}$/.test(String(e[1]))));
    return { agreed: commits, talk: new Set(Array.isArray(talk) ? talk.filter((k): k is string => typeof k === "string") : []) };
  } catch {
    return { agreed: new Map(), talk: new Set() };
  }
}

/** Whether a set of files holds a plan: without a Roadmap (or with an empty one) its files are missing, not deleted on purpose. */
const hasPlan = (files: Files): boolean => (files.get(ROADMAP_FILE)?.toString("utf8").trim() ?? "") !== "";

/** Whether a goal's missing file was lost: the Roadmap here still lists the goal, and the goal was not moved to the archive. */
function lostGoalFile(rel: string, ours: Files, archived: () => string): boolean {
  const id = /^goals\/(.+)\.md$/.exec(rel)?.[1];
  if (!id || ours.has(rel)) return false;
  const listed = ours.get(ROADMAP_FILE)?.toString("utf8").split(/\r?\n/).some((l) => l.trimEnd().endsWith(` ^${id}`));
  return listed === true && !archived().includes(`<!-- archived goal: ${id} |`);
}

/** Everything in a plan's archive files, as one text. */
function archiveText(plan: string): string {
  try {
    const dir = join(plan, ARCHIVE_DIR);
    return readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
  } catch {
    return "";
  }
}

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

/** Of two folders with one key (a repo and its worktrees) the one to use: the main checkout, else the shorter path. */
function preferred(a: string, b: string): string {
  const ma = isMainCheckout(a);
  if (ma !== isMainCheckout(b)) return ma ? a : b;
  return b.length < a.length ? b : a;
}

async function oneRound(deps: SyncDeps, talk: boolean, chosen: string[], host: string, now: () => number): Promise<Round> {
  const run = deps.run ?? realRun;
  const plansDir = deps.plansDir;
  const g = (args: string[]) => run("git", ["-c", "core.autocrlf=false", "-c", "core.safecrlf=false", ...args], plansDir);
  const globalFile = deps.globalFile ?? join(dirname(deps.settingsFile), GLOBAL_NAME);
  const at = new Date(now()).toISOString();

  // Every chosen project, by key (two folders with the same key: the main checkout, not a worktree).
  // A project that is not chosen is left out entirely: its folder in the clone stays as it is.
  const byKey = new Map<string, string>();
  for (const root of deps.projects) {
    if (!existsSync(root)) continue; // moved, deleted or on a drive that is not there: its plan stays as it is
    const key = syncKey(root, { links: deps.linksFile, remote: deps.remote });
    if (!isChosen(chosen, key)) continue;
    const had = byKey.get(key);
    byKey.set(key, had === undefined ? root : preferred(had, root));
  }
  const synced = readSynced(plansDir);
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
  try {
    await g(["fetch", "--quiet", "origin"]);
  } catch {
    offline = true;
  }
  const refs = offline ? before : await remoteRefs(g);
  const branch = pickBranch(refs);
  const theirsSha = refs.get(branch);
  await checkout(theirsSha);

  // Plans in the repo that no project here has: a folder with that git address and no plan yet gets it.
  const found = new Set<string>();
  if (deps.find && theirsSha) {
    const plans = (await g(["ls-files", "-z", "--", `:(glob)**/${ROADMAP_FILE}`])).split("\0").map((f) => f.slice(0, -ROADMAP_FILE.length - 1));
    // never by a folder's name alone: two unrelated projects can share one
    const without = new Set(plans.filter((key) => key && !key.startsWith("folder/") && !byKey.has(key) && isChosen(chosen, key)));
    if (without.size) for (const root of deps.find()) {
      const key = syncKey(root, { links: deps.linksFile, remote: deps.remote });
      if (!without.has(key)) continue;
      byKey.set(key, byKey.has(key) ? preferred(byKey.get(key)!, root) : root);
      found.add(key);
    }
  }

  // BASE: per key, the repo as it was when this computer last merged it. A key never merged here, or
  // whose commit the repo's history no longer holds (a replaced repo), has none: what the repo holds and
  // what is here are then merged as two versions, so neither side is overwritten or deleted.
  const inHistory = async (sha: string) => theirsSha !== undefined && (sha === theirsSha || (await g(["merge-base", "--is-ancestor", sha, theirsSha]).then(() => true, () => false)));
  const good = new Map<string, boolean>();
  let made: { sha: string; files: string[] }[] | undefined;
  const bases = new Map<string, string[]>();
  for (const key of [...byKey.keys(), GLOBAL_KEY]) {
    let sha = synced.agreed.get(key);
    // An older version noted no commit per key: the last one this clone made for it is one both sides had.
    if (sha === "") sha = (made ??= await madeHere(g)).find((c) => c.files.some((f) => f.startsWith(`${key}/`)))?.sha;
    if (!sha) continue;
    if (!good.has(sha)) good.set(sha, await inHistory(sha));
    if (good.get(sha)) bases.set(sha, [...(bases.get(sha) ?? []), key]);
  }
  const base = new Map<string, Files>();
  let globalBase: Buffer | undefined;
  const older = [...bases].filter(([sha]) => sha !== theirsSha);
  for (const [sha, keys] of older) {
    await checkout(sha);
    for (const key of keys) {
      if (key === GLOBAL_KEY) globalBase = cloneGlobal();
      else base.set(key, collect(keyDir(key), talk && synced.talk.has(key)).files);
    }
  }
  if (older.length) await checkout(theirsSha);
  const globalTheirs = cloneGlobal();
  const theirs = new Map<string, Files>();
  for (const key of byKey.keys()) theirs.set(key, collect(keyDir(key), talk).files);
  for (const key of bases.get(theirsSha ?? "") ?? []) {
    // the same files as theirs, so not read (and held) twice
    if (key === GLOBAL_KEY) globalBase = globalTheirs;
    else base.set(key, synced.talk.has(key) ? theirs.get(key)! : new Map([...theirs.get(key)!].filter(([rel]) => syncable(rel, false))));
  }
  const theirTime = new Map<string, number>();
  const timeOfTheirs = async (key: string, rel: string): Promise<number | undefined> => {
    const id = `${key}/${rel}`;
    if (theirTime.has(id)) return theirTime.get(id);
    const out = await g(["log", "-1", "--format=%ct", theirsSha!, "--", id]).catch(() => "");
    const t = Number(out.trim()) * 1000;
    if (t > 0) theirTime.set(id, t);
    return t > 0 ? t : undefined;
  };

  /** Merges one folder's three versions; the clone's folder is then made to match and the project's is returned. */
  const conflicts: StoredConflict[] = [];
  async function merge(key: string, label: string, local: Files, oursTimes: Map<string, number>, archived: () => string): Promise<Files> {
    // An empty Roadmap is a lost one. A side without its Roadmap has lost its plan: with no base, all of the other side's is kept.
    const present = (files: Files): Files => (hasPlan(files) || !files.has(ROADMAP_FILE) ? files : new Map([...files].filter(([rel]) => rel !== ROADMAP_FILE)));
    const ours = present(local);
    const t = present(theirs.get(key)!);
    const agreed = base.get(key);
    const b: Files = new Map(agreed && (!hasPlan(agreed) || (hasPlan(ours) && hasPlan(t))) ? agreed : []);
    for (const rel of [...b.keys()]) if (lostGoalFile(rel, ours, archived)) b.delete(rel);
    const out: Files = new Map();
    const both = new Map<string, true>();
    const textB = new Map<string, string>();
    const textO = new Map<string, string>();
    const textT = new Map<string, string>();
    for (const rel of [...new Set([...ours.keys(), ...t.keys()])].sort()) {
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
        const keepOurs = (oursTimes.get(rel) ?? 0) >= (tt ?? 0);
        out.set(rel, keepOurs ? o : th);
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
      const merged = mergePlanFolder(textB, textO, textT, { oursTimes: oursTimesMap, theirsTimes });
      for (const [rel, text] of merged.files) out.set(rel, Buffer.from(text, "utf8"));
      for (const c of merged.conflicts) conflicts.push({ file: c.file, section: c.section, id: c.id, kept: c.kept, lost: c.lost, project: label, host, at });
    }
    // make the clone's folder match
    const dir = keyDir(key);
    const have = collect(dir, talk).files;
    for (const rel of have.keys()) if (!out.has(rel)) rmSync(join(dir, rel), { force: true });
    for (const [rel, data] of out) if (!same(have.get(rel), data)) writeWhole(join(dir, rel), data);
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
      const out = await merge(key, key, local.files, local.times, () => archiveText(plan));
      const writes = [...out].filter(([rel, data]) => !same(local.files.get(rel), data));
      const deletes = [...local.files.keys()].filter((rel) => !out.has(rel));
      if (!writes.length && !deletes.length) break;
      deps.beforeWrite?.(root);
      const written = withLock(root, () => {
        if (!sameFiles(collect(plan, talk).files, local.files)) return false;
        // a plan new to this folder stays out of the project's git until the Developer shares it
        if (!hasPlan(local.files) && !existsSync(join(plan, ".gitignore"))) writeWhole(join(plan, ".gitignore"), Buffer.from(PRIVATE_GITIGNORE));
        for (const [rel, data] of writes) writeWhole(join(plan, ...rel.split("/")), data);
        for (const rel of deletes) rmSync(join(plan, ...rel.split("/")), { force: true });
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
        result = (times.get(GLOBAL_NAME) ?? 0) >= tt ? o : t;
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
    }
    try {
      writeWhole(join(plansDir, ".git", SYNCED_FILE), Buffer.from(JSON.stringify({ agreed: Object.fromEntries([...synced.agreed].filter(([, sha]) => sha)), talk: [...synced.talk] })));
    } catch {
      // without the note the next round merges with an older base or none, which loses nothing
    }
  };
  agree(theirsSha);

  // Commit what changed in the clone.
  let committed = false;
  await g(["add", "-A"]);
  if ((await g(["status", "--porcelain"])).trim()) {
    await g(["-c", "user.name=Progressor", "-c", "user.email=progressor@localhost", "commit", "-q", "-m", `Sync from ${host}`]);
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
  if (offline) problem = OFFLINE;
  else if (pending > 0) {
    try {
      await g(["push", "--quiet", "origin", `HEAD:${branch}`]);
      pushed = true;
      pending = 0;
      agree((await g(["rev-parse", "HEAD"])).trim());
    } catch {
      rejected = true;
      problem = "Couldn't upload your plan changes just now; Progressor will try again shortly.";
    }
  }
  return { offline, changed: committed || changedProject, pushed, rejected, pending, conflicts, problem };
}

// ---- the round, with its lock, retry and state file ----------------------------------------------

const turns = new Map<string, Promise<unknown>>();

/** One sync round. Rounds in one process take turns, and so do processes (the plans folder is locked). */
export function syncOnce(deps: SyncDeps): Promise<SyncResult> {
  const next = (turns.get(deps.plansDir) ?? Promise.resolve()).then(() => round(deps));
  turns.set(deps.plansDir, next.catch(() => undefined));
  return next;
}

async function round(deps: SyncDeps): Promise<SyncResult> {
  const now = deps.now ?? Date.now;
  const stateFile = deps.stateFile ?? syncStateFileFor(deps.settingsFile);
  const prior = readSyncState(stateFile);
  const attemptAt = new Date(now()).toISOString();
  const settings = readSettings(deps.settingsFile).sync;
  const finish = (r: SyncResult, pending: number, conflicts: StoredConflict[]): SyncResult => {
    writeState(stateFile, {
      lastSync: r.ok ? attemptAt : prior.lastSync,
      lastAttempt: attemptAt,
      ok: r.ok,
      problem: r.problem,
      offline: r.offline,
      pending,
      conflicts: [...prior.conflicts, ...conflicts].slice(-KEEP_CONFLICTS),
    });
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
        let r = await oneRound(deps, settings.talk, settings.projects, host, now);
        const found = [...r.conflicts];
        const seen = new Set(found.map((c) => `${c.project}|${c.file}|${c.section}|${c.id}|${c.lost}`));
        let changed = r.changed;
        if (r.rejected) {
          // another computer pushed between our fetch and our push: merge with what it pushed and try once more
          r = await oneRound(deps, settings.talk, settings.projects, host, now);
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
    return finish(result, last.pending, last.conflicts);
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
