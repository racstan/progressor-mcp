// The health check: looks over a project's plan for things that go wrong over time, repairs the ones
// that are safe to repair, and reports the rest. The AI runs it (get_status does once per Session);
// the dashboard shows the last result. Repairs are one change in the plan's history, so they can be
// undone like any other.
//
// Repaired: a file with mixed line endings (it can't be read until it has one kind), temporary files a
// crash left behind, and goals held by a chat that has ended. Reported only: finished Tasks that list
// files but have no commits or tests, open Tasks where one commit since they were added changed most of
// their files (the work probably landed; the AI is asked to close them), goals waiting on a goal that is gone, pictures whose file is missing, and
// a plan meant to stay on this computer that git still tracks (each plan change then shows as unsaved work).
import { type Dirent, existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { PICTURES_DIR, PROGRESSOR_DIR, type Project, SMALL_FIXES_ID } from "./project.js";
import type { Task } from "./planFile.js";
import { parseWaitRef } from "./dependencies.js";
import { type CommitFiles, trackedPlanFiles } from "./gitFacts.js";

export type FindingKind = "line endings" | "leftover file" | "stale claim" | "no evidence" | "already landed" | "missing goal" | "missing picture" | "damaged" | "tracked by git";

export interface Finding {
  kind: FindingKind;
  /** The file it is about, relative to .progressor/. */
  file: string;
  /** What was found, in plain words. */
  text: string;
  fixed: boolean;
}

export interface CheckupResult {
  at: string;
  findings: Finding[];
}

/** A temporary file younger than this may still be being written. */
const LEFTOVER_AGE_MS = 60_000;
/** A small fix finished longer ago than this is no longer asked about: that Goal never finishes, so it would be named for ever. */
const SMALL_FIX_ASKED_MS = 7 * 86_400_000;
/** How many Task IDs a Goal's line about unproven work names. */
const IDS_NAMED = 3;
/** A commit is about a Task's files when they are at least one in this many of all the files it changed. */
const LISTED_SHARE = 4;
/** The folders of the plan's markdown files (talk is read the same way). */
const MARKDOWN_DIRS = ["", "goals", "talk", "handoffs"];

/** Whether the plan is meant to stay on this computer: its .gitignore ignores everything, or it has none (older plans). */
function meantPrivate(base: string): boolean {
  let text: string;
  try {
    text = readFileSync(join(base, ".gitignore"), "utf8");
  } catch {
    return true;
  }
  return text.split(/\r?\n/).some((line) => line.trim() === "*");
}

function filesIn(dir: string, ext: string): string[] {
  try {
    return readdirSync(dir).filter((f) => f.endsWith(ext));
  } catch {
    return [];
  }
}

/** Every file under .progressor/ ending in `.tmp`, relative to it; the history is left alone. */
function tmpFiles(base: string, sub = ""): string[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(join(base, sub), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((e) => {
    const rel = sub ? `${sub}/${e.name}` : e.name;
    if (e.isDirectory()) return rel === "history" ? [] : tmpFiles(base, rel);
    return e.name.endsWith(".tmp") ? [rel] : [];
  });
}

function endings(text: string): { crlf: number; lf: number } {
  const crlf = (text.match(/\r\n/g) ?? []).length;
  return { crlf, lf: (text.match(/\n/g) ?? []).length - crlf };
}

/** The text with every line ending made the kind most of its lines have. */
function oneLineEnding(text: string): string {
  const { crlf, lf } = endings(text);
  return crlf > lf ? text.replace(/\r?\n/g, "\r\n") : text.replace(/\r\n/g, "\n");
}

/** Whether a committed file is one a Task lists: the file itself, inside a listed folder, or matching a pattern. */
function matches(spec: string, file: string): boolean {
  if (/[*?]/.test(spec)) {
    const pattern = spec.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*+/g, ".*").replace(/\?/g, ".");
    return new RegExp(`^${pattern}$`).test(file);
  }
  return file === spec || file.startsWith(`${spec}/`);
}

/**
 * The commits that show an open Task's work landed: each changed more than half of the files the Task
 * lists, those files are a fair share of the commit, and it is not recorded on a Task as its work. Files
 * touched here and there by commits for other things don't add up to it, nor does a line added to a
 * shared list (a config or routes file) by a large commit about something else.
 */
function landedCommits(code: string[], commits: CommitFiles[], recorded: string[]): string[] {
  const specs = [...new Set(code.map((f) => f.replace(/:\d+(?:-\d+)?$/, "").trim().replace(/\\/g, "/").replace(/^\.\/|\/$/g, "")))].filter(Boolean);
  const known = commits.filter((c) => recorded.some((r) => c.hash.startsWith(r)));
  // A merge brings in what those recorded commits changed too, so their files don't count for it.
  const taken = new Set(known.flatMap((c) => c.files));
  return commits
    .filter((c) => !known.includes(c))
    .filter((c) => {
      const all = c.files.filter((f) => !f.startsWith(`${PROGRESSOR_DIR}/`));
      const files = c.merge ? all.filter((f) => !taken.has(f)) : all;
      const listed = files.filter((f) => specs.some((s) => matches(s, f)));
      return specs.filter((s) => listed.some((f) => matches(s, f))).length * 2 > specs.length && listed.length * LISTED_SHARE >= all.length;
    })
    .map((c) => c.hash.slice(0, 7));
}

/** One line for all of a Goal's finished Tasks without commits or tests: the Task when there is one, else a count and a few IDs. */
function unprovenText(goal: string, tasks: Task[]): string {
  const [only] = tasks;
  if (tasks.length === 1) return `${goal}/${only!.id} ${only!.title} is ${only!.status} but has no commits or tests recorded`;
  const named = tasks.slice(0, IDS_NAMED).map((t) => t.id);
  const more = tasks.length - named.length;
  return `${goal}: ${tasks.length} finished Tasks have no commits or tests recorded (${named.join(", ")}${more > 0 ? ` and ${more} more` : ""})`;
}

/** What needs doing comes first, then unproven Tasks (nothing is broken), then what was already fixed. */
const rank = (f: Finding) => (f.fixed ? 2 : f.kind === "no evidence" ? 1 : 0);

export function checkUp(project: Project, { repair, now = Date.now() }: { repair: boolean; now?: number }): CheckupResult {
  const base = join(project.root, PROGRESSOR_DIR);
  const findings: Finding[] = [];
  // A file already reported (such as for its line endings) is not reported again as damaged.
  const damaged = (file: string, e: unknown) => {
    if (!findings.some((f) => f.file === file)) findings.push({ kind: "damaged", file, text: (e as Error).message, fixed: false });
  };
  const run = () => {
    // Line endings: one Windows line in a plain file (or the other way round) makes it unreadable.
    for (const sub of MARKDOWN_DIRS)
      for (const name of filesIn(join(base, sub), ".md")) {
        const rel = sub ? `${sub}/${name}` : name;
        const text = readFileSync(join(base, rel), "utf8");
        const { crlf, lf } = endings(text);
        if (crlf === 0 || lf === 0) continue;
        if (repair) project.rewritePlanFile(rel, oneLineEnding(text));
        findings.push({ kind: "line endings", file: rel, text: `${rel} mixed Windows and plain line endings`, fixed: repair });
      }

    for (const rel of tmpFiles(base)) {
      const path = join(base, rel);
      try {
        if (now - statSync(path).mtimeMs < LEFTOVER_AGE_MS) continue;
      } catch {
        continue;
      }
      if (repair) rmSync(path, { force: true });
      findings.push({ kind: "leftover file", file: rel, text: `${rel} was left behind by a save that didn't finish`, fixed: repair });
    }

    // Git keeps tracking files it was given before they were ignored, so every plan change shows as unsaved
    // work and can be swept into an unrelated commit. Left for the AI: it changes git, not the plan.
    if (meantPrivate(base)) {
      const n = trackedPlanFiles(project.root) ?? 0;
      if (n > 0)
        findings.push({
          kind: "tracked by git",
          file: ".gitignore",
          text:
            `git still tracks ${n} of the plan's files, so every plan change shows as unsaved work and can end up in an unrelated commit. ` +
            "To keep the plan on this computer, run git rm -r --cached .progressor (the files stay) and commit that on its own.",
          fixed: false,
        });
    }

    let roadmap;
    try {
      roadmap = project.roadmap();
    } catch (e) {
      damaged("roadmap.md", e);
      return;
    }

    if (repair)
      for (const id of project.clearEndedClaims())
        findings.push({ kind: "stale claim", file: "roadmap.md", text: `Goal ${id} was held by a chat that has ended; it is free again`, fixed: true });

    // Every plan is read first: a commit recorded on any Task is that Task's work, not another's. Only the
    // open goals' plans are kept (memory rule s11); the others give their commits and are let go.
    const plans = new Map<string, ReturnType<Project["plan"]>>();
    const recorded: string[] = [];
    for (const goal of roadmap.goals)
      try {
        const plan = project.plan(goal.id);
        recorded.push(...plan.tasks.flatMap((t) => t.commits ?? []));
        if (goal.status !== "dropped" && goal.status !== "done") plans.set(goal.id, plan);
      } catch (e) {
        damaged(`goals/${goal.id}.md`, e);
      }

    for (const goal of roadmap.goals) {
      for (const raw of goal.waitsOn ?? []) {
        const ref = parseWaitRef(raw);
        if (!ref.project && !roadmap.goal(ref.goal))
          findings.push({ kind: "missing goal", file: "roadmap.md", text: `Goal ${goal.id} waits on ${raw}, which is not on the Roadmap`, fixed: false });
      }
      // Only goals still being worked on: older finished work from before Tasks were linked to commits is left be.
      const plan = plans.get(goal.id);
      if (plan) {
        const unproven = plan.tasks.filter(
          (t) =>
            (t.status === "done" || t.status === "released") && t.code.length > 0 && !t.commits?.length && !t.tests && !t.evidence &&
            (goal.id !== SMALL_FIXES_ID || (!!t.finishedAt && now - Date.parse(t.finishedAt) <= SMALL_FIX_ASKED_MS)),
        );
        if (unproven.length > 0) findings.push({ kind: "no evidence", file: `goals/${goal.id}.md`, text: unprovenText(goal.id, unproven), fixed: false });

        for (const t of plan.tasks) {
          if (!["pending", "in progress", "with a helper", "waiting on you"].includes(t.status) || t.code.length === 0 || !t.added?.at) continue;
          const landed = landedCommits(t.code, project.commitFiles(t.code, t.added.at) ?? [], recorded);
          if (landed.length > 0)
            findings.push({
              kind: "already landed",
              file: `goals/${goal.id}.md`,
              text:
                `${goal.id}/${t.id} ${t.title} is still ${t.status}, but ${landed.length === 1 ? "a commit" : `${landed.length} commits`} (${landed.slice(0, 3).join(", ")}) changing most of its files ` +
                "came after it was added: the work may already be done. Check, and close it with update_tasks (complete, or drop with a reason) instead of starting a subagent on it.",
              fixed: false,
            });
        }
      }
      for (const pic of project.pictures(goal.id))
        if (!existsSync(join(base, PICTURES_DIR, goal.id, pic.file)))
          findings.push({ kind: "missing picture", file: `${PICTURES_DIR}/${goal.id}/index.json`, text: `Picture ${pic.id} of goal ${goal.id} has no file`, fixed: false });
    }
  };
  if (repair) project.transaction("check-up", run);
  else run();
  findings.sort((a, b) => rank(a) - rank(b));
  const result: CheckupResult = { at: new Date(now).toISOString(), findings };
  try {
    project.saveCheckup(`${JSON.stringify(result, null, 2)}\n`);
  } catch {
    // keeping the result is only a convenience
  }
  return result;
}

/** The last health check's result, if one ran. */
export function lastCheckup(project: Project): CheckupResult | undefined {
  try {
    return JSON.parse(readFileSync(project.checkupFile, "utf8")) as CheckupResult;
  } catch {
    return undefined;
  }
}

/** One line for the AI: what the health check fixed and what is left; undefined when it found nothing. */
export function checkupLine(r: CheckupResult): string | undefined {
  if (r.findings.length === 0) return undefined;
  const fixed = r.findings.filter((f) => f.fixed).length;
  const left = r.findings.length - fixed;
  const parts = [fixed > 0 ? `fixed ${fixed} ${fixed === 1 ? "thing" : "things"}` : "", left > 0 ? `${left} to look at (get_status check: true lists them)` : ""];
  return `Health check: ${parts.filter(Boolean).join("; ")}.`;
}
