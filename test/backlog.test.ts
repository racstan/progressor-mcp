import { describe, expect, it } from "vitest";
import { BACKLOG_BIG, BACKLOG_OLD_DAYS, backlogNudge, selectToClose } from "../src/backlog.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

const NOW = new Date("2026-11-29T10:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const t = (goal: string, id: string, days?: number) => ({ goal, id, text: id, ...(days !== undefined ? { at: daysAgo(days) } : {}) });

describe("choosing what to close", () => {
  const tests = [t("a", "h1", 40), t("a", "h2", 5), t("b", "h1", 31), t("c", "h1")];

  it("takes every untried thing in the goals given", () => {
    expect(selectToClose(tests, { goals: ["a"], now: NOW }).map((x) => `${x.goal}/${x.id}`)).toEqual(["a/h1", "a/h2"]);
  });

  it("takes only the old ones when an age is given, across all goals; an undated one counts as old", () => {
    expect(selectToClose(tests, { olderThanDays: 30, now: NOW }).map((x) => `${x.goal}/${x.id}`)).toEqual(["a/h1", "b/h1", "c/h1"]);
  });

  it("combines goals and age", () => {
    expect(selectToClose(tests, { goals: ["b", "c"], olderThanDays: 30, now: NOW }).map((x) => `${x.goal}/${x.id}`)).toEqual(["b/h1", "c/h1"]);
  });

  it("takes nothing when neither is given, so a bare request never closes everything", () => {
    expect(selectToClose(tests, { now: NOW })).toEqual([]);
  });
});

describe("the nudge when the backlog grows", () => {
  const many = (n: number, days: number) => Array.from({ length: n }, (_, i) => ({ goal: `g${i % 5}`, at: daysAgo(days) }));

  it("says nothing for a small, fresh backlog", () => {
    expect(backlogNudge(many(3, 2), NOW)).toBeUndefined();
  });

  it("speaks up when it is big", () => {
    expect(backlogNudge(many(BACKLOG_BIG, 2), NOW)).toMatch(/manual tests to try/);
  });

  it("speaks up when something has waited a long time", () => {
    expect(backlogNudge(many(2, BACKLOG_OLD_DAYS + 1), NOW)).toMatch(/oldest/);
  });
});

describe("closing in bulk", () => {
  function plan() {
    const p = new Project({ root: tempDir("progressor-backlog-"), session: { id: "s", pid: process.pid }, now: () => NOW });
    for (const name of ["Alpha", "Beta"]) {
      const g = p.addGoal(name, [{ title: "One" }]);
      p.claimGoal(g.id);
      p.completeTask("t1");
      p.addHandTest(`Try ${name} one`);
      p.addHandTest(`Try ${name} two`);
      p.completeGoal();
    }
    return p;
  }

  it("lists the untried things by goal", () => {
    const b = plan().untriedBacklog();
    expect(b.map((g) => [g.id, g.tests.length])).toEqual([["alpha", 2], ["beta", 2]]);
  });

  it("marks them won't test, finishing a goal that waited only on them", () => {
    const p = plan();
    const r = p.closeUntried({ goals: ["alpha"] });
    expect(r).toEqual({ closed: 2, goals: 1 });
    expect(p.roadmap().goal("alpha")!.status).toBe("done");
    expect(p.roadmap().goal("beta")!.status).toBe("testing");
    expect(p.untriedBacklog().map((g) => g.id)).toEqual(["beta"]);
  });

  it("leaves everything alone when no goal or age is given", () => {
    const p = plan();
    expect(p.closeUntried({})).toEqual({ closed: 0, goals: 0 });
    expect(p.untriedBacklog()).toHaveLength(2);
  });
});
