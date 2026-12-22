// Which plan in the shared plans repo a project is (plan sync). The same project lives in different
// folders on different computers, so it is matched by its git remote (github.com/owner/repo, in any
// URL form), else by its folder name; the Developer's AI can also link a project to a key by hand.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { defaultRegistryFile, pathKey } from "../dashboard/registry.js";
import { slugify } from "../roadmap.js";

/** A key is a folder in the plans repo: lowercase parts of letters, digits, dots, dashes and underscores. */
const PART = /^[a-z0-9_][a-z0-9._-]*$/;

/** Whether a key is safe to use as a folder path inside the plans repo. */
export function validKey(key: string): boolean {
  const parts = key.split("/");
  return parts.length >= 1 && parts.length <= 8 && parts.every((p) => PART.test(p) && p !== "." && p !== ".." && !p.startsWith(".git"));
}

/** The key for a git remote URL, such as `github.com/owner/repo`; undefined for a local folder or a remote it can't read. */
export function remoteKey(remote: string): string | undefined {
  const url = remote.trim();
  if (!url) return undefined;
  let host: string;
  let path: string;
  const scheme = /^(?:https?|ssh|git):\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.*)$/i.exec(url);
  const scp = /^(?:[^@/\s]+@)?([^/:\s]+):(?!\/)(.*)$/.exec(url);
  if (scheme) [, host, path] = scheme as unknown as [string, string, string];
  else if (scp && scp[1]!.includes(".")) [, host, path] = scp as unknown as [string, string, string];
  else return undefined;
  host = host.toLowerCase().replace(/^www\./, "");
  const parts = path
    .replace(/\/+$/, "")
    .replace(/\.git$/i, "")
    .split("/")
    .filter(Boolean)
    .map((p) => p.toLowerCase());
  if (parts.length < 2) return undefined;
  const key = [host, ...parts].join("/");
  return validKey(key) ? key : undefined;
}

/** How long a project's remote is remembered: the dashboard and each sync round ask for every project's. */
const REMOTE_MS = 5 * 60_000;
const remotes = new Map<string, { at: number; value: string | undefined }>();

/** Forgets the remembered remotes (for tests, and after a link changes). */
export const forgetRemotes = () => remotes.clear();

/** The repo's .git folder with its config, for a folder in the repo or one of its worktrees; undefined when there is none. */
function gitFolder(root: string): string | undefined {
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    const dot = join(dir, ".git");
    const st = statSync(dot, { throwIfNoEntry: false });
    if (st?.isDirectory() && existsSync(join(dot, "HEAD"))) return dot;
    if (st?.isFile()) {
      // a worktree or a submodule: a file that names the real folder, whose `commondir` leads to the main one
      const to = /^gitdir:\s*(.+)$/m.exec(readFileSync(dot, "utf8"))?.[1]?.trim();
      if (!to) throw new Error("not a git file");
      const real = resolve(dir, to);
      const common = join(real, "commondir");
      if (!existsSync(common)) return real;
      const c = readFileSync(common, "utf8").trim();
      return isAbsolute(c) ? c : resolve(real, c);
    }
    if (dirname(dir) === dir) return undefined;
  }
}

/**
 * The `origin` address from the repo's config file. Every sync round asks for every project's, in the
 * process all chats share, and running git for each stopped it for seconds. Undefined means git has to
 * say: the config includes other files, or the address is one git may rewrite (url.<base>.insteadOf).
 */
export function remoteFromFiles(root: string): { url: string | undefined } | undefined {
  try {
    const dir = gitFolder(root);
    if (!dir) return { url: undefined };
    let inOrigin = false;
    let url: string | undefined;
    for (const raw of readFileSync(join(dir, "config"), "utf8").split(/\r?\n/)) {
      const line = raw.trim();
      if (line.startsWith("[")) {
        if (/^\[\s*include/i.test(line)) return undefined;
        inOrigin = /^\[\s*remote\s+"origin"\s*\]/i.test(line);
      } else if (inOrigin && url === undefined) {
        const m = /^url\s*=\s*(.*)$/i.exec(line);
        if (m) url = m[1]!.trim();
      }
    }
    if (url === undefined) return { url };
    return !/["\\#;]/.test(url) && remoteKey(url) ? { url } : undefined;
  } catch {
    return undefined;
  }
}

/** The project's `origin` remote, as git reports it; undefined when there is none or git is missing. Remembered for 5 minutes. */
export function gitRemote(root: string, now: () => number = Date.now): string | undefined {
  const t = now();
  const had = remotes.get(root);
  if (had && t - had.at < REMOTE_MS) return had.value;
  let value: string | undefined;
  const read = remoteFromFiles(root);
  if (read) value = read.url;
  else try {
    const out = execFileSync("git", ["remote", "get-url", "origin"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000, windowsHide: true });
    value = out.trim() || undefined;
  } catch {
    value = undefined;
  }
  remotes.set(root, { at: t, value });
  return value;
}

/** `~/.progressor/sync-links.json`: projects linked to a key by hand, by folder. */
export function defaultLinksFile(registryFile = defaultRegistryFile()): string {
  return join(dirname(registryFile), "sync-links.json");
}

function readLinks(file: string): Record<string, string> {
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as { links?: unknown };
    const links: Record<string, string> = {};
    if (data.links && typeof data.links === "object") {
      for (const [k, v] of Object.entries(data.links as Record<string, unknown>)) if (typeof v === "string" && validKey(v)) links[k] = v;
    }
    return links;
  } catch {
    return {};
  }
}

function writeLinks(file: string, links: Record<string, string>): void {
  mkdirSync(dirname(file), { recursive: true });
  const text = `${JSON.stringify({ links }, null, 2)}\n`;
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  try {
    renameSync(tmp, file);
  } catch {
    writeFileSync(file, text);
  }
}

/** Links a project folder to a key by hand, so it syncs with that plan whatever its remote is. */
export function linkProject(root: string, key: string, file = defaultLinksFile()): string {
  const k = key.trim().toLowerCase();
  if (!validKey(k)) {
    throw new Error(`"${key}" can't name a plan in the plans repo: use parts of letters, digits, dots and dashes, separated by "/", such as github.com/owner/repo.`);
  }
  const links = readLinks(file);
  links[pathKey(root)] = k;
  writeLinks(file, links);
  return k;
}

/** Removes a project's hand-made link. True when it had one. */
export function unlinkProject(root: string, file = defaultLinksFile()): boolean {
  const links = readLinks(file);
  const at = pathKey(root);
  if (!(at in links)) return false;
  delete links[at];
  writeLinks(file, links);
  return true;
}

/**
 * The key of a project's plan in the plans repo: its hand-made link, else its git remote's key,
 * else `folder/<folder name>`.
 */
export function syncKey(root: string, options: { links?: string; remote?: (root: string) => string | undefined } = {}): string {
  const linked = readLinks(options.links ?? defaultLinksFile())[pathKey(root)];
  if (linked) return linked;
  const remote = options.remote ? options.remote(root) : gitRemote(root);
  const fromRemote = remote ? remoteKey(remote) : undefined;
  if (fromRemote) return fromRemote;
  const name = slugify(basename(resolve(root).replace(/[\\/]+$/, "")) || "project") || "project";
  return `folder/${name}`;
}
