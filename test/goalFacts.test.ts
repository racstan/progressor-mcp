// The dashboard keeps what it takes from each Plan File until the file changes (memory rule s11):
// the numbers must follow every change, and a repeated read must answer the same.
import { describe, expect, it } from "vitest";
import { dashboardApi } from "../src/dashboard/http.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

describe("what the overview takes from a Plan File", () => {
  it("follows the file as Tasks and tries change, and answers the same when it did not", () => {
    const project = new Project({ root: tempDir("progressor-facts-"), session: { id: "s-a", pid: process.pid } });
    const api = dashboardApi(project);
    const g = project.addGoal("Facts", [{ title: "One" }, { title: "Two" }]);
    project.claimGoal(g.id);
    project.startTask("t1");
    const first = api.goals().find((x) => x.id === "facts")!;
    expect([first.done, first.total, first.currentStep, first.untriedTests]).toEqual([0, 2, "One", 0]);
    expect(api.goals().find((x) => x.id === "facts")).toEqual(first);

    project.completeTask("t1");
    project.addHandTest("Look at it");
    const second = api.goals().find((x) => x.id === "facts")!;
    expect([second.done, second.total, second.currentStep, second.untriedTests]).toEqual([1, 2, undefined, 1]);

    project.completeTask("t2");
    const third = api.roadmap().goals.find((x) => x.id === "facts")!;
    expect([third.done, third.counts.done]).toEqual([2, 2]);
  });
});
