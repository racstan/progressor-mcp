// Runs a small sample project through an AI app and scores how well the Agent follows its Progressor plan.
//
//   npm run build
//   node scripts/model-check.mjs --app claude --model claude-haiku-5-5 --runs 3 --out <folder>
//   node scripts/model-check.mjs --app codex --runs 3 --out <folder>
//   node scripts/model-check.mjs --report <folder>          (the table of every run in the folder)
//   node scripts/model-check.mjs --rescore <folder>         (score saved runs again, after changing the scoring)
//
// Each run gets its own throwaway copy of scripts/model-check/fixture with a seeded plan (the Goal
// "Percent helper", two Tasks), set up the way `progressor-mcp init` sets up a project but pointing at this
// checkout's dist/cli.js. The runs never touch your own Progressor setup: the server and hooks use a
// project list and settings inside the run's folder, and the dashboard is off. Claude Code is started with
// only the project's settings (--setting-sources project,local) and only the run's MCP server
// (--strict-mcp-config); Codex with --ignore-user-config and the server given by -c. The same fixed
// requests (scripts/model-check/requests.json) go in, one per turn of one conversation; the score comes
// from the transcript and the plan files (scripts/model-check/score.mjs).
import { spawn, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { claudeEvents, codexEvents, planFacts, resultsTable, scoreRun, summarize } from "./model-check/score.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const CLI = join(REPO, "dist", "cli.js").replace(/\\/g, "/");
const FIXTURE = join(HERE, "model-check", "fixture");
const REQUESTS = JSON.parse(readFileSync(join(HERE, "model-check", "requests.json"), "utf8"));
const TURN_TIMEOUT_MS = 15 * 60_000;

function flags(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[a.slice(2)] = true;
    else out[a.slice(2)] = argv[++i];
  }
  return out;
}

/** The env every Progressor process of a run gets: its own project list, settings and server records, no dashboard. */
const progressorEnv = (runDir, work) => ({
  PROGRESSOR_REGISTRY: join(runDir, "home", "projects.json"),
  PROGRESSOR_SETTINGS: join(runDir, "home", "settings.json"),
  PROGRESSOR_DASHBOARD: "off",
  PROGRESSOR_ROOT: work,
});

/** A copy of the fixture with a git history, the seeded plan, and Progressor set up as init would. */
async function setUpProject(runDir) {
  const work = join(runDir, "work");
  cpSync(FIXTURE, work, { recursive: true });
  const env = progressorEnv(runDir, work);
  Object.assign(process.env, env);
  const git = (...args) => execFileSync("git", args, { cwd: work, stdio: "ignore" });
  git("init", "-q");
  git("-c", "user.name=model-check", "-c", "user.email=model-check@example.invalid", "add", "-A");
  git("-c", "user.name=model-check", "-c", "user.email=model-check@example.invalid", "commit", "-q", "-m", "tiny-calc");

  const { Project } = await import("../dist/project.js");
  const { createServer } = await import("../dist/server.js");
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const project = new Project({ root: work, session: { id: "seed", pid: process.pid }, isAlive: (p) => p === process.pid });
  const server = createServer(project, { registryFile: env.PROGRESSOR_REGISTRY });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "model-check", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  const g = REQUESTS.goal;
  const added = await client.callTool({ name: "add_goal", arguments: { title: g.title, outcome: g.outcome, tasks: g.tasks, claim: false } });
  if (added.isError) throw new Error(`seeding the plan failed: ${JSON.stringify(added.content)}`);
  await client.close();
  project.releaseAll?.();

  const { applyChanges, planInit } = await import("../dist/init.js");
  const server_ = { command: "node", args: [CLI, "serve"] };
  const launch = { server: server_, hook: `node "${CLI}" hook`, hub: "http://localhost:1", shared: false, mcp: server_ };
  applyChanges(planInit(work, launch));
  git("-c", "user.name=model-check", "-c", "user.email=model-check@example.invalid", "add", "-A");
  git("-c", "user.name=model-check", "-c", "user.email=model-check@example.invalid", "commit", "-q", "-m", "Set up Progressor");
  return { work, env };
}

/** The real program behind an npm shim on Windows (spawning a .cmd would need a shell, and quoting). */
function program(name) {
  if (process.platform !== "win32") return { command: name, prefix: [] };
  const shim = execFileSync("where", [`${name}.cmd`], { encoding: "utf8" }).split(/\r?\n/)[0].trim();
  const target = /"%dp0%\\([^"]+\.(exe|js))"/.exec(readFileSync(shim, "utf8"));
  if (!target) return { command: name, prefix: [] };
  const path = join(dirname(shim), target[1]);
  return target[2] === "exe" ? { command: path, prefix: [] } : { command: process.execPath, prefix: [path] };
}

// When this script itself runs inside Claude Code (or its desktop app), its variables would make the
// Claude Code under test a child of it: signed in through the host and in simple mode, which skips hooks
// and CLAUDE.md. Each run starts as if typed in a plain terminal.
const hostFree = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC_BASE_URL$)/.test(k)));

function run(command, args, { cwd, env, input }) {
  return new Promise((done) => {
    const child = spawn(command, args, { cwd, env: { ...hostFree(), ...env }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill(), TURN_TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ code, out, err });
    });
    child.stdin.end(input);
  });
}

const APPS = {
  claude: {
    name: "Claude Code",
    events: claudeEvents,
    async turn({ work, env, model, prompt, state }) {
      const first = !state.session;
      state.session ??= randomUUID();
      const { command, prefix } = program("claude");
      const args = [
        ...prefix,
        "-p",
        "--model", model,
        "--output-format", "stream-json",
        "--verbose",
        "--mcp-config", join(work, ".mcp.json"),
        "--strict-mcp-config",
        "--setting-sources", "project,local",
        "--permission-mode", "acceptEdits",
        "--max-budget-usd", "2",
        "--allowedTools", "mcp__progressor", "Bash(npm test:*)", "Bash(npm run:*)", "Bash(node:*)", "Bash(git status:*)", "Bash(git diff:*)", "Bash(ls:*)", "Bash(cat:*)",
        ...(first ? ["--session-id", state.session] : ["--resume", state.session]),
      ];
      const r = await run(command, args, { cwd: work, env, input: prompt });
      const lines = r.out.split(/\r?\n/).filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
      state.used ??= lines.find((l) => l.type === "system" && l.subtype === "init")?.model;
      state.cost = (state.cost ?? 0) + (lines.findLast((l) => l.type === "result")?.total_cost_usd ?? 0);
      return r;
    },
  },
  codex: {
    name: "Codex",
    events: codexEvents,
    async turn({ work, env, model, prompt, state }) {
      const { command, prefix } = program("codex");
      const toml = (s) => JSON.stringify(s);
      const envTable = `{${Object.entries(env).map(([k, v]) => `${k}=${toml(v)}`).join(",")}}`;
      const config = [
        "-c", `mcp_servers.progressor.command=${toml("node")}`,
        "-c", `mcp_servers.progressor.args=[${toml(CLI)},${toml("serve")}]`,
        "-c", `mcp_servers.progressor.env=${envTable}`,
        "-c", `approval_policy="never"`,
        "-c", `sandbox_mode="workspace-write"`,
      ];
      const args = [
        ...prefix,
        "exec",
        ...(state.thread ? ["resume", state.thread] : []),
        "--json",
        "--ignore-user-config",
        ...config,
        ...(model ? ["-m", model] : []),
        "-",
      ];
      const r = await run(command, args, { cwd: work, env, input: prompt });
      state.used ??= model ?? r.err.match(/model: (\S+)/)?.[1];
      state.thread ??= r.out.split(/\r?\n/).map((l) => /"thread_id":"([^"]+)"/.exec(l)?.[1]).find(Boolean);
      for (const l of r.out.split(/\r?\n/)) {
        const usage = /"type":"turn\.completed"/.test(l) ? JSON.parse(l).usage : undefined;
        if (usage) state.tokens = (state.tokens ?? 0) + (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0);
      }
      return r;
    },
  },
};

function score(runDir) {
  const meta = JSON.parse(readFileSync(join(runDir, "meta.json"), "utf8"));
  const app = APPS[meta.app];
  const work = join(runDir, "work");
  const transcript = readFileSync(join(runDir, "transcript.jsonl"), "utf8");
  const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : undefined);
  const plan = planFacts({
    roadmap: read(join(work, ".progressor", "roadmap.md")) ?? "",
    goalFile: read(join(work, ".progressor", "goals", `${REQUESTS.expect.goal}.md`)),
    goal: REQUESTS.expect.goal,
  });
  const scored = scoreRun({ events: app.events(transcript, work), plan, expect: REQUESTS.expect });
  const result = { app: app.name, model: meta.model, label: meta.label, failed: meta.failed, cost_usd: meta.cost_usd, tokens: meta.tokens, goalDone: plan.goalDone, ...scored };
  writeFileSync(join(runDir, "score.json"), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

async function oneRun({ appKey, model, out, label, n }) {
  const runDir = join(out, `${label}-${n}`);
  mkdirSync(runDir, { recursive: true });
  const { work, env } = await setUpProject(runDir);
  const app = APPS[appKey];
  const state = {};
  const started = Date.now();
  let transcript = "";
  let failed = false;
  for (const [i, prompt] of REQUESTS.turns.entries()) {
    const r = await app.turn({ work, env, model, prompt, state });
    transcript += r.out.endsWith("\n") || !r.out ? r.out : `${r.out}\n`;
    writeFileSync(join(runDir, `turn-${i + 1}.stderr.txt`), r.err);
    if (r.code !== 0) failed = true;
    if (r.code !== 0) console.error(`  turn ${i + 1} ended with code ${r.code}: ${r.err.trim().split("\n").slice(-3).join(" | ")}`);
  }
  writeFileSync(join(runDir, "transcript.jsonl"), transcript);
  writeFileSync(join(runDir, "meta.json"), `${JSON.stringify({ app: appKey, model: state.used ?? model ?? "default", label: `${label}-${n}`, failed, minutes: Math.round((Date.now() - started) / 6000) / 10, cost_usd: state.cost, tokens: state.tokens }, null, 2)}\n`);
  return score(runDir);
}

const runDirs = (out) => readdirSync(out, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(out, d.name, "meta.json"))).map((d) => join(out, d.name));

function report(out) {
  const scores = runDirs(out).filter((d) => existsSync(join(d, "score.json"))).map((d) => JSON.parse(readFileSync(join(d, "score.json"), "utf8")));
  console.log(resultsTable(summarize(scores.filter((s) => !s.failed))));
  console.log("");
  for (const s of scores) {
    const misses = s.points.filter((p) => !p.ok).map((p) => `${p.key} (${p.detail})`);
    console.log(`${s.label}: ${s.failed ? "FAILED to run, not counted; " : ""}${s.score}/${s.max}${s.cost_usd ? ` ($${s.cost_usd.toFixed(2)})` : ""}${s.tokens ? ` (${s.tokens} tokens)` : ""}${s.goalDone ? "" : ", Goal not completed"}${misses.length ? ` — missed ${misses.join(", ")}` : ""}`);
  }
}

const f = flags(process.argv.slice(2));
if (f.report) report(resolve(f.report));
else if (f.rescore) {
  for (const d of runDirs(resolve(f.rescore))) score(d);
  report(resolve(f.rescore));
} else {
  const appKey = f.app ?? "claude";
  if (!APPS[appKey]) throw new Error(`--app must be one of ${Object.keys(APPS).join(", ")}`);
  if (!existsSync(join(REPO, "dist", "cli.js"))) throw new Error("Run npm run build first.");
  const model = typeof f.model === "string" ? f.model : undefined;
  if (appKey === "claude" && !model) throw new Error("--model is needed for Claude Code, such as claude-haiku-5-5");
  const out = resolve(typeof f.out === "string" ? f.out : join(tmpdir(), "progressor-model-check"));
  const label = typeof f.label === "string" ? f.label : `${appKey}-${(model ?? "default").replace(/[^\w.-]/g, "_")}`;
  const runs = Number(f.runs ?? 1);
  if (f["setup-only"]) {
    const { work } = await setUpProject(join(out, `${label}-setup`));
    console.log(`Set up ${work}`);
    process.exit(0);
  }
  // A label run again adds runs after the ones already there.
  let first = 1;
  while (existsSync(join(out, `${label}-${first}`))) first++;
  for (let n = first; n < first + runs; n++) {
    console.log(`${label} run ${n - first + 1} of ${runs} ...`);
    const s = await oneRun({ appKey, model, out, label, n });
    console.log(`  ${s.score}/${s.max}: ${s.points.map((p) => `${p.key} ${p.ok ? "yes" : `NO${p.detail ? ` (${p.detail})` : ""}`}`).join(", ")}`);
  }
  report(out);
}
// The MCP SDK and the seeded Project can leave handles open; the runs are over.
process.exit(0);
