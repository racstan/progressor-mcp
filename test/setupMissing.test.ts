import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyChanges, launchFor, planInit } from "../src/init.js";
import { Project } from "../src/project.js";
import { insideCentral, missingChanges, notAProject, planSetup } from "../src/setupFolder.js";
import { tempDir } from "./tmp.js";

const launch = launchFor({ viaNpx: false, platform: "linux" });
// A project set up by an older or different install: npx hooks and a command server, not this computer's launch.
const other = launchFor({ viaNpx: true, platform: "linux", shared: false });

function plan(): string {
  const root = tempDir("progressor-missing-");
  mkdirSync(join(root, ".progressor"), { recursive: true });
  writeFileSync(join(root, ".progressor", "roadmap.md"), "# Roadmap\n");
  return root;
}
const opts = () => ({ home: tempDir("progressor-home-"), config: null });
const files = (root: string, o = opts()) => missingChanges(root, launch, o).map((c) => c.file).sort();

describe("only what is missing", () => {
  it("leaves a working setup alone, even when it was made by another launch", () => {
    const root = plan();
    applyChanges(planInit(root, other));
    expect(files(root)).toEqual([]);
  });

  it("counts a Progressor entry in the user's or Claude Code's local settings", () => {
    const root = plan();
    applyChanges(planInit(root, launch, { server: false }));
    expect(files(root)).toEqual([".mcp.json"]);
    expect(files(root, { home: tempDir("h-"), config: { mcpServers: { progressor: { type: "http", url: "x" } } } as any })).toEqual([]);
    expect(files(root, { home: tempDir("h-"), config: { projects: { [root]: { mcpServers: { progressor: {} } } } } as any })).toEqual([]);
  });

  it("counts hooks in the user's own settings, and adds only the missing events (Stop and SessionEnd)", () => {
    const root = plan();
    applyChanges(planInit(root, launch, { server: false }));
    const home = tempDir("progressor-home-");
    mkdirSync(join(home, ".claude"));
    writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "progressor-mcp hook session-start" }] }], UserPromptSubmit: [{ hooks: [{ type: "command", command: "progressor-mcp hook prompt" }] }] } }));
    const bare = plan();
    const change = missingChanges(bare, launch, { home, config: null }).find((c) => c.file === ".claude/settings.json")!;
    expect(change.what).toMatch(/Stop hook.*SessionEnd hook/);
    expect(change.what).not.toMatch(/SessionStart|UserPromptSubmit/);
  });

  it("rewrites nothing that works: with one hook missing the other keeps its text", () => {
    const root = plan();
    mkdirSync(join(root, ".claude"));
    const kept = { type: "command", command: "npx -y progressor-mcp hook session-start || exit 0" };
    writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify({ hooks: { SessionStart: [{ hooks: [kept] }] } }));
    const change = missingChanges(root, launch, opts()).find((c) => c.file === ".claude/settings.json")!;
    expect(change.what).toContain("UserPromptSubmit");
    expect(change.what).not.toContain("update");
    expect(change.contents).toContain("npx -y progressor-mcp hook session-start");
  });

  it("accepts the note in CLAUDE.md alone, or in AGENTS.md alone, and creates no other file", () => {
    for (const file of ["CLAUDE.md", "AGENTS.md"]) {
      const root = plan();
      applyChanges(planInit(root, launch));
      const note = planInit(root, launch).length;
      expect(note).toBe(0);
      const only = plan();
      applyChanges(planInit(only, launch).filter((c) => c.file === file || c.file === ".mcp.json" || c.file === ".claude/settings.json"));
      expect(files(only)).toEqual([]);
    }
  });

  it("adds the note when neither file has it", () => {
    const root = plan();
    applyChanges(planInit(root, launch, { server: true }).filter((c) => !/\.md$/.test(c.file)));
    expect(files(root)).toEqual(["AGENTS.md", "CLAUDE.md"]);
  });
});

describe("folders that are not projects", () => {
  const project = (root: string) => new Project({ root, session: { id: "s", pid: process.pid } });

  it("knows the central folder, and the one holding the project list", () => {
    const home = tempDir("progressor-home-");
    expect(insideCentral(join(home, ".progressor", "Copy"), undefined, home)).toBe(true);
    expect(insideCentral(join(home, "work"), undefined, home)).toBe(false);
    const registry = join(tempDir("progressor-reg-"), "projects.json");
    expect(insideCentral(join(registry, "..", "Copy"), registry, home)).toBe(true);
  });

  it("lists the home folder, a copy and a folder with no plan as not projects, and a real project as one", () => {
    const home = tempDir("progressor-home-");
    mkdirSync(join(home, ".progressor"), { recursive: true });
    expect(notAProject(home, undefined, home)).toBe(true);
    expect(notAProject(join(home, ".progressor", "Copy"), undefined, home)).toBe(true);
    expect(notAProject(tempDir("progressor-bare-"), undefined, home)).toBe(true);
    expect(notAProject(plan(), undefined, home)).toBe(false);
  });

  it("planSetup refuses a copy inside the central folder and, for the dashboard, a folder with no plan", () => {
    const home = tempDir("progressor-home-");
    const copy = join(home, ".progressor", "Copy");
    mkdirSync(join(copy, ".progressor"), { recursive: true });
    const p = project(plan());
    expect(() => planSetup(p, copy, launch, { home, config: null })).toThrow(/inside Progressor's own folder/);
    const bare = tempDir("progressor-bare-");
    expect(() => planSetup(p, bare, launch, { home, config: null, existingOnly: true })).toThrow(/no Progressor plan/);
    expect(planSetup(p, bare, launch, { home, config: null }).starting).toBe(true);
  });
});
