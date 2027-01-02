// A decision names its Task by bare ID, so when plan sync gives the Task a new number the decision follows it.
import { expect, it } from "vitest";
import { mergePlanFile } from "../src/sync/merge.js";
import { Project } from "../src/project.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "./tmp.js";

it("a decision keeps pointing at its own Task after both computers added one", () => {
  const root = tempDir("progressor-");
  const at = (iso: string) => new Project({ root, session: { id: "s-a", pid: process.pid }, now: () => new Date(iso) });
  const file = () => readFileSync(join(root, ".progressor", "goals", "login.md"), "utf8");
  at("2027-01-01T00:00:00.000Z").addGoal("Login", [{ title: "Route" }]);
  const base = file();
  const ours = at("2027-01-02T10:00:00.000Z");
  const mine = ours.addTasks([{ title: "Mine" }], "login")[0]!;
  ours.addDecision("About mine", "login", mine.id);
  const oursText = file();
  ours.rewritePlanFile("goals/login.md", base);
  at("2027-01-02T11:00:00.000Z").addTasks([{ title: "Theirs" }], "login");
  const theirsText = file();

  for (const [a, b] of [[oursText, theirsText], [theirsText, oursText]]) {
    ours.rewritePlanFile("goals/login.md", mergePlanFile(base, a!, b!).text);
    const plan = at("2027-01-02T12:00:00.000Z").plan("login");
    expect(plan.tasks.map((t) => t.title).sort()).toEqual(["Mine", "Route", "Theirs"]);
    expect(plan.decisions[0]!.task).toBe(plan.tasks.find((t) => t.title === "Mine")!.id);
  }
});
