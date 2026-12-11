// Importing a plan someone already has into Progressor's goals and Tasks: from GitHub's Spec Kit, from
// Taskmaster, or from a plain tasks.md checklist. readPlan reads and shows what would be added (the
// preview); importPlan adds it. Goals whose title is already in the plan are skipped, so importing twice
// adds nothing the second time. Nothing here asks an AI or the network: it is plain parsing.
//
// The formats, as found in each tool's own repository on 2026-12-11:
//
// Spec Kit (github.com/github/spec-kit, main at b10918f, templates/tasks-template.md and
// scripts/python/common.py): each feature lives in specs/NNN-feature-name/ with spec.md, plan.md and
// tasks.md. tasks.md starts "# Tasks: <feature name>" and groups its tasks under "## Phase N: <name>"
// headings (Setup, Foundational, one phase per user story, Polish). Each task is one checklist line,
//   - [ ] T012 [P] [US1] Create Album model in src/models/album.ts
// an ID (T001...), [P] when it can run in parallel, [USn] for its user story, then the description with
// the exact file paths; "[x]" or "[X]" when done. spec.md starts "# Feature Specification: <name>" and
// has an "**Input**: User description: "..."" line.
// Mapped: one goal per feature (titled from spec.md, else tasks.md, else the folder name; Done when
// from the user description), one Task per task line (its phase and ID in the summary, the paths in it
// as the Task's files).
//
// Taskmaster (github.com/eyaltoledano/claude-task-master, main at c0c98d3, src/constants/paths.js,
// docs/task-structure.md, packages/tm-core/src/common/types/index.ts, src/constants/task-status.js):
// the tasks are in .taskmaster/tasks/tasks.json (formerly tasks/tasks.json). The file is "tagged",
//   { "master": { "tasks": [...], "metadata": {...} }, "<other tag>": { "tasks": [...] } }
// or, in the older layout, { "tasks": [...] }. A task has id, title, description, status (pending,
// in-progress, review, done, deferred, cancelled), dependencies (task IDs), priority, details,
// testStrategy and subtasks (each with id, title, description, status, dependencies).
// Mapped: a Taskmaster task is goal-sized, so each becomes a goal (Done when = its description), its
// subtasks its Tasks (a task with no subtasks gets one Task of its own), its dependencies the goals it
// waits on; done stays done, cancelled ones are left out. Every tag is read.
//
// A plain tasks.md: Markdown checklists ("- [ ] item", "- [x] item", also "*" bullets). Each "## "
// section with items becomes a goal (items before the first one make a goal titled from the "# " heading,
// else the file name); nested items go into their parent's summary. When the file has no checkboxes at
// all, plain bullets are the items.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import type { Goal } from "./roadmap.js";
import type { Project } from "./project.js";

export type ImportSource = "spec-kit" | "taskmaster" | "tasks.md";

export interface ImportedTask {
  title: string;
  summary?: string;
  code?: string[];
  done: boolean;
}

export interface ImportedGoal {
  title: string;
  /** Done when. */
  outcome?: string;
  tasks: ImportedTask[];
  /** Titles of the goals it waits on, from the same import. */
  waitsOn?: string[];
}

export interface ImportPreview {
  source: ImportSource;
  /** The file or folder read, from the project's folder, with / between folders. */
  from: string;
  goals: ImportedGoal[];
  /** What is not added, and why. */
  skipped: { title: string; reason: string }[];
}

/** Larger files are refused: a plan is never this big. */
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_GOALS = 100;
const MAX_TASKS = 200;
const MAX_TITLE = 150;
const MAX_SUMMARY = 400;

const TASKMASTER_FILES = [".taskmaster/tasks/tasks.json", "tasks/tasks.json"];
const TASKS_MD = ["tasks.md", "TASKS.md", "Tasks.md"];

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** A title of at most MAX_TITLE characters; when it had to be cut, the whole text goes first in the summary. */
function titled(text: string, summary?: string): Pick<ImportedTask, "title" | "summary"> {
  const t = clean(text);
  if (t.length <= MAX_TITLE) return { title: t, ...(summary ? { summary: cut(summary, MAX_SUMMARY) } : {}) };
  return { title: cut(t, MAX_TITLE), summary: cut([t, summary].filter(Boolean).join(" "), MAX_SUMMARY) };
}

function readText(file: string): string {
  if (statSync(file).size > MAX_FILE_BYTES) throw new Error(`${basename(file)} is larger than 2 MB, too big to be a plan.`);
  return readFileSync(file, "utf8").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

// --- Spec Kit ---------------------------------------------------------------------------------------

const SPEC_TASK = /^\s*[-*]\s+\[([ xX])\]\s+(T\d+)\s+(.*)$/;
const PATH_LIKE = /(?:^|[\s(`])((?:[\w.-]+\/)+[\w.-]+\.\w+)(?=$|[\s),`:;])/g;

/** One feature's tasks.md as a goal; `fallbackTitle` (the folder) when it has no "# Tasks:" heading. */
export function parseSpecKitTasks(text: string, fallbackTitle: string): ImportedGoal {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let title = fallbackTitle;
  let phase = "";
  const tasks: ImportedTask[] = [];
  for (const line of lines) {
    const heading = /^#\s+Tasks:\s*(.+)$/.exec(line);
    if (heading) title = clean(heading[1]!);
    const phaseHead = /^##\s+(Phase\s+\S+?:?\s+.*)$/.exec(line);
    if (phaseHead) phase = clean(phaseHead[1]!.replace(/[^\p{L}\p{N}\s:(),.-]/gu, ""));
    const m = SPEC_TASK.exec(line);
    if (!m) continue;
    let rest = m[3]!;
    // [P] (parallel) and [US1] (user story) markers, in any order
    let story = "";
    for (;;) {
      const marker = /^\[(P|US\d+)\]\s*/.exec(rest);
      if (!marker) break;
      if (marker[1] !== "P") story = marker[1]!;
      rest = rest.slice(marker[0].length);
    }
    const code = [...new Set([...rest.matchAll(PATH_LIKE)].map((p) => p[1]!))];
    const where = [`Spec Kit ${m[2]}`, phase, story && story !== phase ? story : ""].filter(Boolean).join(", ");
    tasks.push({ ...titled(rest, where), ...(code.length ? { code } : {}), done: m[1] !== " " });
  }
  return { title, tasks };
}

function specKitFeature(dir: string): ImportedGoal | undefined {
  const tasksFile = join(dir, "tasks.md");
  if (!existsSync(tasksFile)) return undefined;
  const goal = parseSpecKitTasks(readText(tasksFile), basename(dir).replace(/^\d+-/, "").replace(/-/g, " "));
  const specFile = join(dir, "spec.md");
  if (existsSync(specFile)) {
    const spec = readText(specFile);
    const name = /^#\s+Feature Specification:\s*(.+)$/m.exec(spec)?.[1];
    if (name && !/^\[.*\]$/.test(name.trim())) goal.title = clean(name);
    const input = /\*\*Input\*\*:\s*User description:\s*"([^"]+)"/.exec(spec)?.[1];
    if (input && !input.includes("$ARGUMENTS")) goal.outcome = cut(clean(input), MAX_SUMMARY);
  }
  return goal;
}

// --- Taskmaster -------------------------------------------------------------------------------------

interface TmTask {
  id: number | string;
  title: string;
  description?: string;
  status?: string;
  dependencies?: (number | string)[];
  subtasks?: TmTask[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isTmTask = (v: unknown): v is TmTask => isObject(v) && typeof v.title === "string" && (typeof v.id === "number" || typeof v.id === "string");

/** Taskmaster's tasks.json, tagged or in the older layout, as goals. */
export function parseTaskmaster(data: unknown): { goals: ImportedGoal[]; skipped: ImportPreview["skipped"] } {
  if (!isObject(data)) throw new Error("This is not a Taskmaster tasks.json: it should hold a list of tasks.");
  const lists: unknown[][] = Array.isArray(data.tasks)
    ? [data.tasks]
    : Object.values(data).flatMap((tag) => (isObject(tag) && Array.isArray(tag.tasks) ? [tag.tasks] : []));
  if (lists.length === 0) throw new Error("This is not a Taskmaster tasks.json: it has no tasks list, in a tag or at the top.");
  const goals: ImportedGoal[] = [];
  const skipped: ImportPreview["skipped"] = [];
  for (const list of lists) {
    const tasks = list.filter(isTmTask);
    const titleOf = new Map(tasks.map((t) => [String(t.id), clean(t.title)]));
    for (const t of tasks) {
      const title = cut(clean(t.title), MAX_TITLE);
      if (t.status === "cancelled") {
        skipped.push({ title, reason: "cancelled in Taskmaster" });
        continue;
      }
      const subs = (t.subtasks ?? []).filter(isTmTask).filter((s) => s.status !== "cancelled");
      const own = subs.length
        ? subs.map((s) => ({ ...titled(s.title, s.description ? clean(s.description) : undefined), done: s.status === "done" }))
        : [{ ...titled(t.title, t.description ? clean(t.description) : undefined), done: t.status === "done" }];
      const waitsOn = (t.dependencies ?? []).flatMap((d) => titleOf.get(String(d)) ?? []);
      goals.push({
        title,
        ...(t.description ? { outcome: cut(clean(t.description), MAX_SUMMARY) } : {}),
        tasks: own.map((x) => ({ ...x, summary: [x.summary, `Taskmaster ${t.id}`].filter(Boolean).join(" · ") })).slice(0, MAX_TASKS),
        ...(waitsOn.length ? { waitsOn } : {}),
      });
    }
  }
  return { goals, skipped };
}

// --- a plain tasks.md -------------------------------------------------------------------------------

/** A plain Markdown checklist as goals, one per "## " section. */
export function parseTasksMd(text: string, fallbackTitle: string): ImportedGoal[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const checkboxes = lines.some((l) => /^\s*[-*+]\s+\[[ xX]\]\s+/.test(l));
  const item = checkboxes ? /^(\s*)[-*+]\s+\[([ xX])\]\s+(.+)$/ : /^(\s*)[-*+]\s+()(.+)$/;
  const goals: ImportedGoal[] = [];
  let top = fallbackTitle;
  let current: ImportedGoal | undefined;
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (inFence) continue;
    const h1 = /^#\s+(.+)$/.exec(line);
    if (h1 && !current) top = clean(h1[1]!);
    const h2 = /^#{2,3}\s+(.+)$/.exec(line);
    if (h2) {
      current = { title: clean(h2[1]!), tasks: [] };
      goals.push(current);
      continue;
    }
    const m = item.exec(line);
    if (!m) continue;
    if (!current) {
      current = { title: top, tasks: [] };
      goals.push(current);
    }
    const nested = m[1]!.replace(/\t/g, "  ").length >= 2;
    const parent = current.tasks.at(-1);
    if (nested && parent) {
      parent.summary = cut([parent.summary, clean(m[3]!)].filter(Boolean).join("; "), MAX_SUMMARY);
      continue;
    }
    current.tasks.push({ ...titled(m[3]!), done: m[2] === "x" || m[2] === "X" });
  }
  return goals.filter((g) => g.tasks.length > 0);
}

// --- finding, reading and adding --------------------------------------------------------------------

const slash = (p: string) => p.split("\\").join("/");

/** The Spec Kit feature folders (specs/NNN-name with a tasks.md) under a specs folder. */
function featureDirs(specs: string): string[] {
  if (!existsSync(specs) || !statSync(specs).isDirectory()) return [];
  return readdirSync(specs, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(specs, d.name, "tasks.md")))
    .map((d) => join(specs, d.name))
    .sort();
}

/** What in this project can be imported, best first: Spec Kit's specs folder, Taskmaster's tasks.json, a tasks.md. */
export function findPlans(root: string): string[] {
  const found: string[] = [];
  if (featureDirs(join(root, "specs")).length) found.push("specs");
  for (const f of TASKMASTER_FILES) if (existsSync(join(root, f))) found.push(f);
  for (const f of TASKS_MD) if (existsSync(join(root, f)) && !found.includes("tasks.md")) found.push(f);
  return found;
}

/** Reads `from` (a file or folder in the project, the first findPlans gives when left out) as goals to add. */
export function readPlan(root: string, from?: string): ImportPreview {
  const wanted = from?.trim() || findPlans(root)[0];
  if (!wanted) throw new Error("No Spec Kit, Taskmaster or tasks.md plan found here: looked for specs/, .taskmaster/tasks/tasks.json, tasks/tasks.json and tasks.md. Name the file with from.");
  const path = resolve(root, wanted);
  const rel = relative(resolve(root), path);
  if (rel.startsWith("..") || isAbsolute(rel)) throw new Error("Give a file or folder inside the project's folder.");
  if (!existsSync(path)) throw new Error(`There is no ${wanted} in the project.`);
  const shown = slash(rel) || ".";
  const done = (source: ImportSource, goals: ImportedGoal[], skipped: ImportPreview["skipped"] = []): ImportPreview => {
    if (goals.length === 0) throw new Error(`${shown} has no tasks to import.`);
    return { source, from: shown, goals: goals.slice(0, MAX_GOALS).map((g) => ({ ...g, tasks: g.tasks.slice(0, MAX_TASKS) })), skipped };
  };
  if (statSync(path).isDirectory()) {
    // specs/, one feature folder, or a project folder that has specs/
    const dirs = existsSync(join(path, "tasks.md")) ? [path] : featureDirs(path).length ? featureDirs(path) : featureDirs(join(path, "specs"));
    if (dirs.length === 0) throw new Error(`${shown} has no Spec Kit features (folders with a tasks.md).`);
    return done("spec-kit", dirs.flatMap((d) => specKitFeature(d) ?? []));
  }
  if (path.toLowerCase().endsWith(".json")) {
    let data: unknown;
    try {
      data = JSON.parse(readText(path));
    } catch {
      throw new Error(`${shown} is not valid JSON.`);
    }
    const { goals, skipped } = parseTaskmaster(data);
    return done("taskmaster", goals, skipped);
  }
  const text = readText(path);
  // a Spec Kit tasks.md given on its own
  if (/^\s*[-*]\s+\[[ xX]\]\s+T\d+\s/m.test(text)) {
    const inFeature = existsSync(join(path, "..", "spec.md")) ? specKitFeature(resolve(path, "..")) : undefined;
    return done("spec-kit", [inFeature ?? parseSpecKitTasks(text, basename(resolve(path, "..")))]);
  }
  return done("tasks.md", parseTasksMd(text, basename(path).replace(/\.\w+$/, "")));
}

const sameTitle = (a: string, b: string) => clean(a).toLowerCase() === clean(b).toLowerCase();

/** Adds the preview's goals to the plan (not claimed), skipping any whose title is already there. */
export function importPlan(project: Project, preview: ImportPreview): { added: Goal[]; skipped: ImportPreview["skipped"] } {
  const skipped = [...preview.skipped];
  const added: Goal[] = [];
  const existing = project.roadmap().goals.filter((g) => g.status !== "dropped");
  for (const g of preview.goals) {
    if (existing.some((e) => sameTitle(e.title, g.title)) || added.some((a) => sameTitle(a.title, g.title))) {
      skipped.push({ title: g.title, reason: "already in the plan" });
      continue;
    }
    const allDone = g.tasks.length > 0 && g.tasks.every((t) => t.done);
    added.push(project.addGoal(g.title, g.tasks, { ...(g.outcome ? { outcome: g.outcome } : {}), done: allDone }));
  }
  // waits on, once every goal it may name is there
  const all = project.roadmap().goals;
  for (const g of preview.goals) {
    const goal = added.find((a) => sameTitle(a.title, g.title));
    const ids = (g.waitsOn ?? []).flatMap((t) => all.find((x) => x.status !== "dropped" && sameTitle(x.title, t))?.id ?? []);
    if (goal && ids.length) project.setWaitsOn(goal.id, ids);
  }
  return { added: added.map((a) => project.roadmap().goal(a.id) ?? a), skipped };
}

/** The preview in a few plain lines, for the AI and the dashboard. */
export function previewText(preview: ImportPreview): string {
  const names: Record<ImportSource, string> = { "spec-kit": "Spec Kit", taskmaster: "Taskmaster", "tasks.md": "a tasks.md checklist" };
  const lines = [`From ${preview.from} (${names[preview.source]}), ${preview.goals.length} goal${preview.goals.length === 1 ? "" : "s"} would be added:`];
  for (const g of preview.goals) {
    const done = g.tasks.filter((t) => t.done).length;
    lines.push(`- ${g.title}: ${g.tasks.length} Task${g.tasks.length === 1 ? "" : "s"}${done ? `, ${done} already done` : ""}${g.waitsOn?.length ? `; waits on ${g.waitsOn.join(", ")}` : ""}`);
  }
  for (const s of preview.skipped) lines.push(`- Left out: ${s.title} (${s.reason})`);
  return lines.join("\n");
}
