// Which version of the plan's file layout a project's .progressor/ folder is in, and the steps that
// bring an older one up to date, so an update to Progressor never breaks or empties a user's plan.
//
// The version is one line in `.progressor/format`. A plan with a roadmap but no such line was written
// before versions existed: format 0. Each upgrade step names the version it brings the plan to; the
// steps newer than the plan run once, in order, under the plan's lock (Project runs them before the
// first change it makes). Before a step that changes files runs, the whole plan is copied to
// `.progressor/backups/` (its history and earlier backups left out). The version is written after
// each step, so a failed step stops there and the next start carries on from it. A plan written by a
// newer Progressor is never touched: it is left as it is, and the AI is told to update.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The plan format this Progressor reads and writes. Raise it with a new step in UPGRADES. */
export const PLAN_FORMAT = 1;

/** The file in .progressor/ that holds the version line. */
export const FORMAT_FILE = "format";

/** Where copies of the plan are kept before an upgrade step changes it. */
export const BACKUPS_DIR = "backups";

/** One upgrade step: the version it brings the plan to, what it does in words, and the change itself. */
export interface PlanUpgrade {
  to: number;
  what: string;
  /** Changes the files in the .progressor/ folder it is given; leave out for a step that only marks the version. */
  run?: (dir: string) => void;
}

/** Every upgrade step, oldest first. A new step goes at the end, with `to` one above the last. */
export const UPGRADES: PlanUpgrade[] = [{ to: 1, what: "The plan gets its format line" }];

const LINE = /^Progressor plan format: (\d+)\s*$/m;
const line = (version: number) => `Progressor plan format: ${version}\n`;

/** The plan's format version: its line, 0 for a plan from before versions (or an unreadable line), current for a new folder. */
export function readFormat(dir: string, current = PLAN_FORMAT): number {
  let text: string;
  try {
    text = readFileSync(join(dir, FORMAT_FILE), "utf8");
  } catch {
    return existsSync(join(dir, "roadmap.md")) ? 0 : current;
  }
  const match = LINE.exec(text);
  return match ? Number(match[1]) : 0;
}

function writeFormat(dir: string, version: number): void {
  const file = join(dir, FORMAT_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, line(version));
  try {
    renameSync(tmp, file);
  } catch {
    writeFileSync(file, line(version));
  }
}

/** Copies the plan, without its history and earlier backups, into a new folder under backups/. */
function backUp(dir: string, from: number, now: Date): string {
  const stamp = now.toISOString().replace(/[-:.]/g, "");
  let target = join(dir, BACKUPS_DIR, `plan-format-${from}-${stamp}`);
  for (let n = 2; existsSync(target); n++) target = join(dir, BACKUPS_DIR, `plan-format-${from}-${stamp}-${n}`);
  mkdirSync(target, { recursive: true });
  for (const name of readdirSync(dir)) {
    if (name === BACKUPS_DIR || name === "history" || name.endsWith(".tmp")) continue;
    cpSync(join(dir, name), join(target, name), { recursive: true });
  }
  return target;
}

export interface Upgraded {
  from: number;
  to: number;
  /** What each step that ran does, in order. */
  ran: string[];
  /** The copy made before the steps, when one changed files. */
  backup?: string;
  /** The plan was written by a newer Progressor and was left alone. */
  newer?: boolean;
}

/** Brings the plan in `dir` (a .progressor/ folder) up to `current`; see the top of this file. */
export function upgradePlan(dir: string, options: { steps?: PlanUpgrade[]; current?: number; now?: Date } = {}): Upgraded {
  const current = options.current ?? PLAN_FORMAT;
  const steps = options.steps ?? UPGRADES;
  if (!existsSync(dir)) return { from: current, to: current, ran: [] };
  const from = readFormat(dir, current);
  if (from > current) return { from, to: from, ran: [], newer: true };
  const pending = steps.filter((s) => s.to > from && s.to <= current).sort((a, b) => a.to - b.to);
  const backup = pending.some((s) => s.run) ? backUp(dir, from, options.now ?? new Date()) : undefined;
  const ran: string[] = [];
  for (const step of pending) {
    try {
      step.run?.(dir);
    } catch (e) {
      throw new Error(
        `Upgrading the plan stopped at "${step.what}": ${(e as Error).message}. The plan as it was before the upgrade is kept in ${backup}.`,
      );
    }
    writeFormat(dir, step.to);
    ran.push(step.what);
  }
  if (!existsSync(join(dir, FORMAT_FILE)) || readFormat(dir, current) !== current) writeFormat(dir, current);
  return { from, to: current, ran, ...(backup ? { backup } : {}) };
}

/** A line for the AI when the plan was written by a newer Progressor than this one, else undefined. */
export function formatNote(dir: string, current = PLAN_FORMAT): string | undefined {
  const version = readFormat(dir, current);
  if (version <= current) return undefined;
  return `This plan was written by a newer Progressor (plan format ${version}; this one reads format ${current}). Update Progressor before changing the plan, so nothing in it is lost.`;
}
