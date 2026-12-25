// How much memory all of Progressor uses together (HARD RULE s11: 50 MB, never over 100 MB, chat relays counted separately).
// Run `npm run build` first.
//
//   node scripts/memory.mjs           every Progressor process running on this computer, added up
//   node scripts/memory.mjs --check   starts the shared background process in a scratch folder, connects
//                                     4 AI chats to it the way init sets them up, has each call a few
//                                     tools, and fails (exit 1) when they use more than the budget together
//   --old                             with --check: each chat starts its own server, as before 1.7
//   --forward                         with --check: each chat starts the small stdio forwarder (apps without HTTP)
//   --chats=N                         with --check: how many chats (4)
//   --projects=N                      with --check: how many more projects the dashboard lists, with no chat (30)
//   --flags="..."                     with --check: more node flags for the background process, to try one
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { DAEMON_ENV, nodeArgs } from "../dist/daemon.js";
import { registerProject } from "../dist/dashboard/registry.js";
import { MEMORY_BUDGET_MB, MEMORY_LIMIT_MB, describeReport, listProcesses, memoryReport, progressorKind, progressorProcesses } from "../dist/memoryUse.js";

const args = process.argv.slice(2);
const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
// Each chat's project gets a real-sized plan: this checkout's own when it has one (150+ goals),
// else the small sample. Pictures and recordings stay behind.
const ownPlan = fileURLToPath(new URL("../.progressor", import.meta.url));
const samplePlan = fileURLToPath(new URL("../test/fixtures/sample-project/.progressor", import.meta.url));
const PLAN = existsSync(join(ownPlan, "roadmap.md")) ? ownPlan : samplePlan;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!args.includes("--check")) {
  const report = memoryReport(progressorProcesses(listProcesses(), [process.pid]));
  console.log(describeReport(report));
  process.exit(report.verdict === "over limit" ? 1 : 0);
}

const old = args.includes("--old");
const forward = args.includes("--forward");
const chats = Number(args.find((a) => a.startsWith("--chats="))?.slice(8) ?? 4);
const extra = Number(args.find((a) => a.startsWith("--projects="))?.slice(11) ?? 30);

const freePort = () =>
  new Promise((resolve) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

const home = mkdtempSync(join(tmpdir(), "progressor-memory-"));
const registry = join(home, ".progressor", "projects.json");
mkdirSync(join(home, ".progressor"), { recursive: true });
const port = await freePort();
const env = {
  ...process.env,
  PROGRESSOR_REGISTRY: registry,
  PROGRESSOR_PORT: String(port),
  HOME: home,
  USERPROFILE: home,
};
const children = [];
const clients = [];

async function finish(code) {
  for (const c of clients) await c.close().catch(() => {});
  for (const c of children) c.kill();
  await sleep(500);
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  process.exit(code);
}

try {
  // The shared background process, started the way its launcher starts it (daemon.ts).
  const tried = args.find((a) => a.startsWith("--flags="))?.slice(8);
  const flags = [...nodeArgs(CLI).slice(0, -1), ...(tried ? tried.split(" ").filter(Boolean) : [])];
  // Like a real project list: more projects than chats, each with a small plan.
  for (let i = 0; i < extra; i++) {
    const root = join(home, `listed-${i}`);
    mkdirSync(root, { recursive: true });
    cpSync(samplePlan, join(root, ".progressor"), { recursive: true });
    registerProject(root, registry);
  }
  const daemon = spawn(process.execPath, [...flags, CLI, "daemon", "run"], { env: { ...env, ...DAEMON_ENV }, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  let log = "";
  daemon.stderr.on("data", (d) => (log += d));
  children.push(daemon);
  const up = async () => {
    for (let i = 0; i < 100; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/info`);
        if (r.ok) return true;
      } catch {}
      await sleep(150);
    }
    return false;
  };
  if (!(await up())) {
    console.error(`The background process did not start:\n${log}`);
    await finish(1);
  }

  for (let i = 0; i < chats; i++) {
    const root = join(home, `project-${i}`);
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "README.md"), "# A project\n");
    cpSync(PLAN, join(root, ".progressor"), { recursive: true, filter: (src) => !/[\\/](pictures|history)([\\/]|$)/.test(src.slice(PLAN.length)) });
    const client = new Client({ name: `memory-check-${i}`, version: "0" });
    const transport = old || forward
      ? new StdioClientTransport({ command: process.execPath, args: old ? [CLI, "serve"] : [CLI], cwd: root, env: { ...env, PROGRESSOR_ROOT: root }, stderr: "ignore" })
      : new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp?root=${encodeURIComponent(root)}`));
    await client.connect(transport);
    clients.push(client);
    if (old || forward) children.push({ pid: transport.pid, kill: () => {} });
    await client.callTool({ name: "add_goal", arguments: { title: `Memory check ${i}`, claim: true, allow_duplicate: true, tasks: [{ title: "A step", estimate: "1h" }] } });
    await client.callTool({ name: "get_status", arguments: {} });
  }
  // Let the dashboard settle (watchers, first scans) and the page load once, as a person would.
  await fetch(`http://127.0.0.1:${port}/`).then((r) => r.text()).catch(() => {});
  await fetch(`http://127.0.0.1:${port}/api/overview`).then((r) => r.text()).catch(() => {});
  await sleep(4000);
  for (const c of clients) await c.callTool({ name: "get_status", arguments: {} });
  await sleep(2000);

  // The processes this check started, found by pid: their folder need not be named like Progressor's.
  const ours = new Set(children.map((c) => c.pid).filter(Boolean));
  const measured = listProcesses(process.platform, [...ours])
    .filter((p) => ours.has(p.pid))
    .map((p) => ({ pid: p.pid, kind: progressorKind(p.command) ?? (p.pid === daemon.pid ? "background" : "chat"), memory: p.memory, command: p.command }))
    .sort((a, b) => b.memory - a.memory);
  if (measured.length < ours.size) {
    console.error(`Measured ${measured.length} of the ${ours.size} processes this check started: the check can't be trusted.`);
    await finish(1);
  }
  const report = memoryReport(measured);
  console.log(`${old ? "Old way (a server per chat)" : forward ? "Shared process, chats through the stdio forwarder" : "Shared process"}, ${chats} chats, ${chats + extra} projects listed:`);
  console.log(describeReport(report));
  await finish(report.verdict === "fits" ? 0 : 1);
} catch (e) {
  console.error(e);
  await finish(1);
}

export { MEMORY_BUDGET_MB, MEMORY_LIMIT_MB };
