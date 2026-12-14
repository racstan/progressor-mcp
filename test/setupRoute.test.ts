import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
/** GET /api/setup once its first reading is done (it answers at once, with scanning: true until then). */
async function list(): Promise<any> {
  for (let i = 0; i < 100; i++) {
    const r = await get("/api/setup");
    if (!r.scanning) return r;
    await new Promise((ok) => setTimeout(ok, 20));
  }
  throw new Error("the Set up list never finished");
}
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

describe("the Set up list", () => {
  it("skips folders with no plan and copies inside the registry's folder, and names the folder", async () => {
    const bare = tempDir("progressor-setup-bare-");
    registerProject(bare, registry);
    const copy = join(registry, "..", "Copy");
    mkdirSync(join(copy, ".progressor"), { recursive: true });
    registerProject(copy, registry);
    const all = await list();
    expect(all.projects.map((p: any) => p.root).sort()).toEqual([rootA, rootB].sort());
  });

  it("is quick for about 120 projects, and quicker again from the kept list", async () => {
    for (let i = 0; i < 118; i++) {
      const root = tempDir("progressor-setup-many-");
      mkdirSync(join(root, ".progressor"), { recursive: true });
      writeFileSync(join(root, ".progressor", "roadmap.md"), "# Roadmap\n");
      registerProject(root, registry);
    }
    await get("/api/projects"); // the dashboard's own first reading of the new projects is not the check's cost
    const t0 = performance.now();
    const answer = await get("/api/setup"); // the first reading starts in the background
    const first = performance.now() - t0;
    expect(answer.scanning).toBe(true);
    const done = await list();
    const total = performance.now() - t0;
    expect(done.projects.length).toBe(120);
    const t1 = performance.now();
    await get("/api/setup");
    const warm = performance.now() - t1;
    console.log(`GET /api/setup, 120 projects: ${first.toFixed(0)} ms first answer, ${total.toFixed(0)} ms until read, ${warm.toFixed(0)} ms kept`);
    // The page and the server share this test's one thread, so the background reading counts here; from another process the answer is at once.
    expect(first).toBeLessThan(200);
    expect(warm).toBeLessThan(50);
  });
});

describe("the Set up endpoints", () => {
  it("list the projects that lack hooks or the note, with what would change, and write nothing", async () => {
    const all = await list();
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
    expect((await list()).projects.map((p: any) => p.id)).toEqual([idB]);
  });

  it("set every one up with one post", async () => {
    const res = (await (await post("/api/setup")).json()) as any;
    expect(res.applied.map((p: any) => p.id).sort()).toEqual([idA, idB].sort());
    expect(existsSync(join(rootB, "AGENTS.md"))).toBe(true);
    expect((await list()).projects).toEqual([]);
  });

  it("ignore a project: it leaves the list, is remembered, Set up all skips it, and Show again brings it back", async () => {
    expect((await post(`/api/projects/${idA}/setup/ignore`)).status).toBe(200);
    const after = await list();
    expect(after.projects.map((p: any) => p.id)).toEqual([idB]);
    expect(after.ignored.map((p: any) => p.id)).toEqual([idA]);
    expect((await get(`/api/projects/${idA}/setup`)).ignored).toBe(true);
    expect(readFileSync(join(registry, "..", "setup-ignored.json"), "utf8")).toContain(idA);
    const all = (await (await post("/api/setup")).json()) as any;
    expect(all.applied.map((p: any) => p.id)).toEqual([idB]);
    expect(existsSync(join(rootA, "CLAUDE.md"))).toBe(false);
    expect((await post(`/api/projects/${idA}/setup/unignore`)).status).toBe(200);
    const back = await list();
    expect(back.projects.map((p: any) => p.id)).toEqual([idA]);
    expect(back.ignored).toEqual([]);
  });

  it("refuse a post that does not come from the dashboard's own page", async () => {
    expect((await post(`/api/projects/${idA}/setup/ignore`, {})).status).toBeGreaterThanOrEqual(400);
    expect((await post(`/api/projects/${idA}/setup`, {})).status).toBeGreaterThanOrEqual(400);
    expect((await post("/api/setup", {})).status).toBeGreaterThanOrEqual(400);
    expect(existsSync(join(rootA, "CLAUDE.md"))).toBe(false);
  });
});

describe("Settings › AI apps", () => {
  it("lists the apps init knows for a project, and Connect needs the dashboard's own header", async () => {
    const r = await get(`/api/projects/${idA}/apps`);
    expect(r.apps.map((a: any) => a.app)).toEqual(["claude-code", "claude-desktop", "vscode", "cursor", "windsurf", "codex"]);
    expect((await post(`/api/projects/${idA}/apps/vscode/connect`, {})).status).toBe(403);
    expect((await post(`/api/projects/${idA}/apps/notepad/connect`)).status).toBe(404);
  });

  it("Connect writes the app's entry, the same as init, and the list then says connected", async () => {
    mkdirSync(join(rootA, ".vscode"));
    expect((await get(`/api/projects/${idA}/apps`)).apps.find((a: any) => a.app === "vscode").state).toBe("not connected");
    const res = await post(`/api/projects/${idA}/apps/vscode/connect`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.applied[0].what).toContain("VS Code");
    expect(body.failed).toEqual([]);
    expect(JSON.parse(readFileSync(join(rootA, ".vscode", "mcp.json"), "utf8")).servers.progressor.type).toBe("http");
    expect((await get(`/api/projects/${idA}/apps`)).apps.find((a: any) => a.app === "vscode").state).toBe("connected");
  });
});
