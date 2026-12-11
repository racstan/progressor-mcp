// Settings › Share with your team on the dashboard (routes/sharing.ts): reads and switches a project's sharing.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { projectEntry } from "../src/dashboard/registry.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

let d: Dashboard;
let id: string;
let root: string;
let settingsFile: string;

const call = (method: string, body: unknown = {}, headers: Record<string, string> = { "x-progressor": "sharing" }) =>
  fetch(new URL(`/api/projects/${id}/sharing`, d.url), {
    method,
    headers: { origin: new URL(d.url).origin, "content-type": "application/json", ...(method === "POST" ? headers : {}) },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });

beforeEach(async () => {
  root = tempDir("progressor-sharing-route-");
  const agent = new Project({ root, session: { id: "s-a", pid: process.pid } });
  agent.addGoal("Dark mode", [{ title: "Add the switch" }]);
  const registry = join(tempDir("progressor-registry-"), "projects.json");
  settingsFile = join(tempDir("progressor-set-"), "settings.json");
  d = await startDashboard({ project: agent, registryFile: registry, settingsFile, port: 20000 + Math.floor(Math.random() * 20000) });
  id = projectEntry(root).id;
});
afterEach(async () => {
  await d.close();
});

describe("the sharing endpoints", () => {
  it("say a new plan is private, and switch it to shared and back", async () => {
    expect(await (await call("GET")).json()).toMatchObject({ sharing: "private", on: true });
    const shared = await call("POST", { shared: true });
    expect(shared.status).toBe(200);
    expect(await shared.json()).toMatchObject({ sharing: "shared" });
    expect(readFileSync(join(root, ".progressor/.gitignore"), "utf8")).not.toMatch(/^\*$/m);
    expect(await (await call("POST", { shared: false })).json()).toMatchObject({ sharing: "private" });
    expect(readFileSync(join(root, ".progressor/.gitignore"), "utf8")).toMatch(/^\*$/m);
  });

  it("only takes a change from the dashboard's own page", async () => {
    expect((await call("POST", { shared: true }, {})).status).toBe(403);
  });

  it("refuses a change while the feature is switched off", async () => {
    writeFileSync(settingsFile, JSON.stringify({ features: { sharing: false } }));
    expect(await (await call("GET")).json()).toMatchObject({ on: false });
    const r = await call("POST", { shared: true });
    expect(r.status).toBe(400);
    expect(readFileSync(join(root, ".progressor/.gitignore"), "utf8")).toMatch(/^\*$/m);
  });

  it("wants a yes or no", async () => {
    expect((await call("POST", { shared: "maybe" })).status).toBe(400);
  });
});
