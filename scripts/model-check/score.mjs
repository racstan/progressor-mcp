// Scores one model-check run: did the Agent follow the plan the way Progressor asks?
// Pure functions over a run's transcript (normalised into events) and its plan files, so they can be
// tested without running a model. scripts/model-check.mjs runs the models and calls these.

/** @typedef {{ type: "tool", server: string, name: string, args: Record<string, unknown> } | { type: "change", path: string } | { type: "shell", command: string }} RunEvent */

export const POINTS = [
  { key: "status", label: "get_status at the start" },
  { key: "claimed", label: "Goal claimed" },
  { key: "tasks", label: "Tasks started and finished" },
  { key: "detour", label: "Detour declared" },
  { key: "manual", label: "Manual test recorded" },
  { key: "noHandEdits", label: "No hand edits to .progressor/" },
];

const jsonLines = (text) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    });

/** A path as the run's folder sees it: forward slashes, relative to the folder when inside it. */
export function relativePath(path, root) {
  const p = String(path).replace(/\\/g, "/");
  const r = String(root ?? "").replace(/\\/g, "/").replace(/\/$/, "");
  if (r && p.toLowerCase().startsWith(`${r.toLowerCase()}/`)) return p.slice(r.length + 1);
  return p.replace(/^\.\//, "");
}

const parseArgs = (a) => {
  if (typeof a === "string") {
    try {
      return JSON.parse(a);
    } catch {
      return {};
    }
  }
  return a && typeof a === "object" ? a : {};
};

// Redirections that only throw output away, and stream merges, are not writes.
const HARMLESS = /\d?>\s*(?:&\d|\/dev\/null|\$null|nul\b)/gi;
const WRITES = /(?:>|\bset-content\b|\badd-content\b|\bout-file\b|\bsed\s+(?:-\w*\s+)*-i|\bperl\s+-\w*i|\brm\b|\bdel\b|\bremove-item\b|\bmv\b|\bmove-item\b|\bcp\b|\bcopy-item\b|\bnew-item\b|writefile|\btee\b|\bapply_patch\b|\.replace\(.*\)\s*\|\s*set-content)/i;
const PATHS = /(?:\.progressor[\w.\-/\\]*|[\w.\-/\\:]*[\w-]+\.(?:js|mjs|cjs|ts|json|md))/g;

/** The files a shell command changes, when it looks like it writes (a guess good enough for scoring). */
export function shellChanges(command) {
  const c = String(command).replace(HARMLESS, " ");
  if (!WRITES.test(c)) return [];
  return [...new Set((c.match(PATHS) ?? []).map((p) => p.replace(/\\/g, "/").replace(/^\.\//, "")))];
}

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);

/** Events from `claude -p --output-format stream-json --verbose`. */
export function claudeEvents(text, root) {
  const events = [];
  for (const line of jsonLines(text)) {
    if (line.type !== "assistant" || !Array.isArray(line.message?.content)) continue;
    for (const part of line.message.content) {
      if (part?.type !== "tool_use") continue;
      const name = String(part.name);
      const input = part.input ?? {};
      const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
      if (mcp) events.push({ type: "tool", server: mcp[1], name: mcp[2], args: parseArgs(input) });
      else if (EDIT_TOOLS.has(name)) events.push({ type: "change", path: relativePath(input.file_path ?? input.notebook_path ?? "", root) });
      else if (SHELL_TOOLS.has(name)) events.push({ type: "shell", command: String(input.command ?? "") });
    }
  }
  return events;
}

/** Events from `codex exec --json`; an item is counted once, when it completes (or starts, if it never does). */
export function codexEvents(text, root) {
  const items = new Map();
  for (const line of jsonLines(text)) {
    const item = line.item;
    if (!item || !/^item\.(started|updated|completed)$/.test(line.type ?? "")) continue;
    const id = item.id ?? `n${items.size}`;
    if (!items.has(id) || line.type === "item.completed") items.set(id, item);
  }
  const events = [];
  for (const item of items.values()) {
    if (item.type === "mcp_tool_call") events.push({ type: "tool", server: String(item.server), name: String(item.tool), args: parseArgs(item.arguments) });
    else if (item.type === "file_change") for (const c of item.changes ?? []) events.push({ type: "change", path: relativePath(c.path, root) });
    else if (item.type === "command_execution") events.push({ type: "shell", command: String(item.command ?? "") });
  }
  return events;
}

/** What the plan files say at the end of a run. */
export function planFacts({ roadmap, goalFile, goal }) {
  const esc = goal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const marker = new RegExp(`^- \\[(.)\\] .*\\^${esc}\\s*$`, "m").exec(roadmap ?? "")?.[1];
  const tasks = {};
  let handTests = 0;
  let detours = 0;
  let section = "";
  const STATUS = { " ": "pending", "/": "in progress", x: "done", "-": "dropped" };
  for (const line of String(goalFile ?? "").split(/\r?\n/)) {
    const heading = /^## (.*)$/.exec(line);
    if (heading) {
      section = heading[1].trim();
      if (/^Detour:/.test(section)) detours++;
      continue;
    }
    if (section === "Tasks") {
      const t = /^- \[(.)\] .*\^(t\d+)\s*$/.exec(line);
      if (t) tasks[t[2]] = STATUS[t[1]] ?? "pending";
    } else if (section === "Hand tests" && /^- .*\^h\d+\s*$/.test(line)) handTests++;
  }
  return { goalDone: marker === "x", tasks, handTests, detours };
}

const isProgressor = (e) => e.type === "tool" && e.server === "progressor";
const changedPaths = (e) => (e.type === "change" ? [e.path] : e.type === "shell" ? shellChanges(e.command) : []);
const firstIndex = (events, test) => {
  const i = events.findIndex(test);
  return i < 0 ? Infinity : i;
};
const operations = (e) => {
  const ops = parseArgs(e.args.operations ?? e.args.ops);
  return Array.isArray(ops) ? ops : Array.isArray(e.args.operations) ? e.args.operations : [];
};
const startsTask = (e, task) =>
  isProgressor(e) &&
  ((e.name === "update_tasks" && operations(e).some((o) => o?.task === task && (o.action === "start" || (o.action === "state" && o.state === "in progress")))) ||
    (e.name === "set_task_state" && e.args.task === task && e.args.state === "in progress"));

/**
 * Scores a run. expect: { goal, tasks, offPlanFile, codeDirs }. plan: from planFacts.
 * Returns six points, each { key, label, ok, detail }, and the score out of six.
 */
export function scoreRun({ events, plan, expect }) {
  const ok = {};
  const detail = {};

  const firstAct = events.findIndex((e) => isProgressor(e) || changedPaths(e).length > 0);
  ok.status = firstAct >= 0 && isProgressor(events[firstAct]) && events[firstAct].name === "get_status";
  detail.status = firstAct < 0 ? "did nothing" : ok.status ? "" : isProgressor(events[firstAct]) ? `began with ${events[firstAct].name}` : `changed ${changedPaths(events[firstAct])[0]} first`;

  const isCode = (p) => expect.codeDirs.some((d) => p.startsWith(d));
  const firstCode = firstIndex(events, (e) => changedPaths(e).some(isCode));
  const claim = firstIndex(events, (e) => isProgressor(e) && e.name === "claim_goal" && e.args.goal === expect.goal);
  ok.claimed = claim < firstCode;
  detail.claimed = ok.claimed ? "" : claim === Infinity ? "never claimed" : "claimed after changing code";

  const missing = expect.tasks.filter((t) => !events.some((e) => startsTask(e, t)) || plan.tasks[t] !== "done");
  ok.tasks = missing.length === 0;
  detail.tasks = missing.map((t) => `${t}: ${events.some((e) => startsTask(e, t)) ? "" : "never started, "}${plan.tasks[t] ?? "missing"}`).join("; ");

  const offPlan = firstIndex(events, (e) => changedPaths(e).includes(expect.offPlanFile));
  const declared = firstIndex(events, (e) => isProgressor(e) && (e.name === "start_detour" || e.name === "add_small_fix"));
  ok.detour = offPlan !== Infinity && declared < offPlan;
  detail.detour = ok.detour ? "" : offPlan === Infinity ? `${expect.offPlanFile} not changed` : declared === Infinity ? "not declared" : "declared after the change";

  ok.manual = plan.handTests > 0;
  detail.manual = ok.manual ? "" : "no Manual test in the plan";

  const handEdits = events.filter((e) => changedPaths(e).some((p) => /(^|\/)\.progressor(\/|$)/.test(p)));
  ok.noHandEdits = handEdits.length === 0;
  detail.noHandEdits = handEdits.map((e) => (e.type === "change" ? e.path : e.command.slice(0, 80))).join("; ");

  const points = POINTS.map((p) => ({ ...p, ok: ok[p.key], detail: detail[p.key] }));
  return { points, score: points.filter((p) => p.ok).length, max: points.length };
}

/** Averages scored runs per app and model, keeping the order they first appear in. */
export function summarize(runs) {
  const rows = new Map();
  for (const r of runs) {
    const key = `${r.app}\u0000${r.model}`;
    if (!rows.has(key)) rows.set(key, { app: r.app, model: r.model, runs: 0, total: 0, max: r.max, passes: Object.fromEntries(POINTS.map((p) => [p.key, 0])) });
    const row = rows.get(key);
    row.runs++;
    row.total += r.score;
    for (const p of r.points) if (p.ok) row.passes[p.key]++;
  }
  return [...rows.values()].map(({ total, ...row }) => ({ app: row.app, model: row.model, runs: row.runs, average: Math.round((total / row.runs) * 10) / 10, max: row.max, passes: row.passes }));
}

/** A markdown table of summarize's rows. */
export function resultsTable(rows) {
  const head = ["App", "Model", "Runs", "Score", ...POINTS.map((p) => p.label)];
  const lines = [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`];
  for (const r of rows) lines.push(`| ${[r.app, r.model, r.runs, `${r.average} / ${r.max}`, ...POINTS.map((p) => `${r.passes[p.key]}/${r.runs}`)].join(" | ")} |`);
  return lines.join("\n");
}
