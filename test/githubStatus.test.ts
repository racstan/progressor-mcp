import { describe, expect, it } from "vitest";
import type { CiDeps } from "../src/ci.js";
import { checkGithub, connectSteps, parseAuthStatus, parseGhVersion } from "../src/githubStatus.js";

const deps = (answers: Record<string, string | undefined>): CiDeps => ({
  run: async (cmd, args) => answers[`${cmd} ${args.join(" ")}`],
  fetchJson: async () => undefined,
  now: () => 0,
});

describe("reading gh's answers", () => {
  it("finds the version", () => {
    expect(parseGhVersion("gh version 2.62.0 (2024-11-06)\nhttps://github.com/cli/cli/releases/tag/v2.62.0\n")).toBe("2.62.0");
    expect(parseGhVersion("nothing")).toBeUndefined();
    expect(parseGhVersion(undefined)).toBeUndefined();
  });

  it("finds the account in new and old gh output, never a token", () => {
    const now = "github.com\n  ✓ Logged in to github.com account octocat (keyring)\n  - Active account: true\n  - Token: gho_************\n";
    expect(parseAuthStatus(now)).toEqual({ account: "octocat" });
    const old = "github.com\n  ✓ Logged in to github.com as octo-cat (oauth_token)\n  ✓ Token: *******************\n";
    expect(parseAuthStatus(old)).toEqual({ account: "octo-cat" });
    expect(JSON.stringify(parseAuthStatus(now))).not.toContain("gho_");
  });

  it("takes the active account when there are several", () => {
    const text =
      "github.com\n  ✓ Logged in to github.com account first (keyring)\n  - Active account: false\n\n  ✓ Logged in to github.com account second (keyring)\n  - Active account: true\n";
    expect(parseAuthStatus(text)).toEqual({ account: "second" });
  });

  it("says signed in without a name when the text has none, and not signed in for no text", () => {
    expect(parseAuthStatus("")).toEqual({});
    expect(parseAuthStatus(undefined)).toBeUndefined();
    expect(parseAuthStatus("You are not logged into any GitHub hosts.")).toBeUndefined();
  });
});

describe("checking GitHub for a project", () => {
  const remote = "origin\thttps://github.com/me/app.git (fetch)\norigin\thttps://github.com/me/app.git (push)\n";

  it("everything works", async () => {
    const v = await checkGithub("/p", deps({ "gh --version": "gh version 2.62.0 (x)\n", "gh auth status": "  ✓ Logged in to github.com account me (keyring)\n", "git remote -v": remote }), "win32");
    expect(v).toMatchObject({ installed: true, version: "2.62.0", signedIn: true, account: "me", remote: { state: "github", repo: "me/app" }, ready: true });
  });

  it("gh missing: not signed in, and the install steps for the system", async () => {
    const v = await checkGithub("/p", deps({ "git remote -v": remote }), "darwin");
    expect(v).toMatchObject({ installed: false, signedIn: false, ready: false });
    expect(v.install.map((s) => s.command)).toEqual(["brew install gh"]);
    expect(v.login).toBe("gh auth login");
  });

  it("installed but not signed in", async () => {
    const v = await checkGithub("/p", deps({ "gh --version": "gh version 2.1.0\n", "git remote -v": remote }), "linux");
    expect(v).toMatchObject({ installed: true, signedIn: false, ready: false });
  });

  it("shows origin's repo when another GitHub remote is listed first", async () => {
    const both = "copy\thttps://github.com/me/app-private.git (fetch)\norigin\thttps://github.com/me/app.git (fetch)\n";
    const v = await checkGithub("/p", deps({ "gh --version": "gh version 2.62.0\n", "git remote -v": both }), "linux");
    expect(v.remote).toEqual({ state: "github", repo: "me/app" });
  });

  it("remote on another host, or none", async () => {
    const ok = { "gh --version": "gh version 2.1.0\n", "gh auth status": "x\n" };
    const other = await checkGithub("/p", deps({ ...ok, "git remote -v": "origin\thttps://git.example.org/me/app.git (fetch)\n" }), "linux");
    expect(other.remote.state).toBe("other");
    const none = await checkGithub("/p", deps({ ...ok }), "linux");
    expect(none.remote.state).toBe("none");
  });
});

describe("the steps to connect", () => {
  it("has the right installer for each system", () => {
    expect(connectSteps("win32").install.map((s) => s.command)).toEqual(["winget install --id GitHub.cli"]);
    expect(connectSteps("linux").install.map((s) => s.command)).toContain("sudo apt install gh");
    expect(connectSteps("freebsd").install.length).toBeGreaterThan(0);
  });
});
