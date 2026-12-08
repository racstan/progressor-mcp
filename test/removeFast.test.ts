// Removing a project without the wait: the hub's Home answers (overview and statistics across every
// project) are worked out again only for a project whose plan changed, so a busy hub answers clicks
// such as Remove at once. The token book the hooks rewrite on every AI message is not a plan change.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { registerProject } from "../src/dashboard/registry.js";
import { Project } from "../src/project.js";
import { removeProjectFromDashboard } from "../src/ui/data.js";
import { REMOVE_TIMED_OUT, removingWords } from "../src/ui/words.js";
import { tempDir } from "./tmp.js";

let registry: string;
let a: Project;
let b: Project;
let d: Dashboard;

// past the hub's look at every project for phone notifications, 400 ms after a change is seen
const settle = () => new Promise((r) => setTimeout(r, 700));
const get = async (path: string) => (await fetch(new URL(path, d.url))).json();

beforeEach(async () => {
  registry = join(tempDir("progressor-remove-reg-"), "projects.json");
  a = new Project({ root: tempDir("progressor-remove-a-"), session: { id: "s-a", pid: process.pid } });
  b = new Project({ root: tempDir("progressor-remove-b-"), session: { id: "s-b", pid: process.pid } });
  a.addGoal("Login", [{ title: "Route" }]);
  b.addGoal("Billing", [{ title: "Stripe" }]);
  registerProject(a.root, registry);
  registerProject(b.root, registry);
  d = await startDashboard({ project: undefined, registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000), pollMs: 50 });
  await settle();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await d.close();
});

describe("Home's answers across every project", () => {
  it("are not worked out again while no plan changed", async () => {
    await get("/api/overview");
    await get("/api/stats");
    const reads = vi.spyOn(Project.prototype, "roadmap");
    await get("/api/overview");
    await get("/api/stats");
    expect(reads).not.toHaveBeenCalled();
  });

  it("are worked out again for the project whose plan changed, and only that one", async () => {
    await get("/api/overview");
    a.addGoal("Logout", [{ title: "Button" }]);
    await settle();
    const reads = vi.spyOn(Project.prototype, "roadmap");
    const overview = (await get("/api/overview")) as { root: string; goals: { title: string }[] }[];
    expect(overview.find((p) => p.root === a.root)!.goals.map((g) => g.title)).toContain("Logout");
    expect(new Set(reads.mock.contexts.map((p) => (p as Project).root))).toEqual(new Set([a.root]));
  });

  it("are not worked out again when only the token book changed", async () => {
    await get("/api/overview");
    mkdirSync(join(a.root, ".progressor", "cost"), { recursive: true });
    writeFileSync(join(a.root, ".progressor", "cost", "tokens.json"), '{"version":1,"chats":{},"goals":{},"other":{}}');
    await settle();
    const reads = vi.spyOn(Project.prototype, "roadmap");
    await get("/api/overview");
    expect(reads).not.toHaveBeenCalled();
  });
});

describe("the Remove button on the page", () => {
  it("says what it is doing while the project is taken off", () => {
    expect(removingWords("Bindery")).toBe("Taking Bindery off the dashboard…");
  });

  it("gives up after a while with words that say what to do, instead of spinning on", async () => {
    vi.stubGlobal("fetch", (_url: string, init: { signal: AbortSignal }) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted")))));
    try {
      await expect(removeProjectFromDashboard("bindery", 20)).rejects.toThrow(REMOVE_TIMED_OUT);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
