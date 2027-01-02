// Sharing a project's plan with the team through git, or keeping it on this computer (sharing.ts): Settings › Connections › Share with your team.
//   GET  /api/projects/:id/sharing   {sharing: "private" | "shared", on}: on is whether the feature is switched on
//   POST /api/projects/:id/sharing   {shared: boolean} switches it, and answers the same
import type { Project } from "../../project.js";
import { readSettings } from "../../settings.js";
import type { FeatureRoute, RouteContext } from "../routes.js";

export interface SharingView {
  sharing: "private" | "shared";
  on: boolean;
}

function projectOf(ctx: RouteContext): Project {
  const project = ctx.project(ctx.match[1]!);
  if (!project) throw new Error("No such project on the dashboard.");
  return project;
}

const view = (ctx: RouteContext, p: Project): SharingView => ({ sharing: p.sharing(), on: readSettings(ctx.settingsFile, p.root).features.sharing });

export const sharingRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/projects\/([^/]+)\/sharing$/,
    handle(ctx) {
      ctx.json(200, view(ctx, projectOf(ctx)));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/projects\/([^/]+)\/sharing$/,
    header: "sharing",
    async handle(ctx) {
      const p = projectOf(ctx);
      const body = await ctx.body();
      if (!body) return;
      if (typeof body.shared !== "boolean") throw new Error("Say shared: true or false.");
      if (!readSettings(ctx.settingsFile, p.root).features.sharing) throw new Error("Sharing with your team is switched off under Settings › Features.");
      await p.transactionAsync(body.shared ? "Share the plan" : "Keep the plan private", () => p.setSharing(body.shared ? "shared" : "private"));
      ctx.json(200, view(ctx, p));
    },
  },
];
