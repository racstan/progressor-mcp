// Opt-in usage insights (insights.ts) on Settings › Advanced › Usage insights: the switch's state, where the counts
// would go, and exactly what would be sent now.
//   GET /api/insights   { send, destination, preview, lastSent?, lastSentAt?, nextAt? }
// The switch itself is saved like any setting (POST /api/settings, section "insights").
import { appFor } from "../../apps.js";
import { type CountGoal, type InsightsPayload, insightsFileFor, insightsPayload, nextSendAt, readInsightsState, weeklyCounts } from "../../insights.js";
import { VERSION } from "../../paths.js";
import type { Project } from "../../project.js";
import { type ServerRecord, defaultServersDir, listServers } from "../../servers.js";
import { readSettings } from "../../settings.js";
import { listProjects } from "../registry.js";
import type { FeatureRoute } from "../routes.js";

/** The goals of every project, with their Tasks, for the weekly counts; a plan that can't be read counts nothing. */
function goalsOf(projects: readonly Project[]): CountGoal[] {
  return projects.flatMap((p) => {
    try {
      return p.roadmap().goals.map((g) => {
        try {
          return { status: g.status, tasks: p.plan(g.id).tasks };
        } catch {
          return { status: g.status, tasks: [] };
        }
      });
    } catch {
      return [];
    }
  });
}

/** What would be sent now: the apps seen since the last send and those connected now, the switches for every project, this week's counts. */
export function buildInsights(opts: { settingsFile: string; insightsFile: string; projects: readonly Project[]; records: readonly ServerRecord[]; now?: Date }): InsightsPayload {
  const live = opts.records.flatMap((r) => (r.app ? [appFor(r.app).id] : []));
  return insightsPayload({
    version: VERSION,
    platform: process.platform,
    apps: [...readInsightsState(opts.insightsFile).apps, ...live],
    features: readSettings(opts.settingsFile).features,
    counts: weeklyCounts(goalsOf(opts.projects), opts.now ?? new Date()),
  });
}

export const insightsRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/insights$/,
    handle(ctx) {
      const { send, destination } = readSettings(ctx.settingsFile).insights;
      const insightsFile = insightsFileFor(ctx.registryFile);
      const projects = listProjects(ctx.registryFile).flatMap((e) => {
        const p = ctx.project(e.id);
        return p ? [p] : [];
      });
      const preview = buildInsights({ settingsFile: ctx.settingsFile, insightsFile, projects, records: listServers(defaultServersDir(ctx.registryFile)) });
      const state = readInsightsState(insightsFile);
      ctx.json(200, {
        send,
        destination,
        preview,
        ...(state.lastSent ? { lastSent: state.lastSent } : {}),
        ...(state.sentAt !== undefined ? { lastSentAt: state.sentAt } : {}),
        ...(send && destination && nextSendAt(state) !== undefined ? { nextAt: nextSendAt(state) } : {}),
      });
    },
  },
];
