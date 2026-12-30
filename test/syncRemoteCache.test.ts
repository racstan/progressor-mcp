import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { forgetRemotes, gitRemote, remotesFromFiles } from "../src/sync/identity.js";

describe("gitRemote is remembered for a while", () => {
  const dirs: string[] = [];
  afterEach(() => {
    forgetRemotes();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("asks git once, then answers from memory until forgotten or stale", () => {
    const dir = mkdtempSync(join(tmpdir(), "prog-remote-"));
    dirs.push(dir);
    const git = (...a: string[]) => execFileSync("git", a, { cwd: dir, stdio: "ignore" });
    git("init", "-q");
    git("remote", "add", "origin", "https://github.com/a/one.git");
    let now = 1_000;
    expect(gitRemote(dir, () => now)).toBe("https://github.com/a/one.git");
    git("remote", "set-url", "origin", "https://github.com/a/two.git");
    now += 60_000;
    expect(gitRemote(dir, () => now)).toBe("https://github.com/a/one.git");
    now += 5 * 60_000;
    expect(gitRemote(dir, () => now)).toBe("https://github.com/a/two.git");
    git("remote", "set-url", "origin", "https://github.com/a/three.git");
    forgetRemotes();
    expect(gitRemote(dir, () => now)).toBe("https://github.com/a/three.git");
  });
});

describe("remotesFromFiles reads the address without running git", () => {
  const make = () => mkdtempSync(join(tmpdir(), "prog-remote-"));
  const git = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, stdio: "ignore" });
  const ID = ["-c", "user.name=t", "-c", "user.email=t@t"];

  it("in a repo, a folder inside it, and a worktree of it", () => {
    const dir = make();
    git(dir, "init", "-q");
    git(dir, "remote", "add", "other", "https://github.com/a/other.git");
    git(dir, "remote", "add", "origin", "git@github.com:a/one.git");
    git(dir, ...ID, "commit", "-q", "--allow-empty", "-m", "x");
    mkdirSync(join(dir, "packages", "web"), { recursive: true });
    const wt = join(make(), "wt");
    git(dir, "worktree", "add", "-q", wt);
    for (const d of [dir, join(dir, "packages", "web"), wt]) expect(remotesFromFiles(d), d).toEqual(new Map([["other", "https://github.com/a/other.git"], ["origin", "git@github.com:a/one.git"]]));
    for (const d of [dir, wt]) rmSync(d, { recursive: true, force: true });
  });

  it("says there is none for a repo with no remotes", () => {
    const dir = make();
    git(dir, "init", "-q");
    expect(remotesFromFiles(dir)).toEqual(new Map());
    rmSync(dir, { recursive: true, force: true });
  });

  it("leaves what it can't be sure of to git: an included file, or a short name git rewrites", () => {
    const dir = make();
    mkdirSync(join(dir, ".git"));
    writeFileSync(join(dir, ".git", "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(dir, ".git", "config"), '[include]\n\tpath = more\n[remote "origin"]\n\turl = https://github.com/a/one.git\n');
    expect(remotesFromFiles(dir)).toBeUndefined();
    writeFileSync(join(dir, ".git", "config"), '[remote "origin"]\n\turl = gh:a/one\n');
    expect(remotesFromFiles(dir)).toBeUndefined();
    rmSync(dir, { recursive: true, force: true });
  });
});
