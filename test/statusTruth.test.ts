// The status never says more than is so: an open Task is never "done or dropped", time past an
// estimate is not "no work left", and the complete-the-Goal hint waits until every Task is finished.
import { describe, expect, it } from "vitest";
import { promptReminder, sessionStatus } from "../src/hooks.js";
import { Project } from "../src/project.js";
import { computeSchedule } from "../src/schedule.js";
import { formatStatus, nowLine, scheduleLines } from "../src/server.js";
import { tempDir } from "./tmp.js";

const clock = () => {
  const at = { ms: Date.parse("2026-12-27T10:00:00Z") };
  const project = new Project({ root: tempDir("progressor-truth-"), session: { id: "s", pid: process.pid }, isAlive: () => true, now: () => new Date(at.ms) });
  return { project, at };
};

function lastTaskUnderWay() {
  const c = clock();
  c.project.addGoal("Charts", [{ title: "First", estimate: 30 }, { title: "Last", estimate: 30 }]);
  c.project.claimGoal("charts");
  c.project.startTask("t1");
  c.project.completeTask("t1");
  c.project.startTask("t2");
  return c;
}

const all = (p: Project) => [formatStatus(p.sessionStatus()), nowLine(p.sessionStatus()), sessionStatus(p.overview()) ?? "", promptReminder(p.overview()) ?? ""].join("\n");

describe("the last Task under way", () => {
  it("says nothing comes after it, not that every Task is done", () => {
    const { project } = lastTaskUnderWay();
    const text = all(project);
    expect(text).toContain("Next Task: none; nothing comes after the current Task");
    expect(text).not.toContain("every Task is done");
    expect(text).not.toContain("complete_goal");
  });

  it("past its estimate, is still work left on the schedule", () => {
    const { project, at } = lastTaskUnderWay();
    at.ms += 3 * 3_600_000;
    const line = scheduleLines(project.schedule(), ["charts"]).join("\n");
    expect(line).not.toContain("no work left");
    expect(line).toContain("charts: 1 open Task, none of its estimated time left");
  });
});

describe("Tasks only waiting on someone else", () => {
  it("are not taken for done", () => {
    const { project } = lastTaskUnderWay();
    project.completeTask("t2");
    project.addTasks([{ title: "Review" }]);
    project.setTaskState("t3", "waiting on someone", undefined, { person: "Priya", need: "review it" });
    const text = all(project);
    expect(text).not.toContain("every Task is done");
    expect(text).not.toContain("complete_goal");
    expect(text).toContain("Next Task: none pending");
  });
});

describe("every Task finished", () => {
  it("still asks for the Goal to be completed", () => {
    const { project } = lastTaskUnderWay();
    project.completeTask("t2");
    expect(formatStatus(project.sessionStatus())).toContain("every Task is done or dropped. Next: complete_goal");
    expect(nowLine(project.sessionStatus())).toContain("Next: complete_goal");
  });
});

describe("the schedule of a Goal with nothing open", () => {
  it("has no work left", () => {
    const s = computeSchedule([{ goal: { id: "a", title: "A", status: "active" }, tasks: [{ id: "t1", title: "T", status: "done", estimate: 10, spent: 10 }] }], 1, new Date());
    expect(scheduleLines({ ...s, estimated: true }, ["a"]).join("\n")).toContain("a: no work left");
  });
});
