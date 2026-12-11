// Restore points on the dashboard (restorePoints.ts).
//   GET  /api/projects/:id/restore[?to=<goal or saved branch>]  in git or not, the saved side branches, and with
//                                                                 `to`, what going there would do, in one sentence
//   POST /api/projects/:id/restore           {to}  go back to a finished goal's restore point, or forward to a saved branch
//   POST /api/projects/:id/restore/history         start keeping history: git init and a first commit (the Developer's button)
import { featureOn } from "../../features.js";
import { PROJECT_TALK, type Project } from "../../project.js";
import { headCommit, inGit, listSaved, pointFor, previewRestore, restoreCode, startKeepingHistory } from "../../restorePoints.js";
import { readSettings } from "../../settings.js";
import type { FeatureRoute, RouteContext } from "../routes.js";

function projectOf(ctx: RouteContext): Project {
  const project = ctx.project(ctx.match[1]!);
  if (!project) throw new Error("No such project on the dashboard.");
  if (!featureOn(readSettings(ctx.settingsFile, project.root).features, "restorePoints"))
    throw new Error("Restore points are switched off in Settings, Features.");
  return project;
}

/** Tells the AI what the Developer did to the code, so a chat is not surprised by it (only while Talking is on). */
function tellAi(ctx: RouteContext, project: Project, words: string): void {
  if (!featureOn(readSettings(ctx.settingsFile, project.root).features, "talk")) return;
  try {
    project.sendMessage(PROJECT_TALK, words);
  } catch {
    // the code change stands even when the message cannot be written
  }
}

export const restoreRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/projects\/([^/]+)\/restore$/,
    handle(ctx) {
      const project = projectOf(ctx);
      const to = ctx.url.searchParams.get("to");
      const git = inGit(project.root);
      const preview = to && git ? previewRestore(project.root, ...pointArgs(project, to)) : undefined;
      ctx.json(200, { git, head: headCommit(project.root), saved: listSaved(project.root), ...(preview ? { sentence: preview.sentence } : {}) });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/projects\/([^/]+)\/restore$/,
    header: "restore",
    async handle(ctx) {
      const project = projectOf(ctx);
      const body = await ctx.body();
      if (!body) return;
      if (typeof body.to !== "string" || !body.to.trim()) throw new Error("Say where to go: a finished goal or a saved branch.");
      const [point, options] = pointArgs(project, body.to);
      const r = restoreCode(project.root, point, options);
      const forward = body.to.trim() === point;
      tellAi(
        ctx,
        project,
        `On the dashboard I took the code ${forward ? "forward" : "back"} to how it was ${options.label} (${r.short}). What was there before is kept on the branch ${r.savedTo}. Check the code before you go on.`,
      );
      ctx.send("restored", { project: ctx.match[1] });
      ctx.json(200, { savedTo: r.savedTo, short: r.short, changed: r.commit !== undefined, saved: listSaved(project.root) });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/projects\/([^/]+)\/restore\/history$/,
    header: "restore",
    handle(ctx) {
      const project = projectOf(ctx);
      const { commit } = startKeepingHistory(project.root);
      tellAi(ctx, project, "On the dashboard I started keeping this project's history in git, so finished goals keep restore points from now on.");
      ctx.json(200, { git: true, head: commit });
    },
  },
];

function pointArgs(project: Project, to: string): [string, { label: string }] {
  const { point, label } = pointFor(project.roadmap().goals, to);
  return [point, { label }];
}
