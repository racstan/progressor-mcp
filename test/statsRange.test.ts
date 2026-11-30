// The hub's statistics for a time range: asked per range, kept per project and range while the plan does not change.
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { registerProject } from "../src/dashboard/registry.js";
import { Project } from "../src/project.js";
import { sortProjects } from "../src/ui/projectSort.js";
import { tempDir } from "./tmp.js";

let a: Project;
let d: Dashboard;
const settle = () => new Promise((r) => setTimeout(r, 400));
const get = async (path: string) => (await fetch(new URL(path, d.url))).json();

beforeEach(async () => {
  const registry = join(tempDir("progressor-range-reg-"), "projects.json");
  a = new Project({ root: tempDir("progressor-range-a-"), session: { id: "s-a", pid: process.pid } });
  a.addGoal("Login", [{ title: "Route" }]);
  registerProject(a.root, registry);
  d = await startDashboard({ project: undefined, registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000) });
  await settle();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await d.close();
});

describe("statistics for a range", () => {
  it("answers for the range asked, 30 days when none or a wrong one", async () => {
    const id = (await get("/api/stats")).perProject[0].id as string;
    expect((await get(`/api/projects/${id}/stats?range=7`)).insights.range).toBe(7);
    expect((await get(`/api/projects/${id}/stats?range=all`)).insights.range).toBe("all");
    expect((await get(`/api/projects/${id}/stats`)).insights.range).toBe(30);
    expect((await get(`/api/projects/${id}/stats?range=5`)).insights.range).toBe(30);
    const all = await get("/api/stats?range=90");
    expect(all.insights.range).toBe(90);
    expect(all.insights.weekly).toHaveLength(12);
    expect(all.perProject[0].trend).toHaveLength(12);
  });

  it("is not worked out again for a range already asked while the plan did not change", async () => {
    await get("/api/stats?range=7");
    const reads = vi.spyOn(Project.prototype, "activity");
    await get("/api/stats?range=7");
    expect(reads).not.toHaveBeenCalled();
    await get("/api/stats?range=90");
    expect(reads).toHaveBeenCalled();
  });
});

describe("the table of projects", () => {
  it("sorts by AI tokens, a project with none last", () => {
    const row = (name: string, tokens?: number) => ({ name, done: 0, open: 0, spent: 0, lastTwoWeeks: 0, sideTrips: 0, ...(tokens ? { cost: { tokens } } : {}) });
    const sorted = sortProjects([row("A"), row("B", 50), row("C", 900)], { key: "cost", dir: "desc" });
    expect(sorted.map((r) => r.name)).toEqual(["C", "B", "A"]);
  });
});
