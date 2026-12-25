// The helper limit counts the chats really at work in a project (an orchestrating chat plus its helper
// is one helper), and a rule for every project can carry the limit.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { addGlobalRule, globalFileFor, readGlobal, updateGlobalRule } from "../src/globalRules.js";
import { formatRules } from "../src/helperRules.js";
import { runHook } from "../src/hooks.js";
import { Project } from "../src/project.js";
import { helperLimit, limitFromWords } from "../src/roadmap.js";
import { defaultServersDir, listServers, type ServerRecord } from "../src/servers.js";
import { liveSessions } from "../src/liveSessions.js";
import { helperWarning } from "../src/statusText.js";
import { tempDir } from "./tmp.js";

const NOW = new Date("2026-11-27T10:00:00Z");
let root: string;
let registry: string;

const record = (pid: number, session: string, over: Partial<ServerRecord> = {}): ServerRecord => ({
  pid,
  kind: "session",
  root,
  session,
  version: "1.4.0",
  startedAt: "2026-11-27T09:00:00Z",
  beatAt: "2026-11-27T09:59:50Z",
  memory: 1,
  ...over,
});

beforeEach(() => {
  root = tempDir("progressor-limit-");
  registry = join(tempDir("progressor-reg-"), "projects.json");
});

describe("counting the subagents at work now", () => {
  const make = () => {
    const p = new Project({ root, session: { id: "s-a", pid: process.pid }, now: () => NOW });
    p.addGoal("Login", [{ title: "A" }, { title: "B" }]);
    p.claimGoal("login");
    return p;
  };

  it("never counts chats that are not subagent chats, however many are open", () => {
    const p = make();
    expect(p.helperLoad({ chats: [{ session: "s-a" }, { session: "s-b" }, { session: "s-c" }] }).busy).toBe(0);
    expect(p.helperLoad({ chats: [{ session: "s-a" }, { session: "s-h", worktree: "/w/t1", branch: "t1" }] }).busy).toBe(1);
  });

  it("counts a worktree chat once with the Task marked for the same branch", () => {
    const p = make();
    p.setTaskState("t1", "with a helper", "login", { helper: { branch: "a" } });
    p.setTaskState("t2", "with a helper", "login", { helper: { branch: "b" } });
    expect(p.helperLoad().busy).toBe(2);
    const load = p.helperLoad({ chats: [{ session: "s-h", worktree: "/w/a", branch: "a" }, { session: "s-i", helper: true, branch: "c" }] });
    expect(load.busy).toBe(3);
    expect(load.which).toEqual(["branch a", "branch b", "branch c"]);
  });

  it("counts a Task and its chat once when the app decorated the branch name it was given", () => {
    const p = make();
    p.setTaskState("t1", "with a helper", "login", { helper: { branch: "strategy-tester" } });
    p.setTaskState("t2", "with a helper", "login", { helper: { branch: "second-market" } });
    const chats = [
      { session: "s-h", worktree: "/w/strategy-tester-be32ac", branch: "claude/strategy-tester-be32ac" },
      { session: "s-i", worktree: "/w/second-market-8e606c", branch: "claude/second-market-8e606c" },
    ];
    const load = p.helperLoad({ chats });
    expect(load.busy).toBe(2);
    expect(load.which).toEqual(["branch strategy-tester", "branch second-market"]);
  });

  it("counts them once by the worktree folder too, whatever the branch is called", () => {
    const p = make();
    const folder = join(root, "wt", "one");
    p.setTaskState("t1", "with a helper", "login", { helper: { folder } });
    p.setTaskState("t2", "with a helper", "login", { helper: { branch: "planned-name", folder: join(root, "wt", "two") } });
    const chats = [
      { session: "s-h", worktree: folder, branch: "claude/busy-merkle-3b9632" },
      { session: "s-i", worktree: join(root, "wt", "two"), branch: "renamed" },
    ];
    expect(p.helperLoad({ chats }).busy).toBe(2);
  });

  it("still counts two chats whose names only look alike, and two chats of one Task's name", () => {
    const p = make();
    p.setTaskState("t1", "with a helper", "login", { helper: { branch: "market" } });
    expect(p.helperLoad({ chats: [{ session: "s-h", worktree: "/w/a", branch: "claude/second-market-8e606c" }] }).busy).toBe(2);
    const twins = [
      { session: "s-h", worktree: "/w/a", branch: "claude/market-aaaaa1" },
      { session: "s-i", worktree: "/w/b", branch: "claude/market-bbbbb2" },
    ];
    expect(p.helperLoad({ chats: twins }).busy).toBe(2);
    // the exact name is matched first, whichever order the chats come in
    expect(p.helperLoad({ chats: [...twins, { session: "s-j", worktree: "/w/c", branch: "market" }] }).busy).toBe(3);
  });

  it("leaves out a chat not seen for minutes and Tasks of Goals that are done", () => {
    const p = make();
    expect(p.helperLoad({ chats: [{ session: "s-h", worktree: "/w", seen: "2026-11-27T09:30:00Z" }] }).busy).toBe(0);
    p.setTaskState("t1", "with a helper", "login", { helper: { branch: "a" } });
    expect(p.helperLoad().busy).toBe(1);
    const roadmap = p.roadmap();
    roadmap.setGoalStatus("login", "done");
    (p as unknown as { saveRoadmap(r: unknown): void }).saveRoadmap(roadmap);
    expect(p.helperLoad().busy).toBe(0);
  });

  it("gives the same count to the hook, get_status and the dashboard (they all ask helperLoad with the live chats)", async () => {
    const p = make();
    addGlobalRule(globalFileFor(registry), "Only one helper session may work at a time", true, 1);
    const dir = defaultServersDir(registry);
    mkdirSync(dir, { recursive: true });
    const put = (r: ServerRecord) => writeFileSync(join(dir, `${r.pid}.json`), JSON.stringify(r));
    put(record(11, "s-a"));
    put(record(12, "s-b"));
    put(record(13, "s-h", { worktree: join(dirname(root), "w1"), branch: "t1-x" }));
    put(record(14, "s-i", { worktree: join(dirname(root), "w2"), branch: "t2-y" }));
    const hook = runHook({ event: "prompt", input: JSON.stringify({ cwd: root, hook_event_name: "UserPromptSubmit" }), env: { PROGRESSOR_REGISTRY: registry }, isAlive: () => true, now: () => NOW });
    const sessions = liveSessions(p, listServers(dir, { isAlive: () => true, now: () => NOW }));
    const rules = readGlobal(globalFileFor(registry)).rules;
    const text = helperWarning(p, { chats: sessions, global: rules })[0]!;
    expect(hook).toMatch(/2 subagents are at work \(branch t1-x; branch t2-y\), over the subagent limit of 1/);
    expect(text).toMatch(/2 subagents are at work \(branch t1-x; branch t2-y\)/);
    expect(p.helperLoad({ chats: sessions }).busy).toBe(2);
  });
});

describe("the limit", () => {
  it("takes the limit from a rule for every project, unless the project sets its own, higher or lower", () => {
    const file = globalFileFor(registry);
    const g = addGlobalRule(file, "Only one helper session may work at a time", true, 1);
    expect(g).toMatchObject({ id: "g1", helpersAtOnce: 1 });
    expect(readGlobal(file).rules[0]).toMatchObject({ id: "g1", hard: true, helpersAtOnce: 1 });
    const p = new Project({ root, session: { id: "s-a", pid: process.pid } });
    const load = () => p.helperLoad({ global: readGlobal(file).rules });
    expect(load()).toMatchObject({ limit: 1, rule: { id: "g1" } });
    p.addStandingInstruction("Two helpers at most", false, 2);
    expect(load()).toMatchObject({ limit: 2, rule: { id: "s1" } });
    const brief = formatRules(p.roadmap().standingInstructions, readGlobal(file));
    expect(brief).toMatch(/at most 2 subagent agents.*replaces the global limit of 1/);
    // Without a number or words for it any more, the global limit holds again.
    p.updateStandingInstruction("s1", { text: "Be brief", helpersAtOnce: 0 });
    expect(load()).toMatchObject({ limit: 1, rule: { id: "g1" } });
    expect(formatRules(p.roadmap().standingInstructions, readGlobal(file))).toMatch(/at most 1 subagent agents/);
    // The limit can be set on a rule already there, and taken off with 0.
    expect(updateGlobalRule(file, "g1", { helpersAtOnce: 3 })).toMatchObject({ helpersAtOnce: 3 });
    expect(updateGlobalRule(file, "g1", { helpersAtOnce: 0 })?.helpersAtOnce).toBeUndefined();
  });
});

describe("a limit said only in the rule's words", () => {
  const g1 = "Only one helper session may work at a time, in every project. The main session orchestrates (brief, review, test, merge) and may also do tasks itself at the same time.";

  it("reads the number from words like \"only one helper at a time\"", () => {
    expect(limitFromWords(g1)).toBe(1);
    expect(limitFromWords("At most 2 helpers")).toBe(2);
    expect(limitFromWords("No more than three helper agents in parallel")).toBe(3);
    expect(limitFromWords("Run up to four helpers at once")).toBe(4);
    expect(limitFromWords("Only one subagent at a time")).toBe(1);
    expect(limitFromWords("At most 2 subagents in parallel")).toBe(2);
    expect(limitFromWords("Helpers must write tests first")).toBeUndefined();
    expect(limitFromWords("Give each helper one step")).toBeUndefined();
    expect(limitFromWords("Two helpers reviewed it")).toBeUndefined();
  });

  it("uses it when the rule sets no number, here and for every project", () => {
    const file = globalFileFor(registry);
    addGlobalRule(file, g1, true);
    const p = new Project({ root, session: { id: "s-a", pid: process.pid } });
    const load = p.helperLoad({ global: readGlobal(file).rules });
    expect(load.limit).toBe(1);
    expect(load.rule?.id).toBe("g1");
    p.addStandingInstruction("At most 2 helpers at once");
    expect(helperLimit(p.roadmap().standingInstructions)?.limit).toBe(2);
    // A number set on the rule wins over its words.
    updateGlobalRule(file, "g1", { helpersAtOnce: 3 });
    expect(p.helperLoad({ global: readGlobal(file).rules }).limit).toBe(2);
  });
});

describe("the per-message warning", () => {
  it("says so while more chats are at work than the limit allows", () => {
    const p = new Project({ root, session: { id: "s-a", pid: process.pid } });
    p.addGoal("Login", [{ title: "A" }]);
    p.claimGoal("login");
    addGlobalRule(globalFileFor(registry), "Only one helper session may work at a time", true, 1);
    const dir = defaultServersDir(registry);
    mkdirSync(dir, { recursive: true });
    const put = (r: ServerRecord) => writeFileSync(join(dir, `${r.pid}.json`), JSON.stringify(r));
    const prompt = () =>
      runHook({
        event: "prompt",
        input: JSON.stringify({ cwd: root, hook_event_name: "UserPromptSubmit" }),
        env: { PROGRESSOR_REGISTRY: registry },
        isAlive: () => true,
        now: () => NOW,
      });
    put(record(11, "s-a"));
    put(record(12, "s-h", { worktree: join(dirname(root), "w1"), branch: "t1-x" }));
    expect(prompt()).not.toMatch(/helper limit/);
    put(record(13, "s-i", { worktree: join(dirname(root), "w2"), branch: "t2-y" }));
    expect(prompt()).toMatch(/2 subagents are at work \(branch t1-x; branch t2-y\), over the subagent limit of 1 \(g1\): hand out no more until one comes back\./);
  });
});
