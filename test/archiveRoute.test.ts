import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { projectEntry } from "../src/dashboard/registry.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

let d: Dashboard;
let id: string;
let root: string;

const call = (method: string, headers: Record<string, string> = {}) =>
  fetch(new URL(`/api/projects/${id}/archive`, d.url), {
    method,
    headers: { origin: new URL(d.url).origin, "content-type": "application/json", ...headers },
    ...(method === "POST" ? { body: "{}" } : {}),
  });

beforeEach(async () => {
  root = tempDir("progressor-archive-route-");
  // finished long before the real "now" the dashboard reads
  const agent = new Project({ root, session: { id: "s-a", pid: process.pid }, now: () => new Date("2025-01-10T10:00:00.000Z") });
  const g = agent.addGoal("Old work", [{ title: "One" }]);
  agent.claimGoal(g.id);
  agent.completeTask("t1");
  agent.releaseGoal();
  const registry = join(tempDir("progressor-registry-"), "projects.json");
  d = await startDashboard({ project: agent, registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000) });
  id = projectEntry(root).id;
});
afterEach(async () => {
  await d.close();
});

describe("the archive endpoints", () => {
  it("counts archived goals, and the button moves finished goals in", async () => {
    expect(((await (await call("GET")).json()) as any).archived).toBe(0);
    const done = (await (await call("POST", { "x-progressor": "archive" })).json()) as any;
    expect(done).toEqual({ moved: 1, archived: 1 });
    expect(existsSync(join(root, ".progressor", "goals", "old-work.md"))).toBe(false);
    expect(((await (await call("GET")).json()) as any).archived).toBe(1);
  });

  it("refuses a post that does not come from the dashboard's own page", async () => {
    const res = await call("POST");
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(existsSync(join(root, ".progressor", "goals", "old-work.md"))).toBe(true);
  });
});
