// Setting a project's folder up from the dashboard (setupFolder.ts): the Set up button.
//   GET  /api/setup                    { projects: [{ id, name, root, changes }] }  every project whose folder lacks
//                                      the hooks, the Progressor MCP entry or the note to the AI, with what Set up adds
//   GET  /api/projects/:id/setup       { incomplete, changes }                       the same for one project
//   POST /api/projects/:id/setup       sets that project up: { applied: changes }
//   POST /api/setup                    sets every such project up: { applied: [{ id, name, changes }] }
//   POST /api/projects/:id/setup/ignore    the Developer's Ignore: the project is no longer offered Set up
//   POST /api/projects/:id/setup/unignore  Show again (Settings)
//   GET  /api/projects/:id/apps        { apps: [{ app, name, state, canConnect, note }] }  Settings › Connections: each app init
//                                      knows, as connected, older setup (old), not connected, not found, or elsewhere
//   POST /api/projects/:id/apps/:app/connect   Connect: the changes init makes for that app: { applied, failed }
// Set up is optional (the AI reads the plan through Progressor either way), so ignored projects, kept in
// setup-ignored.json beside projects.json, leave the list and Set up all, and GET /api/setup names them in ignored.
// Only what is missing is added (never a rewrite of a working hook or entry), except that an old setup starting
// a Progressor process for every chat or message is upgraded to the shared process's address. Plan-sync copies in the central
// folder and registered folders with no plan are not projects and are skipped. The list is kept for a few
// seconds, because the dashboard asks for it often and the check reads files for every project.
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { listProjects } from "../registry.js";
import { applySetup, missingChanges, missingSteps, notAProject, planSetup, readClaudeConfig, runClaudeStep, type SetupPlan, stepLine, unsharedPlanChange } from "../../setupFolder.js";
import { applyChanges, currentLaunch } from "../../init.js";
import { type AppOptions, CONNECTED_APPS, type ConnectedApp, appStatuses, connectPlan } from "../../connectedApps.js";
import { PROGRESSOR_DIR } from "../../project.js";
import type { Project } from "../../project.js";
import type { FeatureRoute, RouteContext } from "../routes.js";

interface Item {
  id: string;
  name: string;
  root: string;
  changes: { file: string; what: string }[];
}

const lines = (changes: { file: string; what: string }[]) => changes.map((c) => ({ file: c.file, what: c.what }));
const planLines = (plan: SetupPlan) => [...lines(plan.changes), ...plan.steps.map(stepLine)];
/** How long a list stays good; a Set up, or a longer wait, makes the next call read the folders again. */
const KEEP_MS = 10_000;
const cache = new Map<string, { at: number; items: Item[] }>();

/** Reads every project's small files, a few at a time, so the one thread that also serves the AI chats is never held long. */
function scanner(ctx: RouteContext) {
  const home = ctx.claudeHome ?? homedir();
  const launch = currentLaunch(process.env, ctx.port);
  const config = readClaudeConfig(home) ?? null;
  const entries = listProjects(ctx.registryFile);
  const items: Item[] = [];
  const one = (entry: (typeof entries)[number]) => {
    if (notAProject(entry.root, ctx.registryFile, home)) return;
    try {
      const changes = missingChanges(entry.root, launch, { home, config }).filter((c) => !c.path.startsWith(join(entry.root, PROGRESSOR_DIR)));
      const keepPrivate = unsharedPlanChange(entry.root);
      if (keepPrivate) changes.push(keepPrivate);
      const all = [...lines(changes), ...missingSteps(entry.root, launch, { home, config }).map(stepLine)];
      if (all.length > 0) items.push({ id: entry.id, name: entry.name, root: entry.root, changes: all });
    } catch {
      // a file Progressor can't read: not something Set up can safely fix
    }
  };
  return { entries, items, one };
}

/** The whole list at once, for a person pressing Set up all. */
function scanNow(ctx: RouteContext): Item[] {
  const s = scanner(ctx);
  s.entries.forEach(s.one);
  return s.items;
}

const CHUNK = 2;
let generation = 0;

/** Starts reading the projects in the background; the list is kept when it is done. */
function refreshInBackground(ctx: RouteContext): void {
  const key = ctx.registryFile;
  if (running.has(key)) return;
  running.add(key);
  const mine = generation;
  let s!: ReturnType<typeof scanner>;
  let i = 0;
  const step = () => {
    s ??= scanner(ctx); // the first tick reads the project list, so the request itself answers at once
    for (const end = Math.min(i + CHUNK, s.entries.length); i < end; i++) s.one(s.entries[i]!);
    if (i < s.entries.length) return void setImmediate(step);
    running.delete(key);
    if (mine === generation) cache.set(key, { at: Date.now(), items: s.items });
  };
  setImmediate(step);
}
const running = new Set<string>();

/** What GET answers at once: the kept list (even a little old), and whether the first reading is still going. */
function keptList(ctx: RouteContext): { projects: Item[]; scanning: boolean } {
  const hit = cache.get(ctx.registryFile);
  if (!hit || Date.now() - hit.at >= KEEP_MS) refreshInBackground(ctx);
  return { projects: hit?.items ?? [], scanning: !hit };
}

const ignoredFile = (registryFile: string) => join(dirname(registryFile), "setup-ignored.json");
/** The ids of the projects the Developer chose to ignore for Set up. */
function readIgnored(registryFile: string): string[] {
  try {
    const ids = (JSON.parse(readFileSync(ignoredFile(registryFile), "utf8")) as { ignored?: unknown }).ignored;
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}
function setIgnored(registryFile: string, id: string, ignore: boolean): void {
  const ids = readIgnored(registryFile).filter((x) => x !== id);
  if (ignore) ids.push(id);
  writeFileSync(ignoredFile(registryFile), JSON.stringify({ ignored: ids }, null, 2) + "\n");
}

/** The list split by the Developer's Ignore, read fresh so an Ignore shows at once. */
function answer(ctx: RouteContext): { projects: Item[]; ignored: Item[]; scanning: boolean } {
  const kept = keptList(ctx);
  const ignored = new Set(readIgnored(ctx.registryFile));
  return { projects: kept.projects.filter((p) => !ignored.has(p.id)), ignored: kept.projects.filter((p) => ignored.has(p.id)), scanning: kept.scanning };
}

function projectOf(ctx: RouteContext): Project {
  const project = ctx.project(ctx.match[1]!);
  if (!project) throw new Error("No such project on the dashboard.");
  return project;
}

/** One project's plan, worked out fresh: what Set up would add, or undefined when nothing is missing. */
function planFor(ctx: RouteContext, project: Project): SetupPlan | undefined {
  try {
    const plan = planSetup(project, project.root, currentLaunch(), { home: ctx.claudeHome, existingOnly: true, registryFile: ctx.registryFile });
    return plan.changes.length > 0 || plan.steps.length > 0 ? plan : undefined;
  } catch {
    return undefined;
  }
}

function appOptions(ctx: RouteContext): AppOptions {
  const home = ctx.claudeHome ?? homedir();
  return { home, config: readClaudeConfig(home), env: process.env, platform: process.platform };
}

export const setupRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/projects\/([^/]+)\/apps$/,
    handle(ctx) {
      ctx.json(200, { apps: appStatuses(projectOf(ctx).root, currentLaunch(), appOptions(ctx)) });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/projects\/([^/]+)\/apps\/([a-z-]+)\/connect$/,
    header: "setup",
    handle(ctx) {
      const project = projectOf(ctx);
      const app = ctx.match[2] as ConnectedApp;
      if (!CONNECTED_APPS.includes(app)) throw new Error("No such app.");
      const plan = connectPlan(project.root, currentLaunch(), app, appOptions(ctx));
      applyChanges(plan.changes);
      const failed = [
        ...plan.problems,
        ...plan.steps
          .filter((step) => !runClaudeStep(project.root, step))
          .map((step) => `Couldn't run claude to ${step.what}. In ${project.root}, run: ${step.commands.map((a) => `claude ${a.join(" ")}`).join(" && ")}`),
      ];
      generation++;
      cache.delete(ctx.registryFile);
      ctx.refresh();
      ctx.json(200, { applied: [...lines(plan.changes), ...plan.steps.map(stepLine)], failed });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/setup$/,
    handle(ctx) {
      ctx.json(200, answer(ctx));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/projects\/([^/]+)\/setup$/,
    handle(ctx) {
      const plan = planFor(ctx, projectOf(ctx));
      ctx.json(200, { incomplete: !!plan, ignored: readIgnored(ctx.registryFile).includes(ctx.match[1]!), changes: plan ? planLines(plan) : [] });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/projects\/([^/]+)\/setup$/,
    header: "setup",
    handle(ctx) {
      const project = projectOf(ctx);
      const plan = planFor(ctx, project);
      const failed = plan ? applySetup(project, plan) : [];
      generation++;
      cache.delete(ctx.registryFile);
      ctx.send("plan", { project: ctx.match[1] });
      ctx.refresh();
      ctx.json(200, { applied: plan ? planLines(plan) : [], failed });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/setup$/,
    header: "setup",
    handle(ctx) {
      generation++;
      cache.delete(ctx.registryFile);
      const done: Item[] = [];
      const ignored = new Set(readIgnored(ctx.registryFile));
      for (const item of scanNow(ctx).filter((p) => !ignored.has(p.id))) {
        const project = ctx.project(item.id);
        const plan = project && planFor(ctx, project);
        if (project && plan) {
          applySetup(project, plan);
          done.push({ ...item, changes: planLines(plan) });
        }
      }
      generation++;
      cache.delete(ctx.registryFile);
      for (const item of done) ctx.send("plan", { project: item.id });
      ctx.refresh();
      ctx.json(200, { applied: done.map((p) => ({ id: p.id, name: p.name, changes: p.changes })) });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/projects\/([^/]+)\/setup\/(ignore|unignore)$/,
    header: "setup",
    handle(ctx) {
      projectOf(ctx);
      setIgnored(ctx.registryFile, ctx.match[1]!, ctx.match[2] === "ignore");
      ctx.json(200, { ignored: ctx.match[2] === "ignore" });
    },
  },
];
