import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ListRootsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { beforeEach, describe, expect, it } from "vitest";
import { applyChanges, launchFor, planInit } from "../src/init.js";
import { Project } from "../src/project.js";
import { setupPrompt } from "../src/prompts.js";
import { TOOL_EXAMPLES, appRoots, createServer } from "../src/server.js";
import { tempDir } from "./tmp.js";

let client: Client;
let root: string;

beforeEach(async () => {
  root = tempDir("progressor-");
  const project = new Project({ root, session: { id: "s-a", pid: process.pid } });
  const server = createServer(project);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
});

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = (await client.callTool({ name, arguments: args })) as {
    content: { type: string; text: string }[];
    isError?: boolean;
  };
  return { text: result.content.map((c) => c.text).join("\n"), isError: result.isError ?? false };
}

/** The once-per-chat nudge to start a risks list (server.ts), in a project without one. */
const NO_RISKS =
  "This project has no risks list yet: add the risks you notice as you work (what could go wrong, how likely, how bad, what would reduce it) with save_risk. Nobody has to ask.";

/** The once-per-chat nudge to plan milestones (server.ts), in a project without any. */
const NO_MILESTONES =
  "This project has no milestones yet: once its direction is clear, plan 2 to 5 milestones above its goals (save_milestone with a title, why it matters, a target date and the goals under it). The plan as first made is kept and set beside what really happens, so plan them with care. Nobody has to ask.";

describe("the MCP server", () => {
  it("lists its tools and tells the Agent how to use them", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        "add_goal",
        "add_hotfix",
        "add_small_fix",
        "add_tasks",
        "ask_developer",
        "attach_picture",
        "attach_report",
        "claim_goal",
        "complete_goal",
        "drop_goal",
        "end_detour",
        "get_item",
        "get_status",
        "handoff",
        "launch_readiness",
        "move_goal",
        "move_task",
        "plan_history",
        "release_goal",
        "reply_to_developer",
        "resource",
        "restore_code",
        "import_plan",
        "save_decision",
        "save_hand_test",
        "save_note",
        "save_risk",
        "save_milestone",
        "save_standing_instruction",
        "share_plan",
        "set_task_state",
        "start_project",
        "start_detour",
        "update_context",
        "update_goal",
        "update_task",
        "update_tasks",
      ].sort(),
    );
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toMatch(/get_status/);
    expect(instructions).toMatch(/start_detour/);
  });

  it("asks the Agent to claim a Goal when it has none", async () => {
    await call("add_goal", { title: "Login" });
    const { text } = await call("get_status");
    expect(text).toBe(
      [
        "No Goal is claimed by this Session. Claim one with claim_goal, or plan one and add it with add_goal (claim: true).",
        "Goals:",
        "- login: Login (planned)",
        NO_RISKS,
        NO_MILESTONES,
        `Project folder: ${root}`,
      ].join("\n"),
    );
  });

  it("summarises the current Goal, Task, open Detour, next Task and Project rules", async () => {
    await call("add_goal", {
      title: "Login",
      tasks: [{ title: "Add route" }, { title: "Handle callback" }, { title: "Cookies" }],
    });
    await call("claim_goal", { goal: "login" });
    await call("update_tasks", { operations: [{ action: "complete", task: "t1" }] });
    await call("update_tasks", { operations: [{ action: "start", task: "t2" }] });
    await call("start_detour", { title: "Fix flaky refresh", reason: "callback tests fail randomly" });
    await call("save_standing_instruction", { text: "Ask me before recalibrating" });

    const { text } = await call("get_status");
    expect(text).toBe(
      [
        "Goal: Login (progressor://login), claimed by this Session",
        "Plan File: .progressor/goals/login.md",
        "Progress: 1 of 3 Tasks done",
        "Current Task: t2 Handle callback (.progressor/goals/login.md:9)",
        "Open Detour: d1 Fix flaky refresh, branched from t2. Reason: callback tests fail randomly",
        "Next Task: t3 Cookies",
        "For a big product or design choice, offer 2 to 4 alternatives with ask_developer (alternatives, recommended) and go ahead with your pick; nobody has to choose.",
        "Project rules:",
        "- s1 Ask me before recalibrating",
        NO_RISKS,
        NO_MILESTONES,
        `Project folder: ${root}`,
      ].join("\n"),
    );
  });

  it("ends a Detour with a Recalibration through the tool", async () => {
    await call("add_goal", { title: "Login", tasks: [{ title: "Cookies" }] });
    await call("claim_goal", { goal: "login" });
    await call("start_detour", { title: "Rethink", reason: "mobile app" });
    const { text } = await call("end_detour", {
      ending: "recalibrate",
      tasks: [{ title: "Server-side tokens", code: ["src/tokens.ts"] }],
    });

    expect(text).toContain("Dropped: t1");
    expect(text).toContain("Added: t2 Server-side tokens");
  });

  it("returns an item with its file and line", async () => {
    await call("add_goal", { title: "Login", tasks: [{ title: "Add route", code: ["src/login.ts:12"] }] });
    const { text } = await call("get_item", { ref: "progressor://login/t1" });
    expect(text).toContain("Task t1: Add route");
    expect(text).toContain(".progressor/goals/login.md:5");
    expect(text).toContain("src/login.ts:12");
  });

  it("gives every Task a title, files and a summary of its change, and shows them back", async () => {
    await call("add_goal", {
      title: "Login",
      tasks: [
        { title: "Fix callback redirect loop", summary: "Stop re-setting the cookie.", code: ["src/auth/callback.ts"] },
        { title: "Add logout", summary: "Clear the session cookie and redirect home." },
      ],
    });
    await call("claim_goal", { goal: "login" });
    await call("update_tasks", { operations: [{ action: "start", task: "t1" }] });
    const updated = await call("update_task", {
      task: "t1",
      summary: "Callback re-sets the session cookie on every hit; only set it after token exchange.",
      code: ["src/auth/callback.ts", "src/auth/session.ts:42"],
    });
    expect(updated.isError).toBe(false);

    const status = (await call("get_status")).text.split("\n");
    expect(status.slice(3, 7)).toEqual([
      "Current Task: t1 Fix callback redirect loop (.progressor/goals/login.md:5)",
      "  Summary: Callback re-sets the session cookie on every hit; only set it after token exchange.",
      "Next Task: t2 Add logout",
      "  Summary: Clear the session cookie and redirect home.",
    ]);
    const item = (await call("get_item", { ref: "progressor://login/t1" })).text;
    expect(item).toContain("Summary: Callback re-sets the session cookie on every hit; only set it after token exchange.");
    expect(item).toContain("Code: src/auth/callback.ts, src/auth/session.ts:42");

    await call("update_tasks", { operations: [{ action: "complete", task: "t1", summary: "Only set the cookie after token exchange." }] });
    expect((await call("get_item", { ref: "progressor://login/t1" })).text).toContain(
      "Summary: Only set the cookie after token exchange.",
    );
    expect(client.getInstructions()).toMatch(/summary/);
  });

  it("reports domain errors as tool errors", async () => {
    const result = await call("update_tasks", { operations: [{ action: "start", task: "t1" }] });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/claim a Goal first/);
  });

  it("tells the Agent where the Developer can open the dashboard", async () => {
    const root = tempDir("progressor-");
    const project = new Project({ root, session: { id: "s-a", pid: process.pid } });
    let refreshed = 0;
    const server = createServer(project, {
      dashboard: { url: "http://localhost:4747/", refresh: async () => void refreshed++ },
    });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const withDashboard = new Client({ name: "test", version: "0" });
    await Promise.all([server.connect(serverSide), withDashboard.connect(clientSide)]);
    const result = (await withDashboard.callTool({ name: "get_status", arguments: {} })) as { content: { text: string }[] };
    expect(result.content[0]!.text.split("\n").at(-1)).toBe("Dashboard: http://localhost:4747/");
    expect(refreshed).toBe(1);
  });

  it("says why the dashboard is not at its usual address, when it is not", async () => {
    const project = new Project({ root: tempDir("progressor-"), session: { id: "s-a", pid: process.pid } });
    const notice = "Port 4747 is held by an older Progressor (0.5.0, process 42) that is still running, so the dashboard is on port 4748 until it stops.";
    const server = createServer(project, { dashboard: { url: "http://localhost:4748/", notice, refresh: async () => {} } });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
    const result = (await client.callTool({ name: "get_status", arguments: {} })) as { content: { text: string }[] };
    expect(result.content[0]!.text.split("\n").slice(-2)).toEqual(["Dashboard: http://localhost:4748/", `Dashboard note: ${notice}`]);
  });
});

describe("shaping Goals through the tools", () => {
  it("adds a Goal with a short ID and a Done when, and shows the Done when in the status", async () => {
    expect((await call("add_goal", { title: "Share the screens", id: "web-ui", outcome: "Every screen works on the web" })).text).toContain(
      "Added Goal web-ui \"Share the screens\" (progressor://web-ui)",
    );
    await call("claim_goal", { goal: "web-ui" });
    expect((await call("get_status")).text).toContain("Done when: Every screen works on the web");
    expect((await call("get_item", { ref: "progressor://web-ui" })).text).toContain("Done when: Every screen works on the web");
  });

  it("refuses a duplicate title with a way out", async () => {
    await call("add_goal", { title: "Try it" });
    const again = await call("add_goal", { title: "Try it" });
    expect(again.isError).toBe(true);
    expect(again.text).toMatch(/allow_duplicate/);
    expect((await call("add_goal", { title: "Try it", allow_duplicate: true })).text).toContain("try-it-2");
  });

  it("records finished work in one call", async () => {
    const r = await call("add_goal", { title: "Spike", tasks: [{ title: "A", done: true }, { title: "B", done: true }], done: true });
    expect(r.text).toBe("Recorded finished Goal spike (progressor://spike) with 2 done Tasks.");
  });

  it("renames, moves and drops Goals", async () => {
    await call("add_goal", { title: "One" });
    await call("add_goal", { title: "Two" });
    expect((await call("update_goal", { goal: "two", title: "Second", outcome: "It ships" })).text).toContain("Goal two: Second");
    expect((await call("move_goal", { goal: "two", before: "one" })).text).toBe("Goals in order:\n- two: Second (planned)\n- one: One (planned)");
    expect((await call("drop_goal", { goal: "one", reason: "Not needed" })).text).toBe("Dropped Goal one: Not needed");
  });
});

describe("slash commands", () => {
  it("offers its commands as prompts", async () => {
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name).sort()).toEqual(["dashboard", "next", "plan", "review", "setup", "status"]);
    expect(prompts.find((p) => p.name === "plan")!.arguments?.map((a) => [a.name, a.required])).toEqual([["goal", false]]);
  });

  const text = async (name: string, args: Record<string, string> = {}) =>
    (await client.getPrompt({ name, arguments: args })).messages.map((m) => (m.content as { text: string }).text).join("\n");

  it("status shows where things stand and asks for a short summary", async () => {
    await call("add_goal", { title: "Login", tasks: [{ title: "Callback" }] });
    await call("claim_goal", { goal: "login" });
    const t = await text("status");
    expect(t).toContain("Goal: Login (progressor://login), claimed by this Session");
    expect(t).toMatch(/summari[sz]e/i);
  });

  it("plan with no text asks what to plan, in the chat", async () => {
    const t = await text("plan");
    expect(t).toMatch(/ask me what/i);
    expect(t).toMatch(/links/i);
    expect(t).toContain("add_goal");
  });

  it("plan asks for a plan to approve before add_goal", async () => {
    const t = await text("plan", { goal: "Dark mode for the settings page" });
    expect(t).toContain("Dark mode for the settings page");
    expect(t).toMatch(/Done when/);
    expect(t).toMatch(/wait for my OK/i);
    expect(t).toContain("add_goal");
  });

  it("next starts the claimed Goal's next Task", async () => {
    await call("add_goal", { title: "Login", tasks: [{ title: "Route", done: true }, { title: "Callback" }] });
    await call("claim_goal", { goal: "login" });
    const t = await text("next");
    expect(t).toContain("update_tasks");
    expect(t).toContain("t2 Callback");
  });

  it("next carries on with the Task in progress", async () => {
    await call("add_goal", { title: "Login", tasks: [{ title: "Route" }, { title: "Callback" }] });
    await call("claim_goal", { goal: "login" });
    await call("update_tasks", { operations: [{ action: "start", task: "t1" }] });
    const t = await text("next");
    expect(t).toContain("t1 Route");
    expect(t).not.toContain("start_task");
  });

  it("next finishes an open Detour before anything else", async () => {
    await call("add_goal", { title: "Login", tasks: [{ title: "Route" }] });
    await call("claim_goal", { goal: "login" });
    await call("update_tasks", { operations: [{ action: "start", task: "t1" }] });
    await call("start_detour", { title: "Fix the build", reason: "It is red" });
    const t = await text("next");
    expect(t).toContain("Fix the build");
    expect(t).toContain("end_detour");
  });

  it("next completes a Goal whose Tasks are all done and says so", async () => {
    await call("add_goal", { title: "Login", tasks: [{ title: "Route", done: true }] });
    await call("claim_goal", { goal: "login" });
    const t = await text("next");
    expect(t).toContain("complete_goal");
    expect(t).toMatch(/tell me/i);
    expect(t).not.toMatch(/ask me before/i);
  });

  it("next claims the one paused Goal", async () => {
    await call("add_goal", { title: "Login", tasks: [{ title: "Route" }] });
    await call("claim_goal", { goal: "login" });
    await call("release_goal");
    const t = await text("next");
    expect(t).toContain("claim_goal");
    expect(t).toContain("login");
  });

  it("next asks which Goal when several could be picked up", async () => {
    await call("add_goal", { title: "Login" });
    await call("add_goal", { title: "Billing" });
    const t = await text("next");
    expect(t).toMatch(/ask me which/i);
    expect(t).toContain("login");
    expect(t).toContain("billing");
  });

  it("next suggests planning a Goal when the Roadmap is empty", async () => {
    expect(await text("next")).toContain("/progressor:plan");
  });

  it("dashboard says when this Session has no dashboard", async () => {
    expect(await text("dashboard")).toContain("progressor-mcp dashboard");
  });

  it("setup has the Agent run init itself and say what it changed", async () => {
    const t = await text("setup");
    expect(t).toContain("CLAUDE.md");
    expect(t).toContain("AGENTS.md");
    expect(t).toContain(".progressor/roadmap.md");
    expect(t).not.toContain(".mcp.json:");
    expect(t).toMatch(/init "[^"]+" --yes --no-server/);
    expect(t).toMatch(/run this command yourself/i);
    expect(t).not.toMatch(/wait for my OK|in a terminal/i);
  });

  it("setup says when the folder is already set up", () => {
    const root = tempDir("progressor-");
    const launch = launchFor({ viaNpx: false, platform: "linux" });
    applyChanges(planInit(root, launch, { server: false }));
    const t = setupPrompt(root, launch);
    expect(t).toMatch(/already set up/i);
    expect(t).not.toContain("--yes");
  });

  it("review lists the Goal's Tasks and says how to reopen it", async () => {
    await call("add_goal", { title: "Login", tasks: [{ title: "Callback", done: true, summary: "Sets the cookie" }], done: true });
    const t = await text("review", { goal: "login" });
    expect(t).toContain("[x] t1 Callback: Sets the cookie");
    expect(t).toContain("claim_goal");
    expect(t).toContain("add_tasks");
  });
});

describe("the dashboard command", () => {
  it("hands over this project's dashboard link", async () => {
    const project = new Project({ root: tempDir("progressor-"), session: { id: "s-b", pid: process.pid } });
    const url = "http://localhost:4747/?project=shop-1a2b3c";
    const server = createServer(project, { dashboard: { url, refresh: async () => {} } });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: "test", version: "0" });
    await Promise.all([server.connect(serverSide), c.connect(clientSide)]);
    const t = (await c.getPrompt({ name: "dashboard" })).messages.map((m) => (m.content as { text: string }).text).join("\n");
    expect(t).toContain(url);
    expect(t).toMatch(/browser/i);
  });
});

describe("yes/no inputs", () => {
  it("take the words true and false as well, as some apps and smaller models send them", async () => {
    const project = new Project({ root: tempDir("progressor-"), session: { id: "s-yn", pid: process.pid } });
    const server = createServer(project);
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: "test", version: "0" });
    await Promise.all([server.connect(serverSide), c.connect(clientSide)]);
    const r = (await c.callTool({ name: "add_goal", arguments: { title: "Login", claim: "true" } })) as { isError?: boolean; content: { text: string }[] };
    expect(r.isError).toBeFalsy();
    expect(project.sessionStatus().held.map((h) => h.goal!.id)).toEqual(["login"]);
    const { tools } = await c.listTools();
    const claim = (tools.find((t) => t.name === "add_goal")!.inputSchema.properties as Record<string, { type?: string }>).claim;
    expect(claim?.type).toBe("boolean");
  });
});

describe("the status command", () => {
  it("passes on the dashboard link, the project folder and what waits for the Developer, and asks for them in the summary", async () => {
    const project = new Project({ root: tempDir("progressor-"), session: { id: "s-st", pid: process.pid } });
    const url = "http://localhost:4747/?project=shop-1a2b3c";
    const server = createServer(project, { dashboard: { url, refresh: async () => {} } });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: "test", version: "0" });
    await Promise.all([server.connect(serverSide), c.connect(clientSide)]);
    await c.callTool({ name: "add_goal", arguments: { title: "Login", tasks: [{ title: "Callback" }] } });
    const t = (await c.getPrompt({ name: "status" })).messages.map((m) => (m.content as { text: string }).text).join("\n");
    expect(t).toContain(`Dashboard: ${url}`);
    expect(t).toContain(`Project folder: ${project.root}`);
    expect(t).toMatch(/end with the dashboard link/i);
    expect(t).toMatch(/waits for me/i);
  });
});

describe("the folder the app has open", () => {
  const connect = async (withRoots: boolean) => {
    const project = new Project({ root: tempDir("progressor-"), session: { id: "s-r", pid: process.pid } });
    const server = createServer(project);
    const c = new Client({ name: "test", version: "0" }, { capabilities: withRoots ? { roots: {} } : {} });
    if (withRoots)
      c.setRequestHandler(ListRootsRequestSchema, async () => ({ roots: [{ uri: "file:///home/dev/shop", name: "shop" }] }));
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverSide), c.connect(clientSide)]);
    return server;
  };

  it("lists the app's roots when it has them", async () => {
    expect(await appRoots(await connect(true), 1000)).toEqual(["file:///home/dev/shop"]);
  });

  it("gives nothing when the app does not report roots", async () => {
    expect(await appRoots(await connect(false), 1000)).toBeUndefined();
  });
});

describe("get_status", () => {
  it("names the project folder", async () => {
    expect((await call("get_status")).text).toMatch(/Project folder: .*progressor-/);
  });
});

describe("update_standing_instruction", () => {
  it("changes a rule, and removes it when the text is empty", async () => {
    await call("save_standing_instruction", { text: "Ask before pushing" });
    await call("save_standing_instruction", { text: "Write tests first" });
    expect((await call("save_standing_instruction", { id: "s1", text: "Ask before pushing or publishing" })).text).toBe(
      "Changed Project rule s1: Ask before pushing or publishing",
    );
    expect((await call("save_standing_instruction", { id: "s2", text: "" })).text).toBe("Removed Project rule s2.");
    const { text } = await call("get_status");
    expect(text).toContain("- s1 Ask before pushing or publishing");
    expect(text).not.toContain("Write tests first");
  });
});

describe("the ideas", () => {
  it("is shown by get_status: open ideas listed, granted ones only counted", async () => {
    const developer = new Project({ root, session: { id: "s-b", pid: process.pid } });
    developer.addWish("Dark mode on phones");
    developer.addWish("Export to PDF");
    developer.updateWish("w2", { granted: true });
    const { text } = await call("get_status");
    expect(text).toContain(
      [
        "The Developer's Ideas (theirs to change: suggest goals from it when one fits, never edit it):",
        "- w1 Dark mode on phones",
        "Granted: 1 idea (not listed).",
      ].join("\n"),
    );
  });

  it("lists an idea's attached files by path only, never their contents", async () => {
    const developer = new Project({ root, session: { id: "s-b", pid: process.pid } });
    developer.addWish("Make the logo like this");
    developer.attachToWish("w1", "logo.png", Buffer.from("SECRET-PIXELS"));
    const { text } = await call("get_status");
    expect(text).toContain("- w1 Make the logo like this\n  Files (open one by its path only if you need it): .progressor/attachments/w1/1-logo.png");
    expect(text).not.toContain("SECRET-PIXELS");
  });

  it("is left out of get_status while empty", async () => {
    expect((await call("get_status")).text).not.toContain("wishlist");
  });
});

describe("update_context", () => {
  it("replaces the Project context, which get_status then shows after the rules", async () => {
    await call("save_standing_instruction", { text: "Write tests first" });
    expect((await call("update_context", { text: "Progressor is an MCP server.\nReleases go out by pushing a tag." })).text).toMatch(
      /^Saved the Project context \(\d+ of 4000 characters\)\./,
    );
    const { text } = await call("get_status");
    expect(text).toContain(
      ["- s1 Write tests first", "Project context:", "Progressor is an MCP server.", "Releases go out by pushing a tag."].join("\n"),
    );
  });

  it("says when the text is too long", async () => {
    const r = await call("update_context", { text: "x".repeat(4001) });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/too long/);
  });

  it("is mentioned in the instructions", () => {
    expect(client.getInstructions() ?? "").toContain("update_context");
  });
});

describe("the Agent runs the loop itself", () => {
  it("is told to plan, finish and talk plainly without waiting on the Developer", () => {
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toContain("claim: true");
    expect(instructions).toContain("complete_goal");
    expect(instructions).toContain("save_standing_instruction");
    expect(instructions).toMatch(/plain words/);
    expect(instructions).toMatch(/dashboard/i);
    expect(instructions).not.toMatch(/record_idea|Idea/);
  });

  it("adds and claims a Goal in one call", async () => {
    const { text } = await call("add_goal", { title: "Login", tasks: [{ title: "Route" }], claim: true });
    expect(text).toContain("claimed");
    expect((await call("get_status")).text).toContain("Goal: Login (progressor://login), claimed by this Session");
  });

  it("points at the one paused Goal to pick up", async () => {
    await call("add_goal", { title: "Login", tasks: [{ title: "Route" }], claim: true });
    await call("release_goal");
    await call("add_goal", { title: "Billing" });
    expect((await call("get_status")).text).toMatch(/Goal login .*paused.*claim_goal/);
  });

  it("tells the Agent to let the Developer know a Goal is finished", async () => {
    await call("add_goal", { title: "Login", tasks: [{ title: "Route", done: true }], claim: true });
    expect((await call("complete_goal")).text).toMatch(/Tell the Developer/);
  });

  it("ends results that don't show the status with a Now line", async () => {
    await call("add_goal", { title: "Login", tasks: [{ title: "Route" }], claim: true });
    await call("update_tasks", { operations: [{ action: "start", task: "t1" }] });
    const added = (await call("add_tasks", { tasks: [{ title: "Logout" }] })).text;
    expect(added.split("\n").at(-1)).toBe("Now: t1 Route · Next: t2 Logout");
    const detour = (await call("start_detour", { title: "Fix the build", reason: "It is red" })).text;
    expect(detour.split("\n").at(-1)).toBe('Now: Detour "Fix the build" (end it with end_detour) · then t1 Route');
  });
});

describe("several Goals in one Session", () => {
  beforeEach(async () => {
    await call("add_goal", { title: "Login", tasks: [{ title: "Route" }, { title: "Callback" }] });
    await call("add_goal", { title: "Voice", tasks: [{ title: "Try on phone" }, { title: "Ship" }] });
    await call("claim_goal", { goal: "login" });
    await call("update_tasks", { operations: [{ action: "complete", task: "t1" }] });
    await call("update_tasks", { operations: [{ action: "start", task: "t2" }] });
    await call("save_note", { goal: "voice", text: "The mic stays on" });
    await call("claim_goal", { goal: "voice" });
  });

  it("describes every Goal the Session holds, compactly", async () => {
    await call("set_task_state", { goal: "voice", task: "t1", state: "waiting on you" });
    await call("save_decision", { goal: "voice", text: "Old models get thinking on/off only" });
    await call("save_standing_instruction", { text: "Write tests first" });
    expect((await call("get_status")).text).toBe(
      [
        "This Session holds 2 Goals; pass goal (the Goal ID) to the tools that change one.",
        "Goal login: Login (progressor://login), 1 of 2 Tasks done",
        "  Current Task: t2 Callback (.progressor/goals/login.md:9)",
        "  Next Task: none; every Task is done or dropped",
        "Goal voice: Voice (progressor://voice), 0 of 2 Tasks done, waiting on the Developer",
        "  Current Task: none",
        "  Waiting on the Developer: t1 Try on phone",
        "  Next Task: t2 Ship",
        "  Decisions: c1 Old models get thinking on/off only",
        "  Notes: n1 The mic stays on (from progressor://login)",
        "For a big product or design choice, offer 2 to 4 alternatives with ask_developer (alternatives, recommended) and go ahead with your pick; nobody has to choose.",
        "Project rules:",
        "- s1 Write tests first",
        NO_RISKS,
        NO_MILESTONES,
        `Project folder: ${root}`,
      ].join("\n"),
    );
  });

  it("asks which Goal a change is for, and ends other results with each Goal's Now", async () => {
    const r = await call("update_tasks", { operations: [{ action: "start", task: "t2" }] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/several Goals \(login, voice\)/);
    const added = (await call("add_tasks", { goal: "voice", tasks: [{ title: "Docs" }] })).text;
    expect(added.split("\n").at(-1)).toBe("Now: login: t2 Callback · voice: next t1 Try on phone");
    expect((await call("release_goal", { goal: "login" })).text).toBe("Released Goal login; it is now paused.");
    expect((await call("get_status")).text).toContain("Goal: Voice (progressor://voice), claimed by this Session");
  });

  it("refuses a Goal the Session has not claimed", async () => {
    await call("add_goal", { title: "Billing" });
    const r = await call("save_decision", { goal: "billing", text: "x" });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/not held by any chat/);
  });
});

describe("Task states, decisions and notes through the tools", () => {
  beforeEach(async () => {
    await call("add_goal", {
      title: "Voice",
      tasks: [{ title: "Record" }, { title: "Transcribe" }, { title: "Try on phone" }, { title: "Ship" }],
      claim: true,
    });
  });

  it("sets a Task's state and shows the ones that are with a helper, waiting or checked", async () => {
    const r = await call("set_task_state", { task: "t1", state: "with a helper" });
    expect(r.text.split("\n")[0]).toBe("Task t1 Record is now with a helper.");
    await call("set_task_state", { task: "t2", state: "checked" });
    await call("set_task_state", { task: "t3", state: "waiting on you" });
    const status = (await call("get_status")).text.split("\n");
    expect(status.slice(2, 8)).toEqual([
      "Progress: 0 of 4 Tasks done",
      "Current Task: none (start one with update_tasks)",
      "With a helper: t1 Record",
      "Waiting on the Developer: t3 Try on phone",
      "Checked, not yet released: t2 Transcribe",
      "Next Task: t4 Ship",
    ]);
    await call("set_task_state", { task: "t2", state: "released" });
    expect((await call("get_status")).text).toContain("Progress: 1 of 4 Tasks done");
    const done = await call("complete_goal");
    expect(done.isError).toBe(true);
    expect(done.text).toContain("t1 Record (with a helper)");
  });

  it("says what is left when only other hands hold the remaining Tasks", async () => {
    await call("update_tasks", { operations: [{ action: "complete", task: "t1" }] });
    await call("update_tasks", { operations: [{ action: "complete", task: "t2" }] });
    await call("set_task_state", { task: "t3", state: "with a helper" });
    const r = await call("set_task_state", { task: "t4", state: "waiting on you" });
    expect(r.text.split("\n").at(-1)).toBe("Now: no Task in progress · Waiting: t3 Try on phone (with a helper), t4 Ship (waiting on you)");
  });

  it("records decisions and notes, shows them in the status, and changes them", async () => {
    await call("add_goal", { title: "Cleanup" });
    expect((await call("save_decision", { text: "Old models get thinking on/off only" })).text.split("\n")[0]).toBe(
      "Saved decision c1 in Goal voice: Old models get thinking on/off only",
    );
    expect((await call("save_note", { goal: "cleanup", text: "Two loggers" })).text.split("\n")[0]).toBe("Saved note n1 in Goal cleanup: Two loggers");
    await call("save_note", { goal: "voice", text: "Mic stays on" });
    const status = (await call("get_status")).text;
    expect(status).toContain(["Next Task: t1 Record", "Decisions:", "- c1 Old models get thinking on/off only", "Notes:", "- n1 Mic stays on"].join("\n"));
    expect(status).not.toContain("Two loggers");

    expect((await call("save_decision", { id: "c1", text: "Old models: on/off only" })).text).toBe("Changed decision c1: Old models: on/off only");
    expect((await call("save_decision", { id: "c1", text: "" })).text).toBe("Removed decision c1.");
    expect((await call("save_note", { goal: "voice", id: "n1", resolved: true })).text).toBe("Resolved note n1: Mic stays on");
    expect((await call("save_note", { goal: "cleanup", id: "n1", text: "" })).text).toBe("Removed note n1.");
    expect((await call("get_status")).text).not.toMatch(/Decisions|Notes/);
    expect((await call("get_item", { ref: "progressor://voice/n1" })).text).toContain("Note n1: Mic stays on (resolved)");
  });

  it("tells the Agent when to use them", () => {
    const instructions = client.getInstructions() ?? "";
    for (const tool of ["set_task_state", "save_decision", "save_note", "goal"]) expect(instructions).toContain(tool);
  });
});

describe("hard rules and the rules block for subagent agents", () => {
  it("saves a hard rule, lists hard rules first in the status, and changes the flag alone", async () => {
    await call("save_standing_instruction", { text: "Prefer small commits" });
    expect((await call("save_standing_instruction", { text: "Never commit secrets", hard: true })).text.split("\n")[0]).toBe(
      "Saved HARD RULE s2: Never commit secrets",
    );
    await call("add_goal", { title: "Login", claim: true });
    expect((await call("get_status", { full: true })).text).toContain(
      ["Project rules (a HARD RULE must never be broken):", "- HARD RULE s2: Never commit secrets", "- s1 Prefer small commits"].join("\n"),
    );
    expect((await call("save_standing_instruction", { id: "s1", hard: true })).text).toBe("Changed HARD RULE s1: Prefer small commits");
    expect((await call("save_standing_instruction", { id: "s2", hard: false })).text).toBe("Changed Project rule s2: Never commit secrets");
    expect((await call("save_standing_instruction", { id: "s2" })).isError).toBe(true);
  });

  it("gives a ready-to-paste block for a subagent's brief, hard rules first", async () => {
    expect((await call("get_status", { for_helper: true })).text).toMatch(/^No Project rules/);
    await call("save_standing_instruction", { text: "Ask me before recalibrating" });
    await call("save_standing_instruction", { text: "Never commit secrets", hard: true });
    expect((await call("get_status", { for_helper: true })).text).toBe(
      [
        "Project rules from the Developer. Follow all of them in this work.",
        "HARD RULES: never break these. If the work seems to need breaking one, stop and report back instead.",
        "- Never commit secrets",
        "Other rules:",
        "- Ask me before recalibrating",
        "Do not edit anything in .progressor/; the Agent that briefed you keeps the plan there.",
      ].join("\n"),
    );
  });

  it("leaves out the heading of a kind of rule there is none of", async () => {
    await call("save_standing_instruction", { text: "Ask me before recalibrating" });
    const soft = (await call("get_status", { for_helper: true })).text;
    expect(soft).not.toContain("HARD RULES");
    expect(soft).not.toContain("Other rules:");
    expect(soft).toContain("- Ask me before recalibrating");
  });

  it("is in the instructions, for briefing subagents", () => {
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toMatch(/for_helper/);
    expect(instructions).toMatch(/brief a subagent/);
    expect(instructions).toMatch(/hard: true/);
  });
});

describe("update_tasks", () => {
  beforeEach(async () => {
    await call("add_goal", { title: "Voice", tasks: [{ title: "Record" }, { title: "Transcribe" }, { title: "Ship" }], claim: true });
    await call("update_tasks", { operations: [{ action: "start", task: "t1" }] });
  });

  it("completes and starts Tasks in one call and answers with one compact status", async () => {
    const r = await call("update_tasks", {
      operations: [
        { action: "complete", task: "t1", code: ["src/record.ts"] },
        { action: "start", task: "t2" },
        { action: "state", task: "t3", state: "with a helper" },
      ],
    });
    expect(r.isError).toBe(false);
    expect(r.text).toBe(
      ["Updated: t1 Record is done; t2 Transcribe is in progress; t3 Ship is with a helper.", "Now: t2 Transcribe · Waiting: t3 Ship (with a helper)"].join("\n"),
    );
  });

  it("says a task once when one call starts and finishes it", async () => {
    const r = await call("update_tasks", { operations: [{ action: "complete", task: "t1" }, { action: "start", task: "t2" }, { action: "complete", task: "t2" }] });
    expect(r.text.split("\n")[0]).toBe("Updated: t1 Record is done; t2 Transcribe is done.");
  });

  it("does not call every task done while one waits on someone", async () => {
    const r = await call("update_tasks", {
      operations: [
        { action: "complete", task: "t1" },
        { action: "state", task: "t2", state: "waiting on someone", person: "Priya", need: "Sign the contract" },
        { action: "drop", task: "t3", reason: "Not needed" },
      ],
    });
    expect(r.text).not.toContain("every Task is done");
    expect(r.text).toContain("Now: no Task in progress · Waiting: t2 Transcribe (waiting on Priya)");
  });

  it("changes nothing when an operation fails, and says which", async () => {
    const r = await call("update_tasks", { operations: [{ action: "complete", task: "t1" }, { action: "drop", task: "t2" }] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/Operation 2 \(drop t2\).*reason.*Nothing was changed/);
    expect((await call("get_status")).text).toContain("Current Task: t1 Record");
  });

  it("is in the instructions", () => {
    expect(client.getInstructions() ?? "").toContain("update_tasks");
  });
});

describe("move_task", () => {
  beforeEach(async () => {
    await call("add_goal", { title: "Login", tasks: [{ title: "Route" }, { title: "Mic check" }], claim: true });
    await call("add_goal", { title: "Voice", tasks: [{ title: "Record" }] });
  });

  it("moves a Task to another Goal and says where it went", async () => {
    const r = await call("move_task", { task: "t2", to_goal: "voice" });
    expect(r.isError).toBe(false);
    expect(r.text.split("\n")[0]).toBe(
      "Moved t2 Mic check from login to voice as progressor://voice/t2. The old t2 stays in login, dropped with the reason it moved.",
    );
    expect((await call("get_item", { ref: "progressor://voice/t2" })).text).toContain("Moved from: progressor://login/t2");
    expect((await call("get_item", { ref: "progressor://login/t2" })).text).toMatch(/Reason: Moved to the goal "[^"]+" \(progressor:\/\/voice\/t2\)/);
  });

  it("puts the Task before another and reports a refusal", async () => {
    await call("move_task", { task: "t2", to_goal: "voice", before: "t1" });
    await call("claim_goal", { goal: "voice" });
    expect((await call("get_item", { ref: "progressor://voice/t2" })).text).toContain("Mic check");
    const r = await call("move_task", { goal: "voice", task: "t1", to_goal: "voice" });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/already in Goal voice/);
  });

  it("is in the instructions", () => {
    expect(client.getInstructions() ?? "").toContain("move_task");
  });
});

describe("the hooks check in get_status", () => {
  async function connect(name: string) {
    const dir = tempDir("progressor-");
    const project = new Project({ root: dir, session: { id: "s-h", pid: process.pid } });
    const server = createServer(project, { claudeHome: tempDir("progressor-home-") });
    const [c, s] = InMemoryTransport.createLinkedPair();
    const app = new Client({ name, version: "0" });
    await Promise.all([server.connect(s), app.connect(c)]);
    const status = async () => ((await app.callTool({ name: "get_status", arguments: {} })) as { content: { text: string }[] }).content[0]!.text;
    return { dir, status };
  }

  it("tells Claude Code once when the project has no hooks", async () => {
    const { status } = await connect("claude-code");
    expect(await status()).toMatch(/Hooks aren't set up in this project.*progressor-mcp init --no-server/);
    expect(await status()).not.toMatch(/Hooks aren't set up/);
  });

  it("says nothing to other apps, which have no hooks to set up", async () => {
    const { status } = await connect("cursor");
    expect(await status()).not.toMatch(/Hooks aren't set up/);
  });

  it("says nothing once the hooks are there", async () => {
    const { dir, status } = await connect("claude-code");
    applyChanges(planInit(dir, launchFor({ viaNpx: false, platform: "linux" }), { server: false }));
    expect(await status()).not.toMatch(/Hooks aren't set up/);
  });
});

describe("small finished work in one call", () => {
  it("records a done task and its manual test together", async () => {
    await call("add_goal", { title: "Login", claim: true, tasks: [{ title: "Form" }] });
    const r = await call("add_tasks", { tasks: [{ title: "Fix typo", done: true, code: ["a.ts"], hand_test: "Open the login page and read the button" }] });
    expect(r.isError).toBe(false);
    expect(r.text).toContain("Added: t2 Fix typo");
    expect(r.text).toContain("manual test h1 about t2");
    const { text } = await call("get_status");
    expect(text).toContain("- h1 Open the login page and read the button");
  });

  it("asks to start a Task only for work longer than a few minutes", async () => {
    expect(client.getInstructions()).toMatch(/longer than a few minutes, start it with update_tasks/);
  });

  it("asks for a new summary when what was built differs from the plan", async () => {
    expect(client.getInstructions()).toMatch(/new summary if it differs/);
    expect(client.getInstructions()).toMatch(/change several Tasks at once, give update_tasks several operations/);
    const { tools } = await client.listTools();
    expect(tools.find((t) => t.name === "update_tasks")?.description).toMatch(/new summary when what you built differs from it/);
  });
});

describe("a call with the wrong shape", () => {
  it("answers with a correct example call for that tool", async () => {
    await call("add_goal", { title: "Login", claim: true, tasks: [{ title: "Form" }] });
    const r = await call("update_tasks", { action: "complete", task: "t1" });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("operations");
    expect(r.text).toContain('A correct call: update_tasks({ operations: [{ action: "complete", task: "t2" }');
  });

  it("names the fields the tool takes, required ones first", async () => {
    const r = await call("get_item", { id: "login" });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("get_item takes: ref, refs, project.");
    const h = await call("save_hand_test", { title: "Try it", steps: "Open the page" });
    expect(h.text).toContain("save_hand_test takes: goal, project, id, text, task, result, note, picture, needs_developer, priority, try_now.");
  });

  it("has an example for every tool", async () => {
    const { tools } = await client.listTools();
    expect(Object.keys(TOOL_EXAMPLES).sort()).toEqual(tools.map((t) => t.name).sort());
    for (const [name, example] of Object.entries(TOOL_EXAMPLES)) expect(example.startsWith(`${name}(`), name).toBe(true);
  });
});

describe("get_item", () => {
  it("takes a ref with or without progressor://", async () => {
    await call("add_goal", { title: "Login", claim: true, tasks: [{ title: "Form" }] });
    expect((await call("get_item", { ref: "login/t1" })).text).toContain("Task t1: Form");
    expect((await call("get_item", { ref: "login" })).text).toContain("Goal login: Login");
    expect((await call("get_item", { ref: "http://x/y" })).isError).toBe(true);
  });

  it("lists a Goal's open tasks with their summaries, and which are finished", async () => {
    await call("add_goal", {
      title: "Login",
      claim: true,
      tasks: [{ title: "Form", summary: "The sign-in form" }, { title: "Route", summary: "POST /login" }, { title: "Logout" }, { title: "Old idea" }],
    });
    await call("update_tasks", { operations: [{ action: "complete", task: "t1" }] });
    await call("update_tasks", { operations: [{ action: "start", task: "t2" }] });
    await call("update_tasks", { operations: [{ action: "drop", task: "t4", reason: "Not needed" }] });
    const { text } = await call("get_item", { ref: "login" });
    expect(text).toContain(
      ["Tasks (1 of 3 done):", "- t2 Route (in progress): POST /login", "- t3 Logout (pending)", "Done: t1 Form", "Dropped: t4 Old idea"].join("\n"),
    );
  });
});

describe("every chat's server stays small (memory rule s11)", () => {
  it("shares one JSON Schema validator, made only when something needs it, instead of an Ajv per chat", () => {
    const a = createServer(new Project({ root: tempDir(), session: { id: "s-a", pid: process.pid } }));
    const b = createServer(new Project({ root: tempDir(), session: { id: "s-b", pid: process.pid } }));
    const validator = (s: ReturnType<typeof createServer>) => (s.server as unknown as { _jsonSchemaValidator: object })._jsonSchemaValidator;
    expect(validator(a)).toBe(validator(b));
    expect(validator(a).constructor.name).not.toBe("AjvJsonSchemaValidator");
    const check = (validator(a) as { getValidator: (s: object) => (v: unknown) => { valid: boolean } }).getValidator({ type: "object", required: ["x"] });
    expect(check({ x: 1 }).valid).toBe(true);
    expect(check({}).valid).toBe(false);
  });
});
