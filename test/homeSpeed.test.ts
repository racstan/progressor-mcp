// Home's first load: the summary of every project comes quickly, and the hub works its answers out
// ahead of the first visit, so Home does not sit on "Loading" while 25 projects are read.
import { ServerResponse } from "node:http";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { registerProject } from "../src/dashboard/registry.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

let d: Dashboard | undefined;
afterEach(async () => {
  vi.restoreAllMocks();
  await d?.close();
  d = undefined;
});

const settle = (ms = 400) => new Promise((r) => setTimeout(r, ms));
const get = async (path: string) => (await fetch(new URL(path, d!.url))).json();

describe("counting a goal's open questions", () => {
  it("does not read the roadmap again for a goal nobody has talked about", () => {
    const p = new Project({ root: tempDir("progressor-speed-"), session: { id: "s-a", pid: process.pid } });
    p.addGoal("Login", [{ title: "Route" }]);
    const reads = vi.spyOn(Project.prototype, "roadmap");
    expect(p.openQuestions("login")).toBe(0);
    expect(reads).not.toHaveBeenCalled();
  });

  it("counts the questions still open", () => {
    const p = new Project({ root: tempDir("progressor-speed-"), session: { id: "s-a", pid: process.pid } });
    p.addGoal("Login", [{ title: "Route" }]);
    p.claimGoal("login");
    p.askDeveloper("Which colour?", ["Red", "Blue"], { goal: "login" });
    expect(p.openQuestions("login")).toBe(1);
  });
});

describe("the hub's answers for Home", () => {
  it("are worked out in the background once it starts, so the first visit finds them ready", async () => {
    const registry = join(tempDir("progressor-speed-reg-"), "projects.json");
    const a = new Project({ root: tempDir("progressor-speed-a-"), session: { id: "s-a", pid: process.pid } });
    a.addGoal("Login", [{ title: "Route" }]);
    a.addMilestone({ title: "First release", target: "2030-01-01", goals: ["login"] });
    registerProject(a.root, registry);
    await settle();
    d = await startDashboard({ project: undefined, registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000) });
    await settle(800);
    const reads = vi.spyOn(Project.prototype, "roadmap");
    await get("/api/overview");
    await get("/api/stats");
    await get("/api/milestones");
    expect(reads).not.toHaveBeenCalled();
  });

  it("are given at once when they are old, and worked out again afterwards", async () => {
    const registry = join(tempDir("progressor-speed-reg-"), "projects.json");
    const a = new Project({ root: tempDir("progressor-speed-a-"), session: { id: "s-a", pid: process.pid } });
    a.addGoal("Login", [{ title: "Route" }]);
    registerProject(a.root, registry);
    await settle();
    d = await startDashboard({ project: undefined, registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000) });
    await settle(800);
    const real = Date.now;
    vi.spyOn(Date, "now").mockImplementation(() => real() + 10 * 60_000);
    const order: string[] = [];
    const end = ServerResponse.prototype.end;
    vi.spyOn(ServerResponse.prototype, "end").mockImplementation(function (this: ServerResponse, ...args: any[]) {
      order.push("answered");
      return (end as any).apply(this, args);
    });
    const roadmap = Project.prototype.roadmap;
    vi.spyOn(Project.prototype, "roadmap").mockImplementation(function (this: Project) {
      order.push("read");
      return roadmap.call(this);
    });
    const overview = (await get("/api/overview")) as { goals: { id: string }[] }[];
    expect(overview[0]!.goals.map((g) => g.id)).toEqual(["login"]);
    await settle(200);
    expect(order[0]).toBe("answered");
    expect(order).toContain("read");
  });

  it("include every project's milestones, for Home's Coming up", async () => {
    const registry = join(tempDir("progressor-speed-reg-"), "projects.json");
    const a = new Project({ root: tempDir("progressor-speed-a-"), session: { id: "s-a", pid: process.pid } });
    a.addGoal("Login", [{ title: "Route" }]);
    a.addMilestone({ title: "First release", target: "2030-01-01", goals: ["login"] });
    const b = new Project({ root: tempDir("progressor-speed-b-"), session: { id: "s-b", pid: process.pid } });
    b.addGoal("Billing", [{ title: "Stripe" }]);
    registerProject(a.root, registry);
    registerProject(b.root, registry);
    d = await startDashboard({ project: undefined, registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000) });
    const all = (await get("/api/milestones")) as { projectId: string; projectName: string; milestones: { title: string; target?: string; total: number }[] }[];
    const mine = all.find((p) => p.milestones.length > 0)!;
    expect(mine.milestones[0]).toMatchObject({ title: "First release", target: "2030-01-01", total: 1 });
    expect(all.filter((p) => p.milestones.length === 0)).toHaveLength(1);
  });
});
