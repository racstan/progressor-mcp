import { beforeEach, describe, expect, it } from "vitest";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

let root: string;
let agent: Project;

beforeEach(() => {
  root = tempDir("progressor-built-");
  agent = new Project({ root, session: { id: "s-a", pid: process.pid }, now: () => new Date("2026-11-29T10:00:00.000Z") });
});

describe("a goal whose steps are all done", () => {
  it("reads 'built, waiting on your tests' when it was let go with tests unmarked, not 'paused'", () => {
    const g = agent.addGoal("Cover", [{ title: "One" }, { title: "Two" }]);
    agent.claimGoal(g.id);
    agent.completeTask("t1");
    agent.completeTask("t2");
    agent.addHandTest("Look at the cover");
    agent.releaseGoal();
    expect(agent.roadmap().goal("cover")!.status).toBe("testing");
    expect(agent.overview().paused.map((s) => s.goal!.id)).not.toContain("cover");
  });

  it("counts released and dropped steps as finished", () => {
    const g = agent.addGoal("Pack", [{ title: "One" }, { title: "Two" }]);
    agent.claimGoal(g.id);
    agent.completeTask("t1");
    agent.dropTask("t2", "not needed");
    agent.addHandTest("Look");
    agent.releaseGoal();
    expect(agent.roadmap().goal("pack")!.status).toBe("testing");
  });

  it("with nothing left to try, reads finished", () => {
    const g = agent.addGoal("Plain", [{ title: "One" }]);
    agent.claimGoal(g.id);
    agent.completeTask("t1");
    agent.releaseGoal();
    expect(agent.roadmap().goal("plain")!.status).toBe("done");
  });

  it("stays paused while a step is still open", () => {
    const g = agent.addGoal("Half", [{ title: "One" }, { title: "Two" }]);
    agent.claimGoal(g.id);
    agent.completeTask("t1");
    agent.releaseGoal();
    expect(agent.roadmap().goal("half")!.status).toBe("paused");
  });

  it("stays paused while a side trip is open", () => {
    const g = agent.addGoal("Trip", [{ title: "One" }]);
    agent.claimGoal(g.id);
    agent.completeTask("t1");
    agent.addHandTest("Look");
    agent.startDetour("Fix something", "needed");
    agent.releaseGoal();
    expect(agent.roadmap().goal("trip")!.status).toBe("paused");
  });

  it("does not change the plan file just by being read", () => {
    const g = agent.addGoal("Quiet", [{ title: "One" }]);
    agent.claimGoal(g.id);
    agent.completeTask("t1");
    agent.addHandTest("Look");
    agent.releaseGoal();
    const before = agent.roadmap().goals.length;
    expect(agent.roadmap().goal("quiet")!.status).toBe("testing");
    expect(agent.roadmap().goals).toHaveLength(before);
  });

  it("follows the plan file when it changes after the roadmap was read once", () => {
    const g = agent.addGoal("Again", [{ title: "One" }]);
    agent.claimGoal(g.id);
    agent.completeTask("t1");
    agent.addHandTest("Look");
    agent.releaseGoal();
    expect(agent.roadmap().goal("again")!.status).toBe("testing");
    expect(agent.roadmap().goal("again")!.status).toBe("testing"); // read from what was kept
    agent.claimGoal("again");
    agent.addTasks([{ title: "Two" }]);
    agent.releaseGoal();
    expect(agent.roadmap().goal("again")!.status).toBe("paused");
    agent.claimGoal("again");
    agent.completeTask("t2");
    agent.releaseGoal();
    expect(agent.roadmap().goal("again")!.status).toBe("testing");
  });
});
