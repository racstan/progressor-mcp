import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CiDeps } from "../src/ci.js";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

const fakeCi: CiDeps = {
  async run(cmd, args) {
    const a = `${cmd} ${args.join(" ")}`;
    if (a === "gh --version") return "gh version 2.62.0 (x)\n";
    if (a === "gh auth status") return "  ✓ Logged in to github.com account me (keyring)\n  - Token: gho_secret\n";
    if (a === "git remote -v") return "origin\thttps://github.com/me/app.git (fetch)\n";
    return undefined;
  },
  fetchJson: async () => undefined,
  now: () => Date.now(),
};

let dash: Dashboard | undefined;
afterEach(async () => {
  await dash?.close();
  dash = undefined;
});

describe("POST /api/github/check", () => {
  it("answers what gh and the remote show, with no token, and only to the dashboard's own page", async () => {
    const project = new Project({ root: tempDir("progressor-gh-"), session: { id: "s", pid: process.pid } });
    dash = await startDashboard({ project, registryFile: join(tempDir("progressor-registry-"), "projects.json"), port: 20000 + Math.floor(Math.random() * 20000), ciDeps: fakeCi });
    const url = new URL("/api/github/check", dash.url);
    const refused = await fetch(url, { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    const res = await fetch(url, { method: "POST", body: JSON.stringify({ project: dash.project!.id }), headers: { "content-type": "application/json", "x-progressor": "github", origin: new URL(dash.url).origin } });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain("gho_");
    expect(JSON.parse(text)).toMatchObject({ installed: true, signedIn: true, account: "me", ready: true, remote: { state: "github", repo: "me/app" } });
  });
});
