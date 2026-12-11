import { describe, expect, it } from "vitest";
import { dashboardApi } from "../src/dashboard/http.js";
import { Project } from "../src/project.js";
import { blockedOnTitles, stuckAcross } from "../src/stuck.js";
import { tempDir } from "./tmp.js";

describe("what a project's overview line carries for the Stuck page", () => {
  it("says since when a step waits on you, and what a goal is blocked on", () => {
    const p = new Project({ root: tempDir("progressor-stuck-"), session: { id: "s", pid: process.pid }, now: () => new Date("2026-12-01T10:00:00Z") });
    p.addGoal("Base", [{ title: "Lay it" }]);
    p.addGoal("Roof", [{ title: "Raise it" }]);
    p.claimGoal("base");
    p.setTaskState("t1", "waiting on you", "base");
    p.setWaitsOn("roof", ["base"]);
    const goals = dashboardApi(p).goals();
    const base = goals.find((g) => g.id === "base")!;
    expect(base.waitingSteps).toBe(1);
    expect(base.oldestWaiting).toBe("2026-12-01T10:00:00.000Z");
    const stuck = stuckAcross([{ id: "p", name: "P", goals: goals.map((g) => ({ ...g, blockedOn: blockedOnTitles(g.waiting) })) }]);
    const kinds = stuck.groups[0]!.items.map((i) => `${i.kind}:${i.goal}`);
    expect(kinds).toContain("your-step:base");
    expect(kinds).toContain("blocked:roof");
    expect(stuck.groups[0]!.items.find((i) => i.kind === "blocked")!.why).toBe("Waits for Base");
  });
});
