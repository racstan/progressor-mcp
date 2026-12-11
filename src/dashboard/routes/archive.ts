// Archived finished goals on the dashboard (archive.ts).
//   GET  /api/projects/:id/archive   how many goals are in the archive
//   POST /api/projects/:id/archive   move finished goals into the archive now (the Developer's own button)
import type { Project } from "../../project.js";
import { readSettings } from "../../settings.js";
import type { FeatureRoute, RouteContext } from "../routes.js";

function projectOf(ctx: RouteContext): Project {
  const project = ctx.project(ctx.match[1]!);
  if (!project) throw new Error("No such project on the dashboard.");
  return project;
}

export const archiveRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/projects\/([^/]+)\/archive$/,
    handle(ctx) {
      ctx.json(200, { archived: projectOf(ctx).archivedGoals().length });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/projects\/([^/]+)\/archive$/,
    header: "archive",
    handle(ctx) {
      const project = projectOf(ctx);
      const moved = project.archiveFinished({ afterDays: readSettings(ctx.settingsFile, project.root).archive.afterDays });
      ctx.json(200, { moved: moved.length, archived: project.archivedGoals().length });
    },
  },
];
