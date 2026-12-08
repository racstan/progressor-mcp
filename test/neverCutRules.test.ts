// The text the AI gets at session start never loses a hard rule: hard rules and Important context come
// first, and decisions, notes, other goals and the other rules each get their own limit with a
// "more in get_status" line instead of the tail being cut. When that text already gave the rules,
// the chat's first get_status doesn't send them again.
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it } from "vitest";
import { addGlobalRule, globalFileFor, setGlobalContext } from "../src/globalRules.js";
import { MAX_CONTEXT, runHook, sessionStatus } from "../src/hooks.js";
import { applyChanges, launchFor, planInit } from "../src/init.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { tempDir } from "./tmp.js";

let root: string;
let registry: string;
const NOW = new Date("2026-12-08T10:00:00.000Z");

beforeEach(() => {
  root = tempDir("progressor-nevercut-");
  registry = join(tempDir("progressor-reg-"), "registry.json");
});

const agent = () => new Project({ root, session: { id: "s-a", pid: 100 }, isAlive: (p) => p === 100, now: () => NOW });
const reader = () => new Project({ root, session: { id: "hook", pid: 1 }, isAlive: (p) => p === 100, now: () => NOW });
const hook = (now = NOW) =>
  runHook({
    event: "session-start",
    input: JSON.stringify({ session_id: "abc", cwd: root, hook_event_name: "SessionStart", source: "startup" }),
    env: { PROGRESSOR_REGISTRY: registry },
    isAlive: (p) => p === 100,
    canRun: () => true,
    now: () => now,
  });

const words = (n: number, tag: string) => `${tag} ${"lorem ipsum dolor sit amet ".repeat(n)}`.trim();

const HARD = ["Never push without the Developer's OK", "Never touch the private branch", "Never delete the plan", "Never skip the tests", "Never publish a release by yourself"];

/** A project with far more than fits: many rules, decisions, notes, goals, and the longest contexts allowed. */
function hugeProject(): Project {
  const a = agent();
  a.addGoal("Main work", [{ title: "First step", summary: "Do the first thing." }, { title: "Second step" }]);
  a.claimGoal("main-work");
  a.startTask("t1");
  for (let i = 1; i <= 40; i++) a.addDecision(words(6, `decision-${i}`));
  for (let i = 1; i <= 40; i++) a.addNote("main-work", words(6, `note-${i}`));
  for (let i = 1; i <= 30; i++) a.addStandingInstruction(words(8, `soft-rule-${i}`));
  // Hard rules added last, so a cut tail would lose them first.
  for (const h of HARD) a.addStandingInstruction(h, true);
  a.setContext(words(140, "project-context").slice(0, 3990));
  for (let i = 1; i <= 60; i++) a.addGoal(words(3, `planned-goal-${i}`), []);
  const g = globalFileFor(registry);
  for (let i = 1; i <= 15; i++) addGlobalRule(g, words(8, `global-soft-${i}`), false);
  addGlobalRule(g, "Only one helper session may work at a time", true);
  setGlobalContext(g, "computer", words(140, "computer-context").slice(0, 3990));
  setGlobalContext(g, "me", words(140, "me-context").slice(0, 3990));
  return a;
}

describe("the session-start text of a very large project", () => {
  it("keeps every hard rule, fits Claude Code's limit and never cuts the tail", () => {
    hugeProject();
    const out = hook();
    expect(out.length).toBeLessThanOrEqual(MAX_CONTEXT);
    for (const h of HARD) expect(out).toContain(h);
    expect(out).toMatch(/HARD RULE g\d+: Only one helper session may work at a time/);
    expect(out).not.toMatch(/cut short/);
    expect(out).toMatch(/more in get_status/);
    // The closing line is still there: nothing was cut from the end.
    expect(out).toMatch(/Declare a Detour \(start_detour\) before doing anything that isn't the current Task\.$/);
  });

  it("puts the hard rules and Important context before the goal's status", () => {
    hugeProject();
    const out = hook();
    const goal = out.indexOf("Goal: Main work");
    expect(goal).toBeGreaterThan(0);
    for (const h of HARD) expect(out.indexOf(h)).toBeLessThan(goal);
    expect(out.indexOf("Important context:")).toBeGreaterThan(-1);
    expect(out.indexOf("Important context:")).toBeLessThan(goal);
  });

  it("also keeps every hard rule when no goal is being worked on", () => {
    hugeProject().releaseGoal();
    const out = hook();
    expect(out.length).toBeLessThanOrEqual(MAX_CONTEXT);
    for (const h of HARD) expect(out).toContain(h);
    expect(out).toContain("No Goal is being worked on");
    expect(out).toMatch(/Planned: .*more in get_status/);
  });
});

describe("each part has its own limit", () => {
  it("decisions and notes stop at their limit with how many more there are", () => {
    const a = agent();
    a.addGoal("Main work", [{ title: "First step" }]);
    a.claimGoal("main-work");
    for (let i = 1; i <= 40; i++) a.addDecision(words(6, `decision-${i}`));
    for (let i = 1; i <= 40; i++) a.addNote("main-work", words(6, `note-${i}`));
    const text = sessionStatus(reader().overview())!;
    const decisions = text.split("\n").find((l) => l.startsWith("Decisions: "))!;
    const notes = text.split("\n").find((l) => l.startsWith("Notes: "))!;
    expect(decisions).toContain("c1 decision-1");
    expect(decisions).toMatch(/; \d+ more in get_status$/);
    expect(decisions.length).toBeLessThanOrEqual(1500);
    expect(notes).toContain("n1 note-1");
    expect(notes).toMatch(/; \d+ more in get_status$/);
    expect(notes.length).toBeLessThanOrEqual(1200);
  });

  it("the list of planned goals stops at its limit", () => {
    const a = agent();
    for (let i = 1; i <= 60; i++) a.addGoal(words(3, `planned-goal-${i}`), []);
    const text = sessionStatus(reader().overview())!;
    const planned = text.split("\n").find((l) => l.startsWith("Planned: "))!;
    expect(planned).toContain("planned-goal-1 ");
    expect(planned).toMatch(/; \d+ more in get_status$/);
    expect(planned.length).toBeLessThanOrEqual(1500);
  });

  it("a small project is shown in full, with no 'more' lines", () => {
    const a = agent();
    a.addGoal("Main work", [{ title: "First step" }]);
    a.claimGoal("main-work");
    a.addDecision("Keep the old cookie name");
    a.addStandingInstruction("Write tests first");
    expect(sessionStatus(reader().overview())).not.toMatch(/more in get_status/);
  });
});

// A huge plan takes a few seconds under a full parallel run, past the 5 s default.
describe("get_status after the session-start hook", { timeout: 30_000 }, () => {
  async function connect(app: string) {
    const p = agent();
    const server = createServer(p, { registryFile: registry, settingsFile: join(tempDir("progressor-settings-"), "settings.json"), claudeHome: tempDir("progressor-home-") });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: app, version: "1" });
    await client.connect(b);
    return async (name: string, args: Record<string, unknown> = {}) => {
      const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[] };
      return r.content.map((c) => c.text).join("\n");
    };
  }

  function smallProject() {
    const a = agent();
    a.addGoal("Login", [{ title: "Route" }]);
    a.addStandingInstruction("Write tests first");
    a.addStandingInstruction("Never push", true);
    a.setContext("A web app in TypeScript.");
    applyChanges(planInit(root, launchFor({ viaNpx: false, platform: "linux" }), { server: false }));
  }

  it("answers briefly when the hook already gave the rules and context", async () => {
    smallProject();
    const call = await connect("claude-code");
    hook(new Date());
    const first = await call("get_status");
    expect(first).not.toContain("Write tests first");
    expect(first).not.toContain("A web app in TypeScript.");
    expect(first).toMatch(/given at the start of this chat/);
    expect(first).toContain("Login");
    expect(await call("get_status", { full: true })).toContain("- s1 Write tests first");
  });

  it("sends them in full when they changed after the hook gave them", async () => {
    smallProject();
    const call = await connect("claude-code");
    hook(new Date());
    agent().addStandingInstruction("Use British English");
    const first = await call("get_status");
    expect(first).toContain("Use British English");
    expect(first).toContain("- s1 Write tests first");
  });

  it("sends them in full when the hook ran long before this chat began", async () => {
    smallProject();
    hook(new Date(Date.now() - 3 * 3_600_000));
    const call = await connect("claude-code");
    expect(await call("get_status")).toContain("- s1 Write tests first");
  });

  it("sends them in full in apps without the hook", async () => {
    smallProject();
    const call = await connect("cursor");
    hook(new Date());
    expect(await call("get_status")).toContain("- s1 Write tests first");
  });

  it("sends them in full when the hook had to shorten the rules", async () => {
    hugeProject();
    applyChanges(planInit(root, launchFor({ viaNpx: false, platform: "linux" }), { server: false }));
    const call = await connect("claude-code");
    hook(new Date());
    expect(await call("get_status")).toContain("soft-rule-30");
  });
});

