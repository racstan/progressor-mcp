import { describe, expect, it } from "vitest";
import type { StatsGoal, StatsTask } from "../src/stats.js";
import { bucketOf, combineInsights, insights, leadTimeOf, parseRange, trendWords } from "../src/statsInsights.js";

// Local times, so days and hours match wherever the tests run. NOW is Wednesday 28 October 2026.
const at = (day: number, h = 12, m = 0, month = 9) => new Date(2026, month, day, h, m).toISOString();
const NOW = new Date(2026, 9, 28, 16, 0);
const task = (id: string, status: StatsTask["status"], extra: Partial<StatsTask> = {}): StatsTask => ({ id, title: id, status, spent: 0, ...extra });
const goal = (id: string, status: StatsGoal["status"], tasks: StatsTask[]): StatsGoal => ({ id, title: id, status, tasks, detours: [] });
const marks = (day: number, fromH: number, toH: number) => {
  const out: number[] = [];
  for (let ms = new Date(2026, 9, day, fromH).getTime(); ms < new Date(2026, 9, day, toH).getTime(); ms += 5 * 60_000) out.push(ms);
  return out;
};

describe("the range picked", () => {
  it("reads 7, 30, 90 and all, and falls back to 30", () => {
    expect(parseRange("7")).toBe(7);
    expect(parseRange("90")).toBe(90);
    expect(parseRange("all")).toBe("all");
    expect(parseRange("12")).toBe(30);
    expect(parseRange(null)).toBe(30);
  });
});

describe("tiles and their change against the period before", () => {
  const plan: StatsGoal[] = [
    goal("g", "done", [
      task("a", "done", { finishedAt: at(27) }),
      task("b", "done", { finishedAt: at(28, 9) }),
      task("c", "released", { finishedAt: at(26) }),
      task("d", "done", { finishedAt: at(20) }), // the 7 days before (22 Oct is the first day of this period)
      task("e", "done", { finishedAt: at(1, 12, 0, 8) }), // long ago
    ]),
  ];

  it("counts steps finished in the last 7 days and the 7 before", () => {
    const i = insights(plan, NOW, [], 7);
    expect(i.tiles.steps).toEqual({ now: 3, before: 1 });
  });

  it("counts every step for all time, with nothing to compare against", () => {
    const i = insights(plan, NOW, [], "all");
    expect(i.tiles.steps).toEqual({ now: 5 });
  });

  it("counts a goal as finished when its last step finished in the period", () => {
    expect(insights(plan, NOW, [], 7).tiles.goals).toEqual({ now: 1, before: 0 });
    expect(insights(plan, NOW, [], 30).tiles.goals).toEqual({ now: 1, before: 1 - 1 });
  });

  it("counts time worked only inside the period, from the stretches and the activity", () => {
    const worked: StatsGoal[] = [
      goal("w", "active", [
        task("a", "done", { startedAt: at(28, 10), finishedAt: at(28, 11), spent: 60 }),
        task("b", "done", { startedAt: at(20, 10), finishedAt: at(20, 10, 30), spent: 30 }),
      ]),
    ];
    const act = [...marks(28, 10, 11), ...marks(20, 10, 11)];
    const i = insights(worked, NOW, act, 7);
    expect(i.tiles.time).toEqual({ now: 60, before: 30 });
  });

  it("says the change in words", () => {
    expect(trendWords({ now: 13, before: 10 }, 7)).toBe("up 30% on the 7 days before");
    expect(trendWords({ now: 5, before: 10 }, 30)).toBe("down 50% on the 30 days before");
    expect(trendWords({ now: 10, before: 10 }, 7)).toBe("the same as the 7 days before");
    expect(trendWords({ now: 4, before: 0 }, 7)).toBe("up from nothing in the 7 days before");
    expect(trendWords({ now: 0, before: 0 }, 7)).toBeUndefined();
    expect(trendWords({ now: 4 }, "all")).toBeUndefined();
  });
});

describe("steps per week", () => {
  it("gives 12 weeks, Monday first, the newest last, with the steps finished each week", () => {
    const plan = [goal("g", "active", [task("a", "done", { finishedAt: at(27) }), task("b", "done", { finishedAt: at(21) }), task("c", "done", { finishedAt: at(14) })])];
    const w = insights(plan, NOW, [], 30).weekly;
    expect(w).toHaveLength(12);
    expect(w.at(-1)).toEqual({ weekStart: "2026-10-26", count: 1 });
    expect(w.at(-2)).toEqual({ weekStart: "2026-10-19", count: 1 });
    expect(w.at(-3)).toEqual({ weekStart: "2026-10-12", count: 1 });
    expect(w[0]!.weekStart).toBe("2026-08-10");
  });
});

describe("the calendar of active days", () => {
  it("runs from a Monday 25 weeks back to today, with active minutes and steps finished for each day", () => {
    const plan = [goal("g", "active", [task("a", "done", { finishedAt: at(27, 10) })])];
    const c = insights(plan, NOW, marks(27, 10, 11), 30).calendar;
    expect(c).toHaveLength(25 * 7 + 3);
    expect(c[0]!.day).toBe("2026-05-04");
    expect(c.at(-1)!.day).toBe("2026-10-28");
    expect(c.find((d) => d.day === "2026-10-27")).toEqual({ day: "2026-10-27", minutes: 60, steps: 1 });
    expect(c.find((d) => d.day === "2026-10-26")).toEqual({ day: "2026-10-26", minutes: 0, steps: 0 });
  });

  it("counts a 5-minute slot once however many signs of activity fall in it", () => {
    const t = new Date(2026, 9, 27, 10, 0).getTime();
    const c = insights([], NOW, [t, t + 1000, t + 60_000], 30).calendar;
    expect(c.find((d) => d.day === "2026-10-27")!.minutes).toBe(5);
  });
});

describe("when in the day work happens", () => {
  it("adds the active minutes of each hour inside the period", () => {
    const act = [...marks(28, 9, 11), ...marks(27, 14, 15), ...marks(1, 3, 4)];
    const h = insights([], NOW, act, 7).hours;
    expect(h).toHaveLength(24);
    expect(h[9]).toBe(60);
    expect(h[10]).toBe(60);
    expect(h[14]).toBe(60);
    expect(h[3]).toBe(0); // 1 October is outside the 7 days
    expect(insights([], NOW, act, "all").hours[3]).toBe(60);
  });
});

describe("how steps came out against their estimates", () => {
  it("puts a step in a bucket by its time over its estimate", () => {
    expect(bucketOf(0.3)).toBe("much faster");
    expect(bucketOf(0.7)).toBe("faster");
    expect(bucketOf(1)).toBe("about right");
    expect(bucketOf(1.5)).toBe("slower");
    expect(bucketOf(2.5)).toBe("much slower");
  });

  it("counts finished steps in the period, leaving out steps whose time cannot be trusted", () => {
    const mk = (id: string, est: number, spent: number, day: number) =>
      task(id, "done", { estimate: est, spent, startedAt: at(day, 8), finishedAt: at(day, 12) });
    const plan = [
      goal("g", "active", [
        mk("a", 60, 20, 27), // much faster
        mk("b", 60, 60, 27), // about right
        mk("c", 60, 70, 26), // about right
        mk("d", 30, 90, 25), // much slower
        task("e", "done", { estimate: 30, spent: 1, startedAt: at(25, 8), finishedAt: at(25, 12) }), // under 2 minutes
        mk("f", 60, 20, 5), // outside 7 days
      ]),
    ];
    const f = insights(plan, NOW, [], 7).estimateFit;
    expect(f.total).toBe(4);
    expect(Object.fromEntries(f.buckets.map((b) => [b.id, b.count]))).toEqual({ "much faster": 1, faster: 0, "about right": 2, slower: 0, "much slower": 1 });
  });

  it("works out the factor week by week, from the weeks that have at least 2 steps", () => {
    const mk = (id: string, est: number, spent: number, day: number) => task(id, "done", { estimate: est, spent, startedAt: at(day, 8), finishedAt: at(day, 12) });
    const plan = [goal("g", "active", [mk("a", 60, 30, 27), mk("b", 60, 90, 26), mk("c", 60, 60, 20)])];
    const w = insights(plan, NOW, [], 30).estimateFit.weekly;
    expect(w).toHaveLength(12);
    expect(w.at(-1)).toEqual({ weekStart: "2026-10-26", factor: 1, samples: 2 });
    expect(w.at(-2)).toEqual({ weekStart: "2026-10-19", factor: undefined, samples: 1 });
  });
});

describe("pace", () => {
  it("measures a goal from its first step starting to its last finishing", () => {
    const g = goal("g", "done", [
      task("a", "done", { startedAt: at(20, 9), finishedAt: at(20, 11) }),
      task("b", "done", { startedAt: at(21, 9), finishedAt: at(22, 9) }),
    ]);
    expect(leadTimeOf(g)).toEqual({ start: new Date(2026, 9, 20, 9).getTime(), end: new Date(2026, 9, 22, 9).getTime() });
    expect(leadTimeOf(goal("x", "done", [task("a", "done")]))).toBeUndefined();
  });

  it("gives the median lead time of goals finished in the period, and the slowest", () => {
    const fast = goal("fast", "done", [task("a", "done", { startedAt: at(27, 9), finishedAt: at(27, 10) })]);
    const slow = goal("slow", "done", [task("a", "done", { startedAt: at(20, 9), finishedAt: at(24, 9) })]);
    const open = goal("open", "active", [task("a", "done", { startedAt: at(20, 9), finishedAt: at(24, 9) })]);
    const p = insights([fast, slow, open], NOW, [], 30).pace.leadTime;
    expect(p.goals).toBe(2);
    expect(p.median).toBe((60 + 4 * 24 * 60) / 2);
    expect(p.slowest).toEqual({ goal: "slow", title: "slow", minutes: 4 * 24 * 60 });
  });

  it("adds up the time steps waited on the Developer and on others, counting a wait still running", () => {
    const plan = [
      goal("g", "active", [
        task("a", "done", {
          waits: [
            { who: "the Developer", at: at(27, 9), minutes: 30 },
            { who: "CI", at: at(26, 9), minutes: 10 },
            { who: "the Developer", at: at(1, 9, 0, 8), minutes: 500 }, // outside the period
          ],
        }),
        task("b", "waiting on you", { waitingSince: { who: "the Developer", at: new Date(NOW.getTime() - 45 * 60_000).toISOString() } }),
      ]),
    ];
    const w = insights(plan, NOW, [], 7).pace.waiting;
    expect(w.developer).toBe(75);
    expect(w.others).toBe(10);
    expect(w.by[0]).toEqual({ who: "the Developer", minutes: 75 });
  });
});

describe("every project together", () => {
  const a = insights([goal("g", "active", [task("a", "done", { finishedAt: at(27) }), task("b", "done", { finishedAt: at(27, 13) })])], NOW, marks(27, 10, 11), 7);
  const b = insights([goal("g", "active", [task("a", "done", { finishedAt: at(28) })])], NOW, marks(27, 10, 11), 7);
  const both = combineInsights(
    [
      { id: "a", name: "Alpha", insights: a },
      { id: "b", name: "Beta", insights: b },
    ],
    7,
  );

  it("adds the tiles", () => {
    expect(both.tiles.steps).toEqual({ now: 3, before: 0 });
  });

  it("stacks each week by project, the busiest project first", () => {
    const last = both.weekly.at(-1)!;
    expect(last.weekStart).toBe("2026-10-26");
    expect(last.total).toBe(3);
    expect(last.parts).toEqual([
      { id: "a", name: "Alpha", count: 2 },
      { id: "b", name: "Beta", count: 1 },
    ]);
  });

  it("adds the calendar and the hours", () => {
    expect(both.calendar.find((d) => d.day === "2026-10-27")).toEqual({ day: "2026-10-27", minutes: 120, steps: 2 });
    expect(both.hours[10]).toBe(120);
  });

  it("adds the estimate buckets and weighs the weekly factor by steps", () => {
    expect(both.estimateFit.total).toBe(0);
    expect(both.estimateFit.weekly).toHaveLength(12);
  });
});

describe("each day in the range, for the daily chart", () => {
  const plan: StatsGoal[] = [
    goal("g", "done", [task("a", "done", { finishedAt: at(27, 10) }), task("b", "done", { finishedAt: at(27, 11) }), task("c", "done", { finishedAt: at(28, 9) })]),
    goal("h", "active", [task("d", "pending")]),
  ];
  const day = (n: number) => `2026-10-${String(n).padStart(2, "0")}`;

  it("has one row per day of the range, oldest first, ending today", () => {
    const d = insights(plan, NOW, [], 7).daily;
    expect(d).toHaveLength(7);
    expect(d[0]!.day).toBe(day(22));
    expect(d.at(-1)!.day).toBe(day(28));
  });

  it("counts steps, goals finished, minutes of work and tokens on each day", () => {
    const tokens = { [day(27)]: 1500, [day(28)]: 20, [day(1)]: 99 };
    const d = insights(plan, NOW, marks(27, 9, 10), 7, tokens).daily;
    const d27 = d.find((r) => r.day === day(27))!;
    expect(d27).toMatchObject({ steps: 2, goals: 0, minutes: 60, tokens: 1500 });
    expect(d.find((r) => r.day === day(28))).toMatchObject({ steps: 1, goals: 1, minutes: 0, tokens: 20 });
    expect(d.some((r) => r.tokens === 99)).toBe(false); // outside the range
  });

  it("starts at the first day with anything for all time, and has no tokens without a book", () => {
    const d = insights(plan, NOW, [], "all").daily;
    expect(d[0]!.day).toBe(day(27));
    expect(d.every((r) => r.tokens === 0)).toBe(true);
  });

  it("is added up across projects, day by day", () => {
    const a = insights(plan, NOW, [], 7, { [day(27)]: 5 });
    const b = insights(plan, NOW, [], 7, { [day(27)]: 7 });
    const all = combineInsights([{ id: "a", name: "A", insights: a }, { id: "b", name: "B", insights: b }], 7);
    expect(all.daily.find((r) => r.day === day(28))).toMatchObject({ steps: 2, goals: 2 });
    expect(all.daily.find((r) => r.day === day(27))).toMatchObject({ steps: 4, tokens: 12 });
  });
});
