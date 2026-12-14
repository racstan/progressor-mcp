// `progressor-mcp init [folder] [--yes] [--remove] [--no-server]`: shows what it will change, asks once, then does it.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import {
  type Change,
  type Launch,
  type LocalStep,
  appTargets,
  applyChanges,
  desktopConfigs,
  desktopProject,
  hubPort,
  sharedWanted,
  installedProgram,
  launchFor,
  pickTargets,
  planApp,
  planAppRemove,
  planDesktop,
  planDesktopRemove,
  planGlobal,
  planInit,
  planLocal,
  planLocalRemove,
  planRemove,
  startedViaNpx,
  startedViaUvx,
  typedCommand,
} from "./init.js";

const USAGE = `Usage: progressor-mcp init [folder] [--code | --desktop | --apps | --all] [--yes] [--no-server]
       progressor-mcp init [folder] --remove [--yes]

Sets up a project (the current folder by default) for Progressor and Claude Code: registers the MCP
server in .mcp.json, adds the status hooks to .claude/settings.json, adds a short note for the Agent
to CLAUDE.md and AGENTS.md and creates .progressor/roadmap.md, with a .gitignore that keeps the new plan
out of git until you choose to share it. It lists the changes and asks before making them;
--yes skips the question. --no-server leaves .mcp.json alone, for an app that already runs
Progressor in every folder. --remove takes them out again and leaves .progressor/ alone.

By default it sets up Claude Code in the project and, if the Claude Desktop chat app is installed,
Claude Desktop too. It also gives VS Code, Cursor, Windsurf and Codex, where it finds them, the
address of the shared background process (VS Code where the project has a .vscode folder; Windsurf
in its settings for every project). --code does only Claude Code, --desktop only Claude Desktop,
--apps only the other apps, --all everything. Claude
Desktop works on one project folder at a time (this one); your AI can reach other projects with the
project parameter. When it is done, init starts Progressor once to check that it runs.

.mcp.json gets a command that works on Windows, macOS and Linux alike, so it can be shared. On
Windows, init also asks Claude Code to start Progressor through cmd /c in this folder on this
computer only (claude mcp add --scope local).

Where the shared background process runs, an older setup that starts a Progressor process for every
chat or message is switched to its address: .mcp.json, Claude Code's entry for this folder (Windows'
cmd /c one too) and its prompt hook, and also Claude Code's server and prompt hook for every folder
and Cursor's and Codex's settings for every project, where they start Progressor with a command.`;

/** Claude Code's own settings, only read: init changes them through the claude command. */
export function claudeConfig(): Record<string, any> | undefined {
  try {
    return JSON.parse(readFileSync(join(homedir(), ".claude.json"), "utf8"));
  } catch {
    return undefined;
  }
}

/** Runs the Task's claude commands; on failure, says what to run by hand. Windows needs a shell to find claude.cmd. */
export function runLocal(root: string, step: LocalStep): boolean {
  for (const args of step.commands) {
    const r = spawnSync("claude", args, { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
    if (r.error || r.status !== 0) {
      console.error(
        `\nprogressor: couldn't run claude to ${step.what}. In this folder, run:\n` +
          step.commands.map((a) => `  claude ${a.join(" ")}`).join("\n"),
      );
      return false;
    }
  }
  return true;
}

export interface RunResult {
  status: number | null;
  stdout: string;
  error?: Error;
}
type Runner = (command: string, args: string[]) => RunResult;

const spawnRunner: Runner = (command, args) => {
  const r = spawnSync(command, args, { encoding: "utf8", timeout: 30_000 });
  return { status: r.status, stdout: r.stdout ?? "", error: r.error };
};

/** Starts the server the way the apps will (`--version`), to see that the command works on this computer. */
export function checkServer(launch: Launch, run: Runner = spawnRunner): { ok: true; version: string } | { ok: false } {
  const how = launch.local ?? launch.server;
  const r = run(how.command, [...how.args, "--version"]);
  if (r.error || r.status !== 0) return { ok: false };
  return { ok: true, version: r.stdout.trim() };
}

export async function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await rl.question(question)).trim());
  } finally {
    rl.close();
  }
}

function reportCheck(launch: Launch): void {
  const check = checkServer(launch);
  console.log(
    check.ok
      ? `Checked: Progressor starts fine on this computer (version ${check.version}).`
      : launch.server.command === "uvx"
        ? "Warning: I couldn't start Progressor to check it. Make sure uv is installed (https://docs.astral.sh/uv/) and try again."
        : "Warning: I couldn't start Progressor to check it. Make sure it is installed (npm install -g progressor-mcp) and try again.",
  );
}

/**
 * Chats in a project set up for the shared background process connect to it (memory rule s11), so it
 * is started now; a login entry made by an older version is written again, for its newer settings.
 * With `atLogin` (apps other than Claude Code, which have no hook to start it) it starts at login too.
 */
async function readySharedProcess(atLogin = false): Promise<string> {
  const daemon = await import("./daemonCommand.js");
  try {
    return atLogin || daemon.daemonInstalled() ? await daemon.installDaemon() : await daemon.startDaemon();
  } catch (e) {
    return `Couldn't start the background process (${(e as Error).message}). It starts by itself when a chat begins in this folder.`;
  }
}

export async function runInitCommand(args: string[]): Promise<number> {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  const root = resolve(args.find((a) => !a.startsWith("-")) ?? process.cwd());
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    console.error(`progressor: ${root} is not a folder.\n\n${USAGE}`);
    return 1;
  }
  const remove = args.includes("--remove");
  const noServer = args.includes("--no-server");
  const viaNpx = startedViaNpx();
  const launch = launchFor({ viaNpx, viaUvx: startedViaUvx(), platform: process.platform, installed: installedProgram(process.env, process.platform), shared: sharedWanted(process.env), ...hubPort(process.env) });
  const found = desktopConfigs({ env: process.env, platform: process.platform, home: homedir() });
  const targets = pickTargets(args, found);
  const wantsDesktop = args.includes("--desktop") || args.includes("--all");
  if (args.includes("--desktop") && found.length === 0) {
    console.error("progressor: Claude Desktop doesn't seem to be installed on this computer, so there is nothing to set up. Install it, open it once, and run this again.");
    return 1;
  }
  let changes: Change[] = [];
  const desktopChanges: Change[] = [];
  const appChanges: Change[] = [];
  const appNames: string[] = [];
  if (targets.apps)
    for (const target of appTargets({ root, home: homedir() })) {
      try {
        const c = remove ? planAppRemove(target) : planApp(root, launch, target);
        if (c) {
          appChanges.push(c);
          appNames.push(target.name);
        }
      } catch (e) {
        console.log(`${target.name}: ${(e as Error).message}
`);
      }
    }
  try {
    if (targets.code) changes = remove ? planRemove(root) : planInit(root, launch, { server: !noServer });
    for (const path of targets.desktop) {
      const c = remove
        ? planDesktopRemove(path, args.includes("--desktop") ? undefined : root)
        : planDesktop(root, launch, path, { switchProject: wantsDesktop });
      if (c) desktopChanges.push(c);
      else if (!remove && !wantsDesktop && desktopProject(path) !== undefined && desktopProject(path) !== root)
        console.log(`Claude Desktop stays on ${desktopProject(path)}. To switch it to this folder, run this again with --desktop.
`);
    }
  } catch (e) {
    console.error(`progressor: ${(e as Error).message}`);
    return 1;
  }
  const local = !targets.code ? undefined : remove ? planLocalRemove(root, claudeConfig()) : noServer ? undefined : planLocal(root, launch, claudeConfig());
  // Old entries outside the project (for every folder or project) are upgraded too, never added.
  const global =
    remove || (!targets.code && !targets.apps)
      ? { changes: [], steps: [], problems: [] }
      : planGlobal(launch, { home: homedir(), config: claudeConfig(), only: targets.code && targets.apps ? undefined : targets.code ? "code" : "apps" });
  for (const problem of global.problems) console.log(`${problem}\n`);
  if (wantsDesktop && !args.includes("--desktop") && found.length === 0) console.log("Claude Desktop doesn't seem to be installed here, so only Claude Code is set up.\n");

  if (changes.length === 0 && desktopChanges.length === 0 && appChanges.length === 0 && !local && global.changes.length === 0 && global.steps.length === 0) {
    console.log(remove ? `Progressor is not set up in ${root}; nothing to remove.` : `Progressor is already set up in ${root}; nothing to change.`);
    if (!remove) reportCheck(launch);
    return 0;
  }
  console.log(`${remove ? "Removing Progressor from" : "Setting up Progressor in"} ${root}:\n`);
  for (const c of [...changes, ...desktopChanges, ...appChanges, ...global.changes])
    console.log(`  ${c.contents === null ? "delete" : existsSync(c.path) ? "change" : "create"} ${c.file}: ${c.what}`);
  if (local) console.log(`  run claude: ${local.what}`);
  for (const step of global.steps) console.log(`  run claude: ${step.what}`);
  console.log("");

  if (!args.includes("--yes") && !args.includes("-y")) {
    if (!process.stdin.isTTY) {
      console.log("Run it again with --yes to make these changes.");
      return 1;
    }
    if (!(await confirm("Make these changes? [y/N] "))) {
      console.log("Nothing changed.");
      return 0;
    }
  }
  applyChanges([...changes, ...desktopChanges, ...appChanges, ...global.changes]);
  if (local && !runLocal(root, local)) return 1;
  for (const step of global.steps) if (!runLocal(root, step)) return 1;

  if (remove) {
    console.log("Done. The progress record in .progressor/ is still there; delete it yourself if you no longer want it.");
    return 0;
  }
  const done: string[] = [];
  if (changes.length > 0 || local) done.push("Claude Code is set up in this folder");
  if (desktopChanges.length > 0) done.push("Claude Desktop is set up to use this folder as its project");
  if (appChanges.length > 0) done.push(`${appNames.join(", ")} ${appNames.length > 1 ? "connect" : "connects"} to the shared background process`);
  if (global.changes.length > 0 || global.steps.length > 0) done.push("older settings for every folder now connect to the shared background process");
  console.log(`Done: ${done.join(", and ")}.`);
  reportCheck(launch);
  // Apps other than Claude Code have no hook that starts the shared process, so it starts at login.
  const otherApps = appChanges.length > 0 || global.changes.some((c) => /[\\/]\.(cursor|codex)[\\/]/.test(c.path));
  if (launch.shared && otherApps) console.log(await readySharedProcess(true));
  else if (launch.shared && targets.code) console.log(await readySharedProcess());
  if (appChanges.length > 0) console.log(`Restart ${appNames.join(", ")} (or reload its MCP servers) to connect.`);
  if (desktopChanges.length > 0)
    console.log(
      "Quit Claude Desktop completely and open it again. It works on this one project folder; your AI can reach your other projects by naming them in the project parameter.",
    );
  if (targets.code)
    console.log(
      noServer
        ? "Progressor's tools work right away; the hooks and the notes in CLAUDE.md and AGENTS.md take effect from the next conversation."
        : "Restart Claude Code in this folder to load Progressor, then ask the Agent to plan a Goal.",
    );
  const typed = typedCommand(launch);
  console.log(`See every project's progress with: ${typed} dashboard`);
  console.log(`To keep Progressor running from every login, with no AI app open: ${typed} start --at-login (Settings › Advanced has the same choice).`);
  if (viaNpx)
    console.log(
      "\nThis ran through npx, so the hooks do too, and npx adds about 1.5 seconds to every message. For a faster setup, run\n" +
        `  npm install -g progressor-mcp\n  progressor-mcp init${noServer ? " --no-server" : ""}\n` +
        "which switches the server and the hooks to the global command.",
    );
  return 0;
}
