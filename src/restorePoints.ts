// Restore points: every finished goal records the git commit the project's code was at, and the code can
// be taken back to one of them, or forward again, without losing anything.
//
// Going back never rewrites history and never deletes or force-pushes anything:
// 1. Everything as it is now, including changes not saved in git and new files (not ignored ones), is
//    saved first as a commit on a new side branch, progressor/before-restore-<date>. This uses a
//    separate index, so the working folder is not touched until the save has worked.
// 2. A new commit on top of the current branch makes the project folder's files what they were at the
//    restore point. The plan (.progressor/) stays as it is now, and so does the rest of a bigger repo.
// 3. The working folder is made to match that commit. Ignored files (secrets, installed packages) are
//    never touched.
// Coming forward again is the same, with the side branch as the point to go to.
import { execFileSync } from "node:child_process";
import { existsSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Goal } from "./roadmap.js";

/** Side branches made before going back start with this. */
export const SAVED_PREFIX = "progressor/before-restore-";
/** Git can be slow on a big project; going back is rare and the Developer is waiting for it. */
const GIT_TIMEOUT_MS = 60_000;
/** The plan, which going back leaves as it is. */
const PLAN = ".progressor";
/** Written when starting to keep history in a folder that has no .gitignore, so secrets stay out of git. */
const STARTER_GITIGNORE = ["node_modules/", ".env", ".env.*", "*.log", ".DS_Store", "Thumbs.db", ""].join("\n");

interface RunOptions {
  index?: string;
  /** Answer undefined instead of throwing. */
  quiet?: boolean;
}

function git(root: string, args: string[], options: RunOptions = {}): string {
  try {
    return execFileSync("git", args, {
      cwd: root,
      windowsHide: true,
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...(options.index ? { GIT_INDEX_FILE: options.index } : {}) },
    }).toString().trim();
  } catch (e) {
    const err = e as { stderr?: Buffer; message: string };
    throw new Error(`git ${args[0]} failed: ${(err.stderr?.toString() || err.message).trim().split("\n")[0]}`);
  }
}
const tryGit = (root: string, args: string[]): string | undefined => {
  try {
    return git(root, args);
  } catch {
    return undefined;
  }
};

/** Whether the project folder is inside a git repository. */
export function inGit(root: string): boolean {
  return tryGit(root, ["rev-parse", "--is-inside-work-tree"]) === "true";
}

/** The full hash of the commit the project is at; undefined outside git or before the first commit. */
export function headCommit(root: string): string | undefined {
  if (!inGit(root)) return undefined;
  return tryGit(root, ["rev-parse", "--verify", "--quiet", "HEAD"]) || undefined;
}

/** Git's -c options that give a name to commit with when none is set up on this computer. */
function identity(root: string): string[] {
  const set = tryGit(root, ["config", "--get-regexp", "^user\\.(name|email)$"]) ?? "";
  const has = (key: string) => set.split("\n").some((line) => line.startsWith(`${key} `));
  return [...(has("user.name") ? [] : ["-c", "user.name=Progressor"]), ...(has("user.email") ? [] : ["-c", "user.email=progressor@localhost"])];
}

/** Makes the folder a git repository with a first commit; only when the Developer asks for it. */
export function startKeepingHistory(root: string, now: Date = new Date()): { commit: string } {
  if (inGit(root)) throw new Error("This project is already kept in git.");
  git(root, ["init", "-q"]);
  if (!existsSync(join(root, ".gitignore"))) writeFileSync(join(root, ".gitignore"), STARTER_GITIGNORE);
  git(root, ["add", "-A"]);
  git(root, [...identity(root), "commit", "-q", "--no-verify", "--allow-empty", "-m", `Start keeping history (Progressor, ${now.toISOString().slice(0, 10)})`]);
  return { commit: git(root, ["rev-parse", "HEAD"]) };
}

/** A side branch saved before going back. */
export interface Saved {
  branch: string;
  commit: string;
  /** When it was saved (ISO). */
  at: string;
}

/** The side branches saved before going back, newest first. */
export function listSaved(root: string): Saved[] {
  if (!inGit(root)) return [];
  const out = tryGit(root, ["for-each-ref", "--sort=-creatordate", "--format=%(refname:short)%09%(objectname)%09%(creatordate:iso-strict)", `refs/heads/${SAVED_PREFIX}*`]) ?? "";
  return out
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [branch, commit, at] = line.split("\t");
      return { branch: branch!, commit: commit!, at: at! };
    });
}

export interface RestoreOptions {
  /** Which moment the point is, for the sentence and the commit: `when "Login page" was finished`. */
  label: string;
  now?: Date;
}

export interface RestorePlan {
  /** The full hash being gone back to. */
  target: string;
  short: string;
  /** The side branch what is there now will be saved on. */
  savedTo: string;
  /** Files changed and not saved in git, new files included (ignored ones not counted). */
  unsaved: number;
  /** What will happen, in one sentence. */
  sentence: string;
}

export interface Restored extends RestorePlan {
  /** The commit that went back; undefined when the files were already like that. */
  commit: string | undefined;
}

/** Refuses, with the reason in plain words, when going back is not safe now. */
function check(root: string, point: string): string {
  if (!inGit(root)) throw new Error("This project is not in git, so there is no restore point to go back to. Start keeping history first.");
  if (!headCommit(root)) throw new Error("This project has no commits yet, so there is nothing to go back to.");
  const busy = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"].flatMap((name) => ["--git-path", name]);
  for (const path of git(root, ["rev-parse", ...busy]).split("\n")) {
    if (existsSync(resolve(root, path.trim()))) throw new Error("Git is in the middle of a merge or rebase here. Finish or stop it first, then go back.");
  }
  if (!/^[\w./-]+$/.test(point) || point.startsWith("-")) throw new Error(`"${point}" is not a commit or branch name.`);
  const target = tryGit(root, ["rev-parse", "--verify", "--quiet", `${point}^{commit}`]);
  if (!target) throw new Error(`The restore point ${point} is no longer in this project's git history.`);
  return target;
}

/** Changes not saved in git in the project folder, new files included; the plan is not counted. */
function unsavedCount(root: string): number {
  return git(root, ["status", "--porcelain", "--untracked-files=all", "--", ".", `:(exclude)${PLAN}`]).split("\n").filter(Boolean).length;
}

/** A side branch name not taken yet, from the time: progressor/before-restore-2026-12-11-153012. */
function freeBranch(root: string, now: Date): string {
  const stamp = now.toISOString().slice(0, 19).replace("T", "-").replace(/:/g, "");
  const base = `${SAVED_PREFIX}${stamp.slice(0, 10)}-${stamp.slice(11)}`;
  const taken = (name: string) => tryGit(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${name}`]) !== undefined;
  if (!taken(base)) return base;
  for (let i = 2; ; i++) if (!taken(`${base}-${i}`)) return `${base}-${i}`;
}

/** What going back to `point` would do, without doing it. */
export function previewRestore(root: string, point: string, options: RestoreOptions): RestorePlan {
  const target = check(root, point);
  const short = target.slice(0, 7);
  const savedTo = freeBranch(root, options.now ?? new Date());
  const unsaved = unsavedCount(root);
  const kept = unsaved > 0 ? `everything you have now, including ${unsaved} change${unsaved === 1 ? "" : "s"} not saved in git,` : "everything you have now";
  const forward = point.startsWith(SAVED_PREFIX);
  // The branch's exact name is given by the time it is made, so the sentence names its date only.
  const branch = `${savedTo.slice(0, SAVED_PREFIX.length + 10)}-…`;
  const sentence = `Your code ${forward ? "comes forward" : "goes back"} to how it was ${options.label} (${short}), and ${kept} is kept first on a new side branch (${branch}), so ${forward ? "nothing is lost" : "you can come forward again at any time"}.`;
  return { target, short, savedTo, unsaved, sentence };
}

/** A path for a separate index, removed after. */
const tempIndex = (name: string) => join(tmpdir(), `progressor-${name}-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);

/**
 * Saves everything as it is now (tracked, changed and new, not ignored) as a commit, without touching the
 * working folder or the index.
 *
 * The separate index starts from HEAD's tree, not from a copy of the real index: entries read from a tree
 * carry no timestamps, so `git add -A` reads and hashes every file instead of trusting the timestamps and
 * flags in the real index. A copy would skip files marked assume-unchanged or skip-worktree, and it gets a
 * new modified time, which turns off git's own check for files changed within the same clock tick as the
 * index was written. Either way a change could be missed and then overwritten by going back. Files that are
 * in the real index but not in HEAD (staged new files, files force-added past .gitignore) are added too.
 */
function saveNow(root: string, head: string, who: string[], message: string): string {
  const index = tempIndex("save");
  try {
    // from the top of the repository, so the whole working tree is saved
    const top = git(root, ["rev-parse", "--show-toplevel"]);
    git(top, ["read-tree", "HEAD"], { index });
    const off = ["-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false"];
    git(top, [...off, "add", "-A"], { index });
    const inHead = new Set(git(top, ["ls-files", "-z"], { index }).split("\0"));
    const staged = git(top, ["ls-files", "-z", "--cached"]).split("\0").filter((f) => f && !inHead.has(f) && existsSync(join(top, f)));
    if (staged.length) {
      const list = tempIndex("staged");
      try {
        writeFileSync(list, staged.join("\0"));
        git(top, [...off, "add", "-f", "--pathspec-from-file", list, "--pathspec-file-nul"], { index });
      } finally {
        rmSync(list, { force: true });
      }
    }
    const tree = git(top, ["write-tree"], { index });
    if (tree === git(root, ["rev-parse", "HEAD^{tree}"])) return head;
    return git(root, [...who, "commit-tree", tree, "-p", head, "-m", message]);
  } finally {
    rmSync(index, { force: true });
  }
}

/** The tree that is HEAD's, with the project folder as at `target`, except the plan, which stays as in HEAD. */
function treeFor(root: string, target: string): string {
  const index = tempIndex("restore");
  const prefix = git(root, ["rev-parse", "--show-prefix"]);
  const has = (ref: string, path: string) => tryGit(root, ["cat-file", "-e", `${ref}:${path}`]) !== undefined;
  try {
    if (prefix === "") git(root, ["read-tree", target], { index });
    else {
      git(root, ["read-tree", "HEAD"], { index });
      git(root, ["rm", "-r", "-q", "--cached", "--ignore-unmatch", "--", "."], { index });
      if (has(target, prefix.replace(/\/$/, ""))) git(root, ["read-tree", `--prefix=${prefix}`, `${target}:${prefix}`], { index });
    }
    git(root, ["rm", "-r", "-q", "--cached", "--ignore-unmatch", "--", PLAN], { index });
    if (has("HEAD", `${prefix}${PLAN}`)) git(root, ["read-tree", `--prefix=${prefix}${PLAN}/`, `HEAD:${prefix}${PLAN}`], { index });
    return git(root, ["write-tree"], { index });
  } finally {
    rmSync(index, { force: true });
  }
}

/** Takes the project's code back (or forward) to `point`, saving everything first. See the top of this file. */
export function restoreCode(root: string, point: string, options: RestoreOptions): Restored {
  const plan = previewRestore(root, point, options);
  const head = git(root, ["rev-parse", "HEAD"]);
  const who = identity(root);
  // 1. Save what is there now on a side branch; nothing has changed yet if this fails.
  const saved = saveNow(root, head, who, `Saved by Progressor before going to how the code was ${options.label} (${plan.short})`);
  git(root, ["branch", plan.savedTo, saved]);
  // 2. A new commit on top that puts the project folder's files back.
  const tree = treeFor(root, plan.target);
  let commit: string | undefined;
  if (tree !== git(root, ["rev-parse", "HEAD^{tree}"])) {
    const message = `${point.startsWith(SAVED_PREFIX) ? "Came forward" : "Went back"} to how the code was ${options.label} (${plan.short})\n\nWhat was here before is kept on the branch ${plan.savedTo}.`;
    commit = git(root, [...who, "commit-tree", tree, "-p", head, "-m", message]);
    git(root, ["update-ref", "-m", `progressor: went back to ${plan.short}`, "HEAD", commit, head]);
  }
  // 3. The working folder and index follow; changes and new files are safe on the side branch.
  git(root, ["restore", "--source=HEAD", "--staged", "--worktree", "--", ".", `:(exclude)${PLAN}`]);
  const left = git(root, ["ls-files", "--others", "--exclude-standard", "-z", "--", ".", `:(exclude)${PLAN}`]).split("\0").filter(Boolean);
  for (const file of left) unlinkSync(join(root, file));
  return { ...plan, commit };
}

/** A point to go to, by a finished goal's ID or a saved side branch, with the words that name it. */
export function pointFor(goals: Goal[], to: string): { point: string; label: string } {
  const name = to.trim();
  if (name.startsWith(SAVED_PREFIX)) {
    const stamp = /(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})/.exec(name);
    return { point: name, label: stamp ? `just before you went back on ${stamp[1]} at ${stamp[2]}:${stamp[3]} UTC` : `just before you went back (${name})` };
  }
  const goal = goals.find((g) => g.id === name);
  if (!goal) throw new Error(`No goal ${name}. Give a finished goal's ID, or a ${SAVED_PREFIX}... branch to come forward again.`);
  if (!goal.restorePoint) throw new Error(`Goal ${goal.id} has no restore point: it was finished before restore points were kept, or outside git.`);
  return { point: goal.restorePoint, label: `when "${goal.title}" was finished` };
}
