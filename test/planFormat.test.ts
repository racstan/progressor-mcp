import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FORMAT_FILE, PLAN_FORMAT, type PlanUpgrade, formatNote, readFormat, upgradePlan } from "../src/planFormat.js";
import { tempDir } from "./tmp.js";

const NOW = new Date("2026-12-08T10:00:00.000Z");

/** A plan folder with a roadmap, as an older Progressor left it (no format line). */
function oldPlan(): string {
  const dir = join(tempDir("progressor-format-"), ".progressor");
  mkdirSync(join(dir, "goals"), { recursive: true });
  mkdirSync(join(dir, "history"), { recursive: true });
  writeFileSync(join(dir, "roadmap.md"), "# Roadmap\n\n## Goals\n\n- [ ] [A](goals/a.md) ^a\n");
  writeFileSync(join(dir, "goals", "a.md"), "# A\n");
  writeFileSync(join(dir, "history", "x.json"), "{}");
  return dir;
}

const shout: PlanUpgrade = {
  to: 2,
  what: "Roadmap title in capitals",
  run: (dir) => writeFileSync(join(dir, "roadmap.md"), readFileSync(join(dir, "roadmap.md"), "utf8").replace("# Roadmap", "# ROADMAP")),
};
const baseline: PlanUpgrade = { to: 1, what: "The format line itself" };

describe("plan format version", () => {
  it("is 1 for this Progressor, written as one line", () => {
    expect(PLAN_FORMAT).toBe(1);
    const dir = oldPlan();
    upgradePlan(dir, { now: NOW });
    expect(readFileSync(join(dir, FORMAT_FILE), "utf8")).toBe("Progressor plan format: 1\n");
    expect(readFormat(dir)).toBe(1);
  });

  it("reads a plan with no format line as format 0, and a brand-new folder as current", () => {
    expect(readFormat(oldPlan())).toBe(0);
    const empty = join(tempDir(), ".progressor");
    mkdirSync(empty);
    expect(readFormat(empty)).toBe(PLAN_FORMAT);
  });

  it("runs each step newer than the plan once, in order, with a backup first", () => {
    const dir = oldPlan();
    const done = upgradePlan(dir, { steps: [baseline, shout], current: 2, now: NOW });
    expect(done.from).toBe(0);
    expect(done.to).toBe(2);
    expect(done.ran).toEqual(["The format line itself", "Roadmap title in capitals"]);
    expect(readFileSync(join(dir, "roadmap.md"), "utf8")).toMatch(/^# ROADMAP/);
    expect(readFormat(dir)).toBe(2);
    // The backup holds the plan as it was, without history or earlier backups.
    expect(done.backup).toBeDefined();
    expect(readFileSync(join(done.backup!, "roadmap.md"), "utf8")).toMatch(/^# Roadmap/);
    expect(readFileSync(join(done.backup!, "goals", "a.md"), "utf8")).toBe("# A\n");
    expect(existsSync(join(done.backup!, "history"))).toBe(false);
    // Running again changes nothing and makes no new backup.
    const again = upgradePlan(dir, { steps: [baseline, shout], current: 2, now: NOW });
    expect(again.ran).toEqual([]);
    expect(again.backup).toBeUndefined();
    expect(readdirSync(join(dir, "backups"))).toHaveLength(1);
  });

  it("makes no backup when no step changes files", () => {
    const dir = oldPlan();
    const done = upgradePlan(dir, { steps: [baseline], current: 1, now: NOW });
    expect(done.ran).toEqual(["The format line itself"]);
    expect(done.backup).toBeUndefined();
    expect(existsSync(join(dir, "backups"))).toBe(false);
  });

  it("stops at a step that fails, keeping the version of the last good one and naming the backup", () => {
    const dir = oldPlan();
    const broken: PlanUpgrade = { to: 3, what: "Breaks", run: () => { throw new Error("disk full"); } };
    expect(() => upgradePlan(dir, { steps: [baseline, shout, broken], current: 3, now: NOW })).toThrow(/Breaks.*disk full.*backups/s);
    expect(readFormat(dir)).toBe(2);
  });

  it("never touches a plan written by a newer Progressor, and says so", () => {
    const dir = oldPlan();
    writeFileSync(join(dir, FORMAT_FILE), "Progressor plan format: 9\n");
    const done = upgradePlan(dir, { steps: [baseline, shout], current: 2, now: NOW });
    expect(done.newer).toBe(true);
    expect(done.ran).toEqual([]);
    expect(readFileSync(join(dir, "roadmap.md"), "utf8")).toMatch(/^# Roadmap/);
    expect(readFileSync(join(dir, FORMAT_FILE), "utf8")).toBe("Progressor plan format: 9\n");
    expect(formatNote(dir, 2)).toMatch(/newer Progressor/);
    expect(formatNote(oldPlan(), 2)).toBeUndefined();
  });

  it("treats an unreadable format line as the oldest format, without throwing", () => {
    const dir = oldPlan();
    writeFileSync(join(dir, FORMAT_FILE), "garbage");
    expect(readFormat(dir)).toBe(0);
  });
});

describe("a project's plan is upgraded before its first change", () => {
  it("writes the format line on the first change to an older plan, once", async () => {
    const { Project } = await import("../src/project.js");
    const root = tempDir("progressor-format-project-");
    const p = new Project({ root, session: { id: "s", pid: process.pid } });
    p.addGoal("Login", [{ title: "Route" }]);
    const dir = join(root, ".progressor");
    expect(readFormat(dir)).toBe(PLAN_FORMAT);
    // An older Progressor's plan: no format line.
    const { rmSync } = await import("node:fs");
    rmSync(join(dir, FORMAT_FILE));
    const later = new Project({ root, session: { id: "t", pid: process.pid } });
    expect(readFormat(dir)).toBe(0);
    later.addGoal("Signup", [{ title: "Form" }]);
    expect(readFileSync(join(dir, FORMAT_FILE), "utf8")).toBe(`Progressor plan format: ${PLAN_FORMAT}\n`);
    expect(later.formatNote()).toBeUndefined();
  });

  it("refuses to change a plan written by a newer Progressor", async () => {
    const { Project } = await import("../src/project.js");
    const root = tempDir("progressor-format-project-");
    const p = new Project({ root, session: { id: "s", pid: process.pid } });
    p.addGoal("Login", [{ title: "Route" }]);
    const dir = join(root, ".progressor");
    writeFileSync(join(dir, FORMAT_FILE), "Progressor plan format: 99\n");
    const later = new Project({ root, session: { id: "t", pid: process.pid } });
    expect(later.formatNote()).toMatch(/newer Progressor/);
    const before = readFileSync(join(dir, "roadmap.md"), "utf8");
    expect(() => later.addGoal("Signup", [{ title: "Form" }])).toThrow(/newer Progressor/);
    expect(readFileSync(join(dir, "roadmap.md"), "utf8")).toBe(before);
  });
});
