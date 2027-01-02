// The per-user list of projects that run Progressor, and of the Workspaces the Developer pointed the
// dashboard at, so the one dashboard can show all of them (ADR 0001). Each entry
// only says where a folder is; the dashboard reads each project's own .progressor/ markdown, which
// stays the source of truth.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { noteNewComputer } from "../newComputer.js";
import { PROGRESSOR_DIR } from "../project.js";
import { slugify } from "../roadmap.js";
import { planRootFor } from "../worktree.js";
import { isClaudeSpare } from "../root.js";

export interface ProjectEntry {
  /** Stable ID used in dashboard URLs: the folder name plus a short hash of the full path. */
  id: string;
  /** The folder name. */
  name: string;
  /** The project folder's full path. */
  root: string;
  /** The ID of the Workspace the project was found in, if any (the innermost one). */
  workspace?: string;
  /** Set on the dashboard's list only: its folder kept failing to be watched live, so it is checked every few seconds instead. */
  notWatchedLive?: boolean;
}

/** A folder the dashboard scans for projects. Same shape and IDs as a project's entry. */
export type WorkspaceEntry = Omit<ProjectEntry, "workspace">;

interface RegistryFile {
  projects: ProjectEntry[];
  workspaces: WorkspaceEntry[];
}

/** `~/.progressor/projects.json`, or the file named by `PROGRESSOR_REGISTRY`. */
export function defaultRegistryFile(): string {
  return process.env.PROGRESSOR_REGISTRY || join(homedir(), ".progressor", "projects.json");
}

/** Paths compare without case on Windows, where C:\App and c:\app are the same folder. */
export const pathKey = (root: string) => (process.platform === "win32" ? resolve(root).toLowerCase() : resolve(root));

export function projectEntry(root: string): WorkspaceEntry {
  const full = resolve(root);
  const name = basename(full) || full;
  const hash = createHash("sha1").update(pathKey(full)).digest("hex").slice(0, 6);
  return { id: `${slugify(name) || "project"}-${hash}`, name, root: full };
}

const isEntry = (p: any): p is WorkspaceEntry =>
  typeof p?.id === "string" && typeof p?.name === "string" && typeof p?.root === "string";

function read(file: string): RegistryFile {
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as { projects?: unknown; workspaces?: unknown };
    const list = (v: unknown) => (Array.isArray(v) ? v.filter(isEntry).map(({ id, name, root }) => ({ id, name, root })) : []);
    return { projects: list(data.projects), workspaces: list(data.workspaces) };
  } catch {
    return { projects: [], workspaces: [] };
  }
}

/** Writes one list; projects.json holds only the projects, workspaces.json only the Workspaces and hidden.json the removed projects. */
function write(file: string, data: Partial<RegistryFile> | { hidden: WorkspaceEntry[] }): void {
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

/** Adds an entry to one of the registry's lists, if it is not there yet. Returns its entry. */
function add(kind: keyof RegistryFile, root: string, file: string): WorkspaceEntry {
  const entry = projectEntry(root);
  const data = read(file);
  if (!data[kind].some((p) => p.id === entry.id)) {
    noteNewComputer(dirname(file));
    data[kind].push(entry);
    write(file, { [kind]: data[kind] });
  }
  return entry;
}

const byName = (a: WorkspaceEntry, b: WorkspaceEntry) => a.name.localeCompare(b.name) || a.root.localeCompare(b.root);

/**
 * Whether a folder's .progressor is Progressor's own, with the project list and the plan sync's copy: the
 * home folder. As a project it would be watched for plan changes, and every sync would start another.
 */
export const isOwnFolder = (root: string, file = defaultRegistryFile()): boolean => pathKey(join(root, PROGRESSOR_DIR)) === pathKey(dirname(file));

/**
 * Adds a project to the registry, if it is not there yet. Returns its entry. A Progressor server
 * calls it when it starts in a project, so a project the Developer removed from the dashboard comes
 * back once their AI uses Progressor there again.
 */
export function registerProject(root: string, file = defaultRegistryFile()): ProjectEntry {
  root = mainRootOf(root);
  if (isClaudeSpare(root) || isOwnFolder(root, file)) return projectEntry(root); // never listed: a chat waiting for its project (root.ts), or no project at all
  unhideProject(root, file);
  return add("projects", root, file);
}

/**
 * The projects the Developer removed from the dashboard, in their own file beside the projects'
 * (`~/.progressor/hidden.json`), so a Progressor server from before this list, which rewrites
 * projects.json, cannot drop it. It keeps a removed project from coming back through a Workspace scan.
 */
const hiddenFile = (registryFile: string) => join(dirname(registryFile), "hidden.json");

function readHidden(registryFile: string): WorkspaceEntry[] {
  try {
    const data = JSON.parse(readFileSync(hiddenFile(registryFile), "utf8")) as { hidden?: unknown };
    return Array.isArray(data.hidden) ? data.hidden.filter(isEntry).map(({ id, name, root }) => ({ id, name, root })) : [];
  } catch {
    return [];
  }
}

const writeHidden = (registryFile: string, hidden: WorkspaceEntry[]) => write(hiddenFile(registryFile), { hidden });

/**
 * Takes a project off the dashboard: off the project list, and hidden from Workspace scans. Its
 * folder and its .progressor/ plan are not touched. Gives its entry.
 */
export function removeProject(root: string, file = defaultRegistryFile()): WorkspaceEntry {
  const entry = projectEntry(root);
  const data = read(file);
  const kept = data.projects.filter((p) => p.id !== entry.id);
  if (kept.length !== data.projects.length) write(file, { projects: kept });
  const hidden = readHidden(file);
  if (!hidden.some((h) => h.id === entry.id)) writeHidden(file, [...hidden, entry]);
  return entry;
}

/** Shows a removed project again. True when it was hidden. */
export function unhideProject(root: string, file = defaultRegistryFile()): boolean {
  const { id } = projectEntry(root);
  const hidden = readHidden(file);
  const kept = hidden.filter((h) => h.id !== id);
  if (kept.length === hidden.length) return false;
  writeHidden(file, kept);
  return true;
}

/** The IDs of the projects the Developer removed from the dashboard. */
export function hiddenProjectIds(file = defaultRegistryFile()): Set<string> {
  return new Set(readHidden(file).map((h) => h.id));
}

/**
 * The folder a project's plan lives in: a linked git worktree is the project it was made from (its
 * main checkout, when that has a plan), not a project of its own, however it came to hold a copy of the plan.
 */
export const mainRootOf = (root: string): string => planRootFor(root).root;

/** Every registered folder, with a plan or not. */
export const registeredRoots = (file = defaultRegistryFile()): string[] => read(file).projects.map((p) => p.root);

/** Where Linux and macOS attach other drives. */
const MOUNTS = ["/mnt", "/media", "/run/media", "/Volumes"];

/** Whether a missing folder may only be out of reach: on a drive or network share that is not connected now. */
function maybeAway(root: string, exists: (path: string) => boolean): boolean {
  let near = root;
  while (!exists(near)) {
    const up = dirname(near);
    if (up === near) return true; // not even the drive is there
    near = up;
  }
  if (process.platform === "win32") return false;
  if (MOUNTS.some((m) => root.startsWith(`${m}/`))) return true;
  try {
    // an empty folder may be where a drive is attached; the worktrees folder a tool left behind is not
    return basename(near) !== "worktrees" && readdirSync(near).length === 0;
  } catch {
    return true;
  }
}

/**
 * Forgets the registered folders that no longer exist (deleted worktrees and test folders mostly), and
 * says how many. One on a drive that is not connected stays. Only the list changes, and a folder that
 * comes back is registered again when an AI uses Progressor there.
 */
export function forgetMissingProjects(file = defaultRegistryFile(), exists: (path: string) => boolean = existsSync): number {
  const { projects } = read(file);
  const kept = projects.filter((p) => exists(p.root) || maybeAway(p.root, exists));
  if (kept.length < projects.length) write(file, { projects: kept });
  return projects.length - kept.length;
}

/** The registered projects that still have a progress record, by name; a worktree an older Progressor registered counts as its main checkout, once. */
export function listProjects(file = defaultRegistryFile()): ProjectEntry[] {
  const seen = new Set<string>();
  const out: ProjectEntry[] = [];
  for (const p of read(file).projects) {
    const main = mainRootOf(p.root);
    const entry = main === p.root ? p : { ...projectEntry(main) };
    // one of Claude's spare folders, listed by an older version, is no project
    if (isClaudeSpare(entry.root) || isOwnFolder(entry.root, file)) continue;
    if (!existsSync(join(entry.root, PROGRESSOR_DIR)) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push(entry);
  }
  return out.sort(byName);
}

/**
 * Workspaces live in their own file beside the projects' (`~/.progressor/workspaces.json`), so a
 * Progressor server from before Workspaces, which rewrites projects.json, cannot drop them.
 */
const workspacesFile = (registryFile: string) => join(dirname(registryFile), "workspaces.json");

/** Remembers a folder as a Workspace, so the dashboard keeps showing the projects in it. */
export function addWorkspace(root: string, file = defaultRegistryFile()): WorkspaceEntry {
  return add("workspaces", root, workspacesFile(file));
}

/** Stops showing a Workspace. Projects found in it stay registered if a Progressor server added them. */
export function forgetWorkspace(root: string, file = defaultRegistryFile()): boolean {
  const { id } = projectEntry(root);
  const data = read(workspacesFile(file));
  const kept = data.workspaces.filter((w) => w.id !== id);
  if (kept.length === data.workspaces.length) return false;
  write(workspacesFile(file), { workspaces: kept });
  return true;
}

/** The Workspaces whose folder still exists, by name. */
export function listWorkspaces(file = defaultRegistryFile()): WorkspaceEntry[] {
  return read(workspacesFile(file)).workspaces.filter((w) => existsSync(w.root)).sort(byName);
}
