// The manual tests to try by hand, across a project's goals, to clear in bulk (backlog.ts).
//   GET  /api/projects/:id/backlog        each goal with untried things, how old, and a nudge when it has grown
//   POST /api/projects/:id/backlog/close  {goals?: string[], olderThanDays?: number}  marks them "won't test"
// The POST is only for the dashboard's own page (header `mark`) and goes through the Project API under
// the plan's lock, so it is in the history and can be undone.
import { CLOSE_OLD_DAYS, backlogNudge } from "../../backlog.js";
import { byRank, compareRank } from "../../handRank.js";
import type { HandPriority } from "../../planFile.js";
import { summarizeUntried } from "../../untried.js";
import type { Project } from "../../project.js";
import type { FeatureRoute } from "../routes.js";

export interface BacklogGoal {
  id: string;
  title: string;
  status: string;
  count: number;
  oldestAt?: string;
  /** In rank order: the ones to try now, then high, normal and low priority. */
  tests: { id: string; text: string; at?: string; priority: HandPriority; tryNow: boolean }[];
}

/** An untried test that is highlighted to try now, from any goal. */
export interface TryNowTest {
  goal: string;
  goalTitle: string;
  id: string;
  text: string;
  at?: string;
  priority: HandPriority;
}

export interface BacklogView {
  goals: BacklogGoal[];
  /** What to try now across every goal, high priority first. */
  tryNow: TryNowTest[];
  total: number;
  oldestAt?: string;
  /** A line to show when the backlog is big or has waited long. */
  nudge?: string;
  /** What "Close old" closes: untried for more than this many days. */
  closeOldDays: number;
  /** How many untried things "Close old" would close now. */
  oldCount: number;
}

export function backlogView(project: Project): BacklogView {
  const now = project.now();
  const goals: BacklogGoal[] = project.untriedBacklog().map((g) => {
    const oldestAt = summarizeUntried(g.tests.map((t) => ({ goal: g.id, at: t.at }))).oldestAt;
    return { ...g, tests: byRank(g.tests), count: g.tests.length, ...(oldestAt ? { oldestAt } : {}) };
  });
  const tryNow: TryNowTest[] = byRank(goals.flatMap((g) => g.tests.filter((t) => t.tryNow).map((t) => ({ goal: g.id, goalTitle: g.title, id: t.id, text: t.text, priority: t.priority, tryNow: true, ...(t.at ? { at: t.at } : {}) })))).map(({ tryNow: _on, ...t }) => t);
  // The goal with the most pressing test first (try now, then high priority), then the oldest: that is where the long waits are.
  goals.sort((a, b) => compareRank(a.tests[0]!, b.tests[0]!) || (a.oldestAt ?? "").localeCompare(b.oldestAt ?? "") || a.title.localeCompare(b.title));
  const all = goals.flatMap((g) => g.tests.map((t) => ({ goal: g.id, at: t.at })));
  const { oldestAt } = summarizeUntried(all);
  const nudge = backlogNudge(all, now);
  const cutoff = now.getTime() - CLOSE_OLD_DAYS * 86_400_000;
  const oldCount = all.filter((t) => !t.at || Date.parse(t.at) < cutoff).length;
  return { goals, tryNow, total: all.length, ...(oldestAt ? { oldestAt } : {}), ...(nudge ? { nudge } : {}), closeOldDays: CLOSE_OLD_DAYS, oldCount };
}

export const backlogRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/projects\/([^/]+)\/backlog$/,
    handle(ctx) {
      const project = ctx.project(ctx.match[1]!);
      if (!project) throw new Error("No such project on the dashboard.");
      ctx.json(200, backlogView(project));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/projects\/([^/]+)\/backlog\/close$/,
    header: "mark",
    async handle(ctx) {
      const body = await ctx.body();
      if (!body) return;
      const { goals, olderThanDays } = body;
      if (goals !== undefined && (!Array.isArray(goals) || goals.some((g) => typeof g !== "string"))) throw new Error("Say which goals as a list of their IDs.");
      if (olderThanDays !== undefined && (typeof olderThanDays !== "number" || !(olderThanDays >= 0))) throw new Error("Say how many days as a number.");
      if (goals === undefined && olderThanDays === undefined) throw new Error("Say which goals to close, or how old.");
      const project = ctx.project(ctx.match[1]!);
      if (!project) throw new Error("No such project on the dashboard.");
      const result = await project.transactionAsync("Closed manual tests in bulk", () =>
        project.closeUntried({ ...(goals ? { goals: goals as string[] } : {}), ...(olderThanDays !== undefined ? { olderThanDays } : {}) }),
      );
      ctx.json(200, { closed: result.closed, closedGoals: result.goals, ...backlogView(project) });
    },
  },
];
