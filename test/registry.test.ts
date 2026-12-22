import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addWorkspace,
  defaultRegistryFile,
  forgetWorkspace,
  listProjects,
  listWorkspaces,
  projectEntry,
  registerProject,
} from "../src/dashboard/registry.js";
import { allProjects } from "../src/dashboard/workspace.js";
import { tempDir } from "./tmp.js";

let registry: string;

/** A project folder with a .progressor/ in it, as a running Progressor server leaves behind. */
function project(name: string): string {
  const root = join(tempDir("progressor-reg-"), name);
  mkdirSync(join(root, ".progressor"), { recursive: true });
  return root;
}

beforeEach(() => {
  registry = join(tempDir("progressor-reg-"), "projects.json");
});

describe("the project registry", () => {
  it("records each project once, under a stable ID made from its folder name", () => {
    const root = project("my-app");
    const first = registerProject(root, registry);
    const again = registerProject(root, registry);
    expect(first).toEqual(again);
    expect(first.name).toBe("my-app");
    expect(first.root).toBe(root);
    expect(first.id).toMatch(/^my-app-[0-9a-f]{6}$/);
    expect(listProjects(registry)).toEqual([first]);
  });

  it("tells apart two projects whose folders have the same name", () => {
    const a = registerProject(project("api"), registry);
    const b = registerProject(project("api"), registry);
    expect(a.id).not.toBe(b.id);
    expect(listProjects(registry).map((p) => p.id).sort()).toEqual([a.id, b.id].sort());
  });

  it("lists projects by name and hides those whose folder or .progressor/ is gone", () => {
    // one of Claude's spare folders, listed by an older version, is not a project
    const spare = join(tempDir("progressor-reg-"), ".claude", "spares", "spare-a1");
    mkdirSync(join(spare, ".progressor"), { recursive: true });
    registerProject(spare, registry);
    const zed = registerProject(project("zed"), registry);
    const alpha = registerProject(project("alpha"), registry);
    const noRecord = join(tempDir("progressor-reg-"), "empty");
    mkdirSync(noRecord);
    registerProject(noRecord, registry);
    registerProject(join(tempDir("progressor-reg-"), "deleted"), registry);
    expect(listProjects(registry).map((p) => p.name)).toEqual([alpha.name, zed.name]);
  });

  it("remembers Workspaces once each, alongside the projects, and forgets them on request", () => {
    const p = registerProject(project("app"), registry);
    const folder = tempDir("progressor-reg-");
    const ws = addWorkspace(folder, registry);
    expect(addWorkspace(folder, registry)).toEqual(ws);
    expect(ws.id).toBe(projectEntry(folder).id);
    registerProject(project("other"), registry);

    expect(listWorkspaces(registry)).toEqual([ws]);
    expect(listProjects(registry)).toContainEqual(p);
    expect(forgetWorkspace(folder, registry)).toBe(true);
    expect(forgetWorkspace(folder, registry)).toBe(false);
    expect(listWorkspaces(registry)).toEqual([]);
    expect(listProjects(registry)).toHaveLength(2);
  });

  it("hides a Workspace whose folder is gone", () => {
    addWorkspace(join(tempDir("progressor-reg-"), "deleted"), registry);
    expect(listWorkspaces(registry)).toEqual([]);
  });

  it("starts over when the registry file is missing or unreadable", () => {
    writeFileSync(registry, "{ not json");
    expect(listProjects(registry)).toEqual([]);
    const p = registerProject(project("app"), registry);
    expect(listProjects(registry)).toEqual([p]);
  });
});

describe("where the registry lives", () => {
  const saved = process.env.PROGRESSOR_REGISTRY;
  afterEach(() => {
    if (saved === undefined) delete process.env.PROGRESSOR_REGISTRY;
    else process.env.PROGRESSOR_REGISTRY = saved;
  });

  it("is ~/.progressor/projects.json unless PROGRESSOR_REGISTRY says otherwise", () => {
    delete process.env.PROGRESSOR_REGISTRY;
    expect(defaultRegistryFile()).toBe(join(homedir(), ".progressor", "projects.json"));
    process.env.PROGRESSOR_REGISTRY = "/tmp/elsewhere.json";
    expect(defaultRegistryFile()).toBe("/tmp/elsewhere.json");
  });

  it("is never the real one while the tests run", () => {
    expect(basename(saved ?? "")).toBe("projects.json");
    expect(saved).not.toBe(join(homedir(), ".progressor", "projects.json"));
  });
});

describe("worktrees are not projects", () => {
  /** A main checkout with a plan, and a linked worktree of it that has the plan checked in too, as git makes one. */
  function withWorktree() {
    const main = project("shop");
    mkdirSync(join(main, ".git", "worktrees", "wt1"), { recursive: true });
    writeFileSync(join(main, ".git", "worktrees", "wt1", "commondir"), "../..\n");
    writeFileSync(join(main, ".git", "worktrees", "wt1", "HEAD"), "ref: refs/heads/feature\n");
    const wt = join(main, ".claude", "worktrees", "wt1");
    mkdirSync(join(wt, ".progressor"), { recursive: true });
    writeFileSync(join(wt, ".git"), `gitdir: ${join(main, ".git", "worktrees", "wt1")}\n`);
    return { main, wt };
  }

  it("registers a worktree as its main checkout", () => {
    const { main, wt } = withWorktree();
    const entry = registerProject(wt, registry);
    expect(entry.root).toBe(main);
    expect(listProjects(registry).map((p) => p.root)).toEqual([main]);
  });

  it("lists a worktree an older Progressor registered as its main checkout, once", () => {
    const { main, wt } = withWorktree();
    writeFileSync(registry, JSON.stringify({ projects: [projectEntry(main), projectEntry(wt)] }));
    expect(listProjects(registry).map((p) => p.root)).toEqual([main]);
    writeFileSync(registry, JSON.stringify({ projects: [projectEntry(wt)] }));
    expect(listProjects(registry).map((p) => p.root)).toEqual([main]);
  });

  it("keeps a worktree whose main checkout has no plan as a project of its own", () => {
    const { main, wt } = withWorktree();
    rmSync(join(main, ".progressor"), { recursive: true });
    expect(registerProject(wt, registry).root).toBe(wt);
  });
});

// The home folder's .progressor is Progressor's own: the project list and the plan sync's copy. Listed as a
// project, every sync looked like a change to a plan and started the next one, without end (2026-12-22).
describe("the folder that holds Progressor's own data", () => {
  it("is never a project, whether registered now, listed by an older version or found in a Workspace", () => {
    const home = tempDir("progressor-own-");
    const file = join(home, ".progressor", "projects.json");
    mkdirSync(join(home, ".progressor"), { recursive: true });
    const app = join(home, "code", "app");
    mkdirSync(join(app, ".progressor"), { recursive: true });
    const own = projectEntry(home);
    writeFileSync(file, JSON.stringify({ projects: [own, projectEntry(app)] }));
    expect(listProjects(file).map((p) => p.root)).toEqual([app]);
    expect(registerProject(home, file).id).toBe(own.id);
    addWorkspace(home, file);
    expect(allProjects(file, () => [home, app]).map((p) => p.root)).toEqual([app]);
  });
});
