import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyChanges, launchFor, planInit } from "../src/init.js";
import { PRIVATE_GITIGNORE, Project } from "../src/project.js";
import { applySetup, planSetup, unsharedPlanChange } from "../src/setupFolder.js";
import { tempDir } from "./tmp.js";

const launch = launchFor({ viaNpx: false, platform: "linux" });
const git = (root: string, ...args: string[]) => execFileSync("git", ["-C", root, ...args], { stdio: "pipe" }).toString();

/** A git repo with a plan that has no .gitignore of its own, set up otherwise. */
function repoWithPlan(): string {
  const root = tempDir("progressor-private-");
  git(root, "init", "-q");
  mkdirSync(join(root, ".progressor"), { recursive: true });
  writeFileSync(join(root, ".progressor", "roadmap.md"), "# Roadmap\n");
  applyChanges(planInit(root, launch).filter((c) => !c.path.startsWith(join(root, ".progressor"))));
  return root;
}
const ignoreFile = (root: string) => join(root, ".progressor", ".gitignore");

describe("a plan never shared is kept out of git", () => {
  it("is found when the plan is neither ignored nor committed", () => {
    const root = repoWithPlan();
    expect(unsharedPlanChange(root)?.file).toBe(".progressor/.gitignore");
  });

  it("leaves a plan alone that is committed (shared), ignored elsewhere, or has its own .gitignore", () => {
    const shared = repoWithPlan();
    git(shared, "add", ".progressor");
    git(shared, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "plan");
    expect(unsharedPlanChange(shared)).toBeUndefined();

    const ignored = repoWithPlan();
    writeFileSync(join(ignored, ".gitignore"), ".progressor/\n");
    expect(unsharedPlanChange(ignored)).toBeUndefined();

    const own = repoWithPlan();
    writeFileSync(ignoreFile(own), "*\n");
    expect(unsharedPlanChange(own)).toBeUndefined();
  });

  it("is found when an older .gitignore hides only the personal folders and nothing was ever committed", () => {
    const root = repoWithPlan();
    writeFileSync(ignoreFile(root), "# The last plan check-up stays on this computer\ncheckup/\n");
    const c = unsharedPlanChange(root);
    expect(c?.contents).toBe(PRIVATE_GITIGNORE);
    expect(c?.what).toMatch(/replace/);
  });

  it("is part of Set up, which writes the private .gitignore and nothing else in the plan", () => {
    const root = repoWithPlan();
    const project = new Project({ root, session: { id: "s", pid: process.pid } });
    const plan = planSetup(project, root, launch, { home: tempDir("h-"), config: null, existingOnly: true });
    expect(plan.changes.map((c) => c.file)).toContain(".progressor/.gitignore");
    applySetup(project, plan);
    expect(readFileSync(ignoreFile(root), "utf8")).toBe(PRIVATE_GITIGNORE);
    expect(git(root, "status", "--porcelain", "--", ".progressor")).toBe("");
    expect(unsharedPlanChange(root)).toBeUndefined();
  });

  it("does nothing for a folder with no plan", () => {
    const root = tempDir("progressor-noplan-");
    expect(existsSync(join(root, ".progressor"))).toBe(false);
    expect(unsharedPlanChange(root)).toBeUndefined();
  });
});
