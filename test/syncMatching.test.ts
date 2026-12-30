// Plan sync: projects matched by any GitHub remote, plans that move to a new key, folders that only share
// a name, and what is left out with its reason.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { formatArchive } from "../src/archive.js";
import { listHistory, restorePlan } from "../src/history.js";
import { readSettings, writeSettings } from "../src/settings.js";
import { isRefused, realRun } from "../src/sync/connect.js";
import { forgetRemotes, pickRemote } from "../src/sync/identity.js";
import { CLASHES_FILE, readSyncState, syncStateFileFor } from "../src/sync/run.js";
import { type Computer, ROADMAP, T1, T2, T3, bareRepo, computer, git, goalFile } from "./syncHelpers.js";

vi.setConfig({ testTimeout: 90_000 });

const state = (c: Computer) => readSyncState(syncStateFileFor(c.settingsFile));
const roadmap = (ids: string[], at = T1) => `# Roadmap\n\n## Goals\n\n${ids.map((id) => `- [ ] [${id}](goals/${id}.md) ^${id}\n  - added: ${at} by AI\n`).join("")}`;
const upload = (bare: string) => git(bare, "ls-tree", "-r", "--name-only", "main");
const archived = (id: string, at = T2, text = goalFile()) => formatArchive(2026, [{ id, archivedAt: at, text }]);

async function pair(plan = ROADMAP, ids = ["login"], remote?: string) {
  const bare = bareRepo();
  const a = await computer("laptop", bare, remote ? { remote } : {});
  const b = await computer("desktop", bare, remote ? { remote } : {});
  a.write("roadmap.md", plan);
  for (const id of ids) a.write(`goals/${id}.md`, goalFile());
  await a.sync();
  await b.sync();
  return { bare, a, b };
}

/** Makes a computer's project one with these remotes and folder name. */
function remotes(c: Computer, list: Record<string, string>) {
  for (const name of git(c.root, "remote").split("\n").filter(Boolean)) git(c.root, "remote", "remove", name);
  for (const [name, url] of Object.entries(list)) git(c.root, "remote", "add", name, url);
  forgetRemotes();
}

describe("which remote says what project it is", () => {
  const pick = (list: Record<string, string>) => pickRemote(new Map(Object.entries(list)));
  it("origin, unless it is missing or only on this computer", () => {
    expect(pick({ origin: "https://github.com/me/a.git", github: "https://github.com/me/b.git" })).toContain("/a");
    expect(pick({ gitea: "http://localhost:3030/root/App.git", github: "https://github.com/me/app.git" })).toContain("github.com/me/app");
    expect(pick({ origin: "http://127.0.0.1:3030/root/App.git", backup: "git@github.com:me/app.git" })).toContain("github.com");
    expect(pick({ upstream: "https://github.com/they/app.git", mine: "https://github.com/me/app.git" })).toContain("/me/");
    expect(pick({ origin: "http://localhost:3030/root/App.git" })).toContain("localhost");
    expect(pick({})).toBeUndefined();
  });

  it("a project whose remote is called github shares its plan with one that calls it origin", async () => {
    const bare = bareRepo();
    const a = await computer("laptop", bare);
    const b = await computer("desktop", bare);
    remotes(a, { gitea: "http://localhost:3030/root/App.git", github: "https://github.com/acme/app.git" });
    a.write("roadmap.md", ROADMAP);
    await a.sync();
    await b.sync();
    expect(b.read("roadmap.md")).toBe(ROADMAP);
  });
});

describe("a project that gets a GitHub address", () => {
  it("takes its plan along, with what others changed meanwhile, and the old one stays", async () => {
    const bare = bareRepo();
    const a = await computer("laptop", bare);
    remotes(a, {});
    a.write("roadmap.md", roadmap(["one", "two"]));
    a.write("goals/one.md", goalFile());
    a.write("goals/two.md", goalFile());
    writeSettings(a.settingsFile, "sync", { projects: [] });
    await a.sync();
    const key = upload(bare).split("\n").find((f) => f.endsWith("/roadmap.md"))!.replace("/roadmap.md", "");
    expect(key.startsWith("folder/")).toBe(true);
    writeSettings(a.settingsFile, "sync", { projects: [key] });
    // another computer without the address changes the plan
    const b = await computer("desktop", bare);
    remotes(b, {});
    const { linkProject } = await import("../src/sync/identity.js");
    linkProject(b.root, key, b.deps().linksFile);
    await b.sync();
    b.write("goals/two.md", goalFile("Changed on B", "Add tests", T2));
    await b.sync();
    // a removes a goal and gets its address
    a.write("roadmap.md", roadmap(["two"]));
    rmSync(join(a.root, ".progressor", "goals", "one.md"));
    remotes(a, { github: "https://github.com/acme/app.git" });
    expect((await a.sync()).ok).toBe(true);
    expect(a.read("goals/two.md")).toContain("Changed on B");
    expect(a.exists("goals/one.md")).toBe(false); // its removal still counts as one
    expect(readSettings(a.settingsFile).sync.projects).toEqual(["github.com/acme/app"]);
    expect(upload(bare)).toContain("github.com/acme/app/goals/two.md");
    expect(upload(bare)).toContain(`${key}/goals/two.md`);
    // a new computer with the address gets it
    const c = await computer("new", bare);
    await c.sync();
    expect(c.read("goals/two.md")).toContain("Changed on B");
    expect(state(c).elsewhere).toEqual([]);
    await a.sync();
    expect(a.exists("goals/one.md")).toBe(false);
    // one without the address, but with the plan and the old folder name, follows it there
    const d = await computer("no-address", bare);
    const root = join(d.root, key.slice("folder/".length));
    mkdirSync(join(root, ".progressor"), { recursive: true });
    git(root, "init", "-q");
    forgetRemotes();
    writeFileSync(join(root, ".progressor", "roadmap.md"), roadmap(["two", "from-d"]));
    const { syncOnce } = await import("../src/sync/run.js");
    for (let i = 0; i < 2; i++) expect((await syncOnce({ ...d.deps(), projects: [root] })).ok).toBe(true);
    expect(state(d)).toMatchObject({ skipped: [], elsewhere: [] });
    await a.sync();
    expect(a.read("roadmap.md")).toContain("^from-d");
  });
});

describe("folders that only share a name", () => {
  /** A computer whose project is a folder called `app` with no address. */
  async function named(name: string, bare: string) {
    const c = await computer(name, bare);
    const root = join(c.root, "app");
    mkdirSync(join(root, ".progressor"), { recursive: true });
    git(root, "init", "-q");
    forgetRemotes();
    const plan = (rel: string) => join(root, ".progressor", rel);
    const { syncOnce } = await import("../src/sync/run.js");
    return { ...c, root, plan, go: () => syncOnce({ ...c.deps(), projects: [root] }) };
  }

  it("keep their own plans, and say why one doesn't sync", async () => {
    const bare = bareRepo();
    const a = await named("laptop", bare);
    const b = await named("desktop", bare);
    writeFileSync(a.plan("roadmap.md"), roadmap(["login"], T1));
    writeFileSync(b.plan("roadmap.md"), roadmap(["login"], T2)); // the same ID, but another goal
    await a.go();
    expect((await b.go()).ok).toBe(true);
    await a.go();
    expect(readFileSync(a.plan("roadmap.md"), "utf8")).toBe(roadmap(["login"], T1));
    expect(readFileSync(b.plan("roadmap.md"), "utf8")).toBe(roadmap(["login"], T2));
    expect(state(b).skipped).toMatchObject([{ root: b.root, key: "folder/app", why: expect.stringMatching(/different project/) }]);
    // told it is the same project, it syncs
    const { linkProject } = await import("../src/sync/identity.js");
    linkProject(b.root, "folder/app", b.deps().linksFile);
    writeFileSync(b.plan("roadmap.md"), roadmap(["other"], T2));
    await b.go();
    expect(state(b).skipped).toEqual([]);
    expect(readFileSync(b.plan("roadmap.md"), "utf8")).toContain("^login");
    expect(readFileSync(b.plan("roadmap.md"), "utf8")).toContain("^other");
  });

  it("sync when they do have a goal in common", async () => {
    const bare = bareRepo();
    const a = await named("laptop", bare);
    const b = await named("desktop", bare);
    writeFileSync(a.plan("roadmap.md"), roadmap(["login", "more"]));
    writeFileSync(b.plan("roadmap.md"), roadmap(["login"]));
    await a.go();
    await b.go();
    expect(readFileSync(b.plan("roadmap.md"), "utf8")).toContain("^more");
  });
});

describe("what doesn't sync is said", () => {
  it("two folders of one repository, and a plan with no project here", async () => {
    const { bare, a } = await pair();
    const { syncOnce } = await import("../src/sync/run.js");
    const copy = join(a.root, "copy");
    mkdirSync(join(copy, ".progressor"), { recursive: true });
    git(copy, "init", "-q");
    git(copy, "remote", "add", "origin", "https://github.com/acme/app.git");
    writeFileSync(join(copy, ".progressor", "roadmap.md"), ROADMAP);
    await syncOnce({ ...a.deps(), projects: [copy, a.root] });
    expect(state(a).skipped).toMatchObject([{ root: copy, why: expect.stringContaining(a.root) }]);
    const c = await computer("third", bare, { remote: "https://github.com/acme/other.git" });
    await c.sync();
    expect(state(c).elsewhere).toEqual(["github.com/acme/app"]);
    expect(existsSync(join(c.root, ".progressor"))).toBe(false);
  });

  it("a refused sign-in is a problem, not offline", async () => {
    for (const m of ["fatal: could not read Username for 'https://github.com': terminal prompts disabled", "remote: Repository not found.", "git@github.com: Permission denied (publickey).", "The requested URL returned error: 403"]) expect(isRefused(m), m).toBe(true);
    for (const m of ["Could not resolve host: github.com", "Failed to connect to github.com port 443", "'x' does not appear to be a git repository"]) expect(isRefused(m), m).toBe(false);
    const { b } = await pair();
    const { syncOnce } = await import("../src/sync/run.js");
    const r = await syncOnce({ ...b.deps(), run: (cmd, args, cwd) => (args.includes("fetch") ? Promise.reject(new Error("fatal: Authentication failed for 'https://github.com/x/y.git/'")) : realRun(cmd, args, cwd)) });
    expect(r).toMatchObject({ ok: false, offline: false, problem: expect.stringContaining("gh auth login") });
  });
});
