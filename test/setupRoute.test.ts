import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { projectEntry, registerProject } from "../src/dashboard/registry.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

let d: Dashboard;
let registry: string;
let rootA: string;
let rootB: string;
let idA: string;
let idB: string;

const get = (path: string) => fetch(new URL(path, d.url)).then((r) => r.json() as Promise<any>);
const post = (path: string, headers: Record<string, string> = { "x-progressor": "setup" }) =>
  fetch(new URL(path, d.url), { method: "POST", headers: { origin: new URL(d.url).origin, "content-type": "application/json", ...headers }, body: "{}" });

beforeEach(async () => {
  rootA = tempDir("progressor-setup-a-");
  rootB = tempDir("progressor-setup-b-");
  const a = new Project({ root: rootA, session: { id: "s-a", pid: process.pid } });
  new Project({ root: rootB, session: { id: "s-b", pid: process.pid } }).addGoal("Work", [{ title: "One" }]);
  a.addGoal("Work", [{ title: "One" }]);
  registry = join(tempDir("progressor-registry-"), "projects.json");
  registerProject(rootA, registry);
  registerProject(rootB, registry);
  mkdirSync(join(tempDir("progressor-claude-home-")), { recursive: true });
  d = await startDashboard({ project: a, registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000), claudeHome: tempDir("progressor-claude-home-") });
  idA = projectEntry(rootA).id;
  idB = projectEntry(rootB).id;
});
afterEach(async () => {
  await d.close();
});

describe("the Set up endpoints", () => {
  it("list the projects that lack hooks or the note, with what would change, and write nothing", async () => {
    const all = await get("/api/setup");
    expect(all.projects.map((p: any) => p.id).sort()).toEqual([idA, idB].sort());
    expect(all.projects[0].changes.map((c: any) => c.file)).toContain(".claude/settings.json");
    const one = await get(`/api/projects/${idA}/setup`);
    expect(one.incomplete).toBe(true);
    expect(existsSync(join(rootA, "CLAUDE.md"))).toBe(false);
  });

  it("set one project up, and then it is no longer listed", async () => {
    const res = await post(`/api/projects/${idA}/setup`);
    expect(res.status).toBe(200);
    expect(readFileSync(join(rootA, "CLAUDE.md"), "utf8")).toContain("Progressor");
    expect(existsSync(join(rootA, ".claude", "settings.json"))).toBe(true);
    expect(existsSync(join(rootB, "CLAUDE.md"))).toBe(false);
    expect((await get(`/api/projects/${idA}/setup`)).incomplete).toBe(false);
    expect((await get("/api/setup")).projects.map((p: any) => p.id)).toEqual([idB]);
  });

  it("set every one up with one post", async () => {
    const res = (await (await post("/api/setup")).json()) as any;
    expect(res.applied.map((p: any) => p.id).sort()).toEqual([idA, idB].sort());
    expect(existsSync(join(rootB, "AGENTS.md"))).toBe(true);
    expect((await get("/api/setup")).projects).toEqual([]);
  });

  it("refuse a post that does not come from the dashboard's own page", async () => {
    expect((await post(`/api/projects/${idA}/setup`, {})).status).toBeGreaterThanOrEqual(400);
    expect((await post("/api/setup", {})).status).toBeGreaterThanOrEqual(400);
    expect(existsSync(join(rootA, "CLAUDE.md"))).toBe(false);
  });
});
