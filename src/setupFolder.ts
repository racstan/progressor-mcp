// Setting a folder up for Progressor from another chat or the dashboard: the same changes `init` makes
// (AI app connection, hooks, the note to the Agent, the private plan folder), worked out first so they
// can be shown before anything is written, and adding only what is missing in a folder that has a plan.
import { homedir } from "node:os";
import { join } from "node:path";
import { type Change, type Launch, applyChanges, hooksMissing, planInit } from "./init.js";
import { PROGRESSOR_DIR, type Project } from "./project.js";

export interface SetupPlan {
  /** The folder's real path. */
  root: string;
  /** Whether the folder has no plan yet, so setting it up also starts one. */
  starting: boolean;
  /** What would change, in init's words; empty when the folder is fully set up. */
  changes: Change[];
}

/** What setting `folder` up would change, without writing anything. Refuses unsafe or missing folders. */
export function planSetup(project: Project, folder: string, launch: Launch): SetupPlan {
  const root = project.checkFolder(folder);
  const starting = !project.hasPlanIn(root);
  const changes = planInit(root, launch);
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

/** Whether the folder lacks the hooks or the note to the Agent (so the dashboard offers Set up). */
export function setupIncomplete(root: string, launch: Launch, home = homedir()): boolean {
  if (hooksMissing(root, home)) return true;
  try {
    return planInit(root, launch, { server: false }).some((c) => /\.md$/.test(c.file));
  } catch {
    return false;
  }
}
