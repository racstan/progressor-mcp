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
const remotes = new Map<string, { at: number; value: Map<string, string> }>();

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

/** A repo on this computer's own server (such as a local Gitea) is reached by an address that means nothing on another. */
const LOCAL_HOST = /^(localhost|127\.|0\.0\.0\.0|\[?::1)/i;
const hostOf = (url: string): string => remoteKey(url)?.split("/")[0] ?? "";

/**
 * Of a repo's remotes, the address that says which project it is: `origin`, unless that is missing or on
 * this computer only; then the one called `github`, one on github.com, any other. `upstream` comes last:
 * it is usually somebody else's repo that this one was copied from.
 */
export function pickRemote(list: Map<string, string>): string | undefined {
  const rank = ([name, url]: [string, string]): number => {
    if (!remoteKey(url)) return 9;
    if (LOCAL_HOST.test(hostOf(url))) return 8;
    if (name === "origin") return 0;
    if (name === "upstream") return 5;
    if (name === "github") return 1;
    return hostOf(url) === "github.com" ? 2 : 3;
  };
  const usable = [...list].filter((r) => rank(r) < 9).sort((a, b) => rank(a) - rank(b) || a[0].localeCompare(b[0]));
  return usable[0]?.[1] ?? list.get("origin");
}

/**
 * The remotes from the repo's config file. Every sync round asks for every project's, in the process all
 * chats share, and running git for each stopped it for seconds. Undefined means git has to say: the
 * config includes other files, or an address is one git may rewrite (url.<base>.insteadOf).
 */
export function remotesFromFiles(root: string): Map<string, string> | undefined {
  try {
    const list = new Map<string, string>();
    const dir = gitFolder(root);
    if (!dir) return list;
    let name: string | undefined;
    for (const raw of readFileSync(join(dir, "config"), "utf8").split(/\r?\n/)) {
      const line = raw.trim();
      if (line.startsWith("[")) {
        if (/^\[\s*include/i.test(line)) return undefined;
        name = /^\[\s*remote\s+"([^"]+)"\s*\]/i.exec(line)?.[1];
      } else if (name && !list.has(name)) {
        const url = /^url\s*=\s*(.*)$/i.exec(line)?.[1]?.trim();
        if (url !== undefined) list.set(name, url);
      }
    }
    return [...list.values()].some((url) => /["\\#;]/.test(url) || (!remoteKey(url) && !/^([a-z]:)?[./]/i.test(url))) ? undefined : list;
  } catch {
    return undefined;
  }
}

function remotesFromGit(root: string): Map<string, string> {
  const list = new Map<string, string>();
  try {
    const out = execFileSync("git", ["remote", "-v"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000, windowsHide: true });
    for (const line of out.split(/\r?\n/)) {
      const m = /^(\S+)\t(.+) \(fetch\)/.exec(line);
      if (m && !list.has(m[1]!)) list.set(m[1]!, m[2]!);
    }
  } catch {
    // no git, or not a repo
  }
  return list;
}

/** The remotes of a project's repo; remembered for 5 minutes. */
function gitRemotes(root: string, now: () => number): Map<string, string> {
  const t = now();
  const had = remotes.get(root);
  if (had && t - had.at < REMOTE_MS) return had.value;
  const value = remotesFromFiles(root) ?? remotesFromGit(root);
  remotes.set(root, { at: t, value });
  return value;
}

/** The address that says which project a folder is (pickRemote); undefined when there is none or git is missing. */
export const gitRemote = (root: string, now: () => number = Date.now): string | undefined => pickRemote(gitRemotes(root, now));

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
  return folderKey(root);
}

/** The key a project without a usable git address gets, from its folder's name. */
export function folderKey(root: string): string {
  const name = slugify(basename(resolve(root).replace(/[\\/]+$/, "")) || "project") || "project";
  return `folder/${name}`;
}

/** Whether a folder was linked to a key by hand. */
export const isLinked = (root: string, links = defaultLinksFile()): boolean => readLinks(links)[pathKey(root)] !== undefined;

/** The keys a project may have synced under before it got the key it has now: its folder's name, or an `origin` only this computer reaches. */
export function oldKeys(root: string, key: string): string[] {
  const origin = remoteKey(gitRemotes(root, Date.now).get("origin") ?? "");
  return [...new Set([folderKey(root), ...(origin ? [origin] : [])])].filter((k) => k !== key);
}
