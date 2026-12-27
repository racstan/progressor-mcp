// What git can say about a Task's work: the commits made since it started (for its files), whether its
// files still have changes not saved in git, the branch, and where a commit can be seen online.
//
// It only ever reads, each command with a short timeout. If git is missing, slow, or the folder is not
// a repository, every question answers undefined instead of failing, so finishing a Task never breaks.
import { execFile, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { type Branches, gitBranches } from "./helperWork.js";

const GIT_TIMEOUT_MS = 2000;
/** At most this many commits are recorded on a step: the newest. */
const MAX_COMMITS = 10;
/** At most this many commits are read with their files (commitFiles): the newest. */
const MAX_LOOKED_AT = 200;

export interface CommitFiles {
  /** The full hash. */
  hash: string;
  files: string[];
  merge?: boolean;
}

export interface GitFacts {
  /** Short hashes of the commits since `since` (an ISO time), newest first, touching `files` when some are given. */
  commitsSince(root: string, since: string | undefined, files: string[]): string[] | undefined;
  /**
   * The commits since `since` that touch `files`, newest first, each with every file it changed
   * (paths from `root`), for the health check. A merge lists what it brought into the branch.
   */
  commitFiles?(root: string, since: string, files: string[]): CommitFiles[] | undefined;
  /** Whether any of `files` (the whole working tree when none) has changes not committed. */
  dirty(root: string, files: string[]): boolean | undefined;
  branch(root: string): string | undefined;
  /** The web address a short hash is added to, to see that commit; undefined without a known remote. */
  commitLink(root: string): string | undefined;
  /** The commits after `ref` (a tag such as `v1.3.0`): how many, and the newest `max` as "hash subject"; undefined when `ref` is unknown. */
  commitsAfter?(root: string, ref: string, max: number): { total: number; lines: string[] } | undefined;
  /** The commits in a range (handoff.ts): how many, the newest `max` as "hash subject", and the files they touched. */
  range?(root: string, range: GitRange, max: number): { total: number; lines: string[]; files: string[] } | undefined;
  /** When a commit was made (ISO); undefined when git doesn't know `ref`. */
  timeOf?(root: string, ref: string): string | undefined;
  /** The local branches, and which are merged into HEAD (stepSync.ts); undefined when git cannot say. */
  branches?(root: string): Branches | undefined;
  /** Short hashes of the commits in HEAD..branch, newest first; undefined when git cannot say. */
  ahead?(root: string, branch: string): string[] | undefined;
  /**
   * The merge of `branch` into HEAD, found on HEAD's first-parent line: a merge commit whose second parent is the
   * branch's tip. Its commits (short hashes, newest first) and when it was made (ISO). Undefined for a fast-forward,
   * an unmerged branch, or when git cannot say.
   */
  mergedInto?(root: string, branch: string): { commits: string[]; at: string } | undefined;
  /**
   * The same as branches, ahead and mergedInto, read in the background without blocking (Project.syncWithGit):
   * the local branches, then for each branch `wanted` picks from them, its commits ahead (not merged) or its
   * merge (merged). Undefined when git cannot say.
   */
  snapshot?(root: string, wanted: (branches: string[]) => string[]): Promise<GitSnapshot | undefined>;
}

/** What git said about a project's branches in one look (GitFacts.snapshot). */
export interface GitSnapshot {
  branches: Branches;
  ahead: Record<string, string[]>;
  mergedInto: Record<string, { commits: string[]; at: string } | undefined>;
}

/** Which commits: those named, or those after `from` (a commit or tag) and between `since` and `until` (ISO times). */
export interface GitRange {
  commits?: string[];
  from?: string;
  since?: string;
  until?: string;
}

/** A ref or hash safe to hand git as an argument. */
const safeRef = (ref: string) => /^[\w./~^-]+$/.test(ref) && !ref.startsWith("-");
/** At most this many files are listed for a range. */
const MAX_FILES = 40;

function run(root: string, args: string[]): string | undefined {
  try {
    return execFileSync("git", args, {
      cwd: root,
      windowsHide: true,
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 4 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
    }).toString();
  } catch {
    return undefined;
  }
}

const GIT_OPTIONS = {
  windowsHide: true,
  timeout: GIT_TIMEOUT_MS,
  maxBuffer: 4 * 1024 * 1024,
  env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
};

/** Like run, without blocking the process. */
function runAsync(root: string, args: string[]): Promise<string | undefined> {
  return new Promise((done) => {
    try {
      const child = execFile("git", args, { ...GIT_OPTIONS, cwd: root }, (error, stdout) => done(error ? undefined : String(stdout)));
      child.stdin?.end();
    } catch {
      done(undefined);
    }
  });
}

type Runner = (root: string, args: string[]) => string | undefined | Promise<string | undefined>;
const shortHashes = (out: string) => out.split("\n").map((l) => l.trim()).filter(Boolean);

async function aheadWith(git: Runner, root: string, branch: string): Promise<string[] | undefined> {
  if (!safeRef(branch)) return undefined;
  const out = await git(root, ["log", "--format=%h", "--abbrev=7", `--max-count=${MAX_COMMITS}`, `HEAD..${branch}`, "--"]);
  return out === undefined ? undefined : shortHashes(out);
}

async function mergedIntoWith(git: Runner, root: string, branch: string): Promise<{ commits: string[]; at: string } | undefined> {
  if (!safeRef(branch)) return undefined;
  const tip = (await git(root, ["rev-parse", "--verify", "-q", `${branch}^{commit}`]))?.trim();
  if (!tip) return undefined;
  const merges = await git(root, ["log", "--merges", "--first-parent", "--format=%H %P %cI", "-n", "100", "HEAD", "--"]);
  if (merges === undefined) return undefined;
  for (const line of merges.split("\n")) {
    const [hash, first, second, at] = line.trim().split(" ");
    if (!hash || !first || second !== tip || !at) continue;
    const out = await git(root, ["log", "--format=%h", "--abbrev=7", `--max-count=${MAX_COMMITS}`, `${first}..${second}`, "--"]);
    if (out === undefined) return undefined;
    return { commits: shortHashes(out), at: new Date(at).toISOString() };
  }
  return undefined;
}

/** Whether `root` or a folder above it holds a repository (.git), so git is worth starting at all. */
function inRepository(root: string): boolean {
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) return true;
    if (dirname(dir) === dir) return false;
  }
}

/** The local branches, read without blocking; undefined when git cannot say. */
async function branchesAsync(root: string): Promise<Branches | undefined> {
  const list = async (args: string[]) => {
    const out = await runAsync(root, ["for-each-ref", "--format=%(refname:lstrip=2)", ...args, "refs/heads"]);
    return out === undefined ? undefined : new Set(out.split("\n").map((l) => l.trim()).filter(Boolean));
  };
  const [exists, merged] = await Promise.all([list([]), list(["--merged=HEAD"])]);
  return exists && merged ? { exists, merged } : undefined;
}

/** How many of the plan's files git tracks in the project's repository; undefined outside one or without git. */
export function trackedPlanFiles(root: string): number | undefined {
  const out = run(root, ["ls-files", "--", ".progressor"]);
  return out === undefined ? undefined : out.split(/\r?\n/).filter(Boolean).length;
}

/** A Task's files as git pathspecs: `src/a.ts:12` → `src/a.ts`; the plan folder itself never counts. */
function pathspecs(files: string[]): string[] {
  return files
    .map((f) => f.replace(/:\d+(?:-\d+)?$/, "").trim())
    .filter((f) => f && !/^\.progressor(?:[\\/]|$)/.test(f));
}

/**
 * Where to see a commit of a repository with this remote: `<base><hash>`. GitHub, GitLab and Gitea
 * remotes, in https or ssh form; anything else has no link. A password in the remote never shows.
 */
export function commitLinkBase(remote: string): string | undefined {
  const url = remote.trim();
  let host: string;
  let path: string;
  let scheme = "https";
  const scp = /^[\w.-]+@([\w.-]+):(?!\/)(.+)$/.exec(url);
  if (scp) {
    host = scp[1]!;
    path = scp[2]!;
  } else {
    try {
      const u = new URL(url);
      if (!["http:", "https:", "ssh:", "git:"].includes(u.protocol) || !u.hostname) return undefined;
      host = u.protocol === "ssh:" || u.protocol === "git:" ? u.hostname : u.host;
      scheme = u.protocol === "http:" ? "http" : "https";
      path = u.pathname.replace(/^\/+/, "");
    } catch {
      return undefined;
    }
  }
  path = path.replace(/\.git\/?$/, "").replace(/\/+$/, "");
  if (!path.includes("/")) return undefined;
  const gitlab = /(^|\.)gitlab\./i.test(host);
  return `${scheme}://${host}/${path}/${gitlab ? "-/" : ""}commit/`;
}

export const realGit: GitFacts = {
  branches: gitBranches,
  async snapshot(root, wanted) {
    if (!inRepository(root)) return undefined;
    const branches = await branchesAsync(root);
    if (!branches) return undefined;
    const ahead: GitSnapshot["ahead"] = {};
    const mergedInto: GitSnapshot["mergedInto"] = {};
    for (const b of wanted([...branches.exists])) {
      if (!branches.exists.has(b)) continue;
      if (branches.merged.has(b)) mergedInto[b] = await mergedIntoWith(runAsync, root, b);
      else ahead[b] = (await aheadWith(runAsync, root, b)) ?? [];
    }
    return { branches, ahead, mergedInto };
  },
  ahead(root, branch) {
    if (!safeRef(branch)) return undefined;
    const out = run(root, ["log", "--format=%h", "--abbrev=7", `--max-count=${MAX_COMMITS}`, `HEAD..${branch}`, "--"]);
    return out === undefined ? undefined : out.split("\n").map((l) => l.trim()).filter(Boolean);
  },
  mergedInto(root, branch) {
    if (!safeRef(branch)) return undefined;
    const tip = run(root, ["rev-parse", "--verify", "-q", `${branch}^{commit}`])?.trim();
    if (!tip) return undefined;
    const merges = run(root, ["log", "--merges", "--first-parent", "--format=%H %P %cI", "-n", "100", "HEAD", "--"]);
    if (merges === undefined) return undefined;
    for (const line of merges.split("\n")) {
      const [hash, first, second, at] = line.trim().split(" ");
      if (!hash || !first || second !== tip || !at) continue;
      const out = run(root, ["log", "--format=%h", "--abbrev=7", `--max-count=${MAX_COMMITS}`, `${first}..${second}`, "--"]);
      if (out === undefined) return undefined;
      return { commits: out.split("\n").map((l) => l.trim()).filter(Boolean), at: new Date(at).toISOString() };
    }
    return undefined;
  },
  commitsSince(root, since, files) {
    if (!since) return undefined;
    const specs = pathspecs(files);
    const out = run(root, ["log", `--since=${since}`, `--max-count=${MAX_COMMITS}`, "--format=%h", "--abbrev=7", ...(specs.length ? ["--", ...specs] : [])]);
    return out === undefined ? undefined : out.split("\n").filter(Boolean);
  },
  commitFiles(root, since, files) {
    const specs = pathspecs(files);
    if (specs.length === 0) return [];
    const out = run(root, [
      "-c", "core.quotepath=off", "log", `--since=${since}`, `--max-count=${MAX_LOOKED_AT}`, "--full-history", "--diff-merges=first-parent",
      "--full-diff", "--relative", "--name-only", "--format=%x01%H %P", "--", ...specs,
    ]);
    return out?.split("\x01").slice(1).map((block) => {
      const [head = "", ...names] = block.split("\n").map((l) => l.trim());
      const [hash = "", ...parents] = head.split(" ");
      return { hash, files: names.filter(Boolean), ...(parents.length > 1 ? { merge: true } : {}) };
    });
  },
  dirty(root, files) {
    const specs = pathspecs(files);
    if (files.length > 0 && specs.length === 0) return false;
    const out = run(root, ["status", "--porcelain", ...(specs.length ? ["--", ...specs] : [])]);
    return out === undefined ? undefined : out.trim().length > 0;
  },
  branch(root) {
    const out = run(root, ["rev-parse", "--abbrev-ref", "HEAD"])?.trim();
    return out && out !== "HEAD" ? out : undefined;
  },
  commitLink(root) {
    const out = run(root, ["remote", "get-url", "origin"])?.trim();
    return out ? commitLinkBase(out) : undefined;
  },
  commitsAfter(root, ref, max) {
    if (!/^[\w./-]+$/.test(ref) || ref.startsWith("-")) return undefined;
    const total = run(root, ["rev-list", "--count", `${ref}..HEAD`])?.trim();
    if (total === undefined || !/^\d+$/.test(total)) return undefined;
    const out = run(root, ["log", `--max-count=${max}`, "--format=%h %s", "--abbrev=7", `${ref}..HEAD`]);
    return { total: Number(total), lines: (out ?? "").split(/\r?\n/).filter(Boolean) };
  },
  range(root, r, max) {
    const lines = (out: string | undefined) => (out ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let which: string[];
    if (r.commits?.length) {
      const commits = r.commits.filter(safeRef);
      if (commits.length === 0) return undefined;
      which = ["--no-walk=unsorted", ...commits];
    } else {
      if (r.from && !safeRef(r.from)) return undefined;
      which = [...(r.since ? [`--since=${r.since}`] : []), ...(r.until ? [`--until=${r.until}`] : []), r.from ? `${r.from}..HEAD` : "HEAD"];
    }
    const all = run(root, ["log", "--format=%h %s", "--abbrev=7", ...which]);
    if (all === undefined) return undefined;
    const commits = lines(all);
    const files = [...new Set(lines(run(root, ["log", "--name-only", "--format=", ...which])))].filter((f) => !/^\.progressor\//.test(f));
    return { total: commits.length, lines: commits.slice(0, max), files: files.slice(0, MAX_FILES) };
  },
  timeOf(root, ref) {
    if (!safeRef(ref)) return undefined;
    const out = run(root, ["log", "-1", "--format=%cI", ref, "--"])?.trim();
    return out ? new Date(out).toISOString() : undefined;
  },
};
