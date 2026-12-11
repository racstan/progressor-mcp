// Importing a plan from Spec Kit, Taskmaster or a tasks.md (importPlan.ts): the Import button.
//   GET  /api/projects/:id/import[?from=<file or folder>]  { found, preview?, text?, error? }: what can be
//                                                            imported, and what the first (or `from`) would add
//   POST /api/projects/:id/import  {from?}                 adds it: { added: titles, skipped }
// 404 while the Import a plan feature is switched off.
import { featureOn } from "../../features.js";
import { findPlans, importPlan, previewText, readPlan } from "../../importPlan.js";
import { PROJECT_TALK, type Project } from "../../project.js";
import { readSettings } from "../../settings.js";
import type { FeatureRoute, RouteContext } from "../routes.js";

function projectOf(ctx: RouteContext): Project | undefined {
  const project = ctx.project(ctx.match[1]!);
  if (!project) throw new Error("No such project on the dashboard.");
  if (featureOn(readSettings(ctx.settingsFile, project.root).features, "importPlans")) return project;
  ctx.json(404, { error: "Import a plan is switched off in Settings, Features." });
  return undefined;
}

export const importRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/projects\/([^/]+)\/import$/,
    handle(ctx) {
      const project = projectOf(ctx);
      if (!project) return;
      const found = findPlans(project.root);
      const from = ctx.url.searchParams.get("from") ?? undefined;
      if (!from && found.length === 0) return ctx.json(200, { found });
      try {
        const preview = readPlan(project.root, from);
        ctx.json(200, { found, preview, text: previewText(preview) });
      } catch (e) {
        ctx.json(200, { found, error: (e as Error).message });
      }
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/projects\/([^/]+)\/import$/,
    header: "import",
    async handle(ctx) {
      const project = projectOf(ctx);
      if (!project) return;
      const body = await ctx.body();
      if (!body) return;
      if (body.from !== undefined && typeof body.from !== "string") throw new Error("Say which file or folder to import.");
      const preview = readPlan(project.root, body.from as string | undefined);
      const { added, skipped } = await project.transactionAsync(`Imported a plan from ${preview.from}`, () => importPlan(project, preview));
      if (added.length && featureOn(readSettings(ctx.settingsFile, project.root).features, "talk")) {
        try {
          project.sendMessage(PROJECT_TALK, `On the dashboard I imported ${added.length} goal${added.length === 1 ? "" : "s"} from ${preview.from}: ${added.map((g) => g.title).join(", ")}. Give their Tasks estimates and Done when where missing.`);
        } catch {
          // the goals stand even when the message cannot be written
        }
      }
      ctx.send("plan", { project: ctx.match[1] });
      ctx.json(200, { added: added.map((g) => g.title), skipped });
    },
  },
];
