// Setting a folder up for Progressor from another chat or the dashboard: the same pieces `init` makes
// (AI app connection, hooks, the note to the Agent, the private plan folder), worked out first so they
// can be shown before anything is written. Only what is MISSING is added: a hook, MCP entry or note that
// works is never rewritten, wherever it lives (project, local or user settings; CLAUDE.md or AGENTS.md).
// The exception is an old setup that starts a Progressor process for every chat or message (a command
// server, Windows' cmd /c entry, a command prompt hook): with a shared process it is upgraded to the address.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { type Change, type Launch, type LocalStep, applyChanges, oldServer, planInit, planLocal } from "./init.js";
import { PRIVATE_GITIGNORE, PROGRESSOR_DIR, type Project } from "./project.js";
import { unsafeRoot } from "./root.js";

export interface SetupPlan {
  /** The folder's real path. */
  root: string;
  /** Whether the folder has no plan yet, so setting it up also starts one. */
  starting: boolean;
  /** What would change, in init's words; empty when the folder is fully set up. */
  changes: Change[];
  /** `claude` commands for Claude Code's entry for this folder on this computer (an old cmd /c one upgraded). */
  steps: LocalStep[];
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
  // the real path too: a folder can have two names (macOS's /var is /private/var), and checkFolder gives the real one
  const real = (p: string) => { try { return realpathSync(p); } catch { return resolve(p); } };
  return central.flatMap((c) => [resolve(c), real(c)]).some((c) => {
    const rel = relative(c, resolve(root));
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

/** Claude Code's old entry for this folder on this computer (a command, such as Windows' cmd /c) switched to the address, with a shared process. */
export function missingSteps(root: string, launch: Launch, { home = homedir(), config }: SetupOptions = {}): LocalStep[] {
  if (!launch.shared) return [];
  const claude = config === null ? undefined : (config ?? readClaudeConfig(home));
  const projects = claude?.projects;
  const entry = projects && typeof projects === "object" ? (projects[root] ?? projects[root.split("\\").join("/")])?.mcpServers?.progressor : undefined;
  if (!oldServer(entry)) return [];
  const step = planLocal(root, launch, claude);
  return step ? [step] : [];
}

/** Runs a step's claude commands without a terminal (Windows needs a shell to find claude.cmd); false when one fails. */
export function runClaudeStep(root: string, step: LocalStep): boolean {
  return step.commands.every((args) => {
    const r = spawnSync("claude", args, { cwd: root, encoding: "utf8", windowsHide: true, timeout: 30_000, shell: process.platform === "win32" });
    return !r.error && r.status === 0;
  });
}

/**
 * A plan that was never shared is kept out of git. When git tracks nothing in .progressor/ and nothing
 * ignores the plan itself, a plain "commit everything" would publish it: the change writes the private
 * .gitignore (as init does), replacing an older one that hid only the personal folders. A committed plan
 * was shared on purpose and is left alone. Git runs only when the plan has no `*` line, so a scan of
 * private projects stays cheap. Outside git, only a missing .gitignore is added.
 */
export function unsharedPlanChange(root: string): Change | undefined {
  const dir = join(root, PROGRESSOR_DIR);
  const file = join(dir, ".gitignore");
  if (!existsSync(dir)) return undefined;
  const current = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  if (current !== undefined && current.split(/\r?\n/).some((l) => l.trim() === "*")) return undefined;
  const git = (...args: string[]) => spawnSync("git", ["-C", root, ...args], { encoding: "utf8", windowsHide: true, timeout: 5000 });
  // looking for a .git first keeps git from starting at all for folders outside a repo
  const tracked = inGitRepo(root) ? git("ls-files", "--", PROGRESSOR_DIR) : undefined;
  if (!tracked || tracked.status !== 0) {
    // not a git repo (or no git): nothing is at risk today, and the file protects the plan if git comes later
    return current === undefined ? keepOut(file, "keep the plan out of git, until you choose to share it") : undefined;
  }
  if (tracked.stdout.trim() !== "") return undefined;
  if (git("check-ignore", "-q", "--", `${PROGRESSOR_DIR}/roadmap.md`).status === 0) return undefined;
  return keepOut(
    file,
    current === undefined
      ? "keep the plan out of git: it was never shared, so a commit would have published it"
      : "replace the older .gitignore, which hid only the personal folders: the plan was never shared, so a commit would have published it",
  );
}

/** Whether the folder or one above it has a .git (a folder, or a file for a worktree or submodule). */
function inGitRepo(root: string): boolean {
  for (let dir = resolve(root); ; ) {
    if (existsSync(join(dir, ".git"))) return true;
    const up = dirname(dir);
    if (up === dir) return false;
    dir = up;
  }
}

const keepOut = (path: string, what: string): Change => ({ file: `${PROGRESSOR_DIR}/.gitignore`, what, contents: PRIVATE_GITIGNORE, path });

/** What setting `folder` up would change, without writing anything. Refuses unsafe or missing folders. */
export function planSetup(project: Project, folder: string, launch: Launch, options: SetupOptions & { registryFile?: string } = {}): SetupPlan {
  const root = project.checkFolder(folder);
  if (insideCentral(root, options.registryFile, options.home)) throw new Error(`${root} is inside Progressor's own folder (a copy of a plan), not a project, so nothing was changed.`);
  const starting = !project.hasPlanIn(root);
  if (starting && options.existingOnly) throw new Error(`${root} has no Progressor plan, so it is not a project to set up.`);
  // The plan's own files are the plan's business: for a folder that has one they are never a reason to set it up.
  const dir = join(root, PROGRESSOR_DIR);
  const changes = missingChanges(root, launch, options).filter((c) => starting || !c.path.startsWith(dir));
  const keepPrivate = starting ? undefined : unsharedPlanChange(root);
  if (keepPrivate) changes.push(keepPrivate);
  return { root, starting, changes, steps: missingSteps(root, launch, options) };
}

/** Writes a SetupPlan (the plan itself through Project, its history and format file; the rest as init does); a SetupPlan; returns what couldn't be done (a claude step that failed), with what to run by hand. */
export function applySetup(project: Project, plan: SetupPlan, run: (step: LocalStep) => boolean = (step) => runClaudeStep(plan.root, step)): string[] {
  if (plan.starting) project.startPlanIn(plan.root);
  const dir = join(plan.root, PROGRESSOR_DIR);
  // the plan's files go through Project; its private .gitignore is not plan content, so it is written here
  applyChanges(plan.changes.filter((c) => !c.path.startsWith(dir) || c.path === join(dir, ".gitignore")));
  return plan.steps
    .filter((step) => !run(step))
    .map((step) => `Couldn't run claude to ${step.what}. In ${plan.root}, run: ${step.commands.map((a) => `claude ${a.join(" ")}`).join(" && ")}`);
}

/** A claude step as a line of the list of changes. */
export const stepLine = (step: LocalStep): { file: string; what: string } => ({ file: "Claude Code (this computer)", what: step.what });

/** The plan's changes as lines, for a reply: "file: what". */
export const changeLines = (plan: SetupPlan): string[] => [...plan.changes, ...plan.steps.map(stepLine)].map((c) => `${c.file}: ${c.what}`);
