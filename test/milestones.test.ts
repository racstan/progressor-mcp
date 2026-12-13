// Milestones: the project's roadmap above its goals, kept as first planned and compared with what
// really happened (milestones.ts). The AI keeps them; the Developer only reads them.
import { beforeEach, describe, expect, it } from "vitest";
import { type Milestone, type MilestoneGoalFacts, actualRoadmap, formatMilestones, parseMilestones } from "../src/milestones.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

const sample: Milestone[] = [
  {
    id: "m1",
    title: "First public release",
    why: "People can install it",
    target: "2026-12-15",
    goals: ["login", "docs"],
    status: "open",
    planned: { on: "2026-11-01", target: "2026-12-01", goals: ["login"] },
    changes: [{ on: "2026-11-10", what: "target 2026-12-01 to 2026-12-15", why: "Login took longer" }],
  },
  { id: "m2", title: "Teams", goals: [], status: "dropped", planned: { on: "2026-11-05", goals: [] }, changes: [] },
];

describe("the milestones file", () => {
  it("reads back what it writes", () => {
    expect(parseMilestones(formatMilestones(sample))).toEqual(sample);
  });

  it("gives a milestone written by hand without an ID the next free one, and fills its planned values from today's", () => {
    const [m] = parseMilestones("# Milestones\n\n## Beta\n- target: 2027-01-10\n- goals: a, b\n");
    expect(m).toMatchObject({ id: "m1", title: "Beta", target: "2027-01-10", goals: ["a", "b"], status: "open", planned: { target: "2027-01-10", goals: ["a", "b"] } });
  });
});

const day = (s: string) => new Date(`${s}T12:00:00Z`);

describe("the actual roadmap", () => {
  const facts: MilestoneGoalFacts[] = [
    { id: "login", title: "Login", status: "done", finishedAt: "2026-12-10T09:00:00Z", sideTrips: 2 },
    { id: "docs", title: "Docs", status: "planned", sideTrips: 0, finishIn: 3 * 24 * 60 },
  ];

  it("compares each milestone with its plan: goals added or taken out, side trips, and how far it drifted", () => {
    const [m1] = actualRoadmap(sample, facts, day("2026-12-12"));
    expect(m1).toMatchObject({
      id: "m1",
      inFirstPlan: true,
      added: ["docs"],
      removed: [],
      finished: 1,
      total: 2,
      sideTrips: 2,
      reached: false,
    });
    // expected 3 days from 12 Dec at noon: 15 Dec, against a planned 1 Dec
    expect(m1!.expected?.slice(0, 10)).toBe("2026-12-15");
    expect(m1!.driftDays).toBe(14);
  });

  it("gives no expected date while a goal in it is paused, whatever the schedule says, and says so", () => {
    const paused = [facts[0]!, { ...facts[1]!, status: "paused", finishIn: 0 }];
    const [m] = actualRoadmap(sample, paused, day("2026-12-12"));
    expect(m).toMatchObject({ reached: false, paused: true });
    expect(m!.expected).toBeUndefined();
    expect(m!.driftDays).toBeUndefined();
    expect(actualRoadmap(sample, facts, day("2026-12-12"))[0]!.paused).toBeUndefined();
  });

  it("counts a goal with no tasks that is not built as unknown, not as finished now", () => {
    const empty = [facts[0]!, { id: "docs", title: "Docs", status: "active", sideTrips: 0 }];
    const [m] = actualRoadmap(sample, empty, day("2026-12-12"));
    expect(m!.expected).toBeUndefined();
  });

  it("counts a milestone reached when every goal still in it is built, on the day the last one finished", () => {
    const [m1] = actualRoadmap([{ ...sample[0]!, goals: ["login"] }], facts, day("2026-12-12"));
    expect(m1).toMatchObject({ reached: true, reachedAt: "2026-12-10T09:00:00Z", driftDays: 9 });
  });

  it("marks milestones added after the first plan was made", () => {
    const later = actualRoadmap(sample, facts, day("2026-12-12"));
    expect(later.map((m) => m.inFirstPlan)).toEqual([true, false]);
  });

  it("names the goals cancelled under a milestone and leaves them out of what is left", () => {
    const [m] = actualRoadmap([{ ...sample[0]!, goals: ["login", "docs"] }], [facts[0]!, { ...facts[1]!, status: "dropped" }], day("2026-12-12"));
    expect(m).toMatchObject({ cancelled: ["docs"], total: 1, finished: 1, reached: true });
  });
});

describe("milestones in a project", () => {
  let p: Project;
  let today: Date;
  beforeEach(() => {
    today = day("2026-11-01");
    p = new Project({ root: tempDir("progressor-milestones-"), session: { id: "s", pid: process.pid }, now: () => today });
    p.addGoal("Login", [{ title: "Route" }]);
    p.addGoal("Docs", [{ title: "Write" }]);
  });

  it("adds a milestone with its goals, keeping what it was first planned as", () => {
    const m = p.addMilestone({ title: "Release", why: "Ship it", target: "2026-12-01", goals: ["login"] });
    expect(m).toMatchObject({ id: "m1", goals: ["login"], planned: { on: "2026-11-01", target: "2026-12-01", goals: ["login"] }, changes: [] });
    expect(p.milestones()).toEqual([m]);
  });

  it("refuses a goal that is not on the plan, or one already under another milestone", () => {
    expect(() => p.addMilestone({ title: "X", goals: ["nope"] })).toThrow(/No Goal nope/);
    p.addMilestone({ title: "A", goals: ["login"] });
    expect(() => p.addMilestone({ title: "B", goals: ["login"] })).toThrow(/already under milestone m1/);
  });

  it("changes a milestone the same day without touching its record: it is still being planned", () => {
    p.addMilestone({ title: "Release", target: "2026-12-01", goals: ["login"] });
    const m = p.updateMilestone("m1", { target: "2026-12-05", goals: ["login", "docs"] });
    expect(m.planned).toMatchObject({ target: "2026-12-05", goals: ["login", "docs"] });
    expect(m.changes).toEqual([]);
  });

  it("keeps the first plan after that day, recording what changed and why", () => {
    p.addMilestone({ title: "Release", target: "2026-12-01", goals: ["login"] });
    today = day("2026-11-10");
    expect(() => p.updateMilestone("m1", { target: "2026-12-15" })).toThrow(/why it changed/);
    const m = p.updateMilestone("m1", { target: "2026-12-15", goals: ["login", "docs"], reason: "Docs are needed too" });
    expect(m.planned).toMatchObject({ target: "2026-12-01", goals: ["login"] });
    expect(m.changes).toEqual([{ on: "2026-11-10", what: "target 2026-12-01 to 2026-12-15; added docs", why: "Docs are needed too" }]);
  });

  it("refuses a target that is not a date", () => {
    expect(() => p.addMilestone({ title: "X", target: "soon" })).toThrow(/date/);
  });
});

describe("the actual roadmap of a project", () => {
  it("fills in each goal's state and when the milestone should be reached", () => {
    const now = day("2026-11-01");
    const p = new Project({ root: tempDir("progressor-milestones-"), session: { id: "s", pid: process.pid }, now: () => now });
    p.addGoal("Login", [{ title: "Route", estimate: 120 }]);
    p.addMilestone({ title: "Release", target: "2026-11-02", goals: ["login"] });
    const [m] = p.actualMilestones();
    expect(m).toMatchObject({ id: "m1", total: 1, finished: 0, reached: false, goals: [{ id: "login", title: "Login", status: "planned" }] });
    expect(m!.expected).toBeDefined();
  });
});
