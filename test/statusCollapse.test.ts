import { describe, expect, it } from "vitest";
import { collapseWaiting, WAITING_SHOWN, WAITING_KEEP_ALL } from "../src/statusList.js";

const goal = (id: string, status: string, day?: number) => ({
  id,
  status,
  ...(day !== undefined ? { updated: { at: `2026-11-${String(day).padStart(2, "0")}T10:00:00.000Z` } } : {}),
});

describe("collapsing the goals waiting on tests", () => {
  it("keeps every goal when there are only a few waiting", () => {
    const goals = Array.from({ length: WAITING_KEEP_ALL }, (_, i) => goal(`w${i}`, "testing", i + 1));
    const r = collapseWaiting(goals);
    expect(r.shown).toHaveLength(goals.length);
    expect(r.hidden).toBe(0);
  });

  it("past that, shows the oldest few and counts the rest", () => {
    const waiting = Array.from({ length: 30 }, (_, i) => goal(`w${i}`, "testing", 28 - (i % 28)));
    const other = [goal("a", "active"), goal("p", "paused"), goal("n", "planned")];
    const r = collapseWaiting([...other, ...waiting]);
    expect(r.hidden).toBe(30 - WAITING_SHOWN);
    expect(r.shown.filter((g) => g.status === "testing")).toHaveLength(WAITING_SHOWN);
    expect(r.shown.slice(0, 3).map((g) => g.id)).toEqual(["a", "p", "n"]);
    // the oldest by last change: day 1 is the oldest
    const days = r.shown.filter((g) => g.status === "testing").map((g) => g.updated!.at);
    expect(days.every((d) => d <= "2026-11-04T10:00:00.000Z")).toBe(true);
  });

  it("counts a goal with no date as oldest, and keeps the plan's order among equals", () => {
    const waiting = [...Array.from({ length: 20 }, (_, i) => goal(`d${i}`, "testing", 10)), goal("old", "testing")];
    const r = collapseWaiting(waiting);
    expect(r.shown.map((g) => g.id)).toContain("old");
  });
});

import { Project } from "../src/project.js";
import { formatOtherProject } from "../src/server.js";
import { tempDir } from "./tmp.js";

describe("another project's plan in get_status", () => {
  it("counts the goals waiting on tests past the first few, instead of listing all of them", () => {
    const p = new Project({ root: tempDir("progressor-collapse-"), session: { id: "s", pid: process.pid } });
    for (let i = 0; i < 12; i++) {
      const g = p.addGoal(`Goal ${i}`, [{ title: "One" }]);
      p.claimGoal(g.id);
      p.completeTask("t1");
      p.addHandTest("Try it");
      p.completeGoal();
    }
    const text = formatOtherProject(p, "Demo");
    expect(text.match(/waiting on the Developer's manual tests\)$/gm)).toHaveLength(WAITING_SHOWN);
    expect(text).toContain(`and ${12 - WAITING_SHOWN} more built, waiting on the Developer's manual tests`);
  });
});

describe("another project's finished and cancelled goals in get_status", () => {
  it("are counted, not listed, like this project's own", () => {
    const p = new Project({ root: tempDir("progressor-collapse-"), session: { id: "s", pid: process.pid } });
    for (const title of ["Shipped one", "Shipped two"]) {
      const g = p.addGoal(title, [{ title: "One" }]);
      p.claimGoal(g.id);
      p.completeTask("t1");
      p.completeGoal();
    }
    const dropped = p.addGoal("Never mind", [{ title: "One" }]);
    p.dropGoal(dropped.id, "not needed");
    p.addGoal("Still open", [{ title: "Next" }]);
    const text = formatOtherProject(p, "Demo");
    expect(text).toContain("Still open");
    expect(text).not.toContain("Shipped one");
    expect(text).not.toContain("Never mind");
    expect(text).toContain("Finished: 2 goals (not listed; get_item progressor://<goal> to look one up).");
    expect(text).toContain("Cancelled: 1 goal (not listed).");
  });

  it("still say when the project has no goals at all", () => {
    const p = new Project({ root: tempDir("progressor-collapse-"), session: { id: "s", pid: process.pid } });
    expect(formatOtherProject(p, "Demo")).toContain("Its Roadmap has no Goals yet.");
  });
});
