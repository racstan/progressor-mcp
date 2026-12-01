import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { forgetRemotes, gitRemote } from "../src/sync/identity.js";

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
