import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { projectEntry } from "../src/dashboard/registry.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

let d: Dashboard;
let id: string;
let agent: Project;
// The dashboard goes by the real time, so the ages do too.
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

const post = (body: unknown, headers: Record<string, string> = {}) =>
  fetch(new URL(`/api/projects/${id}/backlog/close`, d.url), {
    method: "POST",
    headers: { origin: new URL(d.url).origin, "x-progressor": "mark", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  const root = tempDir("progressor-backlog-route-");
  let clock = daysAgo(60);
  agent = new Project({ root, session: { id: "s-a", pid: process.pid }, now: () => clock });
  const old = agent.addGoal("Old work", [{ title: "One" }]);
  agent.claimGoal(old.id);
  agent.completeTask("t1");
  agent.addHandTest("Try the old thing");
  agent.completeGoal();
  clock = daysAgo(1);
  const fresh = agent.addGoal("Fresh work", [{ title: "One" }]);
  agent.claimGoal(fresh.id);
  agent.completeTask("t1");
  agent.addHandTest("Try the new thing");
  agent.completeGoal();
  const registry = join(tempDir("progressor-registry-"), "projects.json");
  d = await startDashboard({ project: agent, registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000) });
  id = projectEntry(root).id;
});
afterEach(async () => {
  await d.close();
});

describe("the backlog endpoints", () => {
  it("lists goals with manual tests to try, the oldest first, and how many Close old would close", async () => {
    const view = (await (await fetch(new URL(`/api/projects/${id}/backlog`, d.url))).json()) as any;
    expect(view.total).toBe(2);
    expect(view.goals.map((g: any) => g.id)).toEqual(["old-work", "fresh-work"]);
    expect(view.oldCount).toBe(1);
  });

  it("closes the old ones only, finishing the goal that waited on them", async () => {
    const res = await post({ olderThanDays: 30 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ closed: 1, closedGoals: 1, total: 1 });
    expect(agent.roadmap().goal("old-work")!.status).toBe("done");
    expect(agent.roadmap().goal("fresh-work")!.status).toBe("testing");
  });

  it("closes the goals named", async () => {
    expect(await (await post({ goals: ["fresh-work"] })).json()).toMatchObject({ closed: 1 });
    expect(agent.roadmap().goal("fresh-work")!.status).toBe("done");
  });

  it("refuses a request that names nothing, another page, and a wrong header", async () => {
    expect((await post({})).status).toBe(400);
    expect((await post({ goals: ["old-work"] }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post({ goals: ["old-work"] }, { "x-progressor": "stop" })).status).toBe(403);
    expect(agent.roadmap().goal("old-work")!.status).toBe("testing");
  });
});
