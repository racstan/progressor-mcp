// What opt-in usage insights (insights.ts) would send now, built from every project's plan. The switch is saved like any
// setting (POST /api/settings, section "insights").
import { appFor } from "../../apps.js";
import { type CountGoal, type InsightsPayload, insightsPayload, readInsightsState, weeklyCounts } from "../../insights.js";
import { VERSION } from "../../paths.js";
import type { Project } from "../../project.js";
import type { ServerRecord } from "../../servers.js";
import { readSettings } from "../../settings.js";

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
