// "Use this one instead" (plan sync): brings back the change that lost a clash, and keeps the one it
// replaces in its place, so it can be swapped back. The next round takes it to the other computers.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseArchive } from "../archive.js";
import { tracked } from "../history.js";
import { withLock } from "../lock.js";
import { PROGRESSOR_DIR, ROADMAP_FILE } from "../project.js";
import { isLinked, oldKeys, syncKey } from "./identity.js";
import { replaceUnit } from "./merge.js";
import { writeWhole } from "./files.js";
import { type StoredConflict, holdState, keepBefore, preferred, readSyncState, writeState } from "./run.js";

/** What names a clash in a list or a command; it changes when the two versions are swapped. */
export const shortId = (c: StoredConflict): string => createHash("sha1").update([c.at, c.project, c.file, c.section, c.id, c.lost].join("\0")).digest("hex").slice(0, 8);

const GLOBAL_FILE = "global.json";
const isGlobal = (c: StoredConflict) => c.file === GLOBAL_FILE && c.project === "Global rules";

/** Whether there is a text to bring back, in a place sync writes: the state file is not taken at its word. */
export function usable(c: StoredConflict): boolean {
  if (c.note || c.copied || typeof c.lost !== "string" || !c.lost) return false;
  if (c.file === "archive") return /^[A-Za-z0-9_-]+$/.test(c.id);
  return isGlobal(c) || tracked(c.file);
}

export interface UseDeps {
  stateFile: string;
  settingsFile: string;
  globalFile: string;
  /** The project folders on this computer. */
  projects: string[];
  linksFile?: string;
  now?: () => number;
}

const read = (file: string): string => (existsSync(file) ? readFileSync(file, "utf8").replace(/\r\n/g, "\n") : "");

/** The project here a clash was in, by its key, or one it had before it got the key it has now. */
function projectOf(c: StoredConflict, deps: UseDeps): string {
  const all = deps.projects.filter((root) => existsSync(join(root, PROGRESSOR_DIR, ROADMAP_FILE))).map((root) => ({ root, key: syncKey(root, { links: deps.linksFile }) }));
  let fits = all.filter((p) => p.key === c.project);
  if (!fits.length) fits = all.filter((p) => !isLinked(p.root, deps.linksFile) && oldKeys(p.root, p.key).includes(c.project));
  if (new Set(fits.map((p) => p.key)).size > 1) throw new Error(`More than one project here could be ${c.project}, so this can't tell which to change.`);
  if (!fits.length) throw new Error(`The project of this clash (${c.project}) isn't on this computer.`);
  return fits.map((p) => p.root).reduce(preferred);
}

/** The archived plan of a goal, as the archive holds it. */
function archived(plan: string, goal: string): string {
  const dir = join(plan, "archive");
  if (!existsSync(dir)) return "";
  for (const f of readdirSync(dir)) {
    const found = f.endsWith(".md") ? parseArchive(read(join(dir, f))).find((g) => g.id === goal) : undefined;
    if (found) return found.text;
  }
  return "";
}

/** Puts the lost text into the plan and returns what stood there. */
function swap(c: StoredConflict, deps: UseDeps, now: Date): string {
  if (isGlobal(c)) {
    return withLock(deps.globalFile, () => {
      const was = existsSync(deps.globalFile) ? readFileSync(deps.globalFile, "utf8") : "";
      writeWhole(deps.globalFile, Buffer.from(c.lost, "utf8"));
      return was;
    });
  }
  const root = projectOf(c, deps);
  const plan = join(root, PROGRESSOR_DIR);
  const rel = c.file === "archive" ? `goals/${c.id}.md` : c.file;
  return withLock(root, () => {
    const current = read(join(plan, rel));
    let next = c.lost;
    let was: string;
    if (c.file === "archive") was = current || archived(plan, c.id);
    else {
      // stamped now, so it also wins where the two meet again
      const stamped = c.lost.replace(/^(\s+- updated:[ \t]*)\S+/m, `$1${now.toISOString()}`);
      ({ text: next, was } = replaceUnit(current, c.section, c.id, stamped));
    }
    const before = new Map([[ROADMAP_FILE, Buffer.from(read(join(plan, ROADMAP_FILE)))]]);
    if (current || was) before.set(rel, Buffer.from(current || was));
    keepBefore(deps.settingsFile, plan, before, [rel], now, "sync_use", "Developer");
    writeWhole(join(plan, ...rel.split("/")), Buffer.from(next, "utf8"));
    return was;
  });
}

/** Brings back the clash named `ref`, and returns it as it now is: what it lost is what was replaced. */
export function useOther(ref: string, deps: UseDeps): StoredConflict {
  return holdState(deps.stateFile, () => {
    const state = readSyncState(deps.stateFile);
    const i = state.conflicts.findIndex((c) => shortId(c) === ref);
    const c = state.conflicts[i];
    if (!c) throw new Error(`No clash ${ref}. "progressor-mcp sync clashes" lists them.`);
    if (!usable(c)) throw new Error("This one can't be brought back: there is nothing to bring back (a removed item, a picture, or both versions are already in the plan).");
    const was = swap(c, deps, new Date((deps.now ?? Date.now)()));
    const swapped: StoredConflict = { ...c, lost: was, kept: c.kept === "ours" ? "theirs" : "ours" };
    state.conflicts[i] = swapped;
    writeState(deps.stateFile, state);
    return swapped;
  });
}
