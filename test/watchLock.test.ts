// A project folder on Progressor's list must stay free to rename, move or delete (Windows refuses
// while any folder inside it is open, and fs.watch keeps folders open). Only the projects in use are
// watched live; the rest are checked now and then with stat, which keeps nothing open.
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VIEW_MS, opensProject, pollProgress, watchLive, watchProgress, watchProject } from "../src/dashboard/watch.js";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { addWorkspace, listProjects, projectEntry, registerProject, removeProject } from "../src/dashboard/registry.js";
import { allProjects } from "../src/dashboard/workspace.js";
import { Project } from "../src/project.js";
import type { ServerRecord } from "../src/servers.js";
import { tempDir } from "./tmp.js";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const onWindows = process.platform === "win32";
let stops: (() => void)[] = [];
afterEach(() => {
  for (const s of stops) s();
  stops = [];
});

function save(file: string, text: string) {
  writeFileSync(`${file}.tmp`, text);
  renameSync(`${file}.tmp`, file);
}

/** A scratch project folder with a plan, inside a parent folder of its own. */
function scratch() {
  const parent = tempDir("progressor-lock-");
  const root = join(parent, "scratch");
  mkdirSync(join(root, ".progressor/goals"), { recursive: true });
  mkdirSync(join(root, ".progressor/checkup"), { recursive: true });
  save(join(root, ".progressor/roadmap.md"), "r");
  return { parent, root };
}

/** Whether the folder can be renamed now; renames it back when it could. */
function canRename(parent: string, root: string): boolean {
  try {
    renameSync(root, join(parent, "renamed"));
  } catch {
    return false;
  }
  renameSync(join(parent, "renamed"), root);
  return true;
}

describe("checking a project's plan without watching it", () => {
  it("reports saved, new and removed files, but not the history, the check-up's result or a save's temporary file", async () => {
    const { root } = scratch();
    const seen: string[] = [];
    stops.push(pollProgress(root, (files) => seen.push(...files), 30));
    await wait(80);
    expect(seen).toEqual([]); // the first look only takes stock
    save(join(root, ".progressor/goals/g.md"), "1");
    await wait(120);
    expect(seen).toEqual(["goals/g.md"]);
    seen.length = 0;
    save(join(root, ".progressor/goals/g.md"), "two"); // a different size, so even a coarse clock tells
    mkdirSync(join(root, ".progressor/history"), { recursive: true });
    writeFileSync(join(root, ".progressor/history/1.json"), "{}");
    writeFileSync(join(root, ".progressor/checkup.json"), "{}");
    writeFileSync(join(root, ".progressor/roadmap.md.tmp"), "x");
    await wait(120);
    expect(seen).toEqual(["goals/g.md"]);
    seen.length = 0;
    rmSync(join(root, ".progressor/roadmap.md"));
    await wait(120);
    expect(seen).toEqual(["roadmap.md"]);
  });

  it("notices .progressor/ going away and coming back", async () => {
    const { root } = scratch();
    const seen: string[] = [];
    stops.push(pollProgress(root, (files) => seen.push(...files), 30));
    await wait(80);
    rmSync(join(root, ".progressor"), { recursive: true });
    await wait(120);
    expect(seen).toContain("roadmap.md");
    seen.length = 0;
    mkdirSync(join(root, ".progressor/goals"), { recursive: true });
    save(join(root, ".progressor/goals/g.md"), "1");
    await wait(120);
    expect(seen).toContain("goals/g.md");
  });

  it.runIf(onWindows)("leaves the project folder free to rename and delete on Windows", async () => {
    const { parent, root } = scratch();
    stops.push(pollProgress(root, () => undefined, 30));
    await wait(100);
    expect(canRename(parent, root)).toBe(true);
    rmSync(root, { recursive: true });
    await wait(100); // checking a folder that is gone is harmless
  });
});

describe("a project's watch, live only while the project is in use", () => {
  const watch = (root: string, active: boolean, extra: Partial<Parameters<typeof watchProject>[2]> = {}) => {
    const seen: string[] = [];
    const w = watchProject(root, (files) => seen.push(...files), { active, pollMs: 30, debounceMs: 20, ...extra });
    stops.push(() => w.stop());
    return { w, seen };
  };

  it("checks a project not in use, and watches one in use", async () => {
    const { root } = scratch();
    const { w, seen } = watch(root, false);
    expect(w.mode).toBe("poll");
    await wait(80);
    save(join(root, ".progressor/goals/a.md"), "1");
    await wait(120);
    expect(seen).toContain("goals/a.md");
    w.setActive(true);
    expect(w.mode).toBe("live");
    await wait(80);
    seen.length = 0;
    save(join(root, ".progressor/goals/a.md"), "22");
    await wait(120);
    expect(seen).toContain("goals/a.md");
    w.setActive(false);
    expect(w.mode).toBe("poll");
  });

  it.runIf(onWindows)("frees the folder as soon as the project is no longer in use, and when stopped", async () => {
    const { parent, root } = scratch();
    const { w } = watch(root, true);
    await wait(100);
    expect(canRename(parent, root)).toBe(false); // the live watch is what holds it
    w.setActive(false);
    await wait(50);
    expect(canRename(parent, root)).toBe(true);
    w.setActive(true);
    await wait(100);
    w.stop();
    await wait(50);
    expect(canRename(parent, root)).toBe(true);
  });

  it("falls back to checking when the live watch fails, and does not open it again at once", () => {
    const { root } = scratch();
    const errors: (() => void)[] = [];
    let opened = 0;
    const fakeWatch = () => {
      opened++;
      return { on: (event: string, fn: () => void) => event === "error" && errors.push(fn), close: () => undefined } as never;
    };
    let now = 1_000_000;
    const { w } = watch(root, true, { fsWatch: fakeWatch as never, now: () => now, retryMs: 30_000 });
    expect(w.mode).toBe("live");
    const before = opened;
    errors[0]!(); // EPERM: the folder is being deleted or renamed
    expect(w.mode).toBe("poll");
    w.setActive(true); // still in use, but too soon after the failure
    expect(w.mode).toBe("poll");
    expect(opened).toBe(before);
    now += 30_001;
    w.setActive(true);
    expect(w.mode).toBe("live");
  });
});

describe("a live watch that keeps failing", () => {
  const failing = () => {
    const errors: (() => void)[] = [];
    let opened = 0;
    const fsWatch = () => {
      opened++;
      return { on: (event: string, fn: () => void) => event === "error" && errors.push(fn), close: () => undefined } as never;
    };
    return { fsWatch: fsWatch as never, fail: () => errors[errors.length - 1]!(), opened: () => opened };
  };

  it("waits longer after each failure before watching live again", () => {
    const { root } = scratch();
    const f = failing();
    let now = 1_000_000;
    const w = watchProject(root, () => undefined, { active: true, fsWatch: f.fsWatch, now: () => now, retryMs: 1000, pollMs: 60_000 });
    stops.push(() => w.stop());
    f.fail(); // 1st failure: 1 s
    now += 1001;
    w.setActive(true);
    expect(w.mode).toBe("live");
    f.fail(); // 2nd failure: 2 s
    now += 1500;
    w.setActive(true);
    expect(w.mode).toBe("poll");
    now += 600;
    w.setActive(true);
    expect(w.mode).toBe("live");
    f.fail(); // 3rd failure: 4 s
    now += 3000;
    w.setActive(true);
    expect(w.mode).toBe("poll");
    now += 1100;
    w.setActive(true);
    expect(w.mode).toBe("live");
  });

  it("stops trying after a limit, says it is not watched live, and keeps checking the folder", async () => {
    const { root } = scratch();
    const f = failing();
    let now = 1_000_000;
    const seen: string[] = [];
    const w = watchProject(root, (files) => seen.push(...files), { active: true, fsWatch: f.fsWatch, now: () => now, retryMs: 10, pollMs: 30, maxFailures: 3 });
    stops.push(() => w.stop());
    for (let i = 0; i < 3; i++) {
      expect(w.watchedLive).toBe(true);
      f.fail();
      now += 1_000_000;
      w.setActive(true);
    }
    expect(w.mode).toBe("poll");
    expect(w.watchedLive).toBe(false);
    const opened = f.opened();
    now += 1_000_000_000;
    w.setActive(true);
    expect(w.mode).toBe("poll");
    expect(f.opened()).toBe(opened);
    await wait(80);
    save(join(root, ".progressor/roadmap.md"), "r2");
    await wait(150);
    expect(seen).toContain("roadmap.md");
  });

  it("forgets earlier failures once a live watch has held for a long while", () => {
    const { root } = scratch();
    const f = failing();
    let now = 1_000_000;
    const w = watchProject(root, () => undefined, { active: true, fsWatch: f.fsWatch, now: () => now, retryMs: 1000, maxFailures: 2, pollMs: 60_000 });
    stops.push(() => w.stop());
    f.fail();
    now += 1001;
    w.setActive(true);
    now += 3_600_000; // an hour of watching without trouble
    f.fail();
    now += 1001;
    w.setActive(true);
    expect(w.mode).toBe("live");
    expect(w.watchedLive).toBe(true);
  });
});

describe("watching a folder without a fallback", () => {
  it("waits longer each time the folder keeps failing, instead of every second", () => {
    vi.useFakeTimers();
    try {
      const { root } = scratch();
      const errors: (() => void)[] = [];
      let opened = 0;
      const fsWatch = () => {
        opened++;
        return { on: (event: string, fn: () => void) => event === "error" && errors.push(fn), close: () => undefined } as never;
      };
      const stop = watchProgress(root, () => undefined, 20, fsWatch as never);
      const perFolder = opened; // .progressor, goals, checkup
      errors[errors.length - 1]!();
      vi.advanceTimersByTime(1000);
      expect(opened).toBe(2 * perFolder);
      errors[errors.length - 1]!();
      vi.advanceTimersByTime(1000);
      expect(opened).toBe(2 * perFolder); // the second wait is longer
      vi.advanceTimersByTime(1000);
      expect(opened).toBe(3 * perFolder);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("which projects are in use", () => {
  const record = (root: string, kind: ServerRecord["kind"] = "session"): ServerRecord => ({
    pid: 1,
    kind,
    root,
    session: "s",
    version: "1",
    startedAt: "",
    beatAt: "",
    memory: 0,
  });
  const now = 10_000_000;

  it("is one with a live AI chat, or one open on the dashboard lately", () => {
    const root = join(tempDir("progressor-use-"), "app");
    expect(watchLive(root, { records: [], viewedAt: undefined, now })).toBe(false);
    expect(watchLive(root, { records: [record(root)], viewedAt: undefined, now })).toBe(true);
    expect(watchLive(root, { records: [record(`${root}-other`)], viewedAt: undefined, now })).toBe(false);
    expect(watchLive(root, { records: [record(root, "background")], viewedAt: undefined, now })).toBe(false);
    expect(watchLive(root, { records: [], viewedAt: now - VIEW_MS + 1000, now })).toBe(true);
    expect(watchLive(root, { records: [], viewedAt: now - VIEW_MS - 1, now })).toBe(false);
  });
});


describe("which requests mean a project's page is open", () => {
  it("is the project page's own: its plan, its chats and its goals, not summaries other pages ask every project for", () => {
    expect(opensProject("/api/projects/p-1/roadmap")).toBe("p-1");
    expect(opensProject("/api/projects/p-1/sessions")).toBe("p-1");
    expect(opensProject("/api/projects/p-1/goals/login")).toBe("p-1");
    expect(opensProject("/api/projects/p%2D1/goals/login/ci")).toBe("p-1");
    expect(opensProject("/api/projects/p-1/readiness")).toBeUndefined();
    expect(opensProject("/api/projects/p-1/stats")).toBeUndefined();
    expect(opensProject("/api/projects")).toBeUndefined();
    expect(opensProject("/api/info")).toBeUndefined();
  });
});

describe("the dashboard and a listed project's folder", () => {
  let d: Dashboard | undefined;
  afterEach(async () => {
    await d?.close();
    d = undefined;
  });

  /** A scratch project with a real plan, listed on a dashboard of its own. */
  async function served() {
    const registry = join(tempDir("progressor-reg-"), "projects.json");
    const mine = new Project({ root: join(tempDir("progressor-mine-"), "mine"), session: { id: "s-a", pid: process.pid } });
    mine.addGoal("Mine");
    const { parent, root } = scratch();
    rmSync(join(root, ".progressor/roadmap.md")); // a real plan instead
    new Project({ root, session: { id: "s-b", pid: process.pid } }).addGoal("Login");
    registerProject(root, registry);
    d = await startDashboard({ project: mine, registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000), rescanMs: 50 });
    return { registry, parent, root, id: projectEntry(root).id, url: d.url };
  }

  it.runIf(onWindows)("leaves a project nobody uses free to rename, watches it while it is open, and frees it when removed", async () => {
    const { parent, root, id, url } = await served();
    await wait(200);
    expect(canRename(parent, root)).toBe(true);
    const roadmap = await fetch(new URL(`/api/projects/${id}/roadmap`, url));
    expect(roadmap.status).toBe(200);
    await wait(200);
    expect(canRename(parent, root)).toBe(false); // open on the dashboard: watched live
    const removed = await fetch(new URL(`/api/projects/${id}/remove`, url), {
      method: "POST",
      headers: { origin: new URL(url).origin, "x-progressor": "remove-project", "content-type": "application/json" },
      body: "{}",
    });
    expect(removed.status).toBe(200);
    await wait(200);
    expect(canRename(parent, root)).toBe(true);
  });

  it.runIf(onWindows)("leaves a project free while Home only asks for its launch summary", async () => {
    const { parent, root, id, url } = await served();
    await wait(200);
    const readiness = await fetch(new URL(`/api/projects/${id}/readiness`, url));
    expect(readiness.status).toBe(200);
    await wait(200);
    expect(canRename(parent, root)).toBe(true); // Home asks every project this: not a sign its page is open
  });

  it("drops a project whose folder was renamed away, without stopping", async () => {
    const { parent, root, id, url } = await served();
    await wait(200);
    renameSync(root, join(parent, "moved"));
    await wait(300);
    const projects = (await (await fetch(new URL("/api/projects", url))).json()) as { id: string }[];
    expect(projects.map((p) => p.id)).not.toContain(id);
    const info = await fetch(new URL("/api/info", url));
    expect(info.status).toBe(200);
  });

  it("leaves out a Workspace project whose folder went away since the last scan", () => {
    const registry = join(tempDir("progressor-reg-"), "projects.json");
    const { parent, root } = scratch();
    addWorkspace(parent, registry);
    const scan = () => [root]; // the scan from before the folder moved, still reused
    expect(allProjects(registry, scan).map((p) => p.root)).toEqual([root]);
    renameSync(root, join(parent, "moved"));
    expect(allProjects(registry, scan)).toEqual([]);
  });

  it("keeps a removed project off the list even when an older server put it back on the project list", () => {
    const registry = join(tempDir("progressor-reg-"), "projects.json");
    const { root } = scratch();
    registerProject(root, registry);
    removeProject(root, registry);
    // an older Progressor rewrites projects.json with the project in it, without unhiding it
    writeFileSync(registry, JSON.stringify({ projects: [projectEntry(root)] }));
    expect(listProjects(registry).map((p) => p.root)).toEqual([root]);
    expect(allProjects(registry)).toEqual([]);
    registerProject(root, registry); // a server starting there again brings it back
    expect(allProjects(registry).map((p) => p.root)).toEqual([root]);
  });
});
