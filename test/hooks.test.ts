import { beforeEach, describe, expect, it } from "vitest";
import { MAX_CONTEXT, promptReminder, runHook, sessionStatus } from "../src/hooks.js";
import { Project } from "../src/project.js";
import { mkdirSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "./tmp.js";

let root: string;
const alive = new Set<number>();
const NOW = new Date("2026-10-18T15:00:00.000Z");

function session(id: string, pid: number): Project {
  alive.add(pid);
  return new Project({ root, session: { id, pid }, isAlive: (p) => alive.has(p), now: () => NOW });
}

/** What a hook sees: no Session of its own, just the files. */
const reader = () => new Project({ root, session: { id: "hook", pid: 1 }, isAlive: (p) => alive.has(p), now: () => NOW });

/** Dates every Plan File as last changed this many minutes before NOW, so the reminder's age is the same on every run. */
function touch(minutesAgo: number) {
  const dir = join(root, ".progressor", "goals");
  const when = new Date(NOW.getTime() - minutesAgo * 60_000);
  for (const f of readdirSync(dir)) utimesSync(join(dir, f), when, when);
}

const remind = (minutesAgo = 0) => {
  touch(minutesAgo);
  return promptReminder(reader().overview(), NOW);
};

beforeEach(() => {
  root = tempDir("progressor-");
  alive.clear();
});

function oauthInProgress(agent = session("s-a", 100)): Project {
  agent.addGoal("Ship OAuth login", [
    { title: "Add the /login route" },
    { title: "Fix callback redirect loop", summary: "Only set the session cookie after token exchange." },
    { title: "End-to-end tests" },
  ]);
  agent.claimGoal("ship-oauth-login");
  agent.startTask("t1");
  agent.completeTask("t1");
  agent.startTask("t2");
  return agent;
}

describe("Project.overview", () => {
  it("splits started Goals into active (held by a running Session) and paused", () => {
    const a = oauthInProgress();
    a.addStandingInstruction("Ask me before recalibrating");
    const b = session("s-b", 200);
    b.addGoal("Billing page", [{ title: "Checkout flow" }]);
    b.claimGoal("billing-page");
    b.addGoal("Rate limiting", [{ title: "Pick a strategy" }]);
    alive.delete(200); // Session b's process has ended without releasing its Claim

    const o = reader().overview();
    expect(o.active.map((s) => s.goal?.id)).toEqual(["ship-oauth-login"]);
    expect(o.active[0]?.currentTask?.id).toBe("t2");
    expect(o.paused.map((s) => s.goal?.id)).toEqual(["billing-page"]);
    expect(o.planned.map((g) => g.id)).toEqual(["rate-limiting"]);
    expect(o.standingInstructions.map((i) => i.text)).toEqual(["Ask me before recalibrating"]);
  });
});

describe("sessionStatus", () => {
  it("says nothing for a project that doesn't use Progressor", () => {
    expect(sessionStatus(reader().overview())).toBeUndefined();
  });

  it("gives the full status of the one Goal being worked on", () => {
    const a = oauthInProgress();
    a.addStandingInstruction("Ask me before recalibrating");
    a.startDetour("Fix flaky CI test", "CI blocks every push");
    expect(sessionStatus(reader().overview())).toBe(
      [
        "[Progressor] The plan for this project, kept in .progressor/ by the progressor MCP server:",
        "Project rules: s1 Ask me before recalibrating",
        "Goal: Ship OAuth login (progressor://ship-oauth-login), 1 of 3 Tasks done",
        "Current Task: t2 Fix callback redirect loop (.progressor/goals/ship-oauth-login.md:10)",
        "  Summary: Only set the session cookie after token exchange.",
        "Open Detour: d1 Fix flaky CI test, branched from t2. Reason: CI blocks every push",
        "Next Task: t3 End-to-end tests",
        "Call get_status before you start. Declare a Detour (start_detour) before doing anything that isn't the current Task.",
      ].join("\n"),
    );
  });

  it("lists hard rules first and marks them", () => {
    const a = oauthInProgress();
    a.addStandingInstruction("Ask me before recalibrating");
    a.addStandingInstruction("Never commit secrets", true);
    expect(sessionStatus(reader().overview())).toContain(
      "Project rules: HARD RULE s2: Never commit secrets; s1 Ask me before recalibrating",
    );
  });

  it("lists every Goal in progress when several Sessions are working", () => {
    oauthInProgress();
    const b = session("s-b", 200);
    b.addGoal("Billing page", [{ title: "Checkout flow" }]);
    b.claimGoal("billing-page");
    const text = sessionStatus(reader().overview()) ?? "";
    expect(text).toContain("2 Goals are being worked on in this project:");
    expect(text).toContain("- Ship OAuth login: t2 Fix callback redirect loop; next t3 End-to-end tests");
    expect(text).toContain("- Billing page: no Task started; next t1 Checkout flow");
    expect(text).toContain("Call get_status to see which Goal is yours");
  });

  it("points a new Session at paused and planned Goals when nothing is being worked on", () => {
    oauthInProgress().releaseGoal();
    reader().addGoal("Rate limiting", []);
    const text = sessionStatus(reader().overview()) ?? "";
    expect(text).toContain("No Goal is being worked on in this project right now.");
    expect(text).toContain("Paused: Ship OAuth login (at t2 Fix callback redirect loop)");
    expect(text).toContain("Planned: Rate limiting");
    expect(text).toContain("claim_goal");
  });

  it("says a paused Goal with a step under way was most likely left by this chat before a restart", () => {
    oauthInProgress().releaseGoal();
    const text = sessionStatus(reader().overview()) ?? "";
    expect(text).toContain("A Goal paused with a Task under way was most likely left by this chat before a restart or by one that ended: claim it (claim_goal) and carry on.");
  });
});

describe("one Session holding several Goals", () => {
  it("gives the full status of each Goal, since they are most likely this conversation's own", () => {
    const a = oauthInProgress();
    a.addGoal("Voice", [{ title: "Try on phone" }, { title: "Ship" }]);
    a.claimGoal("voice");
    a.setTaskState("t1", "waiting on you", "voice");
    a.addDecision("Old models get thinking on/off only", "voice");
    a.addNote("voice", "The mic stays on");
    const text = sessionStatus(reader().overview()) ?? "";
    expect(text).toContain("[Progressor] One Session is working on 2 Goals in this project:");
    expect(text).toContain("Goal: Ship OAuth login (progressor://ship-oauth-login), 1 of 3 Tasks done");
    expect(text).toContain(
      [
        "Goal: Voice (progressor://voice), 0 of 2 Tasks done",
        "Current Task: none started",
        "Waiting on the Developer: t1 Try on phone",
        "Next Task: t2 Ship",
        "Decisions: c1 Old models get thinking on/off only",
        "Notes: n1 The mic stays on",
      ].join("\n"),
    );
    expect(text).toContain("pass goal");
    expect(remind()).toBe(
      "[Progressor] Goals in progress: Ship OAuth login (t2 Fix callback redirect loop), Voice (no Task started; waiting on the Developer). Call get_status if unsure which is yours.",
    );
  });
});

describe("promptReminder", () => {
  it("is silent when no Goal is being worked on", () => {
    expect(promptReminder(reader().overview(), NOW)).toBeUndefined();
    oauthInProgress().releaseGoal();
    expect(remind()).toBeUndefined();
  });

  it("is one line with the Goal, current Task and next Task", () => {
    oauthInProgress();
    expect(remind()).toBe(
      "[Progressor] Goal: Ship OAuth login · Task: t2 Fix callback redirect loop · Next: t3 End-to-end tests",
    );
  });

  it("says when Tasks are with a helper or waiting on the Developer", () => {
    const a = oauthInProgress();
    a.setTaskState("t3", "with a helper");
    expect(remind()).toBe(
      "[Progressor] Goal: Ship OAuth login · Task: t2 Fix callback redirect loop · With a helper: t3",
    );
    a.setTaskState("t3", "waiting on you");
    expect(remind()).toBe(
      "[Progressor] Goal: Ship OAuth login · Task: t2 Fix callback redirect loop · Waiting on the Developer: t3",
    );
  });

  it("mentions an open Detour", () => {
    oauthInProgress().startDetour("Fix flaky CI test", "CI blocks every push");
    expect(remind()).toBe(
      "[Progressor] Goal: Ship OAuth login · On Detour d1 Fix flaky CI test (from t2) · Next: t3 End-to-end tests",
    );
  });

  it("never says how long ago the plan changed or that it may be out of date", () => {
    oauthInProgress();
    for (const minutes of [0, 45, 125, 60 * 24 * 3]) {
      expect(remind(minutes)).not.toMatch(/updated|out of date/);
    }
  });

  it("lists each Goal briefly when several are in progress", () => {
    oauthInProgress();
    const b = session("s-b", 200);
    b.addGoal("Billing page", [{ title: "Checkout flow" }]);
    b.claimGoal("billing-page");
    expect(remind()).toBe(
      "[Progressor] Goals in progress: Ship OAuth login (t2 Fix callback redirect loop), Billing page (no Task started). Call get_status if unsure which is yours.",
    );
  });
});

describe("runHook", () => {
  let registry: string;
  beforeEach(() => {
    registry = join(tempDir("progressor-reg-"), "registry.json");
  });
  const sessionStart = (source = "startup") =>
    JSON.stringify({ session_id: "abc", cwd: root, hook_event_name: "SessionStart", source });
  const prompt = () => JSON.stringify({ session_id: "abc", cwd: root, hook_event_name: "UserPromptSubmit", prompt: "carry on" });
  const run = (event: string | undefined, input: string, env: Record<string, string | undefined> = {}, canRun = (_: string) => true) =>
    // A registry folder of the test's own, so what the hook remembers never reaches the real one.
    runHook({ event, input, env: { PROGRESSOR_REGISTRY: registry, ...env }, isAlive: (p) => alive.has(p), canRun, now: () => NOW });
  const mcp = (command: string) =>
    writeFileSync(join(root, ".mcp.json"), JSON.stringify({ mcpServers: { progressor: { command, args: ["/c", "progressor-mcp"] } } }));
  const noCmd = (command: string) => command !== "cmd";

  it("prints the reminder only when it changed since this chat's last prompt", () => {
    const a = oauthInProgress();
    const env = { PROGRESSOR_REGISTRY: join(tempDir("progressor-reg-"), "registry.json") };
    const chat = (id: string) => JSON.stringify({ session_id: id, cwd: root, hook_event_name: "UserPromptSubmit", prompt: "go" });
    expect(run("prompt", chat("abc"), env)).toContain("Task: t2");
    expect(run("prompt", chat("abc"), env)).toBe("");
    // Another chat has not seen it yet.
    expect(run("prompt", chat("def"), env)).toContain("Task: t2");
    a.completeTask("t2");
    a.startTask("t3");
    expect(run("prompt", chat("abc"), env)).toContain("Task: t3");
    expect(run("prompt", chat("abc"), env)).toBe("");
    // Without a chat ID there is nothing to compare with, so it always prints.
    const anon = JSON.stringify({ cwd: root, hook_event_name: "UserPromptSubmit" });
    expect(run("prompt", anon, env)).toContain("Task: t3");
    expect(run("prompt", anon, env)).toContain("Task: t3");
  });

  it("says the untried manual tests once per chat, again only when that list changes, whatever else changes", () => {
    const a = oauthInProgress();
    a.addHandTest("Try the login page");
    a.addHandTest("Try the logout page");
    const env = { PROGRESSOR_REGISTRY: join(tempDir("progressor-reg-"), "registry.json") };
    const chat = (id: string) => JSON.stringify({ session_id: id, cwd: root, hook_event_name: "UserPromptSubmit", prompt: "go" });
    // Seven days later the tests are overdue (after 3 days).
    const later = new Date(NOW.getTime() + 7 * 86_400_000);
    const at = (input: string) => runHook({ event: "prompt", input, env, isAlive: (p) => alive.has(p), now: () => later });
    expect(at(chat("abc"))).toContain("Manual tests untried");
    // The plan moves on (a new Task starts): the status shows, the reminder does not come back.
    a.completeTask("t2");
    a.startTask("t3");
    const second = at(chat("abc"));
    expect(second).toContain("Task: t3");
    expect(second).not.toContain("Manual tests untried");
    expect(at(chat("abc"))).toBe("");
    // Another chat has not been told yet.
    expect(at(chat("def"))).toContain("Manual tests untried");
    // One of the tests is tried: the list changed, so it is said again, with just the one left.
    a.markHandTest("ship-oauth-login", "h1", "works");
    const changed = at(chat("abc"));
    expect(changed).toContain("Manual tests untried");
    expect(changed).not.toContain("login page");
    expect(at(chat("abc"))).toBe("");
  });

  it("warns at session start when .mcp.json starts Progressor with a command this computer doesn't have", () => {
    oauthInProgress();
    mcp("cmd");
    const out = run("session-start", sessionStart(), {}, noCmd);
    expect(out.split("\n")[0]).toBe(
      '[Progressor] Warning: Claude Code can\'t start Progressor\'s MCP server in this folder: .mcp.json starts it with "cmd", which this computer doesn\'t have. Tell the Developer, and offer to run `progressor-mcp init` in this folder, which fixes it.',
    );
    expect(out).toContain("Current Task: t2 Fix callback redirect loop");
    expect(run("prompt", prompt(), {}, noCmd)).not.toContain("Warning");
  });

  it("warns even when the project has no Goals yet", () => {
    mkdirSync(join(root, ".progressor"));
    mcp("cmd");
    expect(run("session-start", sessionStart(), {}, noCmd)).toMatch(/^\[Progressor\] Warning: .*"cmd"/);
  });

  it("doesn't warn when the command is there, or when .mcp.json doesn't start Progressor", () => {
    oauthInProgress();
    mcp("progressor-mcp");
    expect(run("session-start", sessionStart(), {}, noCmd)).not.toContain("Warning");
    writeFileSync(join(root, ".mcp.json"), JSON.stringify({ mcpServers: { other: { command: "cmd" } } }));
    expect(run("session-start", sessionStart(), {}, noCmd)).not.toContain("Warning");
    writeFileSync(join(root, ".mcp.json"), "not json");
    expect(run("session-start", sessionStart(), {}, noCmd)).toContain("Current Task: t2");
  });

  it("prints the session status at startup and after compaction", () => {
    oauthInProgress();
    for (const source of ["startup", "resume", "compact"]) {
      expect(run("session-start", sessionStart(source))).toContain("Current Task: t2 Fix callback redirect loop");
    }
  });

  it("prints the one-line reminder for a prompt", () => {
    oauthInProgress();
    touch(0);
    expect(run("prompt", prompt())).toBe(
      "[Progressor] Goal: Ship OAuth login · Task: t2 Fix callback redirect loop · Next: t3 End-to-end tests",
    );
  });

  it("works out the event from Claude Code's input when none is named", () => {
    oauthInProgress();
    expect(run(undefined, prompt())).toContain("· Task: t2");
    expect(run(undefined, sessionStart())).toContain("[Progressor] The plan for this project");
  });

  it("reads the chat's own folder before a pinned one (PROGRESSOR_ROOT), which is for when there is none", () => {
    oauthInProgress();
    const pinned = { PROGRESSOR_ROOT: tempDir("progressor-pinned-") };
    expect(run("prompt", prompt(), pinned)).toMatch(/Ship OAuth login|ship-oauth-login/);
    const bare = JSON.stringify({ session_id: "abc", cwd: tempDir("progressor-"), hook_event_name: "UserPromptSubmit" });
    expect(run("prompt", bare, { PROGRESSOR_ROOT: root })).toBe("");
  });

  it("reads the project from CLAUDE_PROJECT_DIR before the input's cwd", () => {
    oauthInProgress();
    const elsewhere = JSON.stringify({ cwd: tempDir("progressor-"), hook_event_name: "UserPromptSubmit" });
    expect(run("prompt", elsewhere)).toBe("");
    expect(run("prompt", elsewhere, { CLAUDE_PROJECT_DIR: root })).toContain("Goal: Ship OAuth login");
  });

  it("says in one line when the plan can't be read, instead of nothing", () => {
    oauthInProgress();
    const file = join(root, ".progressor", "roadmap.md");
    rmSync(file);
    mkdirSync(file); // a folder where the roadmap should be: reading it fails
    const out = run("session-start", sessionStart());
    expect(out.split(/\n/)).toHaveLength(1);
    expect(out).toMatch(/can't read this project's plan/);
  });

  it("leaves a chat's claim alone even when that chat looks closed: the server tidies it", () => {
    oauthInProgress(session("s-gone", 777));
    alive.delete(777);
    run("prompt", prompt());
    expect(readFileSync(join(root, ".progressor", "roadmap.md"), "utf8")).toContain("s-gone");
  });

  it("prints nothing for a project without .progressor/, bad input or an unknown event", () => {
    expect(run("session-start", sessionStart())).toBe("");
    oauthInProgress();
    expect(run("prompt", "not json")).toBe("");
    expect(run("teatime", prompt())).toBe("");
  });

  it("adds the whole Important context at session start, but not to every prompt", () => {
    const a = oauthInProgress();
    a.setContext("Dashboard on port 4747.\nReleases go out by pushing a tag.");
    const out = run("session-start", sessionStart());
    expect(out).toContain("Project context:\nDashboard on port 4747.\nReleases go out by pushing a tag.");
    expect(run("prompt", prompt())).not.toContain("Project context");
  });

  it("shows the Important context even before there are Goals", () => {
    session("s-a", 100).setContext("Dashboard on port 4747.");
    expect(run("session-start", sessionStart())).toContain("Project context:\nDashboard on port 4747.");
  });

  it("adds the Goal's decisions and open notes at session start", () => {
    const a = oauthInProgress();
    a.addDecision("Keep the old cookie name");
    a.addNote("ship-oauth-login", "Logout button overlaps on mobile");
    const out = run("session-start", sessionStart());
    expect(out).toContain("Next Task: t3 End-to-end tests\nDecisions: c1 Keep the old cookie name\nNotes: n1 Logout button overlaps on mobile");
  });

  it("keeps the text under Claude Code's context limit by shortening a rule that isn't hard", () => {
    const a = oauthInProgress();
    a.addStandingInstruction("x".repeat(MAX_CONTEXT + 500));
    const out = run("session-start", sessionStart());
    expect(out.length).toBeLessThanOrEqual(MAX_CONTEXT);
    expect(out).toContain("Project rules: 1 more in get_status");
    expect(out).not.toMatch(/cut short/);
  });

  it("cuts the tail only when the hard rules alone are over the limit", () => {
    const a = oauthInProgress();
    a.addStandingInstruction("x".repeat(MAX_CONTEXT + 500), true);
    const out = run("session-start", sessionStart());
    expect(out.length).toBeLessThanOrEqual(MAX_CONTEXT);
    expect(out).toMatch(/cut short; call get_status for the rest\]$/);
  });
});

describe("a helper chat in a git worktree", () => {
  /** Fakes a linked worktree of `root` on `branch`, as `git worktree add` leaves it. */
  function worktree(branch: string): string {
    const gitdir = join(root, ".git", "worktrees", "helper");
    mkdirSync(gitdir, { recursive: true });
    writeFileSync(join(gitdir, "HEAD"), `ref: refs/heads/${branch}\n`);
    writeFileSync(join(gitdir, "commondir"), "../..\n");
    const wt = join(tempDir("progressor-wt-"), "helper");
    mkdirSync(wt, { recursive: true });
    writeFileSync(join(wt, ".git"), `gitdir: ${gitdir}\n`);
    return wt;
  }
  const hook = (event: string, wt: string) =>
    runHook({
      event,
      input: JSON.stringify({ session_id: "h1", cwd: wt, hook_event_name: event === "prompt" ? "UserPromptSubmit" : "SessionStart" }),
      env: { CLAUDE_PROJECT_DIR: wt, PROGRESSOR_REGISTRY: join(tempDir("progressor-reg-"), "registry.json") },
      isAlive: (p) => alive.has(p),
      canRun: () => true,
      now: () => NOW,
    });

  it("gets the rules and the step its branch is for at session start, without being asked", () => {
    const a = oauthInProgress();
    a.addStandingInstruction("Write tests first");
    a.addStandingInstruction("Never push", true);
    const wt = worktree("claude/t3-e2e-1a2b3c");
    const out = hook("session-start", wt);
    expect(out).toContain("[Progressor] This chat is a subagent working in a git worktree of");
    expect(out).toContain("branch claude/t3-e2e-1a2b3c");
    expect(out).toContain("Your Task: t3 End-to-end tests (goal Ship OAuth login)");
    expect(out).toMatch(/When your work is done, attach your report to your Task with attach_report \(goal [\w-]+, task t3\) instead of writing it to a file\./);
    expect(out).toContain("HARD RULES: never break these.");
    expect(out).toContain("- Never push");
    expect(out).toContain("- Write tests first");
    expect(out).toContain("Do not edit anything in .progressor/");
    // The orchestrator's own status is not repeated to the helper.
    expect(out).not.toContain("Current Task:");
  });

  it("says no step when the branch names none, and stays quiet on each message", () => {
    oauthInProgress().addStandingInstruction("Write tests first");
    const wt = worktree("helper/docs");
    const out = hook("session-start", wt);
    expect(out).toContain("This chat is a subagent");
    expect(out).not.toContain("Your Task:");
    expect(out).toContain("attach_report (goal <id>, task <id>)");
    expect(hook("prompt", wt)).toBe("");
  });

  it("says nothing in a worktree of a project without Progressor", () => {
    const wt = worktree("t1-x");
    expect(hook("session-start", wt)).toBe("");
  });
});
