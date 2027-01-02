// Settings › Connections: which of the apps `init` knows (Claude Code, Claude Desktop, VS Code, Cursor, Windsurf,
// Codex) are connected to Progressor for a project, and Connect, which makes the same changes init makes for
// one of them. Everything here is init's own logic (init.ts, setupFolder.ts); this file only reads small
// settings files and puts the answers together.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  type AppName,
  type Change,
  type Launch,
  type LocalStep,
  TOML_TABLE,
  appTargets,
  desktopConfigs,
  desktopProject,
  findTomlTable,
  localServer,
  oldServer,
  planApp,
  planDesktop,
  planGlobal,
  planInit,
  stripJsonComments,
} from "./init.js";
import { withPort } from "./addresses.js";
import { PROGRESSOR_DIR } from "./project.js";
import { missingSteps } from "./setupFolder.js";

export type ConnectedApp = "claude-code" | "claude-desktop" | AppName;
export const CONNECTED_APPS: ConnectedApp[] = ["claude-code", "claude-desktop", "vscode", "cursor", "windsurf", "codex"];
const NAMES: Record<ConnectedApp, string> = {
  "claude-code": "Claude Code",
  "claude-desktop": "Claude Desktop",
  vscode: "VS Code",
  cursor: "Cursor",
  windsurf: "Windsurf",
  codex: "Codex",
};

/** connected; old: an older setup (a process for every chat) that Connect upgrades; elsewhere: Claude Desktop on another project. */
export type AppState = "connected" | "old" | "not connected" | "not found" | "elsewhere";

export interface AppStatus {
  app: ConnectedApp;
  name: string;
  state: AppState;
  /** Whether Connect can do anything for it here. */
  canConnect: boolean;
  /** A short extra line, such as the folder Claude Desktop works on. */
  note?: string;
}

export interface AppOptions {
  /** The home folder (the user's settings). */
  home: string;
  /** Claude Code's ~/.claude.json, already read; undefined when there is none. */
  config: Record<string, any> | undefined;
  env: Record<string, string | undefined>;
  platform: NodeJS.Platform;
}

type Json = Record<string, any>;

function readJson(path: string): Json | undefined {
  try {
    const data = JSON.parse(stripJsonComments(readFileSync(path, "utf8"))) as unknown;
    return data && typeof data === "object" && !Array.isArray(data) ? (data as Json) : undefined;
  } catch {
    return undefined;
  }
}

/** Progressor's table in a Codex config.toml: "command" (an older setup), "url", or undefined when it has none. */
function codexEntry(path: string): "command" | "url" | undefined {
  if (!existsSync(path)) return undefined;
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  const at = findTomlTable(lines, TOML_TABLE);
  if (!at) return undefined;
  return lines.slice(at[0], at[1]).some((l) => /^\s*command\s*=/.test(l)) ? "command" : "url";
}

/** Progressor's entry in an app's file, as "command", "url" or undefined. */
function entryKind(app: AppName, path: string): "command" | "url" | undefined {
  if (app === "codex") return codexEntry(path);
  const entry = readJson(path)?.[app === "vscode" ? "servers" : "mcpServers"]?.progressor;
  return entry === undefined ? undefined : oldServer(entry) ? "command" : "url";
}

/** The file an app keeps its settings for every project in, besides the one init writes (Cursor and Codex). */
function globalFile(app: AppName, home: string): string | undefined {
  if (app === "cursor") return join(home, ".cursor", "mcp.json");
  if (app === "codex") return join(home, ".codex", "config.toml");
  return undefined;
}

/** Whether an app's settings say the same once the address's port is put aside (spacing aside too). */
const sameButPort = (now: string, wanted: string, port: number) => withPort(now, port).replace(/\s+/g, "") === wanted.replace(/\s+/g, "");

const samePath = (a: string, b: string, platform: NodeJS.Platform) =>
  platform === "win32" ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b);

function claudeCode(root: string, launch: Launch, { config }: AppOptions): AppStatus {
  const status = (state: AppState, note?: string): AppStatus => ({ app: "claude-code", name: NAMES["claude-code"], state, canConnect: true, note });
  const entries = [localServer(root, config), readJson(join(root, ".mcp.json"))?.mcpServers?.progressor, config?.mcpServers?.progressor];
  if (launch.shared && entries.some(oldServer)) return status("old", "Starts a Progressor process for every chat.");
  return status(entries.some((e) => e !== undefined) ? "connected" : "not connected");
}

function claudeDesktop(root: string, launch: Launch, opts: AppOptions): AppStatus {
  const paths = desktopConfigs({ env: opts.env, platform: opts.platform, home: opts.home });
  const status = (state: AppState, note?: string): AppStatus => ({ app: "claude-desktop", name: NAMES["claude-desktop"], state, canConnect: paths.length > 0, note });
  if (paths.length === 0) return status("not found");
  const its = paths.map(desktopProject).find((p) => p !== undefined);
  if (its === undefined) return status("not connected");
  return samePath(its, root, opts.platform) ? status("connected") : status("elsewhere", `Works on ${its}; it has one project folder at a time.`);
}

function otherApp(app: AppName, root: string, launch: Launch, opts: AppOptions): AppStatus {
  const target = appTargets({ root, home: opts.home }).find((t) => t.app === app);
  const status = (state: AppState, canConnect: boolean, note?: string): AppStatus => ({ app, name: NAMES[app], state, canConnect, note });
  if (!target) return status("not found", false, "Not found for this project on this computer.");
  const here = entryKind(app, target.path);
  const global = globalFile(app, opts.home);
  const everywhere = global && global !== target.path ? entryKind(app, global) : undefined;
  if (!launch.shared) return status(here || everywhere ? "connected" : "not connected", false, "Connect needs Progressor's background process.");
  let differs = false;
  try {
    // another port than this computer's works too (addresses.ts), so it is no older setup
    const change = here === undefined ? undefined : planApp(root, launch, target);
    const port = Number(new URL(launch.hub).port);
    differs = change !== undefined && !(change.contents !== null && existsSync(target.path) && sameButPort(readFileSync(target.path, "utf8"), change.contents, port));
  } catch (e) {
    return status("old", false, (e as Error).message);
  }
  if (here === "command" || everywhere === "command" || differs) return status("old", true, "Starts a Progressor process for every chat.");
  return status(here || everywhere ? "connected" : "not connected", true);
}

/** Every app init knows, in a fixed order, with how it is connected to Progressor for this project. */
export function appStatuses(root: string, launch: Launch, opts: AppOptions): AppStatus[] {
  return CONNECTED_APPS.map((app) =>
    app === "claude-code" ? claudeCode(root, launch, opts) : app === "claude-desktop" ? claudeDesktop(root, launch, opts) : otherApp(app, root, launch, opts),
  );
}

/**
 * What Connect changes for one app, the same as init does: for Claude Code, what the folder lacks plus
 * its old entries upgraded (the cmd /c one and the user-wide one through claude); Claude Desktop pointed at
 * this folder; another app's address entry, with an older entry for every project upgraded.
 */
export function connectPlan(root: string, launch: Launch, app: ConnectedApp, opts: AppOptions): { changes: Change[]; steps: LocalStep[]; problems: string[] } {
  const { home, config } = opts;
  if (app === "claude-code") {
    const dir = join(root, PROGRESSOR_DIR);
    const global = planGlobal(launch, { home, config, only: "code" });
    return {
      changes: [...planInit(root, launch, { missing: { home, config } }).filter((c) => !c.path.startsWith(dir)), ...global.changes],
      steps: [...missingSteps(root, launch, { home, config: config ?? null }), ...global.steps],
      problems: global.problems,
    };
  }
  if (app === "claude-desktop") {
    const changes = desktopConfigs({ env: opts.env, platform: opts.platform, home })
      .map((path) => planDesktop(root, launch, path, { switchProject: true }))
      .filter((c): c is Change => c !== undefined);
    return { changes, steps: [], problems: [] };
  }
  const target = appTargets({ root, home }).find((t) => t.app === app);
  if (!target) return { changes: [], steps: [], problems: [`${NAMES[app]} was not found for this project on this computer.`] };
  const own = planApp(root, launch, target);
  const global = globalFile(app, home);
  const everywhere = planGlobal(launch, { home, config, only: "apps" });
  return {
    changes: [...(own ? [own] : []), ...everywhere.changes.filter((c) => c.path === global && c.path !== target.path)],
    steps: [],
    problems: everywhere.problems.filter((p) => p.startsWith(NAMES[app])),
  };
}
