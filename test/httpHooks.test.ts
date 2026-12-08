// Hooks without a Node process each (memory rule s11): Claude Code posts the prompt and stop hooks to
// the shared process (http hooks), which answers what `progressor-mcp hook` used to print.
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startDashboard } from "../src/dashboard/http.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

let registry: string;
let dash: Awaited<ReturnType<typeof startDashboard>> | undefined;

beforeEach(async () => {
  registry = join(tempDir("progressor-registry-"), "projects.json");
  dash = await startDashboard({ registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000) });
});
afterEach(async () => {
  await dash?.close();
  dash = undefined;
});

const hook = (event: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`http://127.0.0.1:${dash!.port}/hook/${event}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

function projectWithGoal(): string {
  const root = tempDir("progressor-hooked-");
  const p = new Project({ root, session: { id: "s-aaaaaa", pid: process.pid } });
  p.addGoal("Hooked goal", [{ title: "A step", estimate: 60 }], { id: "g" });
  p.claimGoal("g");
  return root;
}

describe("http hooks", () => {
  it("answers the prompt hook with the reminder, as context for the AI", async () => {
    const root = projectWithGoal();
    const res = await hook("prompt", { hook_event_name: "UserPromptSubmit", cwd: root, session_id: "chat-1", prompt: "hi" });
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out.hookSpecificOutput.hookEventName).toBe("UserPromptSubmit");
    expect(out.hookSpecificOutput.additionalContext).toContain("Goal: Hooked goal");
  });

  it("says nothing for the stop hook, and nothing for a folder without a plan", async () => {
    const root = projectWithGoal();
    expect(await (await hook("stop", { hook_event_name: "Stop", cwd: root, session_id: "chat-1" })).json()).toEqual({});
    expect(await (await hook("prompt", { hook_event_name: "UserPromptSubmit", cwd: tempDir("progressor-noplan-"), session_id: "x" })).json()).toEqual({});
  });

  it("refuses web pages, unknown hooks and unreadable bodies", async () => {
    const root = projectWithGoal();
    expect((await hook("prompt", { cwd: root }, { origin: "http://evil.example" })).status).toBe(403);
    expect((await hook("nonsense", { cwd: root })).status).toBe(404);
    const bad = await fetch(`http://127.0.0.1:${dash!.port}/hook/prompt`, { method: "POST", body: "{not json" });
    expect(await bad.json()).toEqual({});
  });
});
