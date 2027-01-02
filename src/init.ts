// `progressor-mcp init`: sets a project up for Progressor in one go. It registers the MCP server in
// .mcp.json, adds the Claude Code hooks to .claude/settings.json, puts a short note for the Agent in
// CLAUDE.md and AGENTS.md and creates the Roadmap. Every change is worked out first, so the Developer sees the
// list before anything is written; running it again changes nothing, and --remove undoes it all
// except the progress record.
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { jsoncSet, stripJsonComments } from "./jsonc.js";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { DEFAULT_PORT, chosenPort } from "./port.js";
import { PRIVATE_GITIGNORE, PROGRESSOR_DIR, ROADMAP_FILE } from "./project.js";

/** How the Agent's app starts Progressor, and the command the hooks run. */
export interface Launch {
  /** The entry for the shared .mcp.json, the same on every system. */
  server: { command: string; args: string[] };
  /** The hook command without its event, such as "progressor-mcp hook". */
  hook: string;
  /** On Windows, the entry Claude Code needs on this computer; it goes in Claude Code's local settings. */
  local?: { command: string; args: string[] };
  /**
   * The shared process's address, such as http://localhost:23682: the prompt and stop hooks post to it
   * (Claude Code http hooks), so no Node process starts for every message (memory rule s11).
   */
  hub: string;
  /**
   * Whether chats use the shared background process (memory rule s11): .mcp.json connects to it over
   * HTTP and the prompt and stop hooks post to it. False where there is none (PROGRESSOR_DASHBOARD=off,
   * a container): each chat starts its own server, as before.
   */
  shared: boolean;
  /** The entry for the shared .mcp.json: the shared process's address, or the command when not shared. */
  mcp: Json;
}

/** Whether this computer runs chats through the shared background process (see Launch.shared). */
export const sharedWanted = (env: Record<string, string | undefined>): boolean => env.PROGRESSOR_DASHBOARD !== "off" && !env.PROGRESSOR_CONTAINER;

/**
 * The local entry's address for a folder: the shared process's, with the folder in ?root=, so each chat
 * is tied to its project from its first message (Claude Code keeps the query in an HTTP server's URL).
 */
export const localUrl = (launch: Launch, root: string) => `${launch.hub}/mcp?root=${encodeURIComponent(root)}`;

/** The dashboard's port for launchFor: PROGRESSOR_PORT, else the one kept on this computer (port.ts). */
export const hubPort = (env: Record<string, string | undefined>): { port: number } => ({ port: chosenPort(env) });

/**
 * Whether Claude Code in this folder uses the shared process: its prompt hook posts to it, or its
 * MCP entry connects to it over HTTP. Then a chat starting there starts the shared process if needed.
 */
export function usesSharedProcess(root: string, home: string): boolean {
  const http = (h: any) => h?.type === "http" && /\/hook\/prompt$/.test(String(h.url));
  for (const [dir, file] of [[root, SETTINGS_FILE], [root, LOCAL_SETTINGS_FILE], [home, join(".claude", "settings.json")]] as const) {
    const settings = readSettings(dir, file);
    if (settings === "unreadable" || !settings) continue;
    const entries: any[] = Array.isArray(settings.hooks?.UserPromptSubmit) ? settings.hooks.UserPromptSubmit : [];
    if (entries.some((e) => Array.isArray(e?.hooks) && e.hooks.some(http))) return true;
  }
  try {
    return readJson(root, MCP_FILE)?.mcpServers?.[SERVER_NAME]?.type === "http";
  } catch {
    return false;
  }
}

/** Started through npx when the running script sits in npm's npx cache. */
export const startedViaNpx = (script = process.argv[1] ?? "") => /[\\/]_npx[\\/]/.test(script);

/** The command a person types to run Progressor the way it was started, such as `uvx progressor-mcp`. */
export const typedCommand = (launch: Launch) => [launch.server.command, ...launch.server.args].join(" ");

/** Started through uvx: the Python package's launcher says so in PROGRESSOR_INSTALL. */
export const startedViaUvx = (env: NodeJS.ProcessEnv = process.env) => env.PROGRESSOR_INSTALL === "uvx";

/**
 * The global command when Progressor is installed globally, else npx. On Windows the app starts the
 * server without a shell, so the npm launcher needs `cmd /c` in front of it. That would break the
 * server on macOS and Linux, so .mcp.json, which teammates share, gets the plain command and the
 * wrapped one goes in Claude Code's local settings for this folder, which win over .mcp.json and
 * stay on this computer. Hooks run in a shell, so they need no wrapper.
 */
export function launchFor({
  viaNpx,
  viaUvx = false,
  platform,
  installed = false,
  port = DEFAULT_PORT,
  shared = true,
}: {
  viaNpx: boolean;
  viaUvx?: boolean;
  platform: NodeJS.Platform;
  installed?: boolean;
  /** The dashboard's port (hubPort). */
  port?: number;
  /** Chats use the shared background process (sharedWanted). */
  shared?: boolean;
}): Launch {
  const base = viaUvx ? ["uvx", "progressor-mcp"] : viaNpx ? ["npx", "-y", "progressor-mcp"] : ["progressor-mcp"];
  // A hook runs on every message: npx spends about two seconds looking the package up each time, so
  // the installed program runs it when there is one (installedProgram), whatever started the server.
  const hookBase = viaNpx && !viaUvx && installed ? ["progressor-mcp"] : base;
  const server = { command: base[0]!, args: base.slice(1) };
  const hub = `http://localhost:${port}`;
  const launch: Launch = { server, hook: `${hookBase.join(" ")} hook`, hub, shared, mcp: shared ? { type: "http", url: `${hub}/mcp` } : server };
  // uvx is a real program, not an npm launcher script, so Windows starts it without cmd /c.
  if (platform === "win32" && !viaUvx) launch.local = { command: "cmd", args: ["/c", ...base] };
  return launch;
}

export interface Change {
  /** The file, relative to the project folder. */
  file: string;
  /** What changes, in a few words, for the list shown before anything is written. */
  what: string;
  /** The new contents, or null to delete the file. */
  contents: string | null;
  /** Where to write it. */
  path: string;
}

export function applyChanges(changes: Change[]): void {
  for (const c of changes) {
    if (c.contents === null) {
      rmSync(c.path, { force: true });
    } else {
      mkdirSync(dirname(c.path), { recursive: true });
      writeFileSync(c.path, c.contents);
    }
  }
}

/** `claude` commands to run in the project folder, for settings Claude Code keeps outside it. */
export interface LocalStep {
  what: string;
  commands: string[][];
}

const realPath = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

/**
 * Claude Code's ~/.claude.json keeps settings per folder. On Windows it may write the folder with forward
 * slashes, and on macOS a folder may be named by another path to it (/var is /private/var).
 */
export function projectEntry(root: string, config: Json | undefined): Json | undefined {
  const projects = config?.projects;
  if (!projects || typeof projects !== "object") return undefined;
  const direct = projects[root] ?? projects[root.split("\\").join("/")];
  if (direct) return direct;
  // only folders with the same last name can be the same folder, so few are looked up on disk
  const name = basename(root);
  const real = realPath(root);
  const key = Object.keys(projects).find((k) => basename(k) === name && realPath(k) === real);
  return key === undefined ? undefined : projects[key];
}

/** This folder's local Progressor server in Claude Code's ~/.claude.json, if any. */
export function localServer(root: string, config: Json | undefined): Json | undefined {
  return projectEntry(root, config)?.mcpServers?.[SERVER_NAME];
}

const removeLocal = () => ["mcp", "remove", "--scope", "local", SERVER_NAME];

/**
 * The entry for this folder in Claude Code's local settings on this computer, unless it is there
 * already: with the shared process, its address with this folder's path (localUrl), on every system,
 * which also replaces the cmd /c entry older setups made on Windows; without it, on Windows only, the
 * wrapped command.
 */
export function planLocal(root: string, launch: Launch, config: Json | undefined): LocalStep | undefined {
  const current = localServer(root, config);
  if (launch.shared) {
    const url = localUrl(launch, root);
    if (current?.type === "http" && current.url === url) return undefined;
    return {
      what: `${current ? "update" : "add"} the "${SERVER_NAME}" MCP server for this folder on this computer, connecting to the shared background process with this folder's path`,
      commands: [...(current ? [removeLocal()] : []), ["mcp", "add", "--scope", "local", "--transport", "http", SERVER_NAME, url]],
    };
  }
  if (!launch.local) return undefined;
  if (current?.command === launch.local.command && JSON.stringify(current.args ?? []) === JSON.stringify(launch.local.args)) return undefined;
  const how = [launch.local.command, ...launch.local.args];
  return {
    what: `${current ? "update" : "add"} the "${SERVER_NAME}" MCP server for this folder on this computer (${how.join(" ")}), which Windows needs`,
    commands: [...(current ? [removeLocal()] : []), ["mcp", "add", "--scope", "local", SERVER_NAME, "--", ...how]],
  };
}

/** Takes the local entry that planLocal added out again. */
export function planLocalRemove(root: string, config: Json | undefined): LocalStep | undefined {
  if (localServer(root, config) === undefined) return undefined;
  return { what: `remove the "${SERVER_NAME}" MCP server for this folder on this computer`, commands: [removeLocal()] };
}

/** Whether a command can be found the way an app finds it: as a path, or in a PATH folder, with PATHEXT's extensions on Windows. */
export function onPath(command: string, env: Record<string, string | undefined>, platform: NodeJS.Platform): boolean {
  const exts = platform === "win32" ? ["", ...(env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)] : [""];
  const dirs = isAbsolute(command) ? [""] : (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean);
  // Windows doesn't mind the case of an extension (PATHEXT says .CMD, npm writes .cmd); try both where the disk does
  const cases = (ext: string) => (ext === ext.toLowerCase() ? [ext] : [ext, ext.toLowerCase()]);
  return dirs.some((dir) => exts.some((ext) => cases(ext).some((e) => existsSync(join(dir, command + e)))));
}

/** PATH folders that hold a copy only one run can see: npx's own (in its cache) and a project's node_modules/.bin. */
const borrowedBin = (dir: string) => /[\\/]_npx[\\/]/.test(dir) || /[\\/]node_modules[\\/]\.bin[\\/]?$/.test(dir);

/**
 * Whether progressor-mcp is installed as a program of its own (npm install -g), so a hook can run it
 * directly. npx puts its temporary copy on PATH for the run, so those folders don't count.
 */
export function installedProgram(env: Record<string, string | undefined>, platform: NodeJS.Platform): boolean {
  const dirs = (env.PATH ?? env.Path ?? "").split(delimiter).filter((d) => d && !borrowedBin(d));
  return onPath("progressor-mcp", { ...env, PATH: dirs.join(delimiter), Path: undefined }, platform);
}

/**
 * A warning for the Agent when .mcp.json starts Progressor with a command this computer doesn't
 * have, such as Windows' cmd on a Mac. Claude Code then fails quietly, while the hooks still run.
 */
export function launcherWarning(root: string, canRun: (command: string) => boolean): string | undefined {
  let command: unknown;
  try {
    command = readJson(root, MCP_FILE)?.mcpServers?.[SERVER_NAME]?.command;
  } catch {
    return undefined;
  }
  if (typeof command !== "string" || canRun(command)) return undefined;
  return (
    `Warning: Claude Code can't start Progressor's MCP server in this folder: .mcp.json starts it with "${command}", ` +
    "which this computer doesn't have. Tell the Developer, and offer to run `progressor-mcp init` in this folder, which fixes it."
  );
}

const MCP_FILE = ".mcp.json";
const SETTINGS_FILE = join(".claude", "settings.json");
const LOCAL_SETTINGS_FILE = join(".claude", "settings.local.json");
// Claude Code reads CLAUDE.md; most other apps (Cursor, Copilot, Windsurf, Codex) read AGENTS.md.
const NOTE_FILES = ["CLAUDE.md", "AGENTS.md"];
const SERVER_NAME = "progressor";
/** Every hook name Progressor ever wrote (Stop and SessionEnd only in older setups: remove still takes them out). */
const HOOKS = { SessionStart: "session-start", UserPromptSubmit: "prompt", Stop: "stop", SessionEnd: "session-end" } as const;
/** The hooks setup writes: they bring the plan to the Agent; a setup without them has no hooks at all (hooksMissing). */
const NEEDED_HOOKS = { SessionStart: HOOKS.SessionStart, UserPromptSubmit: HOOKS.UserPromptSubmit };
const NOTE_START = "<!-- progressor:start -->";
const NOTE_END = "<!-- progressor:end -->";
const NOTE = `${NOTE_START}
## Progressor

This project keeps its plan with Progressor, an MCP server. The plan is in \`.progressor/\`: change it only through the Progressor tools, never by editing those files. Call \`get_status\` at the start of a conversation and after your context is compressed, keep the Tasks up to date as you work, and declare a Detour (\`start_detour\`) before doing anything that is not the current Task.
${NOTE_END}`;

type Json = Record<string, any>;

const withEol = (text: string, eol: string) => (eol === "\n" ? text : text.replace(/\n/g, eol));

/**
 * Where Progressor's note sits in a file, or undefined when it has none. A start marker without its
 * end, a second copy, or an end without a start means the file was edited by hand; setup and --remove
 * then stop with a clear message instead of guessing what to cut out.
 */
function findNote(text: string, file: string): { start: number; end: number } | undefined {
  const count = (marker: string) => text.split(marker).length - 1;
  const starts = count(NOTE_START);
  const ends = count(NOTE_END);
  if (starts === 0 && ends === 0) return undefined;
  const start = text.indexOf(NOTE_START);
  const end = text.indexOf(NOTE_END);
  const fix = "Nothing was changed. Fix it by hand (keep one pair of those lines, or delete them all) and run this again.";
  if (starts > 1 || ends > 1) return fail(`${file} has Progressor's note more than once (${NOTE_START} ... ${NOTE_END}). ${fix}`);
  if (starts === 1 && ends === 1 && end > start) return { start, end: end + NOTE_END.length };
  return fail(`${file} has a damaged Progressor note: the ${starts ? NOTE_START : NOTE_END} line has no matching ${starts ? NOTE_END : NOTE_START} line, or they are the wrong way round. ${fix}`);
}

function fail(message: string): never {
  throw new Error(message);
}

const display = (file: string) => file.split("\\").join("/");
const text = (data: Json) => `${JSON.stringify(data, null, 2)}\n`;

/** `comments`: for a file whose text is only edited in place (editSettings), so comments are fine. */
function readJson(root: string, file: string, comments = false): Json | undefined {
  const path = join(root, file);
  if (!existsSync(path)) return undefined;
  const raw = readFileSync(path, "utf8");
  if (!raw.trim()) return {};
  try {
    const data = JSON.parse(comments ? stripJsonComments(raw) : raw) as unknown;
    if (data && typeof data === "object" && !Array.isArray(data)) return data as Json;
  } catch {
    // reported below
  }
  throw new Error(`${file} is not valid JSON; fix it (or move it aside) and run init again.`);
}

export { stripJsonComments };

/** A settings file read the way Claude Code reads it; undefined when missing, "unreadable" when it can't be parsed. */
function readSettings(dir: string, file: string): Json | undefined | "unreadable" {
  const path = join(dir, file);
  if (!existsSync(path)) return undefined;
  try {
    const raw = readFileSync(path, "utf8");
    if (!raw.trim()) return {};
    const data = JSON.parse(stripJsonComments(raw)) as unknown;
    return data && typeof data === "object" && !Array.isArray(data) ? (data as Json) : "unreadable";
  } catch {
    return "unreadable";
  }
}

/** A hook entry that runs one of Progressor's hook commands, whichever way it starts Progressor, or posts to its http hook. */
const isProgressorHook = (h: any, event: string) =>
  (typeof h?.command === "string" && new RegExp(`progressor-mcp(@\\S+)? hook ${event}\\b`).test(h.command)) ||
  (h?.type === "http" && typeof h.url === "string" && new RegExp(`^https?://(localhost|127\\.0\\.0\\.1)(:\\d+)?/hook/${event}$`).test(h.url));

/**
 * The hook entry init writes for an event. SessionStart stays a command (Claude Code runs only command
 * hooks there), which also starts the shared process when it isn't running; the others post to it.
 */
export function hookEntry(launch: Launch, event: keyof typeof HOOKS): Json {
  const name = HOOKS[event];
  return event === "SessionStart" || !launch.shared
    ? { type: "command", command: `${launch.hook} ${name}${QUIET}` }
    : { type: "http", url: `${launch.hub}/hook/${name}`, timeout: 10 };
}

/**
 * Added to a hook's command so a hook left behind after Progressor is gone (the program uninstalled, npx offline)
 * ends quietly with success instead of showing "command not found" on every message. Works in sh, cmd and PowerShell 7.
 */
export const QUIET = " || exit 0";

/** How a hook entry is said in the list of changes. */
const hookSaid = (h: Json) => (h.type === "http" ? `posting to ${h.url}` : String(h.command));

/** Whether a settings file has both of Progressor's hooks; false for one that is missing, "unreadable" when it can't be parsed. */
function hasHooks(dir: string, file: string): boolean | "unreadable" {
  const settings = readSettings(dir, file);
  if (settings === "unreadable") return settings;
  const hooks = settings?.hooks;
  return Object.entries(NEEDED_HOOKS).every(([event, name]) =>
    (Array.isArray(hooks?.[event]) ? hooks[event] : []).some((e: any) => Array.isArray(e?.hooks) && e.hooks.some((h: any) => isProgressorHook(h, name))),
  );
}

/**
 * A line for the Agent when this project's hooks start Progressor through npx (about two seconds on
 * every message) while it is installed here, so the installed program could run them (launchFor).
 * A hook pinned to a version (progressor-mcp@1.2.0) was chosen on purpose and is left alone.
 */
function slowHooksAdvice(root: string, launch: Launch): string | undefined {
  if (/^npx\b/.test(launch.hook)) return undefined;
  const settings = readSettings(root, SETTINGS_FILE);
  if (!settings || settings === "unreadable") return undefined;
  const viaNpx = Object.entries(NEEDED_HOOKS).some(([event, name]) =>
    (Array.isArray(settings.hooks?.[event]) ? settings.hooks[event] : []).some(
      (e: any) => Array.isArray(e?.hooks) && e.hooks.some((h: any) => isProgressorHook(h, name) && /^npx\b.*\bprogressor-mcp hook\b/.test(h.command)),
    ),
  );
  if (!viaNpx) return undefined;
  let inMcpJson = false;
  try {
    inMcpJson = readJson(root, MCP_FILE)?.mcpServers?.[SERVER_NAME] !== undefined;
  } catch {
    // a broken .mcp.json: the init without the server is the safe advice
  }
  const command = `${launch.hook.replace(/ hook$/, "")} init${inMcpJson ? "" : " --no-server"}`;
  return (
    "This project's hooks start Progressor through npx, which adds about two seconds to every message, while Progressor is installed on this computer. " +
    `Offer to run \`${command}\` in this folder, which points them at the installed program.`
  );
}

/**
 * A line for the Agent when this project is still set up the old way (a server started for every chat,
 * or a Node process for every message: memory rule s11) while this computer has the shared process.
 */
function oldSetupAdvice(root: string, launch: Launch): string | undefined {
  if (!launch.shared) return undefined;
  const settings = readSettings(root, SETTINGS_FILE);
  const prompts: any[] = settings && settings !== "unreadable" && Array.isArray(settings.hooks?.UserPromptSubmit) ? settings.hooks.UserPromptSubmit : [];
  const commandHook = prompts.some((e: any) => Array.isArray(e?.hooks) && e.hooks.some((h: any) => isProgressorHook(h, HOOKS.UserPromptSubmit) && typeof h.command === "string"));
  let server: any;
  try {
    server = readJson(root, MCP_FILE)?.mcpServers?.[SERVER_NAME];
  } catch {
    // a broken .mcp.json: nothing to switch
  }
  const commandServer = typeof server?.command === "string";
  if (!commandHook && !commandServer) return undefined;
  const command = `${launch.hook.replace(/ hook$/, "")} init${server === undefined ? " --no-server" : ""}`;
  return (
    "This project still starts a Progressor process for every chat or every message, which uses several times the memory of the shared background process. " +
    `Offer to run \`${command}\` in this folder, which switches it to the shared process.`
  );
}

/** Whether Progressor's hooks are set up for this folder, however old the setup. */
export function hooksPresent(root: string, home: string): boolean {
  return [hasHooks(root, SETTINGS_FILE), hasHooks(root, LOCAL_SETTINGS_FILE), hasHooks(home, SETTINGS_FILE)].includes(true);
}

/** Whether no Progressor hooks are set up for this folder (project, local or user settings), as far as can be read. */
export function hooksMissing(root: string, home: string): boolean {
  return [hasHooks(root, SETTINGS_FILE), hasHooks(root, LOCAL_SETTINGS_FILE), hasHooks(home, SETTINGS_FILE)].every((h) => h === false);
}

/**
 * A line for the Agent when Claude Code has no Progressor hooks for this folder (in the project's
 * settings, its local settings or the user's), saying how to add them; undefined when they are there.
 * Without the prompt hook, the Developer's dashboard messages reach the Agent only at its next call.
 */
export function hooksAdvice(root: string, home: string, launch: Launch): string | undefined {
  const found = [
    { name: display(SETTINGS_FILE), has: hasHooks(root, SETTINGS_FILE) },
    { name: display(LOCAL_SETTINGS_FILE), has: hasHooks(root, LOCAL_SETTINGS_FILE) },
    { name: "your own ~/.claude/settings.json", has: hasHooks(home, SETTINGS_FILE) },
  ];
  if (found.some((f) => f.has === true)) {
    return slowHooksAdvice(root, launch) ?? oldSetupAdvice(root, launch);
  }
  const unreadable = found.filter((f) => f.has === "unreadable").map((f) => f.name);
  if (unreadable.length > 0)
    return `Progressor couldn't read ${unreadable.join(" or ")}, so it can't tell whether its hooks are set up. If Claude Code reads that file fine, ignore this; otherwise fix the file.`;
  let inMcpJson = false;
  try {
    inMcpJson = readJson(root, MCP_FILE)?.mcpServers?.[SERVER_NAME] !== undefined;
  } catch {
    // a broken .mcp.json: the init without the server is the safe advice
  }
  const command = `${launch.hook.replace(/ hook$/, "")} init${inMcpJson ? "" : " --no-server"}`;
  return (
    "Hooks aren't set up in this project, so the Developer's dashboard messages reach you only when you call Progressor. " +
    `Offer to run \`${command}\` in this folder, which adds them to .claude/settings.json.`
  );
}

/**
 * The new text of .claude/settings.json: only the changed hook events are rewritten, so the user's
 * comments and spacing stay. `next` is what the file holds afterwards; null (delete the file) when
 * that is nothing and there is no comment to keep.
 */
const NL = String.fromCharCode(10);

function editSettings(root: string, next: Json, touched: { event: string; value: unknown }[], dropHooks = false, file = SETTINGS_FILE): string | null {
  const path = join(root, file);
  const raw = existsSync(path) ? readFileSync(path, "utf8") : "";
  let out = raw;
  for (const t of touched) out = jsoncSet(out, ["hooks", t.event], t.value);
  if (dropHooks) out = jsoncSet(out, ["hooks"], undefined);
  if (Object.keys(next).length === 0 && !/\/\/|\/\*/.test(out)) return null;
  return out.trim() === "" ? text(next) : out.endsWith(NL) ? out : out + NL;
}

const change = (root: string, file: string, what: string, contents: string | null): Change => ({
  file: display(file),
  what,
  contents,
  path: join(root, file),
});

/** For setting a folder up without touching what already works: where to look for the user's own Claude Code settings. */
export interface MissingOnly {
  /** The folder holding .claude/settings.json (the user's hooks); the home folder. */
  home: string;
  /** Claude Code's ~/.claude.json, read once by the caller (its local and user MCP servers). */
  config: Json | undefined;
}

/** Whether Progressor has an MCP entry for this folder at any scope: .mcp.json, Claude Code's local entry or the user's. */
function serverEntryAnywhere(root: string, { config }: MissingOnly): boolean {
  try {
    if (readJson(root, MCP_FILE)?.mcpServers?.[SERVER_NAME] !== undefined) return true;
  } catch {
    // a broken .mcp.json is reported by planInit when it has to write it
  }
  return config?.mcpServers?.[SERVER_NAME] !== undefined || localServer(root, config) !== undefined;
}

/** Whether one of Progressor's hooks for this event is set up in the project's, its local or the user's settings. */
function hookAnywhere(root: string, home: string, event: string, name: string): boolean {
  return ([[root, SETTINGS_FILE], [root, LOCAL_SETTINGS_FILE], [home, SETTINGS_FILE]] as const).some(([dir, file]) => {
    const settings = readSettings(dir, file);
    const entries = settings && settings !== "unreadable" && Array.isArray(settings.hooks?.[event]) ? settings.hooks[event] : [];
    return entries.some((e: any) => Array.isArray(e?.hooks) && e.hooks.some((h: any) => isProgressorHook(h, name)));
  });
}

/** A Progressor MCP entry that starts a process for every chat (a command, Windows' cmd /c too) instead of the shared process's address. */
export const oldServer = (entry: unknown): boolean => typeof (entry as Json | undefined)?.command === "string";

/** The Progressor prompt hooks in a settings object that start a process for every message (a command), not posting to the shared process. */
function oldPromptHooks(settings: Json | undefined | "unreadable"): Json[] {
  if (!settings || settings === "unreadable" || !Array.isArray(settings.hooks?.UserPromptSubmit)) return [];
  return settings.hooks.UserPromptSubmit.flatMap((e: any) => (Array.isArray(e?.hooks) ? e.hooks : [])).filter(
    (h: any) => isProgressorHook(h, HOOKS.UserPromptSubmit) && typeof h.command === "string",
  );
}

/**
 * A settings file's old prompt hooks switched to posting to the shared process, its other text kept
 * (comments too); undefined when it has none, or there is no shared process.
 */
function upgradeHooks(dir: string, file: string, launch: Launch): { what: string; contents: string | null } | undefined {
  if (!launch.shared) return undefined;
  const settings = readSettings(dir, file);
  if (oldPromptHooks(settings).length === 0 || !settings || settings === "unreadable") return undefined;
  const wanted = hookEntry(launch, "UserPromptSubmit");
  const kept = (settings.hooks.UserPromptSubmit as any[])
    .map((e) => (Array.isArray(e?.hooks) ? { ...e, hooks: e.hooks.filter((h: any) => !(isProgressorHook(h, HOOKS.UserPromptSubmit) && typeof h.command === "string")) } : e))
    .filter((e) => !Array.isArray(e?.hooks) || e.hooks.length > 0);
  const hasNew = kept.some((e) => Array.isArray(e?.hooks) && e.hooks.some((h: any) => isProgressorHook(h, HOOKS.UserPromptSubmit)));
  const value = hasNew ? kept : [...kept, { hooks: [wanted] }];
  const hooks = { ...settings.hooks, UserPromptSubmit: value };
  return {
    what: `update the UserPromptSubmit hook (${hookSaid(wanted)}), instead of starting Progressor for every message`,
    contents: editSettings(dir, { ...settings, hooks }, [{ event: "UserPromptSubmit", value }], false, file),
  };
}

/** What planGlobal found: file changes, `claude` commands, and files it couldn't read. */
export interface GlobalPlan {
  changes: Change[];
  steps: LocalStep[];
  problems: string[];
}

/**
 * Old entries outside any project, upgraded to the shared process's address: Claude Code's user-wide
 * server (through the claude command) and prompt hook, and Cursor's and Codex's settings for every
 * project. An entry is only replaced, never added: an app with none is set up per project. `only`
 * picks Claude Code's ("code") or the other apps' ("apps"). Nothing without a shared process.
 */
export function planGlobal(launch: Launch, { home, config, only }: { home: string; config: Json | undefined; only?: "code" | "apps" }): GlobalPlan {
  const out: GlobalPlan = { changes: [], steps: [], problems: [] };
  if (!launch.shared) return out;
  const address = `${launch.hub}/mcp`;
  if (only !== "apps") {
    if (oldServer(config?.mcpServers?.[SERVER_NAME]))
      out.steps.push({
        what: `update the "${SERVER_NAME}" MCP server Claude Code uses in every folder, connecting to the shared background process`,
        commands: [
          ["mcp", "remove", "--scope", "user", SERVER_NAME],
          ["mcp", "add", "--scope", "user", "--transport", "http", SERVER_NAME, address],
        ],
      });
    const hooks = upgradeHooks(home, SETTINGS_FILE, launch);
    if (hooks) out.changes.push({ file: display(join(home, SETTINGS_FILE)), what: hooks.what, contents: hooks.contents, path: join(home, SETTINGS_FILE) });
  }
  if (only !== "code") {
    const cursor = join(home, ".cursor", "mcp.json");
    try {
      const data = readAppJson(cursor);
      if (oldServer(data.mcpServers?.[SERVER_NAME]))
        out.changes.push({
          file: display(cursor),
          what: `update the "${SERVER_NAME}" server Cursor uses in every project, connecting to the shared background process`,
          contents: text({ ...data, mcpServers: { ...data.mcpServers, [SERVER_NAME]: { url: address } } }),
          path: cursor,
        });
    } catch (e) {
      out.problems.push(`Cursor: ${(e as Error).message}`);
    }
    const codex = join(home, ".codex", "config.toml");
    const toml = existsSync(codex) ? readFileSync(codex, "utf8") : "";
    const lines = toml.split(/\r?\n/);
    const at = findTomlTable(lines, TOML_TABLE);
    if (at && lines.slice(at[0], at[1]).some((l) => /^\s*command\s*=/.test(l)))
      out.changes.push({
        file: display(codex),
        what: `update the "${SERVER_NAME}" server Codex uses in every project, connecting to the shared background process`,
        contents: setTomlTable(toml, TOML_TABLE, `url = "${address}"`),
        path: codex,
      });
  }
  return out;
}

/**
 * The changes that set a project up. Without the server (`server: false`), .mcp.json is left alone:
 * that is for an app that already runs Progressor in this folder, say from the user's own MCP
 * settings, where a project entry would only start a second copy.
 */
export function planInit(root: string, launch: Launch, { server = true, missing }: { server?: boolean; missing?: MissingOnly } = {}): Change[] {
  const changes: Change[] = [];

  const mcp = server ? (readJson(root, MCP_FILE) ?? {}) : {};
  const current = mcp.mcpServers?.[SERVER_NAME];
  const serverWanted = missing
    ? !serverEntryAnywhere(root, missing) || (launch.shared && oldServer(current))
    : JSON.stringify(current) !== JSON.stringify(launch.mcp);
  if (server && serverWanted) {
    const next = { ...mcp, mcpServers: { ...(mcp.mcpServers ?? {}), [SERVER_NAME]: launch.mcp } };
    const how = launch.shared ? `connecting to the shared background process at ${launch.mcp.url}` : [launch.server.command, ...launch.server.args].join(" ");
    changes.push(change(root, MCP_FILE, `${current ? "update" : "add"} the "${SERVER_NAME}" MCP server (${how})`, text(next)));
  }

  const settings = readJson(root, SETTINGS_FILE, true) ?? {};
  const hooks: Json = { ...(settings.hooks ?? {}) };
  const edits: string[] = [];
  const touched: string[] = [];
  // Only the hooks that bring the plan to the Agent: chats are counted from the logs (costCatchUp.ts), with no hook.
  const oldHere = (event: string) => launch.shared && event === "UserPromptSubmit" && oldPromptHooks(settings).length > 0;
  const needsHooks = !missing || Object.entries(NEEDED_HOOKS).some(([event, name]) => !hookAnywhere(root, missing.home, event, name) || oldHere(event));
  for (const [event, name] of Object.entries(NEEDED_HOOKS)) {
    if (!needsHooks) break;
    const wanted = hookEntry(launch, event as keyof typeof HOOKS);
    const entries: any[] = Array.isArray(hooks[event]) ? hooks[event] : [];
    const ours = entries.flatMap((e) => (Array.isArray(e?.hooks) ? e.hooks : [])).filter((h: any) => isProgressorHook(h, name));
    if (ours.length === 1 && JSON.stringify(ours[0]) === JSON.stringify(wanted)) continue;
    // Only what is missing: a hook that works, whichever way it starts Progressor, is never rewritten.
    // An old prompt hook (a Node process for every message) is upgraded in place, though it works.
    if (missing && hookAnywhere(root, missing.home, event, name) && !oldHere(event)) continue;
    // Drop any older Progressor hook (say, an npx one) and add the current one.
    const kept = entries
      .map((e) => (Array.isArray(e?.hooks) ? { ...e, hooks: e.hooks.filter((h: any) => !isProgressorHook(h, name)) } : e))
      .filter((e) => !Array.isArray(e?.hooks) || e.hooks.length > 0);
    hooks[event] = [...kept, { hooks: [wanted] }];
    touched.push(event);
    edits.push(`${ours.length > 0 ? "update" : "add"} the ${event} hook (${hookSaid(wanted)})`);
  }
  if (edits.length > 0) changes.push(change(root, SETTINGS_FILE, edits.join("; "), editSettings(root, { ...settings, hooks }, touched.map((event) => ({ event, value: hooks[event] })))));
  // An old prompt hook in Claude Code's local settings for this folder runs as well as the project's: upgraded where it is.
  const local = upgradeHooks(root, LOCAL_SETTINGS_FILE, launch);
  if (local) changes.push(change(root, LOCAL_SETTINGS_FILE, local.what, local.contents));

  // Only what is missing: the note in either file is enough.
  const noteAnywhere = missing && NOTE_FILES.some((f) => existsSync(join(root, f)) && findNote(readFileSync(join(root, f), "utf8"), f));
  for (const file of noteAnywhere ? [] : NOTE_FILES) {
    const notePath = join(root, file);
    const note = existsSync(notePath) ? readFileSync(notePath, "utf8") : undefined;
    const found = note === undefined ? undefined : findNote(note, file);
    const eol = note?.includes("\r\n") ? "\r\n" : "\n";
    const block = withEol(NOTE, eol);
    if (note === undefined) {
      changes.push(change(root, file, "create it with a short note telling the Agent to use Progressor", `${NOTE}\n`));
    } else if (!found) {
      const sep = note === "" || note.endsWith(eol + eol) ? "" : note.endsWith("\n") ? eol : eol + eol;
      changes.push(change(root, file, "add a short note telling the Agent to use Progressor", `${note}${sep}${block}${eol}`));
    } else if (note.slice(found.start, found.end) !== block) {
      changes.push(change(root, file, "update Progressor's note to the Agent", note.slice(0, found.start) + block + note.slice(found.end)));
    }
  }

  const roadmap = join(PROGRESSOR_DIR, ROADMAP_FILE);
  if (!existsSync(join(root, roadmap)))
    changes.push(change(root, roadmap, "create an empty Roadmap, which makes this folder a Progressor project", "# Roadmap\n"));
  if (!existsSync(join(root, PROGRESSOR_DIR)))
    changes.push(change(root, join(PROGRESSOR_DIR, ".gitignore"), "keep the plan out of git, until you choose to share it", PRIVATE_GITIGNORE));

  return changes;
}

/** Undoes init: Progressor's server, hooks and note go; the progress record in .progressor/ stays. */
export function planRemove(root: string): Change[] {
  const changes: Change[] = [];
  const empty = (o: Json) => Object.keys(o).length === 0;

  const mcp = readJson(root, MCP_FILE);
  if (mcp?.mcpServers?.[SERVER_NAME] !== undefined) {
    const { [SERVER_NAME]: _, ...servers } = mcp.mcpServers as Json;
    const next: Json = { ...mcp, mcpServers: servers };
    if (empty(servers)) delete next.mcpServers;
    changes.push(change(root, MCP_FILE, `remove the "${SERVER_NAME}" MCP server`, empty(next) ? null : text(next)));
  }

  const settings = readJson(root, SETTINGS_FILE, true);
  if (settings?.hooks) {
    const hooks: Json = { ...settings.hooks };
    let removed = false;
    const touched: { event: string; value: unknown }[] = [];
    for (const [event, name] of Object.entries(HOOKS)) {
      if (!Array.isArray(hooks[event])) continue;
      const kept = (hooks[event] as any[])
        .map((e) => {
          if (!Array.isArray(e?.hooks)) return e;
          const left = e.hooks.filter((h: any) => !isProgressorHook(h, name));
          if (left.length !== e.hooks.length) removed = true;
          return { ...e, hooks: left };
        })
        .filter((e) => !Array.isArray(e?.hooks) || e.hooks.length > 0);
      const before = (settings.hooks[event] as any[]).length;
      const same = kept.length === before && kept.every((e, n) => JSON.stringify(e) === JSON.stringify(settings.hooks[event][n]));
      if (kept.length > 0) hooks[event] = kept;
      else delete hooks[event];
      if (!same) touched.push({ event, value: kept.length > 0 ? kept : undefined });
    }
    if (removed) {
      const next: Json = { ...settings, hooks };
      if (empty(hooks)) delete next.hooks;
      changes.push(change(root, SETTINGS_FILE, "remove Progressor's hooks", editSettings(root, next, touched, empty(hooks))));
    }
  }

  for (const file of NOTE_FILES) {
    const notePath = join(root, file);
    const note = existsSync(notePath) ? readFileSync(notePath, "utf8") : "";
    const found = findNote(note, file);
    if (!found) continue;
    const eol = note.includes("\r\n") ? "\r\n" : "\n";
    const rest = `${note.slice(0, found.start).replace(/\s+$/, "")}${eol}${note.slice(found.end).replace(/^\s+/, "")}`.replace(/^(\r?\n)+/, "");
    changes.push(change(root, file, "remove Progressor's note to the Agent", rest.trim() ? `${rest.replace(/\s+$/, "")}${eol}` : null));
  }

  return changes;
}

/** Where Claude Desktop keeps its settings on this system; only the folders that exist (the app is installed). */
export function desktopConfigs({ env, platform, home }: { env: Record<string, string | undefined>; platform: NodeJS.Platform; home: string }): string[] {
  const file = "claude_desktop_config.json";
  const out: string[] = [];
  if (platform === "win32") {
    if (env.APPDATA && existsSync(join(env.APPDATA, "Claude"))) out.push(join(env.APPDATA, "Claude", file));
    // The Microsoft Store version keeps its settings inside its own package folder.
    if (env.LOCALAPPDATA) {
      const packages = join(env.LOCALAPPDATA, "Packages");
      let names: string[] = [];
      try {
        names = readdirSync(packages).filter((n) => /^Claude_/.test(n)).sort();
      } catch {
        // no packages folder
      }
      for (const n of names) out.push(join(packages, n, "LocalCache", "Roaming", "Claude", file));
    }
    return out;
  }
  const folder = platform === "darwin" ? join(home, "Library", "Application Support", "Claude") : join(home, ".config", "Claude");
  return existsSync(folder) ? [join(folder, file)] : [];
}

export function readDesktop(path: string): Json {
  if (!existsSync(path)) return {};
  const raw = readFileSync(path, "utf8");
  if (!raw.trim()) return {};
  try {
    const data = JSON.parse(stripJsonComments(raw)) as unknown;
    if (data && typeof data === "object" && !Array.isArray(data)) return data as Json;
  } catch {
    // reported below
  }
  throw new Error(`${path} is not valid JSON; fix it (or move it aside) and run setup again.`);
}

/** The project folder Claude Desktop's Progressor works on now, if it has one. */
export function desktopProject(configPath: string): string | undefined {
  try {
    const root = readDesktop(configPath).mcpServers?.[SERVER_NAME]?.env?.PROGRESSOR_ROOT;
    return typeof root === "string" ? root : undefined;
  } catch {
    return undefined;
  }
}

/** Claude Desktop starts servers without a shell, so on Windows it gets the cmd /c form. Its chats have no project folder, so they are told one (its Code tab chats leave it aside: root.ts). */
export function planDesktop(
  root: string,
  launch: Launch,
  configPath: string,
  { switchProject = true }: { switchProject?: boolean } = {},
): Change | undefined {
  const config = readDesktop(configPath);
  const how = launch.local ?? launch.server;
  const entry = { command: how.command, args: how.args, env: { PROGRESSOR_ROOT: root } };
  const current = config.mcpServers?.[SERVER_NAME];
  if (JSON.stringify(current) === JSON.stringify(entry)) return undefined;
  // Claude Desktop has one project folder: a plain setup in another project leaves it where it is.
  const itsRoot = current?.env?.PROGRESSOR_ROOT;
  if (!switchProject && typeof itsRoot === "string" && itsRoot !== root) return undefined;
  const next = { ...config, mcpServers: { ...(config.mcpServers ?? {}), [SERVER_NAME]: entry } };
  return {
    file: display(configPath),
    what: `${current ? "update" : "add"} the "${SERVER_NAME}" server for Claude Desktop (project folder ${root})`,
    contents: text(next),
    path: configPath,
  };
}

/** Takes Progressor out of Claude Desktop's settings; the file itself stays, as it belongs to the app. */
export function planDesktopRemove(configPath: string, root?: string): Change | undefined {
  if (!existsSync(configPath)) return undefined;
  const config = readDesktop(configPath);
  if (config.mcpServers?.[SERVER_NAME] === undefined) return undefined;
  // Claude Desktop has one project folder: leave it alone when it points at another project.
  const itsRoot = config.mcpServers[SERVER_NAME]?.env?.PROGRESSOR_ROOT;
  if (root !== undefined && typeof itsRoot === "string" && itsRoot !== root) return undefined;
  const { [SERVER_NAME]: _, ...servers } = config.mcpServers as Json;
  const next: Json = { ...config, mcpServers: servers };
  if (Object.keys(servers).length === 0) delete next.mcpServers;
  return { file: display(configPath), what: `remove the "${SERVER_NAME}" server from Claude Desktop`, contents: text(next), path: configPath };
}

/**
 * What a run sets up: the project for Claude Code, Claude Desktop where it is installed, and the other
 * apps found (appTargets). --code, --desktop and --apps pick some of them; none of them, or --all, means all.
 */
export function pickTargets(flags: string[], found: string[]): { code: boolean; desktop: string[]; apps: boolean } {
  const code = flags.includes("--code");
  const desktop = flags.includes("--desktop");
  const apps = flags.includes("--apps");
  if (flags.includes("--all") || (!code && !desktop && !apps)) return { code: true, desktop: found, apps: true };
  return { code, desktop: desktop ? found : [], apps };
}

// The other apps that can reach an MCP server over HTTP (from their docs, 2026-12). They get the shared
// process's address, so none of them starts a stdio forwarder of its own (memory rule s11). Claude
// Desktop is not one of them: its settings file takes only commands (planDesktop).

export type AppName = "vscode" | "cursor" | "windsurf" | "codex";

/** An app found on this computer, and the settings file init writes for it. */
export interface AppTarget {
  app: AppName;
  /** The app's name, for the list of changes. */
  name: string;
  path: string;
  /** "project": a file in the project (taken out again by --remove); "user": the app's settings for every project. */
  scope: "project" | "user";
}

/**
 * The other apps on this computer: VS Code where the project has a .vscode folder, Cursor and Codex
 * where their folder is in the project or the home folder, Windsurf where its settings folder is.
 */
export function appTargets({ root, home }: { root: string; home: string }): AppTarget[] {
  const found: AppTarget[] = [];
  const has = (...parts: string[]) => existsSync(join(...parts));
  if (has(root, ".vscode")) found.push({ app: "vscode", name: "VS Code", path: join(root, ".vscode", "mcp.json"), scope: "project" });
  if (has(root, ".cursor") || has(home, ".cursor")) found.push({ app: "cursor", name: "Cursor", path: join(root, ".cursor", "mcp.json"), scope: "project" });
  if (has(home, ".codeium", "windsurf"))
    found.push({ app: "windsurf", name: "Windsurf", path: join(home, ".codeium", "windsurf", "mcp_config.json"), scope: "user" });
  if (has(root, ".codex") || has(home, ".codex")) found.push({ app: "codex", name: "Codex", path: join(root, ".codex", "config.toml"), scope: "project" });
  return found;
}

/** The list a JSON settings file keeps its servers in: VS Code calls it `servers`. */
const listKey = (app: AppName) => (app === "vscode" ? "servers" : "mcpServers");

function readAppJson(path: string): Json {
  if (!existsSync(path)) return {};
  const raw = readFileSync(path, "utf8");
  if (!raw.trim()) return {};
  try {
    const data = JSON.parse(raw) as unknown;
    if (data && typeof data === "object" && !Array.isArray(data)) return data as Json;
  } catch {
    // reported below
  }
  throw new Error(`${display(path)} is not plain JSON (it may have comments), so init leaves it alone. Add Progressor to it by hand: see docs/apps.md.`);
}

export const TOML_TABLE = `mcp_servers.${SERVER_NAME}`;
const tomlHeader = (line: string) => /^\s*\[\s*([^\]]+?)\s*\]\s*(#.*)?$/.exec(line)?.[1];
const ownTable = (name: string | undefined, table: string) => name === table || !!name?.startsWith(`${table}.`);

/** Where a TOML table and its sub-tables sit, as line numbers [start, end); undefined when it isn't there. */
export function findTomlTable(lines: string[], table: string): [number, number] | undefined {
  const start = lines.findIndex((l) => tomlHeader(l) === table);
  if (start < 0) return undefined;
  let end = start + 1;
  while (end < lines.length && (tomlHeader(lines[end]!) === undefined || ownTable(tomlHeader(lines[end]!), table))) end++;
  return [start, end];
}

/** The text with the table (and its sub-tables) set to `body`, or added at the end; other text stays as it is. */
export function setTomlTable(text: string, table: string, body: string): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const block = [`[${table}]`, ...body.split("\n")];
  const lines = text.split(/\r?\n/);
  const at = findTomlTable(lines, table);
  if (!at) {
    const before = text.replace(/\s+$/, "");
    return `${before ? before + eol + eol : ""}${block.join(eol)}${eol}`;
  }
  const [start, end] = at;
  const rest = lines.slice(end);
  const first = rest.findIndex((l) => l.trim());
  const after = first < 0 ? [] : ["", ...rest.slice(first)];
  return [...lines.slice(0, start), ...block, ...after].join(eol).replace(/\s+$/, "") + eol;
}

/** The text without the table and its sub-tables. */
export function removeTomlTable(text: string, table: string): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const at = findTomlTable(lines, table);
  if (!at) return text;
  const kept = [...lines.slice(0, at[0]), ...lines.slice(at[1])].join(eol).replace(/(\r?\n){3,}/g, eol + eol);
  return kept.trim() ? kept.replace(/\s+$/, "") + eol : "";
}

/** The app's entry: the shared process's address, with the project folder where the app gives none (MCP roots). */
function appEntry(app: AppName, launch: Launch, root: string, current: Json | undefined): Json {
  const mcp = `${launch.hub}/mcp`;
  if (app === "vscode") return { type: "http", url: mcp };
  // Cursor fills in the folder that holds .cursor/mcp.json, so the file is the same on every computer.
  if (app === "cursor") return { url: `${mcp}?root=\${workspaceFolder}` };
  // Windsurf's settings are for every project; a folder an older entry was given stays its folder.
  const kept = current?.env?.PROGRESSOR_ROOT;
  if (app === "windsurf") return { serverUrl: typeof kept === "string" ? `${mcp}?root=${encodeURIComponent(kept)}` : mcp };
  return { url: localUrl(launch, root) };
}

/**
 * The change that gives an app the shared process's address, unless it has it already. Only where
 * there is a shared process: without one, the app's own setup (a command) stays as it is.
 */
export function planApp(root: string, launch: Launch, target: AppTarget): Change | undefined {
  if (!launch.shared) return undefined;
  const what = (current: unknown) =>
    `${current ? "update" : "add"} the "${SERVER_NAME}" server for ${target.name}, connecting to the shared background process`;
  const change = (contents: string, current: unknown): Change => ({ file: display(target.path), what: what(current), contents, path: target.path });
  if (target.app === "codex") {
    const text = existsSync(target.path) ? readFileSync(target.path, "utf8") : "";
    const body = `url = "${appEntry("codex", launch, root, undefined).url}"`;
    const next = setTomlTable(text, TOML_TABLE, body);
    return next === text ? undefined : change(next, findTomlTable(text.split(/\r?\n/), TOML_TABLE));
  }
  const config = readAppJson(target.path);
  const key = listKey(target.app);
  const current = config[key]?.[SERVER_NAME];
  const entry = appEntry(target.app, launch, root, current);
  if (JSON.stringify(current) === JSON.stringify(entry)) return undefined;
  return change(text({ ...config, [key]: { ...(config[key] ?? {}), [SERVER_NAME]: entry } }), current);
}

/** Takes Progressor out of an app's file in the project; an app's settings for every project stay. */
export function planAppRemove(target: AppTarget, { user = false }: { user?: boolean } = {}): Change | undefined {
  if ((target.scope !== "project" && !user) || !existsSync(target.path)) return undefined;
  const what = `remove the "${SERVER_NAME}" server for ${target.name}`;
  if (target.app === "codex") {
    const before = readFileSync(target.path, "utf8");
    const next = removeTomlTable(before, TOML_TABLE);
    if (next === before) return undefined;
    return { file: display(target.path), what, contents: next ? next : null, path: target.path };
  }
  const config = readAppJson(target.path);
  const key = listKey(target.app);
  if (config[key]?.[SERVER_NAME] === undefined) return undefined;
  const { [SERVER_NAME]: _, ...servers } = config[key] as Json;
  const next: Json = { ...config, [key]: servers };
  if (Object.keys(servers).length === 0) delete next[key];
  return { file: display(target.path), what, contents: Object.keys(next).length === 0 ? null : text(next), path: target.path };
}

/** The launch for the program running now, as `init` works it out. */
export function currentLaunch(env: NodeJS.ProcessEnv = process.env, port?: number): Launch {
  return launchFor({ viaNpx: startedViaNpx(), viaUvx: startedViaUvx(env), platform: process.platform, installed: installedProgram(env, process.platform), shared: sharedWanted(env), port: port ?? hubPort(env).port });
}
