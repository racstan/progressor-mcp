import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

const NOW = new Date("2026-10-28T10:00:00.000Z");
let root: string;
let a: Project; // chat A: the owner of the Goals
let b: Project; // chat B: another chat, holds nothing

const sessions = new Map<string, boolean>();
const make = (id: string, pid: number) =>
  new Project({ root, session: { id, pid }, now: () => NOW, isAlive: (p) => p === process.pid || p === 4242 });

beforeEach(() => {
  root = tempDir("progressor-edit-");
  a = make("s-a", process.pid);
  b = make("s-b", 4242);
});

describe("annotating a Goal without claiming it", () => {
  it("adds manual tests, decisions and notes to an unheld Goal and leaves it unclaimed", () => {
    const g = a.addGoal("Alpha", [{ title: "One" }]);
    b.addHandTest("Try it", g.id);
    b.addDecision("Use X", g.id);
    b.addNote(g.id, "Spotted");
    const goal = a.roadmap().goal(g.id)!;
    expect(goal.claim).toBeUndefined();
    expect(goal.status).toBe("planned");
    expect(a.plan(g.id).handTests.map((h) => h.text)).toEqual(["Try it"]);
    expect(a.plan(g.id).decisions.map((d) => d.text)).toEqual(["Use X"]);
  });

  it("works on a Goal held by another running chat without touching its claim", () => {
    const g = a.addGoal("Alpha", [{ title: "One" }]);
    a.claimGoal(g.id);
    b.addHandTest("Try it", g.id);
    b.updateHandTest("h1", { text: "Try it twice" }, g.id);
    b.addDecision("Use X", g.id);
    b.updateDecision("c1", "Use Y", g.id);
    const goal = a.roadmap().goal(g.id)!;
    expect(goal.claim?.session).toBe("s-a");
    expect(goal.status).toBe("active");
    expect(a.plan(g.id).handTest("h1")!.text).toBe("Try it twice");
    expect(a.plan(g.id).decision("c1")!.text).toBe("Use Y");
    expect(b.updateHandTest("h1", { text: "" }, g.id)).toBeUndefined();
    expect(b.updateDecision("c1", "", g.id)).toBeUndefined();
  });

  it("refuses a dropped Goal", () => {
    const g = a.addGoal("Alpha", [{ title: "One" }]);
    const r = a.roadmap();
    r.setGoalStatus(g.id, "dropped");
    (a as unknown as { saveRoadmap(r: unknown): void }).saveRoadmap(r);
    expect(() => b.addHandTest("x", g.id)).toThrow(/dropped/);
    expect(() => b.addDecision("x", g.id)).toThrow(/dropped/);
  });

  it("puts a finished Goal back to waiting on manual tests when a pending test is added", () => {
    const g = a.addGoal("Alpha", [{ title: "One", done: true }], { done: true });
    expect(a.roadmap().goal(g.id)!.status).toBe("done");
    b.addHandTest("Try it", g.id);
    const goal = a.roadmap().goal(g.id)!;
    expect(goal.status).toBe("testing");
    expect(goal.claim).toBeUndefined();
    // marking it finishes the Goal again
    b.markHandTest(g.id, "h1", "works");
    expect(a.roadmap().goal(g.id)!.status).toBe("done");
  });

  it("keeps a decision on a finished Goal from changing its status", () => {
    const g = a.addGoal("Alpha", [{ title: "One", done: true }], { done: true });
    b.addDecision("Use X", g.id);
    expect(a.roadmap().goal(g.id)!.status).toBe("done");
  });

  it("removes a picture from any Goal", () => {
    const g = a.addGoal("Alpha", [{ title: "One" }]);
    mkdirSync(join(root, "shots"));
    writeFileSync(join(root, "shots", "a.png"), "png");
    const p = b.attachPicture("shots/a.png", "Shows it", {}, g.id, true);
    expect(b.removePicture(p.id, g.id).id).toBe(p.id);
  });

  it("with no goal named still needs the one held Goal", () => {
    a.addGoal("Alpha", [{ title: "One" }]);
    expect(() => b.addHandTest("x")).toThrow(/no Goal/i);
  });
});

describe("claiming silently when work starts", () => {
  it("claims an unheld Goal for this chat when a Task is started, and says so once", () => {
    const g = a.addGoal("Alpha", [{ title: "One" }]);
    b.addTasks([{ title: "Two" }], g.id);
    const goal = b.roadmap().goal(g.id)!;
    expect(goal.claim?.session).toBe("s-b");
    expect(goal.status).toBe("active");
    expect(b.takeNotices()).toContain(`Claimed Goal ${g.id} for this chat.`);
    expect(b.takeNotices()).toEqual([]);
  });

  it("reopens a done Goal it claims", () => {
    const g = a.addGoal("Alpha", [{ title: "One", done: true }], { done: true });
    b.addTasks([{ title: "Two" }], g.id);
    expect(b.roadmap().goal(g.id)!.claim?.session).toBe("s-b");
    expect(b.roadmap().goal(g.id)!.status).toBe("active");
  });

  it("claims a Goal handed to the next chat", () => {
    const g = a.addGoal("Alpha", [{ title: "One" }]);
    a.claimGoal(g.id);
    a.handGoal(g.id, "next", []);
    b.addTasks([{ title: "Two" }], g.id);
    expect(b.roadmap().goal(g.id)!.claim?.session).toBe("s-b");
  });

  it("refuses a Goal held by another running chat, naming it and how to get it handed over", () => {
    const g = a.addGoal("Alpha", [{ title: "One" }]);
    a.claimGoal(g.id);
    expect(() => b.addTasks([{ title: "Two" }], g.id)).toThrow(/Session s-a \(still running\).*release_goal/);
    expect(b.roadmap().goal(g.id)!.claim?.session).toBe("s-a");
  });

  it("does not block on a chat that has ended", () => {
    const g = a.addGoal("Alpha", [{ title: "One" }]);
    a.claimGoal(g.id);
    const dead = new Project({ root, session: { id: "s-c", pid: 4243 }, now: () => NOW, isAlive: (p) => p === 4243 });
    dead.addTasks([{ title: "Two" }], g.id);
    expect(dead.roadmap().goal(g.id)!.claim?.session).toBe("s-c");
  });

  it("releasing a Goal it does not hold claims nothing", () => {
    const g = a.addGoal("Alpha", [{ title: "One" }]);
    expect(b.releaseGoal(g.id)).toBeUndefined();
    expect(b.roadmap().goal(g.id)!.claim).toBeUndefined();
  });

  it("refuses a dropped Goal", () => {
    const g = a.addGoal("Alpha", [{ title: "One" }]);
    const r = a.roadmap();
    r.setGoalStatus(g.id, "dropped");
    (a as unknown as { saveRoadmap(r: unknown): void }).saveRoadmap(r);
    expect(() => b.addTasks([{ title: "Two" }], g.id)).toThrow(/dropped/);
  });
});
