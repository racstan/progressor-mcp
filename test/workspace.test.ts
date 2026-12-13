import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { addWorkspace, registerProject } from "../src/dashboard/registry.js";
import { WorkspaceScans, allProjects, findProjects, findProjectsAsync } from "../src/dashboard/workspace.js";
import { tempDir } from "./tmp.js";

/** Makes a folder a Project: it has a Roadmap in its own .progressor/. */
function initialize(dir: string): void {
  mkdirSync(join(dir, ".progressor"), { recursive: true });
  writeFileSync(join(dir, ".progressor", "roadmap.md"), "# Roadmap\n");
}

const found = (root: string, options?: Parameters<typeof findProjects>[1]) =>
  findProjects(root, options).map((p) => relative(root, p).split("\\").join("/")).sort();

describe("findProjects", () => {
  it("finds the initialized folders at any depth, including the Workspace folder itself", () => {
    const root = tempDir("progressor-ws-");
    initialize(root);
    initialize(join(root, "shop"));
    initialize(join(root, "clients", "acme", "api"));
    mkdirSync(join(root, "notes"), { recursive: true });

    expect(found(root)).toEqual(["", "clients/acme/api", "shop"]);
  });

  it("finds Projects nested inside other Projects", () => {
    const root = tempDir("progressor-ws-");
    initialize(join(root, "mono"));
    initialize(join(root, "mono", "packages", "web"));

    expect(found(root)).toEqual(["mono", "mono/packages/web"]);
  });

  it("skips dependency, build and hidden folders", () => {
    const root = tempDir("progressor-ws-");
    for (const skipped of ["node_modules/pkg", ".git/x", "dist/app", ".cache/y", "target/z"]) initialize(join(root, skipped));
    initialize(join(root, "real"));

    expect(found(root)).toEqual(["real"]);
  });

  it("ignores a .progressor folder without a Roadmap, such as the per-user registry's", () => {
    const root = tempDir("progressor-ws-");
    mkdirSync(join(root, ".progressor"));
    writeFileSync(join(root, ".progressor", "projects.json"), "{}");

    expect(found(root)).toEqual([]);
  });

  it("stops at the depth limit", () => {
    const root = tempDir("progressor-ws-");
    initialize(join(root, "a", "b", "c"));

    expect(found(root, { maxDepth: 2 })).toEqual([]);
    expect(found(root, { maxDepth: 3 })).toEqual(["a/b/c"]);
  });

  it("finds nothing in a folder that does not exist", () => {
    expect(findProjects(join(tempDir("progressor-ws-"), "missing"))).toEqual([]);
  });
});

describe("allProjects", () => {
  it("combines registered and scanned projects once each, tagged with their innermost Workspace", () => {
    const registry = join(tempDir("progressor-ws-reg-"), "projects.json");
    const outer = tempDir("progressor-ws-");
    const inner = join(outer, "clients");
    initialize(join(outer, "shop"));
    initialize(join(inner, "acme"));
    const loose = tempDir("progressor-ws-loose-");
    initialize(loose);
    registerProject(join(outer, "shop"), registry);
    registerProject(loose, registry);
    const o = addWorkspace(outer, registry);
    mkdirSync(inner, { recursive: true });
    const i = addWorkspace(inner, registry);

    const all = allProjects(registry);
    const tag = (root: string) => all.find((p) => p.root === root)?.workspace;
    expect(all).toHaveLength(3);
    expect(tag(join(outer, "shop"))).toBe(o.id);
    expect(tag(join(inner, "acme"))).toBe(i.id);
    expect(tag(loose)).toBeUndefined();
  });

  it("does not tag a folder whose name only starts like the Workspace's", () => {
    const registry = join(tempDir("progressor-ws-reg-"), "projects.json");
    const base = tempDir("progressor-ws-");
    mkdirSync(join(base, "app"));
    initialize(join(base, "app-two"));
    addWorkspace(join(base, "app"), registry);
    registerProject(join(base, "app-two"), registry);

    expect(allProjects(registry)[0]!.workspace).toBeUndefined();
  });
});

describe("scanning a Workspace without holding up the dashboard", () => {
  it("finds the same Projects as findProjects, without blocking", async () => {
    const root = tempDir("progressor-ws-");
    initialize(root);
    initialize(join(root, "shop"));
    initialize(join(root, "node_modules", "pkg"));
    initialize(join(root, "clients", "acme", "api"));
    const rel = (roots: string[]) => roots.map((p) => relative(root, p).split("\\").join("/")).sort();
    expect(rel(await findProjectsAsync(root))).toEqual(found(root));
  });

  it("answers from the last scan when it is old, and scans again in the background", async () => {
    let scans = 0;
    let finish!: (roots: string[]) => void;
    let fresh = 0;
    let now = 0;
    const cache = new WorkspaceScans({
      maxAgeMs: 1000,
      now: () => now,
      scan: () => {
        scans++;
        return ["a"];
      },
      scanAsync: () => new Promise((r) => (finish = r)),
      onFresh: () => fresh++,
    });
    expect(cache.get("/w", false)).toEqual(["a"]); // the first look has nothing to show yet: it scans now
    expect(scans).toBe(1);
    now = 500;
    expect(cache.get("/w", false)).toEqual(["a"]);
    now = 2000;
    expect(cache.get("/w", false)).toEqual(["a"]); // old: answered at once, a scan started behind
    expect(cache.get("/w", false)).toEqual(["a"]); // only one scan at a time
    expect(scans).toBe(1);
    finish(["a", "b"]);
    await new Promise((r) => setTimeout(r, 0));
    expect(cache.get("/w", false)).toEqual(["a", "b"]);
    expect(fresh).toBe(1);
    expect(cache.get("/w", true)).toEqual(["a"]); // a rescan asked for scans now
    expect(scans).toBe(2);
  });

  it("does not call back when the background scan found nothing new", async () => {
    let now = 0;
    let fresh = 0;
    const cache = new WorkspaceScans({ maxAgeMs: 10, now: () => now, scan: () => ["a"], scanAsync: async () => ["a"], onFresh: () => fresh++ });
    cache.get("/w", false);
    now = 100;
    cache.get("/w", false);
    await new Promise((r) => setTimeout(r, 0));
    expect(fresh).toBe(0);
  });
});

describe("worktrees found in a Workspace", () => {
  it("count as their main checkout, once", () => {
    const root = tempDir("progressor-ws-");
    const main = join(root, "shop");
    initialize(main);
    mkdirSync(join(main, ".git", "worktrees", "w"), { recursive: true });
    writeFileSync(join(main, ".git", "worktrees", "w", "commondir"), "../..\n");
    const wt = join(root, "shop-wt");
    initialize(wt);
    writeFileSync(join(wt, ".git"), `gitdir: ${join(main, ".git", "worktrees", "w")}\n`);
    const registry = join(tempDir("progressor-reg-"), "projects.json");
    addWorkspace(root, registry);
    const projects = allProjects(registry, () => [main, wt]);
    expect(projects.map((p) => p.root)).toEqual([main]);
  });
});
