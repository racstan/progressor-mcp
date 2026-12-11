// The health check on the dashboard (checkup.ts).
//   GET  /api/projects/:id/checkup   the last health check's result (null when none ran yet)
//   POST /api/projects/:id/checkup   run it now; repairs follow the health check settings
import { checkUp, lastCheckup } from "../../checkup.js";
import type { Project } from "../../project.js";
import { readSettings } from "../../settings.js";
import type { FeatureRoute, RouteContext } from "../routes.js";

function projectOf(ctx: RouteContext): Project {
  const project = ctx.project(ctx.match[1]!);
  if (!project) throw new Error("No such project on the dashboard.");
  return project;
}

export const checkupRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/projects\/([^/]+)\/checkup$/,
    handle(ctx) {
      ctx.json(200, { last: lastCheckup(projectOf(ctx)) ?? null });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/projects\/([^/]+)\/checkup$/,
    header: "checkup",
    handle(ctx) {
      const project = projectOf(ctx);
      const settings = readSettings(ctx.settingsFile, project.root);
      if (settings.features.checkup === false) throw new Error("The Health check is switched off under Settings, Features.");
      const { autoRepair } = settings.checkup;
      ctx.json(200, { last: checkUp(project, { repair: autoRepair }) });
    },
  },
];
