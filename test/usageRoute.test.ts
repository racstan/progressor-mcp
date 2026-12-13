import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { FEATURES, pagesOff } from "../src/features.js";
import { Project } from "../src/project.js";
import { writeSettings } from "../src/settings.js";
import { tempDir } from "./tmp.js";

let dash: Dashboard | undefined;
afterEach(async () => {
  await dash?.close();
  dash = undefined;
  delete process.env.PROGRESSOR_USAGE_LOGS;
  delete process.env.PROGRESSOR_SETTINGS;
});

describe("the AI usage page's data", () => {
  it("reads the logs on this computer, and nothing when the feature is off", async () => {
    const logs = tempDir("progressor-logs-");
    mkdirSync(join(logs, "C--Code-App"));
    const at = new Date().toISOString();
    writeFileSync(join(logs, "C--Code-App", "a.jsonl"), JSON.stringify({ type: "assistant", timestamp: at, message: { id: "m", model: "claude-sonnet-4-5", usage: { input_tokens: 1_000_000, output_tokens: 0 } } }) + "\n");
    process.env.PROGRESSOR_USAGE_LOGS = logs;
    const settings = join(tempDir("progressor-set-"), "settings.json");
    process.env.PROGRESSOR_SETTINGS = settings;
    const project = new Project({ root: tempDir("progressor-usage-route-"), session: { id: "s", pid: process.pid } });
    dash = await startDashboard({ project, registryFile: join(tempDir("progressor-reg-"), "projects.json"), port: 20000 + Math.floor(Math.random() * 20000) });
    const get = async () => (await fetch(new URL("/api/usage", dash!.url))).json() as Promise<any>;
    const v = await get();
    expect(v.today.tokens).toBe(1_000_000);
    expect(v.today.cost).toBeCloseTo(3);
    expect(v.byFolder.month[0].tokens).toBe(1_000_000);
    writeSettings(settings, "features", { usage: false });
    expect(await get()).toEqual({ off: true });
  });

  it("is a feature of its own that hides its page when off", () => {
    expect(FEATURES.find((f) => f.id === "usage")?.pages).toEqual(["usage"]);
    expect(pagesOff({ usage: false })).toContain("usage");
  });
});
