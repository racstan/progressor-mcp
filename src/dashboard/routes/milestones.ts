// The project's milestones on the dashboard: the roadmap as first planned beside what happened
// (milestones.ts). Reads only: the AI keeps the milestones, the Developer reads them.
//   GET /api/projects/:id/milestones   each milestone, planned and actual
import type { ActualMilestone } from "../../milestones.js";
import type { Project } from "../../project.js";
import { readSettings } from "../../settings.js";
import type { FeatureRoute } from "../routes.js";

export type MilestoneView = ActualMilestone;

/** The milestones, planned beside actual, with expected dates adjusted as the settings say. */
export function milestoneViews(project: Project, settingsFile?: string): MilestoneView[] {
  let estimates;
  try {
    estimates = settingsFile ? readSettings(settingsFile, project.root).estimates : undefined;
  } catch {
    estimates = undefined;
  }
  return project.actualMilestones(estimates);
}

export const milestoneRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/projects\/([^/]+)\/milestones$/,
    handle(ctx) {
      const project = ctx.project(ctx.match[1]!);
      if (!project) throw new Error("No such project on the dashboard.");
      ctx.json(200, { milestones: milestoneViews(project, ctx.settingsFile) });
    },
  },
];
