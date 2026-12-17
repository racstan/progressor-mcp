import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { projectEntry } from "../src/dashboard/registry.js";
import { PROJECT_TALK, Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

let d: Dashboard;
let id: string;
let agent: Project;

const post = (body: unknown, headers: Record<string, string> = {}) =>
  fetch(new URL(`/api/projects/${id}/risks`, d.url), {
    method: "POST",
    headers: { origin: new URL(d.url).origin, "x-progressor": "risks", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  const root = tempDir("progressor-risk-add-");
  agent = new Project({ root, session: { id: "s-a", pid: process.pid } });
  agent.addGoal("Some work", [{ title: "One" }]);
  const registry = join(tempDir("progressor-registry-"), "projects.json");
  d = await startDashboard({ project: agent, registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000) });
  id = projectEntry(root).id;
});
afterEach(async () => {
  await d.close();
});

describe("adding a risk on the Risks page", () => {
  it("adds an open risk to the plan and tells the AI", async () => {
    const res = await post({ title: "  Prices feed goes down ", likelihood: "medium", impact: "high", mitigation: "Cache the last prices" });
    expect(res.status).toBe(200);
    const risks = agent.risks();
    expect(risks).toHaveLength(1);
    expect(risks[0]).toMatchObject({ title: "Prices feed goes down", likelihood: "medium", impact: "high", mitigation: "Cache the last prices", status: "open" });
    expect(JSON.stringify(agent.talk(PROJECT_TALK))).toContain("Prices feed goes down");
  });

  it("refuses a risk with no title or an unknown level", async () => {
    expect((await post({ title: " ", likelihood: "low", impact: "low" })).status).toBe(400);
    expect((await post({ title: "X", likelihood: "huge", impact: "low" })).status).toBe(400);
    expect(agent.risks()).toHaveLength(0);
  });

  it("is refused unless it comes from the dashboard's own page", async () => {
    expect((await post({ title: "X", likelihood: "low", impact: "low" }, { "x-progressor": "" })).status).toBe(403);
    expect(agent.risks()).toHaveLength(0);
  });
});
