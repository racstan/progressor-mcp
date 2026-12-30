// Which addresses of Progressor the AI apps on this computer connect to. Each app's settings, and each
// project's (which git carries to other computers and people), name a port. After the port was changed, or
// in a project set up on a computer with another port, they name one Progressor is no longer on; it then
// goes on answering there too (dashboard/http.ts), so nothing stops working, until the files are moved to
// the new address (moveAddresses), which the Developer asks for in Settings or with `progressor-mcp port --move`.
import { spawn } from "node:child_process";
import { readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Progressor's hook address, and its MCP address inside an entry named progressor (JSON and TOML). */
const HOST = String.raw`https?:\/\/(?:localhost|127\.0\.0\.1):`;
const PATTERNS = () => [
  new RegExp(String.raw`(${HOST})(\d+)(?=\/hook\/(?:prompt|stop|session-start|session-end)\b)`, "g"),
  new RegExp(String.raw`("progressor"\s*:\s*\{[^{}]*?${HOST})(\d+)(?=\/mcp\b)`, "g"),
  new RegExp(String.raw`(\[\s*mcp_servers\.progressor\s*\][^[]*?${HOST})(\d+)(?=\/mcp\b)`, "g"),
];

/** The ports a settings file's text connects to Progressor on. */
export function portsIn(text: string): number[] {
  const found = new Set<number>();
  for (const p of PATTERNS()) for (const m of text.matchAll(p)) found.add(Number(m[2]));
  return [...found].filter((p) => p >= 1024 && p <= 65535);
}

/** The text with every one of those on `port`, and nothing else changed. */
export const withPort = (text: string, port: number): string => PATTERNS().reduce((t, p) => t.replace(p, (_, before: string) => `${before}${port}`), text);

const PROJECT_FILES = [[".mcp.json"], [".claude", "settings.json"], [".claude", "settings.local.json"], [".cursor", "mcp.json"], [".vscode", "mcp.json"], [".codex", "config.toml"]];
const HOME_FILES = [[".claude", "settings.json"], [".cursor", "mcp.json"], [".codeium", "windsurf", "mcp_config.json"], [".codex", "config.toml"]];

/** Where to look: the projects on the dashboard and, for this user's own Progressor, the home folder. */
export interface Places {
  projects: { name: string; root: string }[];
  home?: string;
}

/** A place that connects to Progressor on `port`. */
export interface Use {
  port: number;
  /** The project's name, or "Your AI apps' own settings". */
  where: string;
  /** The settings file, or undefined for one of Claude Code's entries in ~/.claude.json. */
  file?: string;
  /** For Claude Code's entries: the folder it is for, or undefined for every folder. */
  root?: string;
  url?: string;
}

const OWN = "Your AI apps' own settings";
/** A file's ports by its time and size, since projects' files are looked at again and again. */
const seen = new Map<string, { stamp: string; ports: number[] }>();
let claude: { stamp: string; uses: Use[] } | undefined;

const stampOf = (file: string): string | undefined => {
  try {
    const s = statSync(file);
    return `${s.mtimeMs}:${s.size}`;
  } catch {
    return undefined;
  }
};

function filePorts(file: string): number[] {
  const stamp = stampOf(file);
  if (!stamp) {
    seen.delete(file);
    return [];
  }
  const known = seen.get(file);
  if (known?.stamp === stamp) return known.ports;
  let ports: number[] = [];
  try {
    ports = portsIn(readFileSync(file, "utf8"));
  } catch {
    // unreadable: nothing connects from it that Progressor could tell
  }
  seen.set(file, { stamp, ports });
  return ports;
}

/** Claude Code's own entries for a folder or every folder (~/.claude.json). */
function claudeUses(home: string): Use[] {
  const file = join(home, ".claude.json");
  const stamp = stampOf(file);
  if (!stamp) return [];
  const key = `${file}:${stamp}`;
  if (claude?.stamp === key) return claude.uses;
  const uses: Use[] = [];
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as { mcpServers?: any; projects?: Record<string, any> };
    const add = (url: unknown, root?: string) => {
      const m = typeof url === "string" ? new RegExp(`^${HOST}(\\d+)/mcp\\b`).exec(url) : null;
      if (m && /^[\w:/.?=%~-]+$/.test(url as string)) uses.push({ port: Number(m[1]), where: root ? (root.split(/[\\/]/).filter(Boolean).at(-1) ?? root) : OWN, url: url as string, ...(root ? { root } : {}) });
    };
    add(data.mcpServers?.progressor?.url);
    for (const [root, p] of Object.entries(data.projects ?? {})) add(p?.mcpServers?.progressor?.url, root);
  } catch {
    // being written, or broken: looked at again when it changes
  }
  claude = { stamp: key, uses };
  return uses;
}

/** Everything that connects to Progressor on another port than `port`. */
export function otherUses(places: Places, port: number): Use[] {
  const files = [
    ...places.projects.flatMap((p) => PROJECT_FILES.map((f) => ({ where: p.name, file: join(p.root, ...f) }))),
    ...(places.home ? HOME_FILES.map((f) => ({ where: OWN, file: join(places.home!, ...f) })) : []),
  ];
  return [...files.flatMap(({ where, file }) => filePorts(file).map((p) => ({ port: p, where, file }))), ...(places.home ? claudeUses(places.home) : [])].filter((u) => u.port !== port);
}

/** Runs `claude` with these arguments in a folder; false when it fails or isn't there. */
export type RunClaude = (args: string[], cwd: string) => Promise<boolean>;
const runClaude: RunClaude = (args, cwd) =>
  new Promise((done) => {
    const child = spawn("claude", args, { cwd, stdio: "ignore", windowsHide: true, timeout: 30_000, shell: process.platform === "win32" });
    child.on("error", () => done(false));
    child.on("exit", (code) => done(code === 0));
  });

/**
 * Puts the new port in every one of those, and nothing else in them changes. Claude Code's own entries go
 * through its `claude` command, since it writes that file itself. Says what couldn't be moved; Progressor
 * goes on answering on the old address for those.
 */
export async function moveAddresses(places: Places, port: number, run: RunClaude = runClaude): Promise<{ moved: number; failed: string[] }> {
  let moved = 0;
  const failed: string[] = [];
  const uses = otherUses(places, port);
  for (const file of new Set(uses.flatMap((u) => u.file ?? []))) {
    try {
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, withPort(readFileSync(file, "utf8"), port));
      renameSync(tmp, file);
      moved++;
    } catch (e) {
      failed.push(`${file}: ${(e as Error).message}`);
    }
  }
  for (const u of uses) {
    if (u.file || !u.url) continue;
    const scope = u.root ? "local" : "user";
    const add = (url: string) => run(["mcp", "add", "--scope", scope, "--transport", "http", "progressor", url], cwd);
    const cwd = u.root ?? places.home!;
    const ok = (await run(["mcp", "remove", "--scope", scope, "progressor"], cwd)) && (await add(u.url.replace(/:\d+(?=\/mcp)/, `:${port}`)));
    if (ok) moved++;
    else {
      // never leave the app without Progressor: put the old entry back (it fails harmlessly when it is still there)
      await add(u.url);
      failed.push(`Claude Code's entry for ${u.root ?? "every folder"}: the claude command did not work there.`);
    }
  }
  return { moved, failed };
}
