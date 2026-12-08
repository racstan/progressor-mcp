// `progressor-mcp uninstall [folder] [--yes] [--delete-settings]`: takes out everything Progressor added on this
// computer: the hooks, notes and MCP entries in this folder and every project it knows, in every app, the
// background process and its login entry. Plans (.progressor/) stay; the settings folder goes only when asked.
import { existsSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { defaultRegistryFile, listProjects } from "./dashboard/registry.js";
import {
  type Change,
  type LocalStep,
  appTargets,
  applyChanges,
  desktopConfigs,
  planAppRemove,
  planDesktopRemove,
  planLocalRemove,
  planRemove,
} from "./init.js";
import { claudeConfig, confirm, runLocal } from "./initCommand.js";

export interface UninstallDeps {
  home: string;
  registryFile: string;
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  log: (text: string) => void;
  daemon: { installed: () => boolean; uninstall: () => Promise<string> };
  claudeConfig: () => Record<string, any> | undefined;
  runClaude: (root: string, step: LocalStep) => boolean;
  ask: (question: string) => Promise<boolean>;
}

const USAGE = `Usage: progressor-mcp uninstall [folder] [--yes] [--delete-settings]

Takes out everything Progressor added: its hooks, MCP server entries and notes in CLAUDE.md and AGENTS.md in this
folder (the current one by default) and in every project Progressor knows, in Claude Code, Claude Desktop, VS Code,
Cursor, Windsurf and Codex, and the background process with its login entry. The plans in .progressor/ stay.
--delete-settings also deletes Progressor's own settings folder (~/.progressor). It lists what it will do and asks
first; --yes skips the question. Afterwards, remove the program itself with: npm uninstall -g progressor-mcp`;

export async function runUninstall(args: string[], given: Partial<UninstallDeps> = {}): Promise<number> {
  const d: UninstallDeps = {
    home: homedir(),
    registryFile: defaultRegistryFile(),
    platform: process.platform,
    env: process.env,
    log: (t) => console.log(t),
    daemon: { installed: () => false, uninstall: async () => "" },
    claudeConfig,
    runClaude: runLocal,
    ask: confirm,
    ...given,
  };
  if (!given.daemon) {
    const daemon = await import("./daemonCommand.js");
    d.daemon = { installed: () => daemon.daemonInstalled(d.registryFile), uninstall: () => daemon.uninstallDaemon(d.registryFile) };
  }
  if (args.includes("--help") || args.includes("-h")) {
    d.log(USAGE);
    return 0;
  }
  const root = resolve(args.find((a) => !a.startsWith("-")) ?? process.cwd());
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    d.log(`progressor: ${root} is not a folder.\n\n${USAGE}`);
    return 1;
  }
  const folders = [root];
  try {
    for (const p of listProjects(d.registryFile)) if (!folders.some((f) => f.toLowerCase() === p.root.toLowerCase())) folders.push(p.root);
  } catch {
    // an unreadable list of projects: this folder alone
  }
  const changes: Change[] = [];
  const locals: { root: string; step: LocalStep }[] = [];
  const seen = new Set<string>();
  const add = (c: Change | undefined) => {
    if (c && !seen.has(c.path)) {
      seen.add(c.path);
      changes.push(c);
    }
  };
  for (const folder of folders) {
    if (!existsSync(folder)) continue;
    try {
      planRemove(folder).forEach(add);
      for (const t of appTargets({ root: folder, home: d.home })) add(planAppRemove(t, { user: true }));
      const local = planLocalRemove(folder, d.claudeConfig());
      if (local) locals.push({ root: folder, step: local });
    } catch (e) {
      d.log(`${folder}: ${(e as Error).message}\n`);
    }
  }
  for (const path of desktopConfigs({ env: d.env, platform: d.platform, home: d.home })) {
    try {
      add(planDesktopRemove(path));
    } catch (e) {
      d.log(`${path}: ${(e as Error).message}\n`);
    }
  }
  const login = d.daemon.installed();
  const settingsDir = dirname(d.registryFile);
  const deleteSettings = args.includes("--delete-settings") && existsSync(settingsDir);

  if (changes.length === 0 && locals.length === 0 && !login && !deleteSettings) {
    d.log("Progressor is not set up here; nothing to remove (the plans in .progressor/ stay).");
    return 0;
  }
  d.log("Removing Progressor:\n");
  for (const c of changes) d.log(`  ${c.contents === null ? "delete" : "change"} ${c.path}: ${c.what}`);
  for (const l of locals) d.log(`  run claude in ${l.root}: ${l.step.what}`);
  if (login) d.log("  stop the background process and its start at login");
  if (deleteSettings) d.log(`  delete ${settingsDir} (Progressor's settings and its list of projects)`);
  d.log("");
  if (!args.includes("--yes") && !args.includes("-y")) {
    if (!process.stdin.isTTY && !given.ask) {
      d.log("Run it again with --yes to make these changes.");
      return 1;
    }
    if (!(await d.ask("Make these changes? [y/N] "))) {
      d.log("Nothing changed.");
      return 0;
    }
  }
  applyChanges(changes);
  let failed = false;
  for (const l of locals) if (!d.runClaude(l.root, l.step)) failed = true;
  if (login)
    d.log(
      await d.daemon.uninstall().catch((e: Error) => {
        failed = true;
        return `Couldn't stop the background process: ${e.message}`;
      }),
    );
  if (deleteSettings) rmSync(settingsDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  d.log(
    "Done. The plans in .progressor/ are still in each project; delete them yourself if you no longer want them." +
      (deleteSettings ? "" : " Progressor's own settings folder stays too (--delete-settings removes it).") +
      "\nTo remove the program itself: npm uninstall -g progressor-mcp",
  );
  return failed ? 1 : 0;
}
