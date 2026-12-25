// Serves one made-up computer's dashboard for the apps video, on its own port (never 4747), from the
// throwaway set-up prepare.mjs made. Its home folder is the demo's, so nothing of the Developer's is read.
//   node scripts/media/apps-video/serve.mjs desk|laptop [--background]
// --background starts it detached and returns once it answers (the demo desktop app's start command).
// While it runs it plays the AI, and act.mjs asks for the next move (a file in <computer>/act):
//   desk:   claude (a new chat in Claude Code picks up the Meal planner where the last one stopped),
//           codex (that chat ends; one in Codex carries on with the same plan), done (Codex finishes the
//           Task with a commit and a test run, and the Goal)
//   laptop: progress (the next Task)
//   both:   stop (the computer goes to sleep: the dashboard stops answering)
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, existsSync, openSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { computer, pause, repo } from "./demo.mjs";

const c = computer(process.argv[2]);
const answers = () =>
  new Promise((r) => {
    const s = createConnection({ host: "127.0.0.1", port: c.port }, () => (s.end(), r(true)));
    s.on("error", () => r(false));
  });

if (process.argv.includes("--background")) {
  if (await answers()) process.exit(0);
  const log = openSync(c.logFile, "a");
  // with the same node options as the real background process, so Settings › Memory shows a true number
  const { nodeArgs } = await import(pathToFileURL(join(repo, "dist", "daemon.js")).href);
  const child = spawn(process.execPath, [...nodeArgs("").slice(0, -1), process.argv[1], c.id], { detached: true, stdio: ["ignore", log, log], windowsHide: true });
  child.unref();
  for (let i = 0; i < 100; i++) {
    if (await answers()) process.exit(0);
    await pause(150);
  }
  process.exit(1);
}

// The demo's own home folder, before anything reads the home folder.
process.env.USERPROFILE = process.env.HOME = c.home;
process.env.PROGRESSOR_REGISTRY = c.registryFile;
process.env.PROGRESSOR_USAGE_LOGS ??= join(c.dir, "claude-logs"); // the made-up AI logs behind AI usage and cost
const dist = (p) => import(pathToFileURL(join(repo, "dist", p)).href);
const { Project } = await dist("project.js");
const { startDashboard } = await dist("dashboard/http.js");
const { lanAddresses } = await dist("dashboard/network.js");
const { TailscaleWatch } = await dist("dashboard/tailscale.js");
const { announceServer, defaultServersDir, refreshRecord, setChatsSource } = await dist("servers.js");

const live = (folder, session = `live-${folder}`) =>
  new Project({ root: join(c.projectsDir, folder), session: { id: session, pid: process.pid, host: c.id } });

// The AI chats this process plays, as the dashboard's Active sessions shows them (one record, its chats).
let chats = [];
setChatsSource(() => chats);
announceServer({ kind: "dashboard", root: c.home }, { dir: defaultServersDir(c.registryFile), version: "demo", onStop: () => undefined });
const chat = (session, app, folder) => {
  chats = [{ session, root: join(c.projectsDir, folder), app, since: new Date().toISOString() }];
  refreshRecord();
};

// Laptop: the AI at work on the Blog section, claimed again by this (running) process, with a Task in
// progress. Started again (the computer woke up), it goes on where it was.
const work =
  c.id === "desk"
    ? { project: live("recipe-box"), goal: "meal-planner", task: "t4" }
    : { project: live("portfolio-site", "chat-laptop"), goal: "blog-section", task: "t3" };
const { project: ai, goal } = work;
if (c.id === "laptop") {
  chat("chat-laptop", "claude-code", "portfolio-site");
  const tasks = ai.plan(goal).tasks;
  if (tasks.some((t) => t.status !== "done")) {
    ai.claimGoal(goal);
    if (!tasks.some((t) => t.status === "in progress") && ai.taskStatus(work.task, goal) === "pending") ai.startTask(work.task, goal);
  }
}

// Desk: the chats of the Meal planner
const recipes = join(c.projectsDir, "recipe-box");
const claude = live("recipe-box", "chat-claude");
const codex = live("recipe-box", "chat-codex");
/** git in the demo project; tried again a few times, as the dashboard reads the same repository (its index lock). */
function git(...args) {
  for (let i = 0; ; i++) {
    try {
      return execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "user.name=Demo", "-c", "user.email=demo@example.com", "-c", "core.autocrlf=false", ...args], {
        cwd: recipes,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
    } catch (e) {
      if (i >= 10) throw new Error(`git ${args[0]}: ${e.stderr || e.message}`);
      execFileSync(process.execPath, ["-e", "setTimeout(() => {}, 300)"]);
    }
  }
}

const dashboard = await startDashboard({
  registryFile: c.registryFile,
  settingsFile: c.settingsFile,
  port: c.port,
  attempts: 1,
  uiDir: join(repo, "dist", "ui"),
  claudeHome: c.home,
  // only the first home-network address, and no Tailscale: the Developer's tailnet never shows
  networkAddresses: () => lanAddresses().slice(0, 1),
  tailscale: new TailscaleWatch(async () => undefined),
});
writeFileSync(c.pidFile, String(process.pid));
console.log(`${c.name} serving at ${dashboard.url}`);

const acts = {
  claude() {
    chat("chat-claude", "claude-code", "recipe-box");
    claude.claimGoal("meal-planner");
    claude.startTask("t4", "meal-planner");
  },
  codex() {
    claude.releaseGoal("meal-planner");
    chat("chat-codex", "codex", "recipe-box");
    codex.claimGoal("meal-planner");
    if (codex.taskStatus("t4", "meal-planner") !== "in progress") codex.startTask("t4", "meal-planner");
  },
  done() {
    appendFileSync(join(recipes, "notes", "meal-planner.md"), "- Print the shopping list\n");
    git("add", "-A");
    git("commit", "-q", "-m", "Print the shopping list");
    const hash = git("rev-parse", "--short=12", "HEAD");
    codex.completeTask("t4", ["notes/meal-planner.md"], undefined, "meal-planner");
    codex.recordEvidence("t4", "meal-planner", { commits: [hash], tests: "61 passed" });
    codex.completeGoal("meal-planner");
  },
  finish() {
    ai.completeTask(work.task, [], undefined, goal);
    ai.completeGoal(goal);
  },
  progress() {
    ai.completeTask(work.task, [], undefined, goal);
    ai.startTask("t4", goal);
  },
  async stop() {
    await dashboard.close();
    rmSync(c.pidFile, { force: true });
    process.exit(0);
  },
};
for (;;) {
  for (const name of existsSync(c.actDir) ? readdirSync(c.actDir) : []) {
    rmSync(join(c.actDir, name), { force: true });
    try {
      await acts[name]?.();
      console.log(`acted: ${name}`);
    } catch (e) {
      console.error(`act ${name} failed: ${e.message}`);
    }
  }
  await pause(200);
}
