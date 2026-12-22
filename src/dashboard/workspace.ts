// A Workspace is any folder the dashboard is pointed at, together with every Project inside it: the
// folders with a Roadmap in their own .progressor/. Finding them only reads the disk; nothing is
// ever created.
import { type Dirent, existsSync, readdirSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { PROGRESSOR_DIR, ROADMAP_FILE } from "../project.js";
import { type ProjectEntry, defaultRegistryFile, hiddenProjectIds, isOwnFolder, listProjects, listWorkspaces, mainRootOf, pathKey, projectEntry } from "./registry.js";

/** Folders that hold dependencies or build output, never a Project of their own. */
const SKIPPED = new Set([
  "node_modules", "bower_components", "vendor", "dist", "build", "out", "target", "coverage",
  "venv", "env", "__pycache__", "site-packages", "Pods", "DerivedData", "fixtures",
  // operating-system folders full of app data, never a Project
  "AppData", "Library", "Application Data",
]);

export interface FindOptions {
  /** How many folders below the Workspace to look. */
  maxDepth?: number;
  /** How many folders to read at most, so a huge folder (a whole drive) stays quick. */
  maxFolders?: number;
}

export const isProject = (dir: string) => existsSync(join(dir, PROGRESSOR_DIR, ROADMAP_FILE));

/** The Projects in a Workspace, the Workspace folder itself included, nearest first. */
export function findProjects(workspace: string, { maxDepth = 5, maxFolders = 20_000 }: FindOptions = {}): string[] {
  const found: string[] = [];
  let queue = [resolve(workspace)];
  let read = 0;
  for (let depth = 0; depth <= maxDepth && queue.length > 0; depth++) {
    const next: string[] = [];
    for (const dir of queue) {
      if (read++ >= maxFolders) return found;
      if (isProject(dir)) found.push(dir);
      if (depth === maxDepth) continue;
      let entries: Dirent[];
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        continue; // unreadable or gone
      }
      // Links are not followed, so a link back up the tree cannot loop.
      for (const e of entries)
        if (e.isDirectory() && !e.name.startsWith(".") && !SKIPPED.has(e.name)) next.push(join(dir, e.name));
    }
    queue = next;
  }
  return found;
}

/** Folders read between pauses in findProjectsAsync. */
const FOLDERS_PER_TURN = 50;

/**
 * Like findProjects, but pauses every few folders, so the dashboard keeps answering during a big scan.
 * It reads each folder synchronously all the same: node's asynchronous file reads wake libuv's worker
 * thread, whose 8 MB stack Windows commits for good (memory rule s11).
 */
export async function findProjectsAsync(workspace: string, { maxDepth = 5, maxFolders = 20_000 }: FindOptions = {}): Promise<string[]> {
  const found: string[] = [];
  let queue = [resolve(workspace)];
  let read = 0;
  for (let depth = 0; depth <= maxDepth && queue.length > 0; depth++) {
    const next: string[] = [];
    for (const dir of queue) {
      if (read++ >= maxFolders) return found;
      if (read % FOLDERS_PER_TURN === 0) await new Promise((r) => setImmediate(r));
      if (existsSync(join(dir, PROGRESSOR_DIR, ROADMAP_FILE))) found.push(dir);
      if (depth === maxDepth) continue;
      let entries: Dirent[];
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries)
        if (e.isDirectory() && !e.name.startsWith(".") && !SKIPPED.has(e.name)) next.push(join(dir, e.name));
    }
    queue = next;
  }
  return found;
}

export interface WorkspaceScansOptions {
  /** How long a scan is used before the Workspace is scanned again (in the background). */
  maxAgeMs: number;
  /** Called when a background scan found a different list, so the dashboard can update its pages. */
  onFresh?: () => void;
  scan?: (workspace: string) => string[];
  scanAsync?: (workspace: string) => Promise<string[]>;
  now?: () => number;
}

/**
 * Each Workspace's Projects from its last scan. Only the first look (nothing to show yet) and a rescan
 * that was asked for scan on the spot; a scan grown old is still used while a new one runs in the
 * background, one at a time per Workspace, so no request waits for a big folder to be walked.
 */
export class WorkspaceScans {
  private readonly last = new Map<string, { at: number; roots: string[] }>();
  private readonly running = new Set<string>();
  constructor(private readonly options: WorkspaceScansOptions) {}

  get(workspace: string, force: boolean): string[] {
    const { maxAgeMs, now = Date.now, scan = (w: string) => findProjects(w) } = this.options;
    const last = this.last.get(workspace);
    if (!last || force) {
      const roots = scan(workspace);
      this.last.set(workspace, { at: now(), roots });
      return roots;
    }
    if (now() - last.at >= maxAgeMs && !this.running.has(workspace)) this.refresh(workspace);
    return last.roots;
  }

  private refresh(workspace: string): void {
    const { now = Date.now, scanAsync = (w: string) => findProjectsAsync(w) } = this.options;
    this.running.add(workspace);
    scanAsync(workspace)
      .then((roots) => {
        const before = this.last.get(workspace)?.roots;
        this.last.set(workspace, { at: now(), roots });
        if (JSON.stringify(before) !== JSON.stringify(roots)) this.options.onFresh?.();
      })
      .catch(() => undefined) // tried again at the next look
      .finally(() => this.running.delete(workspace));
  }
}

/** Whether a folder is the Workspace folder or inside it. */
const within = (dir: string, workspace: string) => {
  const d = pathKey(dir);
  const w = pathKey(workspace);
  return d === w || d.startsWith(w.endsWith(sep) ? w : w + sep);
};

/**
 * Every project the dashboard shows: the ones Progressor servers registered and the ones found in
 * the Workspaces (less the ones the Developer removed), each once, by name. A project inside a Workspace is tagged with the innermost one.
 */
export function allProjects(
  registryFile = defaultRegistryFile(),
  scan: (workspace: string) => string[] = (w) => findProjects(w),
): ProjectEntry[] {
  const workspaces = listWorkspaces(registryFile).sort((a, b) => b.root.length - a.root.length);
  const byId = new Map<string, ProjectEntry>();
  // A project the Developer removed from the dashboard stays off it (and is no longer watched), though a
  // Workspace still holds it or an older Progressor rewrote projects.json with it in; registerProject unhides it.
  const hidden = hiddenProjectIds(registryFile);
  for (const p of listProjects(registryFile)) if (!hidden.has(p.id)) byId.set(p.id, p);
  for (const w of workspaces) for (const root of scan(w.root)) {
    // a scan is reused for a while: a project folder renamed, moved or deleted since then is left out
    if (!existsSync(join(root, PROGRESSOR_DIR)) || isOwnFolder(root, registryFile)) continue;
    const entry = projectEntry(mainRootOf(root)); // a worktree is its main checkout (registry.ts)
    if (!byId.has(entry.id) && !hidden.has(entry.id)) byId.set(entry.id, entry);
  }
  return [...byId.values()]
    .map((p) => {
      const ws = workspaces.find((w) => within(p.root, w.root));
      return ws ? { ...p, workspace: ws.id } : { ...p };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.root.localeCompare(b.root));
}
