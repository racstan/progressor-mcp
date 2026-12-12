// Setting a project's folder up from the dashboard (setupFolder.ts): the Set up button.
//   GET  /api/setup                    { projects: [{ id, name, changes }] }  every project whose folder lacks the
//                                      hooks or the note to the AI, with what Set up would change
//   GET  /api/projects/:id/setup       { incomplete, changes }                 the same for one project
//   POST /api/projects/:id/setup       sets that project up: { applied: changes }
//   POST /api/setup                    sets every such project up: { applied: [{ id, name, changes }] }
// The same changes as `init` and the AI's start_project; a project that is set up is left as it is.
import { homedir } from "node:os";
import { listProjects } from "../registry.js";
import { applySetup, planSetup, setupIncomplete } from "../../setupFolder.js";
import { currentLaunch } from "../../init.js";
import type { Project } from "../../project.js";
import type { FeatureRoute, RouteContext } from "../routes.js";

const lines = (changes: { file: string; what: string }[]) => changes.map((c) => ({ file: c.file, what: c.what }));

/** What Set up would change in a project's folder, or undefined when it is set up (or the folder can't be read). */
function pending(ctx: RouteContext, project: Project) {
  const launch = currentLaunch();
  try {
    if (!setupIncomplete(project.root, launch, ctx.claudeHome ?? homedir())) return undefined;
    const plan = planSetup(project, project.root, launch);
    return plan.changes.length > 0 ? plan : undefined;
  } catch {
    return undefined;
  }
}

function projectOf(ctx: RouteContext): Project {
  const project = ctx.project(ctx.match[1]!);
  if (!project) throw new Error("No such project on the dashboard.");
  return project;
}

function everyPending(ctx: RouteContext) {
  const out: { id: string; name: string; project: Project; plan: NonNullable<ReturnType<typeof pending>> }[] = [];
  for (const entry of listProjects(ctx.registryFile)) {
    const project = ctx.project(entry.id);
    const plan = project && pending(ctx, project);
    if (project && plan) out.push({ id: entry.id, name: entry.name, project, plan });
  }
  return out;
}

export const setupRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/setup$/,
    handle(ctx) {
      ctx.json(200, { projects: everyPending(ctx).map((p) => ({ id: p.id, name: p.name, changes: lines(p.plan.changes) })) });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/projects\/([^/]+)\/setup$/,
    handle(ctx) {
      const plan = pending(ctx, projectOf(ctx));
      ctx.json(200, { incomplete: !!plan, changes: plan ? lines(plan.changes) : [] });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/projects\/([^/]+)\/setup$/,
    header: "setup",
    handle(ctx) {
      const project = projectOf(ctx);
      const plan = pending(ctx, project);
      if (plan) applySetup(project, plan);
      ctx.send("plan", { project: ctx.match[1] });
      ctx.refresh();
      ctx.json(200, { applied: plan ? lines(plan.changes) : [] });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/setup$/,
    header: "setup",
    handle(ctx) {
      const done = everyPending(ctx);
      for (const p of done) applySetup(p.project, p.plan);
      for (const p of done) ctx.send("plan", { project: p.id });
      ctx.refresh();
      ctx.json(200, { applied: done.map((p) => ({ id: p.id, name: p.name, changes: lines(p.plan.changes) })) });
    },
  },
];
