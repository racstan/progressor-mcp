// Setting a folder up for Progressor from another chat or the dashboard: the same pieces `init` makes
// (AI app connection, hooks, the note to the Agent, the private plan folder), worked out first so they
// can be shown before anything is written. Only what is MISSING is added: a hook, MCP entry or note that
// works is never rewritten, wherever it lives (project, local or user settings; CLAUDE.md or AGENTS.md).
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { type Change, type Launch, applyChanges, planInit } from "./init.js";
import { PROGRESSOR_DIR, type Project } from "./project.js";
import { unsafeRoot } from "./root.js";

export interface SetupPlan {
  /** The folder's real path. */
  root: string;
  /** Whether the folder has no plan yet, so setting it up also starts one. */
  starting: boolean;
  /** What would change, in init's words; empty when the folder is fully set up. */
  changes: Change[];
}

export interface SetupOptions {
  /** Where Claude Code keeps the user's own settings and ~/.claude.json; the home folder. */
  home?: string;
  /** ~/.claude.json already read (so a scan reads it once). */
  config?: Record<string, any> | null;
  /** Refuse a folder with no plan (the dashboard's Set up is for projects, not for starting plans). */
  existingOnly?: boolean;
}

/** Claude Code's ~/.claude.json, or undefined when missing or unreadable. */
export function readClaudeConfig(home = homedir()): Record<string, any> | undefined {
  try {
    return JSON.parse(readFileSync(join(home, ".claude.json"), "utf8"));
  } catch {
    return undefined;
  }
}

/** Whether a folder is inside Progressor's central folder (~/.progressor, or the one holding the project list): plan-sync copies, not projects. */
export function insideCentral(root: string, registryFile?: string, home = homedir()): boolean {
  const central = [join(home, ".progressor"), ...(registryFile ? [resolve(registryFile, "..")] : [])];
  return central.some((c) => {
    const rel = relative(resolve(c), resolve(root));
    return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
  });
}

/** Whether a registered folder is not a project Set up could touch: a copy in the central folder, the home folder or another unsafe place, or a folder with no plan. */
export function notAProject(root: string, registryFile?: string, home = homedir()): boolean {
  return (
    insideCentral(root, registryFile, home) ||
    resolve(root) === resolve(home) ||
    !existsSync(join(root, PROGRESSOR_DIR)) ||
    unsafeRoot(root, { home, systemRoot: process.env.SystemRoot, platform: process.platform }) !== undefined
  );
}

/** The changes that would add what a folder lacks, without reading anything but small files (no folder checks). */
export function missingChanges(root: string, launch: Launch, { home = homedir(), config }: SetupOptions = {}): Change[] {
  return planInit(root, launch, { missing: { home, config: config === null ? undefined : (config ?? readClaudeConfig(home)) } });
}

/** What setting `folder` up would change, without writing anything. Refuses unsafe or missing folders. */
export function planSetup(project: Project, folder: string, launch: Launch, options: SetupOptions & { registryFile?: string } = {}): SetupPlan {
  const root = project.checkFolder(folder);
  if (insideCentral(root, options.registryFile, options.home)) throw new Error(`${root} is inside Progressor's own folder (a copy of a plan), not a project, so nothing was changed.`);
  const starting = !project.hasPlanIn(root);
  if (starting && options.existingOnly) throw new Error(`${root} has no Progressor plan, so it is not a project to set up.`);
  // The plan's own files are the plan's business: for a folder that has one they are never a reason to set it up.
  const dir = join(root, PROGRESSOR_DIR);
  const changes = missingChanges(root, launch, options).filter((c) => starting || !c.path.startsWith(dir));
  return { root, starting, changes };
}

/** Writes a SetupPlan: the plan itself through Project (its history and format file), the rest as init does. */
export function applySetup(project: Project, plan: SetupPlan): void {
  if (plan.starting) project.startPlanIn(plan.root);
  const dir = join(plan.root, PROGRESSOR_DIR);
  applyChanges(plan.changes.filter((c) => !c.path.startsWith(dir)));
}

/** The plan's changes as lines, for a reply: "file: what". */
export const changeLines = (plan: SetupPlan): string[] => plan.changes.map((c) => `${c.file}: ${c.what}`);
