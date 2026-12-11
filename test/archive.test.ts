import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { type ArchivedGoal, formatArchive, parseArchive } from "../src/archive.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

const DAY = 86_400_000;
const START = Date.parse("2026-01-10T10:00:00.000Z");
let root: string;
const at = (days: number) => () => new Date(START + days * DAY);
const open = (days: number) => new Project({ root, session: { id: "s-a", pid: process.pid }, now: at(days) });
const goalFile = (id: string) => join(root, ".progressor", "goals", `${id}.md`);
const archiveFile = (year: number) => join(root, ".progressor", "archive", `${year}.md`);

/** A goal finished on day 0. */
function finish(title: string, days = 0, tests = false) {
  const p = open(days);
  const g = p.addGoal(title, [{ title: "Do it" }]);
  p.claimGoal(g.id);
  p.completeTask("t1");
  if (tests) p.addHandTest("Look");
  p.releaseGoal();
  return g.id;
}

beforeEach(() => {
  root = tempDir("progressor-archive-");
});

describe("the archive file format", () => {
  it("gives every goal's plan text back exactly", () => {
    const goals: ArchivedGoal[] = [
      { id: "a", archivedAt: "2026-02-01T00:00:00.000Z", text: "# A\n\n## Tasks\n\n- [x] one\n" },
      { id: "b", archivedAt: "2026-02-02T00:00:00.000Z", text: "# B\n\n- [x] two\n  - note\n" },
    ];
    expect(parseArchive(formatArchive(2026, goals))).toEqual(goals);
  });

  it("an empty archive has no goals", () => {
    expect(parseArchive(formatArchive(2026, []))).toEqual([]);
  });
});

describe("archiving finished goals", () => {
  it("moves a goal finished long ago into the year's archive file and leaves a recent one", () => {
    const old = finish("Old one");
    const recent = finish("Recent one", 40);
    const before = readFileSync(goalFile(old), "utf8");
    const moved = open(45).archiveFinished({ afterDays: 30 });
    expect(moved).toEqual([old]);
    expect(existsSync(goalFile(old))).toBe(false);
    expect(existsSync(goalFile(recent))).toBe(true);
    expect(parseArchive(readFileSync(archiveFile(2026), "utf8"))[0]!.text).toBe(before);
  });

  it("leaves goals that are open, waiting on hand tests or held alone", () => {
    const tested = finish("Has a test", 0, true);
    const p = open(0);
    const g = p.addGoal("Still going", [{ title: "Do it" }]);
    p.claimGoal(g.id);
    const moved = open(90).archiveFinished({ afterDays: 30 });
    expect(moved).toEqual([]);
    expect(existsSync(goalFile(tested))).toBe(true);
    expect(existsSync(goalFile(g.id))).toBe(true);
  });

  it("is safe to run again: nothing moves twice", () => {
    finish("Old one");
    const p = open(60);
    expect(p.archiveFinished({ afterDays: 30 })).toHaveLength(1);
    expect(p.archiveFinished({ afterDays: 30 })).toEqual([]);
    expect(p.archivedGoals()).toHaveLength(1);
  });
});

describe("looking up an archived goal", () => {
  it("reads its plan from the archive as if it were still in goals/", () => {
    const id = finish("Old one");
    const live = open(60).plan(id).tasks.map((t) => [t.id, t.title, t.status]);
    open(60).archiveFinished({ afterDays: 30 });
    const p = open(61);
    expect(p.plan(id).tasks.map((t) => [t.id, t.title, t.status])).toEqual(live);
    expect(p.roadmap().goal(id)!.status).toBe("done");
    expect(p.archivedGoals().map((g) => g.id)).toEqual([id]);
  });
});

describe("bringing a goal back", () => {
  it("moves it back by itself when the goal is changed", () => {
    const id = finish("Old one");
    open(60).archiveFinished({ afterDays: 30 });
    const p = open(61);
    p.claimGoal(id);
    p.addTasks([{ title: "More" }]);
    expect(existsSync(goalFile(id))).toBe(true);
    expect(p.archivedGoals()).toEqual([]);
    expect(p.plan(id).tasks).toHaveLength(2);
  });

  it("unarchiveGoal puts it back on request", () => {
    const id = finish("Old one");
    const p = open(60);
    p.archiveFinished({ afterDays: 30 });
    expect(p.unarchiveGoal(id)).toBe(true);
    expect(existsSync(goalFile(id))).toBe(true);
    expect(p.archivedGoals()).toEqual([]);
    expect(p.unarchiveGoal(id)).toBe(false);
  });
});
