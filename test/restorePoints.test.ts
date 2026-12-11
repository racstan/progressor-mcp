// Restore points (restorePoints.ts) against real git repos in temp folders: going back to a finished
// goal's commit, coming forward again, and that nothing is ever lost on the way.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { projectEntry } from "../src/dashboard/registry.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { writeSettings } from "../src/settings.js";
import { headCommit, inGit, listSaved, previewRestore, restoreCode, startKeepingHistory } from "../src/restorePoints.js";
import { tempDir } from "./tmp.js";

// Each test runs real git dozens of times (about 4 s alone on Windows); a full parallel run can be several
// times slower than that, so these tests get a minute instead of the usual 20 s.
vi.setConfig({ testTimeout: 60_000 });

const NOW = new Date("2026-12-11T15:30:12.000Z");

const git = (root: string, ...args: string[]) =>
  execFileSync("git", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }).toString().trim();
const write = (root: string, file: string, text: string) => {
  mkdirSync(join(root, file, ".."), { recursive: true });
  writeFileSync(join(root, file), text);
};
const read = (root: string, file: string) => readFileSync(join(root, file), "utf8");
const commitAll = (root: string, message: string) => {
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", message);
  return git(root, "rev-parse", "HEAD");
};

/** A repo with two commits: A (app.txt = "one") and B (app.txt = "two", plus new.txt). */
function repo() {
  const root = tempDir("progressor-restore-");
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.name", "Test");
  git(root, "config", "user.email", "test@example.com");
  git(root, "config", "commit.gpgsign", "false");
  write(root, ".gitignore", "node_modules/\n.env\n");
  write(root, "app.txt", "one");
  const a = commitAll(root, "A");
  write(root, "app.txt", "two");
  write(root, "new.txt", "added later");
  const b = commitAll(root, "B");
  return { root, a, b };
}

describe("is the project in git", () => {
  it("says no for a plain folder, and has no restore point there", () => {
    const root = tempDir("progressor-restore-plain-");
    expect(inGit(root)).toBe(false);
    expect(headCommit(root)).toBeUndefined();
  });

  it("gives the commit the project is at", () => {
    const { root, b } = repo();
    expect(inGit(root)).toBe(true);
    expect(headCommit(root)).toBe(b);
  });
});

describe("start keeping history", () => {
  it("makes a git repo with a first commit, leaving secrets and installed packages out", () => {
    const root = tempDir("progressor-restore-new-");
    write(root, "index.html", "<h1>hi</h1>");
    write(root, ".env", "SECRET=1");
    write(root, "node_modules/x/index.js", "x");
    const { commit } = startKeepingHistory(root, NOW);
    expect(inGit(root)).toBe(true);
    expect(headCommit(root)).toBe(commit);
    const files = git(root, "ls-files").split("\n");
    expect(files).toContain("index.html");
    expect(files).toContain(".gitignore");
    expect(files).not.toContain(".env");
    expect(files.some((f) => f.startsWith("node_modules"))).toBe(false);
  });

  it("refuses when the project is already in git", () => {
    const { root } = repo();
    expect(() => startKeepingHistory(root, NOW)).toThrow(/already/);
  });
});

describe("going back", () => {
  it("says in one sentence what will happen, and changes nothing yet", () => {
    const { root, a, b } = repo();
    const plan = previewRestore(root, a, { label: 'when "Login page" was finished', now: NOW });
    expect(plan.sentence).toMatch(/Login page/);
    expect(plan.sentence).toMatch(/progressor\/before-restore-2026-12-11/);
    expect(plan.sentence).toMatch(/come forward/i);
    expect(plan.sentence.split(/\.\s/).length).toBeLessThanOrEqual(2);
    expect(headCommit(root)).toBe(b);
    expect(listSaved(root)).toEqual([]);
  });

  it("puts the code back, keeps what was there on a side branch, and never rewrites history", () => {
    const { root, a, b } = repo();
    const r = restoreCode(root, a, { label: "A", now: NOW });
    expect(read(root, "app.txt")).toBe("one");
    expect(existsSync(join(root, "new.txt"))).toBe(false);
    expect(r.savedTo).toBe("progressor/before-restore-2026-12-11-153012");
    expect(git(root, "rev-parse", r.savedTo)).toBe(b);
    // B is still in main's history: the going back is a new commit on top
    expect(git(root, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
    expect(git(root, "merge-base", "--is-ancestor", b, "HEAD")).toBe("");
    expect(git(root, "status", "--porcelain")).toBe("");
    expect(listSaved(root).map((s) => s.branch)).toEqual([r.savedTo]);
  });

  it("comes forward again to exactly where it was", () => {
    const { root, a } = repo();
    const back = restoreCode(root, a, { label: "A", now: NOW });
    restoreCode(root, back.savedTo, { label: "before going back", now: new Date(NOW.getTime() + 60_000) });
    expect(read(root, "app.txt")).toBe("two");
    expect(read(root, "new.txt")).toBe("added later");
    // both side branches stay: nothing is deleted
    expect(listSaved(root)).toHaveLength(2);
  });

  it("keeps changes not saved in git as a commit on the side branch, and brings them back", () => {
    const { root, a } = repo();
    write(root, "app.txt", "three, unsaved");
    write(root, "brand-new.txt", "untracked");
    const plan = previewRestore(root, a, { label: "A", now: NOW });
    expect(plan.unsaved).toBe(2);
    expect(plan.sentence).toMatch(/2 changes not saved/);
    const r = restoreCode(root, a, { label: "A", now: NOW });
    expect(read(root, "app.txt")).toBe("one");
    expect(existsSync(join(root, "brand-new.txt"))).toBe(false);
    expect(git(root, "show", `${r.savedTo}:app.txt`)).toBe("three, unsaved");
    expect(git(root, "show", `${r.savedTo}:brand-new.txt`)).toBe("untracked");
    restoreCode(root, r.savedTo, { label: "forward", now: new Date(NOW.getTime() + 1000) });
    expect(read(root, "app.txt")).toBe("three, unsaved");
    expect(read(root, "brand-new.txt")).toBe("untracked");
    expect(read(root, "new.txt")).toBe("added later");
  });

  it("saves a change git's timestamps cannot see: same size, same modified time as the last commit", () => {
    const { root, a } = repo();
    // "two" -> "TWO": same size, and the modified time is put back, as when a file changes within the
    // same clock tick as the commit. Git's index then still thinks the file is unchanged.
    const before = statSync(join(root, "app.txt"));
    write(root, "app.txt", "TWO");
    utimesSync(join(root, "app.txt"), before.atime, before.mtime);
    const r = restoreCode(root, a, { label: "A", now: NOW });
    expect(git(root, "show", `${r.savedTo}:app.txt`)).toBe("TWO");
    restoreCode(root, r.savedTo, { label: "forward", now: new Date(NOW.getTime() + 1000) });
    expect(read(root, "app.txt")).toBe("TWO");
  });

  it("saves changes to files marked assume-unchanged, and files force-added past .gitignore", () => {
    const { root, a } = repo();
    git(root, "update-index", "--assume-unchanged", "app.txt");
    write(root, "app.txt", "changed while git was told not to look");
    write(root, ".env", "SECRET=staged on purpose");
    git(root, "add", "-f", ".env");
    const r = restoreCode(root, a, { label: "A", now: NOW });
    expect(git(root, "show", `${r.savedTo}:app.txt`)).toBe("changed while git was told not to look");
    expect(git(root, "show", `${r.savedTo}:.env`)).toBe("SECRET=staged on purpose");
  });

  it("never touches ignored files such as secrets and installed packages", () => {
    const { root, a } = repo();
    write(root, ".env", "SECRET=1");
    write(root, "node_modules/x/index.js", "x");
    const r = restoreCode(root, a, { label: "A", now: NOW });
    expect(read(root, ".env")).toBe("SECRET=1");
    expect(read(root, "node_modules/x/index.js")).toBe("x");
    expect(() => git(root, "show", `${r.savedTo}:.env`)).toThrow();
  });

  it("leaves the plan in .progressor/ as it is now, tracked or not", () => {
    const { root, a } = repo();
    write(root, ".progressor/roadmap.md", "# plan now");
    commitAll(root, "plan");
    write(root, ".progressor/goals/new.md", "unsaved plan");
    restoreCode(root, a, { label: "A", now: NOW });
    expect(read(root, ".progressor/roadmap.md")).toBe("# plan now");
    expect(read(root, ".progressor/goals/new.md")).toBe("unsaved plan");
    expect(read(root, "app.txt")).toBe("one");
  });

  it("picks a new side branch name when one is already taken", () => {
    const { root, a } = repo();
    const first = restoreCode(root, a, { label: "A", now: NOW });
    const second = restoreCode(root, a, { label: "A", now: NOW });
    expect(second.savedTo).not.toBe(first.savedTo);
    expect(second.savedTo.startsWith(first.savedTo)).toBe(true);
  });

  it("refuses, and changes nothing, for a project not in git, an unknown point or a merge under way", () => {
    const plain = tempDir("progressor-restore-plain-");
    expect(() => restoreCode(plain, "abc1234", { label: "A", now: NOW })).toThrow(/not in git/);
    const { root, b } = repo();
    expect(() => restoreCode(root, "0000000000000000000000000000000000000000", { label: "A", now: NOW })).toThrow(/no longer/i);
    writeFileSync(join(root, ".git", "MERGE_HEAD"), b);
    expect(() => restoreCode(root, b, { label: "A", now: NOW })).toThrow(/merge/i);
    expect(listSaved(root)).toEqual([]);
  });
});

describe("a finished goal records its restore point", () => {
  it("keeps the commit on the goal", () => {
    const { root, b } = repo();
    const p = new Project({ root, session: { id: "s-r", pid: process.pid } });
    const g = p.addGoal("Login page", [{ title: "One" }]);
    p.claimGoal(g.id);
    p.completeTask("t1");
    const done = p.completeGoal(g.id, { restorePoint: headCommit(root) });
    expect(done.restorePoint).toBe(b);
    expect(p.roadmap().goal(g.id)!.restorePoint).toBe(b);
  });
});

describe("the dashboard's restore endpoints", () => {
  let d: Dashboard | undefined;
  afterEach(async () => {
    await d?.close();
    d = undefined;
  });

  async function dashboard(root: string) {
    const p = new Project({ root, session: { id: "s-d", pid: process.pid } });
    const g = p.addGoal("Login page", [{ title: "One" }]);
    p.claimGoal(g.id);
    p.completeTask("t1");
    const registry = join(tempDir("progressor-registry-"), "projects.json");
    const settingsFile = join(tempDir("progressor-set-"), "settings.json");
    d = await startDashboard({ project: p, registryFile: registry, settingsFile, port: 20000 + Math.floor(Math.random() * 20000) });
    const id = projectEntry(root).id;
    const call = (method: string, path = "", body?: unknown, header?: string) =>
      fetch(new URL(`/api/projects/${id}/restore${path}`, d!.url), {
        method,
        headers: { origin: new URL(d!.url).origin, "content-type": "application/json", ...(header ? { "x-progressor": header } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    return { p, g, call, settingsFile };
  }

  it("previews, goes back, and comes forward again from the button", async () => {
    const { root, a } = repo();
    const { p, g, call } = await dashboard(root);
    p.completeGoal(g.id, { restorePoint: a });
    const look = (await (await call("GET", `?to=${g.id}`)).json()) as any;
    expect(look.git).toBe(true);
    expect(look.sentence).toMatch(/goes back to how it was when "Login page" was finished/);
    const back = (await (await call("POST", "", { to: g.id }, "restore")).json()) as any;
    expect(back.changed).toBe(true);
    expect(read(root, "app.txt")).toBe("one");
    const fwd = await call("GET", `?to=${back.savedTo}`);
    expect(((await fwd.json()) as any).sentence).toMatch(/comes forward/);
    await call("POST", "", { to: back.savedTo }, "restore");
    expect(read(root, "app.txt")).toBe("two");
    // the AI is told on the whole project's conversation
    expect(p.talk("_project").messages.some((m) => /took the code back/.test(m.text))).toBe(true);
  });

  it("refuses a post that does not come from the dashboard's own page", async () => {
    const { root, a } = repo();
    const { p, g, call } = await dashboard(root);
    p.completeGoal(g.id, { restorePoint: a });
    expect((await call("POST", "", { to: g.id })).status).toBe(403);
    expect(read(root, "app.txt")).toBe("two");
  });

  it("refuses while Restore points are switched off", async () => {
    const { root, a } = repo();
    const { p, g, call, settingsFile } = await dashboard(root);
    p.completeGoal(g.id, { restorePoint: a });
    writeSettings(settingsFile, "features", { restorePoints: false });
    expect((await call("POST", "", { to: g.id }, "restore")).status).toBe(400);
    expect(read(root, "app.txt")).toBe("two");
  });

  it("starts keeping history only when the button is clicked", async () => {
    const root = tempDir("progressor-restore-plain-");
    write(root, "index.html", "hi");
    const { call } = await dashboard(root);
    expect(((await (await call("GET")).json()) as any).git).toBe(false);
    expect(inGit(root)).toBe(false);
    const started = (await (await call("POST", "/history", {}, "restore")).json()) as any;
    expect(started.git).toBe(true);
    expect(inGit(root)).toBe(true);
  });
});

describe("the AI's tools", () => {
  async function connect(root: string) {
    const project = new Project({ root, session: { id: "s-t", pid: process.pid } });
    const server = createServer(project, { settingsFile: join(tempDir("progressor-set-"), "settings.json"), registryFile: join(tempDir("progressor-reg-"), "registry.json") });
    const [x, y] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });
    await Promise.all([server.connect(y), client.connect(x)]);
    const text = async (name: string, args: Record<string, unknown> = {}) =>
      ((await client.callTool({ name, arguments: args })) as { content: { text: string }[] }).content.map((c) => c.text).join("\n");
    return { project, text };
  }

  it("complete_goal keeps a restore point, and restore_code says first, then goes back and forward", async () => {
    const { root, a, b } = repo();
    git(root, "reset", "-q", "--hard", a);
    const { project, text } = await connect(root);
    const g = project.addGoal("Login page", [{ title: "One" }]);
    project.claimGoal(g.id);
    project.completeTask("t1");
    await text("complete_goal", {});
    expect(project.roadmap().goal(g.id)!.restorePoint).toBe(a);
    git(root, "reset", "-q", "--hard", b);
    expect(await text("restore_code", {})).toMatch(new RegExp(`${g.id} · ${a.slice(0, 7)}`));
    const said = await text("restore_code", { to: g.id });
    expect(said).toMatch(/goes back to how it was when "Login page" was finished/);
    expect(read(root, "app.txt")).toBe("two");
    const done = await text("restore_code", { to: g.id, go: true });
    expect(read(root, "app.txt")).toBe("one");
    const branch = /restore_code to: (\S+), go: true/.exec(done)![1]!;
    await text("restore_code", { to: branch, go: true });
    expect(read(root, "app.txt")).toBe("two");
  });

  it("complete_goal says plainly when a project is not in git", async () => {
    const { project, text } = await connect(tempDir("progressor-restore-plain-"));
    const g = project.addGoal("Login page", [{ title: "One" }]);
    project.claimGoal(g.id);
    project.completeTask("t1");
    expect(await text("complete_goal", {})).toMatch(/not in git.*Start keeping history/);
    expect(project.roadmap().goal(g.id)!.restorePoint).toBeUndefined();
  });
});
