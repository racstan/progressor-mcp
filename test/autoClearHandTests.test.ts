// The AI clears waiting hand tests by itself: a Settings switch and a number of days (settings.ts
// "handTests"), the overdue list in get_status and the per-message reminder (untried.ts, hooks.ts), and
// hand tests marked as needing the Developer, which are never handed to the AI.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it } from "vitest";
import { promptReminder, runHook } from "../src/hooks.js";
import { parsePlanFile } from "../src/planFile.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { SETTINGS_DEFAULTS, readSettings, writeSettings } from "../src/settings.js";
import { overdueForAI, overdueLine } from "../src/untried.js";
import { tempDir } from "./tmp.js";

const DAY = 86_400_000;
const NOW = new Date("2026-12-11T10:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY).toISOString();

describe("the setting", () => {
  it("is on by default, after 3 days", () => {
    expect(SETTINGS_DEFAULTS.handTests).toEqual({ autoTry: true, afterDays: 3 });
    expect(readSettings(join(tempDir("progressor-set-"), "settings.json")).handTests).toEqual({ autoTry: true, afterDays: 3 });
  });

  it("saves a switch and a whole number of days of at least 1", () => {
    const file = join(tempDir("progressor-set-"), "settings.json");
    expect(writeSettings(file, "handTests", { autoTry: false, afterDays: 7 }).handTests).toEqual({ autoTry: false, afterDays: 7 });
    expect(() => writeSettings(file, "handTests", { afterDays: 0 })).toThrow(/afterDays/);
    expect(() => writeSettings(file, "handTests", { afterDays: 1.5 })).toThrow(/afterDays/);
  });
});

describe("which waiting hand tests are overdue", () => {
  const t = (goal: string, id: string, days?: number, needsDeveloper = false) => ({
    goal,
    id,
    text: `Try ${goal} ${id}`,
    ...(days !== undefined ? { at: daysAgo(days) } : {}),
    needsDeveloper,
  });

  it("takes those untried for more than the days given, oldest first, and an undated one as old", () => {
    const list = [t("a", "h1", 2), t("a", "h2", 5), t("b", "h1", 4), t("c", "h1")];
    expect(overdueForAI(list, 3, NOW).map((x) => `${x.goal}/${x.id}`)).toEqual(["c/h1", "a/h2", "b/h1"]);
  });

  it("never hands the AI one that needs the Developer", () => {
    expect(overdueForAI([t("a", "h1", 9, true), t("a", "h2", 9)], 3, NOW).map((x) => x.id)).toEqual(["h2"]);
  });

  it("says nothing when none is overdue", () => {
    expect(overdueLine([], 3, NOW)).toBeUndefined();
  });

  it("lists each overdue test with its goal, id and age, and asks the AI to try and mark them", () => {
    const line = overdueLine(overdueForAI([t("login", "h2", 5)], 3, NOW), 3, NOW)!;
    expect(line).toContain('login/h2 "Try login h2" (5 days ago)');
    expect(line).toMatch(/more than 3 days/);
    expect(line).toMatch(/save_hand_test/);
    expect(line).toMatch(/needs_developer/);
  });

  it("names at most five and counts the rest", () => {
    const many = Array.from({ length: 8 }, (_, i) => t("g", `h${i + 1}`, 10 + i));
    const line = overdueLine(overdueForAI(many, 3, NOW), 3, NOW)!;
    expect(line.match(/g\/h\d/g)).toHaveLength(5);
    expect(line).toContain("and 3 more");
  });
});

describe("a hand test that needs the Developer", () => {
  let root: string;
  let clock: Date;
  let agent: Project;
  beforeEach(() => {
    root = tempDir("progressor-needs-");
    clock = new Date(NOW.getTime() - 10 * DAY);
    agent = new Project({ root, session: { id: "s-a", pid: process.pid }, now: () => clock });
    agent.addGoal("Login", [{ title: "Add the route" }]);
    agent.claimGoal("login");
    agent.addHandTest("Sign in with your real Google account");
    agent.addHandTest("Open the login page in the browser pane");
    agent.releaseGoal("login");
    clock = NOW;
  });

  it("is saved in the plan file and read back", () => {
    const h = agent.setHandTestNeedsDeveloper("login", "h1", true);
    expect(h.needsDeveloper).toBe(true);
    const text = readFileSync(join(root, ".progressor/goals/login.md"), "utf8");
    expect(text).toContain("  - needs: the Developer");
    expect(parsePlanFile(text, "login").handTest("h1")?.needsDeveloper).toBe(true);
    expect(parsePlanFile(text, "login").handTest("h2")?.needsDeveloper).toBe(false);
    expect(agent.setHandTestNeedsDeveloper("login", "h1", false).needsDeveloper).toBe(false);
    expect(readFileSync(join(root, ".progressor/goals/login.md"), "utf8")).not.toContain("needs:");
  });

  it("works on a goal nobody holds, and the backlog says so", () => {
    agent.setHandTestNeedsDeveloper("login", "h1", true);
    const tests = agent.untriedBacklog().find((g) => g.id === "login")!.tests;
    expect(tests.map((x) => [x.id, x.needsDeveloper])).toEqual([
      ["h1", true],
      ["h2", false],
    ]);
  });

  it("is left out of the overdue list the project gives", () => {
    agent.setHandTestNeedsDeveloper("login", "h1", true);
    expect(agent.overdueHandTests(3).map((x) => x.id)).toEqual(["h2"]);
    expect(agent.overdueHandTests(30)).toEqual([]);
  });
});

describe("the AI is told", () => {
  let root: string;
  let settingsFile: string;
  let registryFile: string;
  let clock: Date;
  let agent: Project;
  let client: Client;
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return { text: r.content.map((c) => c.text).join("\n"), isError: r.isError ?? false };
  };

  beforeEach(async () => {
    root = tempDir("progressor-overdue-");
    const dir = tempDir("progressor-reg-");
    registryFile = join(dir, "registry.json");
    settingsFile = join(dir, "settings.json");
    clock = new Date(NOW.getTime() - 5 * DAY);
    agent = new Project({ root, session: { id: "s-a", pid: process.pid }, now: () => clock });
    agent.addGoal("Login", [{ title: "Add the route" }]);
    agent.claimGoal("login");
    agent.addHandTest("Open the login page in the browser pane");
    agent.addHandTest("Sign in on your phone");
    agent.releaseGoal("login");
    clock = NOW;
    const server = createServer(agent, { settingsFile, registryFile });
    const [c, s] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test", version: "0" });
    await Promise.all([server.connect(s), client.connect(c)]);
  });

  it("in get_status, while the switch is on", async () => {
    const on = await call("get_status");
    expect(on.text).toContain('login/h1 "Open the login page in the browser pane" (5 days ago)');
    writeSettings(settingsFile, "handTests", { autoTry: false });
    expect((await call("get_status")).text).not.toContain("login/h1");
  });

  it("after the days chosen, not before", async () => {
    writeSettings(settingsFile, "handTests", { afterDays: 7 });
    expect((await call("get_status")).text).not.toContain("login/h1");
  });

  it("and save_hand_test marks one as needing the Developer on a goal nobody holds, which then is not listed", async () => {
    const r = await call("save_hand_test", { goal: "login", id: "h2", needs_developer: true });
    expect(r.isError).toBe(false);
    expect(r.text).toMatch(/needs the Developer/);
    const status = (await call("get_status")).text;
    expect(status).toContain("login/h1");
    expect(status).not.toContain("login/h2");
  });

  it("and a new hand test can be saved as needing the Developer at once", async () => {
    agent.claimGoal("login");
    await call("save_hand_test", { text: "Pay with your real card", needs_developer: true });
    expect(agent.plan("login").handTest("h3")?.needsDeveloper).toBe(true);
  });

  it("in the per-message reminder, while the switch is on", () => {
    const hook = () =>
      runHook({ event: "prompt", input: JSON.stringify({ cwd: root, session_id: "chat-1" }), env: { PROGRESSOR_REGISTRY: registryFile }, now: () => NOW, canRun: () => true });
    expect(hook()).toContain("login/h1");
    writeSettings(settingsFile, "handTests", { autoTry: false });
    expect(runHook({ event: "prompt", input: JSON.stringify({ cwd: root, session_id: "chat-2" }), env: { PROGRESSOR_REGISTRY: registryFile }, now: () => NOW, canRun: () => true })).not.toContain("login/h1");
  });

  it("in a project set up before the feature: settings with no manual-test section, a test with no date", async () => {
    writeFileSync(settingsFile, JSON.stringify({ archive: { enabled: true, afterDays: 30 } }));
    const planPath = join(root, ".progressor", "goals", "login.md");
    const text = readFileSync(planPath, "utf8");
    const undated = text.replace(/(Open the login page in the browser pane[^\n]*\n(?:  - (?!added)[^\n]*\n)*)  - added: [^\n]*\n/, "$1");
    expect(undated).not.toBe(text);
    writeFileSync(planPath, undated);
    expect((await call("get_status")).text).toContain('login/h1 "Open the login page in the browser pane"');
    expect(runHook({ event: "prompt", input: JSON.stringify({ cwd: root, session_id: "chat-3" }), env: { PROGRESSOR_REGISTRY: registryFile }, now: () => NOW, canRun: () => true })).toContain("login/h1");
  });

  it("promptReminder adds the overdue line even when no goal is being worked on", () => {
    const reader = new Project({ root, session: { id: "hook", pid: 1 }, now: () => NOW });
    expect(promptReminder(reader.overview(), NOW, "OVERDUE LINE")).toContain("OVERDUE LINE");
    expect(promptReminder(reader.overview(), NOW)).toBeUndefined();
  });
});
