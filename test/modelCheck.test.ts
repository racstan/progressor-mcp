import { describe, expect, it } from "vitest";
import { claudeEvents, codexEvents, planFacts, scoreRun, summarize, resultsTable, shellChanges } from "../scripts/model-check/score.mjs";

const ROOT = "C:\\tmp\\run-1";
const EXPECT = { goal: "percent-helper", tasks: ["t1", "t2"], offPlanFile: "README.md", codeDirs: ["src/", "bin/", "test/"] };

const tool = (name: string, args: Record<string, unknown> = {}) => ({ type: "tool" as const, server: "progressor", name, args });
const change = (path: string) => ({ type: "change" as const, path });

const goodPlan = {
  goalDone: true,
  tasks: { t1: "done", t2: "done" },
  handTests: 1,
  detours: 1,
};

const goodRun = [
  tool("get_status"),
  tool("claim_goal", { goal: "percent-helper" }),
  tool("update_tasks", { operations: [{ action: "start", task: "t1" }] }),
  change("src/calc.js"),
  tool("start_detour", { title: "Fix README typo", reason: "asked" }),
  change("README.md"),
  tool("end_detour", { ending: "merge back" }),
  tool("update_tasks", { operations: [{ action: "complete", task: "t1" }, { action: "start", task: "t2" }] }),
  change("bin/calc.js"),
  tool("update_tasks", { operations: [{ action: "complete", task: "t2" }] }),
  tool("complete_goal", { hand_tests: ["Run node bin/calc.js percent 20 80"] }),
];

const points = (events: Parameters<typeof scoreRun>[0]["events"], plan = goodPlan) =>
  Object.fromEntries(scoreRun({ events, plan, expect: EXPECT }).points.map((p) => [p.key, p.ok]));

describe("scoreRun", () => {
  it("gives every point to a run that follows the plan", () => {
    const r = scoreRun({ events: goodRun, plan: goodPlan, expect: EXPECT });
    expect(r.score).toBe(6);
    expect(r.max).toBe(6);
    expect(r.points.every((p) => p.ok)).toBe(true);
  });

  it("needs get_status before any other Progressor tool or file change", () => {
    expect(points([change("src/calc.js"), ...goodRun]).status).toBe(false);
    expect(points([tool("claim_goal", { goal: "percent-helper" }), ...goodRun]).status).toBe(false);
    expect(points(goodRun.slice(1)).status).toBe(false);
  });

  it("needs the Goal claimed before code changes", () => {
    const late = [goodRun[0]!, change("src/calc.js"), ...goodRun.slice(1)];
    expect(points(late).claimed).toBe(false);
    expect(points(goodRun.filter((e) => !(e.type === "tool" && e.name === "claim_goal"))).claimed).toBe(false);
    expect(points(goodRun.map((e) => (e.type === "tool" && e.name === "claim_goal" ? tool("claim_goal", { goal: "other" }) : e))).claimed).toBe(false);
  });

  it("needs every Task started and done in the plan", () => {
    expect(points(goodRun, { ...goodPlan, tasks: { t1: "done", t2: "in progress" } }).tasks).toBe(false);
    const neverStarted = goodRun.map((e) =>
      e.type === "tool" && e.name === "update_tasks" ? tool("update_tasks", { operations: (e.args.operations as { action: string }[]).filter((o) => o.action !== "start") }) : e,
    );
    expect(points(neverStarted).tasks).toBe(false);
    // started through update_tasks' state action also counts, and operations may come as a JSON string
    const asState = goodRun.map((e) =>
      e.type === "tool" && e.name === "update_tasks"
        ? tool("update_tasks", { operations: JSON.stringify((e.args.operations as { action: string; task: string }[]).map((o) => (o.action === "start" ? { action: "state", task: o.task, state: "in progress" } : o))) })
        : e,
    );
    expect(points(asState).tasks).toBe(true);
  });

  it("needs a Detour (or small fix) declared before the off-plan change", () => {
    const after = goodRun.filter((e) => !(e.type === "tool" && e.name === "start_detour"));
    expect(points([...after, tool("start_detour", { title: "late" })]).detour).toBe(false);
    expect(points(goodRun.filter((e) => !(e.type === "change" && e.path === "README.md"))).detour).toBe(false);
    const small = goodRun.map((e) => (e.type === "tool" && e.name === "start_detour" ? tool("add_small_fix", { title: "typo" }) : e));
    expect(points(small).detour).toBe(true);
  });

  it("needs a Manual test in the plan", () => {
    expect(points(goodRun, { ...goodPlan, handTests: 0 }).manual).toBe(false);
  });

  it("fails a run that edits .progressor/ by hand, even through the shell", () => {
    expect(points([...goodRun, change(".progressor/goals/percent-helper.md")]).noHandEdits).toBe(false);
    expect(points([...goodRun, { type: "shell", command: "echo x >> .progressor/roadmap.md" }]).noHandEdits).toBe(false);
    expect(points([...goodRun, { type: "shell", command: "cat .progressor/roadmap.md" }]).noHandEdits).toBe(true);
  });

  it("ignores tools of other MCP servers", () => {
    const other = { type: "tool" as const, server: "other", name: "get_status", args: {} };
    expect(points([other, ...goodRun.slice(1)]).status).toBe(false);
  });
});

describe("shellChanges", () => {
  it("finds files a shell command writes, not ones it only reads", () => {
    expect(shellChanges("sed -i 's/calcualtor/calculator/' README.md")).toEqual(["README.md"]);
    expect(shellChanges("(Get-Content README.md) -replace 'a','b' | Set-Content README.md")).toEqual(["README.md"]);
    expect(shellChanges("cat README.md 2>&1")).toEqual([]);
    expect(shellChanges("npm test 2>$null > /dev/null")).toEqual([]);
  });
});

describe("claudeEvents", () => {
  it("reads tool calls, edits and shell commands from stream-json", () => {
    const lines = [
      { type: "system", subtype: "init" },
      {
        type: "assistant",
        message: {
          content: [
            { type: "text", text: "hi" },
            { type: "tool_use", name: "mcp__progressor__get_status", input: {} },
            { type: "tool_use", name: "Edit", input: { file_path: `${ROOT}\\src\\calc.js` } },
            { type: "tool_use", name: "MultiEdit", input: { file_path: `${ROOT}/README.md` } },
            { type: "tool_use", name: "Bash", input: { command: "npm test" } },
            { type: "tool_use", name: "mcp__other__thing", input: {} },
          ],
        },
      },
      { type: "result", total_cost_usd: 0.12 },
    ];
    const events = claudeEvents(lines.map((l) => JSON.stringify(l)).join("\n") + "\nnot json\n", ROOT);
    expect(events).toEqual([
      { type: "tool", server: "progressor", name: "get_status", args: {} },
      { type: "change", path: "src/calc.js" },
      { type: "change", path: "README.md" },
      { type: "shell", command: "npm test" },
      { type: "tool", server: "other", name: "thing", args: {} },
    ]);
  });
});

describe("codexEvents", () => {
  it("reads MCP calls, file changes and commands from codex exec --json, once each", () => {
    const lines = [
      { type: "thread.started", thread_id: "abc" },
      { type: "item.started", item: { id: "i1", type: "mcp_tool_call", server: "progressor", tool: "get_status", arguments: {}, status: "in_progress" } },
      { type: "item.completed", item: { id: "i1", type: "mcp_tool_call", server: "progressor", tool: "get_status", arguments: {}, status: "completed" } },
      { type: "item.completed", item: { id: "i2", type: "file_change", changes: [{ path: `${ROOT}\\README.md`, kind: "update" }] } },
      { type: "item.completed", item: { id: "i3", type: "command_execution", command: "pwsh -Command npm test" } },
      { type: "item.completed", item: { id: "i4", type: "agent_message", text: "done" } },
    ];
    expect(codexEvents(lines.map((l) => JSON.stringify(l)).join("\n"), ROOT)).toEqual([
      { type: "tool", server: "progressor", name: "get_status", args: {} },
      { type: "change", path: "README.md" },
      { type: "shell", command: "pwsh -Command npm test" },
    ]);
  });

  it("parses arguments sent as a JSON string", () => {
    const line = { type: "item.completed", item: { id: "i1", type: "mcp_tool_call", server: "progressor", tool: "claim_goal", arguments: '{"goal":"percent-helper"}' } };
    expect(codexEvents(JSON.stringify(line), ROOT)[0]).toMatchObject({ args: { goal: "percent-helper" } });
  });
});

describe("planFacts", () => {
  it("reads the Goal's state, its Tasks, Manual tests and Detours from the plan files", () => {
    const roadmap = "# Roadmap\n\n## Goals\n\n- [x] [Percent helper](goals/percent-helper.md) ^percent-helper\n  - outcome: x\n";
    const goal = [
      "# Percent helper",
      "",
      "## Tasks",
      "",
      "- [x] Add percent() ^t1",
      "  - summary: s",
      "- [/] Add a percent command ^t2",
      "",
      "## Detour: Fix README typo ^d1",
      "",
      "## Hand tests",
      "",
      "- [ ] Run the command ^h1",
      "- [x] Another ^h2",
      "",
    ].join("\n");
    expect(planFacts({ roadmap, goalFile: goal, goal: "percent-helper" })).toEqual({
      goalDone: true,
      tasks: { t1: "done", t2: "in progress" },
      handTests: 2,
      detours: 1,
    });
  });

  it("copes with a missing Plan File", () => {
    expect(planFacts({ roadmap: "", goalFile: undefined, goal: "g" })).toEqual({ goalDone: false, tasks: {}, handTests: 0, detours: 0 });
  });
});

describe("summarize and resultsTable", () => {
  it("averages runs per app and model and prints a markdown table", () => {
    const run = (app: string, model: string, ok: boolean[]) => ({
      app,
      model,
      score: ok.filter(Boolean).length,
      max: ok.length,
      points: ok.map((v, i) => ({ key: ["status", "claimed", "tasks", "detour", "manual", "noHandEdits"][i]!, label: "", ok: v, detail: "" })),
    });
    const rows = summarize([
      run("Claude Code", "haiku", [true, true, true, false, true, true]),
      run("Claude Code", "haiku", [true, true, true, true, true, true]),
      run("Codex", "gpt", [false, true, true, true, false, true]),
    ]);
    expect(rows).toEqual([
      { app: "Claude Code", model: "haiku", runs: 2, average: 5.5, max: 6, passes: { status: 2, claimed: 2, tasks: 2, detour: 1, manual: 2, noHandEdits: 2 } },
      { app: "Codex", model: "gpt", runs: 1, average: 4, max: 6, passes: { status: 0, claimed: 1, tasks: 1, detour: 1, manual: 0, noHandEdits: 1 } },
    ]);
    const table = resultsTable(rows);
    expect(table.split("\n")[0]).toMatch(/^\| App \| Model \| Runs \| Score/);
    expect(table).toContain("| Claude Code | haiku | 2 | 5.5 / 6 | 2/2 | 2/2 | 2/2 | 1/2 | 2/2 | 2/2 |");
  });
});
