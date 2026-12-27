import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { checkUp, lastCheckup } from "../src/checkup.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

let root: string;
const dir = () => join(root, ".progressor");
const agent = (id = "s", pid = process.pid) => new Project({ root, session: { id, pid }, isAlive: (p) => p === process.pid });
const kinds = (r: ReturnType<typeof checkUp>) => r.findings.map((f) => `${f.kind}${f.fixed ? " (fixed)" : ""}`);

beforeEach(() => {
  root = tempDir("progressor-checkup-");
  const p = agent();
  p.addGoal("Login", [{ title: "Route", code: ["src/route.ts"] }, { title: "Callback" }]);
});

describe("the health check", () => {
  it("finds nothing wrong in a healthy plan", () => {
    expect(checkUp(agent(), { repair: true }).findings).toEqual([]);
  });

  it("puts a file with mixed line endings back to one kind, so it can be read again", () => {
    const file = join(dir(), "roadmap.md");
    const text = readFileSync(file, "utf8");
    writeFileSync(file, text.replace("\n", "\r\n")); // one Windows line in an otherwise plain file
    expect(kinds(checkUp(agent(), { repair: false }))).toEqual(["line endings"]);
    const fixed = checkUp(agent(), { repair: true });
    expect(kinds(fixed)).toEqual(["line endings (fixed)"]);
    expect(readFileSync(file, "utf8")).toBe(text);
    expect(agent().roadmap().goals.map((g) => g.id)).toEqual(["login"]);
  });

  it("removes temporary files a crash left behind, but not ones still being written", () => {
    const old = join(dir(), "goals", "login.md.1234.tmp");
    const fresh = join(dir(), "roadmap.md.5678.tmp");
    writeFileSync(old, "x");
    writeFileSync(fresh, "y");
    const hourAgo = new Date(Date.now() - 3_600_000);
    utimesSync(old, hourAgo, hourAgo);
    expect(kinds(checkUp(agent(), { repair: true }))).toEqual(["leftover file (fixed)"]);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });

  it("frees a goal held by a chat that has ended", () => {
    agent("gone", 999999).claimGoal("login");
    const r = checkUp(agent(), { repair: true });
    expect(kinds(r)).toEqual(["stale claim (fixed)"]);
    expect(agent().roadmap().goal("login")!.claim).toBeUndefined();
  });

  it("reports, without changing anything, a finished task with files but no commits or tests", () => {
    const p = agent();
    p.claimGoal("login");
    p.completeTask("t1");
    p.completeTask("t2"); // lists no files: nothing to say
    const r = checkUp(agent(), { repair: true });
    expect(kinds(r)).toEqual(["no evidence"]);
    expect(r.findings[0]!.text).toContain("t1");
  });

  it("reports a goal that waits on a goal that is gone, and a picture whose file is missing", () => {
    const p = agent();
    p.addGoal("Release", [{ title: "Tag" }]);
    p.setWaitsOn("release", ["login"]);
    const roadmap = join(dir(), "roadmap.md");
    writeFileSync(roadmap, readFileSync(roadmap, "utf8").replace("waits on: login", "waits on: logout"));
    mkdirSync(join(dir(), "pictures", "login"), { recursive: true });
    writeFileSync(join(dir(), "pictures", "login", "index.json"), JSON.stringify([{ id: "p1", file: "1-shot.png", caption: "x", addedAt: "2026-11-07T00:00:00Z" }]));
    expect(kinds(checkUp(agent(), { repair: true }))).toEqual(["missing picture", "missing goal"]);
  });

  it("keeps its last result for the dashboard, and repairs are one undoable change", () => {
    const file = join(dir(), "roadmap.md");
    writeFileSync(file, readFileSync(file, "utf8").replace("\n", "\r\n"));
    const p = agent();
    checkUp(p, { repair: true });
    expect(lastCheckup(p)?.findings.map((f) => f.kind)).toEqual(["line endings"]);
    expect(readFileSync(join(dir(), ".gitignore"), "utf8")).toContain("checkup/");
    const history = readFileSync(join(dir(), "history", "index.json"), "utf8");
    expect(history).toContain("check-up");
  });
});

describe("a long list of findings", () => {
  const titles = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `Fix ${i + 1}`, code: ["src/a.ts"] }));

  it("names each Goal's unproven Tasks in one line, with a count and a few IDs, after what needs doing", () => {
    const p = agent();
    p.addGoal("Big", titles(6));
    p.claimGoal("big");
    for (let i = 1; i <= 6; i++) p.completeTask(`t${i}`);
    mkdirSync(join(dir(), "pictures", "login"), { recursive: true });
    writeFileSync(join(dir(), "pictures", "login", "index.json"), JSON.stringify([{ id: "p1", file: "1-shot.png", caption: "x", addedAt: "2026-11-07T00:00:00Z" }]));
    const r = checkUp(agent(), { repair: true });
    expect(kinds(r)).toEqual(["missing picture", "no evidence"]);
    expect(r.findings[1]!.text).toBe("big: 6 finished Tasks have no commits or tests recorded (t1, t2, t3 and 3 more)");
  });

  it("leaves small fixes finished more than a week ago alone", () => {
    const day = 86_400_000;
    const at = (ms: number) => new Project({ root, session: { id: "s", pid: process.pid }, isAlive: () => true, now: () => new Date(ms) });
    const now = Date.parse("2026-12-27T12:00:00Z");
    at(now - 30 * day).addSmallFix({ title: "Old", code: ["src/a.ts"], handTest: "Try it" });
    expect(checkUp(at(now), { repair: true, now }).findings).toEqual([]);
    at(now - day).addSmallFix({ title: "New", code: ["src/b.ts"], handTest: "Try it too" });
    const r = checkUp(at(now), { repair: true, now });
    expect(kinds(r)).toEqual(["no evidence"]);
    expect(r.findings[0]!.text).toBe("small-fixes/t2 New is done but has no commits or tests recorded");
  });
});

describe("tasks whose work already landed", () => {
  const withGit = (commits: { hash: string; files: string[] }[] | undefined) =>
    new Project({
      root,
      session: { id: "s", pid: process.pid },
      isAlive: (p) => p === process.pid,
      git: { commitsSince: () => undefined, commitFiles: () => commits, dirty: () => false, branch: () => "main", commitLink: () => undefined },
    });
  const commit = (hash: string, ...files: string[]) => ({ hash: hash.padEnd(40, "0"), files });
  const three = ["routes/ai.php", "app/Services/PineLoop.php", "app/Models/SampleLock.php"];
  const addThree = () => agent().addGoal("Vibe", [{ title: "Lock", code: three }]);

  it("asks to close an open task when one commit since it was added changed its files", () => {
    const r = checkUp(withGit([commit("abc1234", "src/route.ts")]), { repair: true });
    expect(kinds(r)).toEqual(["already landed"]);
    expect(r.findings[0]!.text).toContain("login/t1");
    expect(r.findings[0]!.text).toContain("abc1234");
    expect(r.findings[0]!.fixed).toBe(false);
  });

  it("says nothing when unrelated commits each touched one of several files", () => {
    addThree();
    const r = checkUp(withGit([commit("aaa1111", three[0]!), commit("bbb2222", three[1]!)]), { repair: true });
    expect(r.findings).toEqual([]);
  });

  it("is told by one commit that changed most of the files", () => {
    addThree();
    const r = checkUp(withGit([commit("aaa1111", three[0]!), commit("ccc3333", three[1]!, three[2]!)]), { repair: true });
    expect(kinds(r)).toEqual(["already landed"]);
    expect(r.findings[0]!.text).toContain("ccc3333");
    expect(r.findings[0]!.text).not.toContain("aaa1111");
  });

  it("counts a folder the Task lists as changed by a file inside it", () => {
    agent().addGoal("Folder", [{ title: "All of it", code: ["app/Services"] }]);
    const r = checkUp(withGit([commit("ddd4444", "app/Services/New.php")]), { repair: true });
    expect(kinds(r)).toEqual(["already landed"]);
    expect(r.findings[0]!.text).toContain("folder/t1");
  });

  // A shared list (config/modules.php gets a line from every new module) says little by being changed.
  const others = (n: number) => Array.from({ length: n }, (_, i) => `app/Other/${i}.php`);
  const listing = (...code: string[]) => agent().addGoal("Shared", [{ title: "Guard", code }]);

  it("is not told by large commits that only add to a listed file on the way", () => {
    listing("config/modules.php");
    const r = checkUp(withGit([commit("aaa1111", "config/modules.php", ...others(21)), commit("bbb2222", "config/modules.php", ...others(12))]), { repair: true });
    expect(r.findings).toEqual([]);
  });

  it("is told by a small commit mainly about the one listed file", () => {
    listing("config/modules.php");
    const r = checkUp(withGit([commit("ccc3333", "config/modules.php", ...others(3))]), { repair: true });
    expect(kinds(r)).toEqual(["already landed"]);
  });

  it("holds two or three shared files to the same share of a commit", () => {
    listing("config/modules.php", "routes/ai.php");
    listing2();
    const big = commit("ddd4444", "config/modules.php", "routes/ai.php", "lang/en.json", ...others(19));
    expect(checkUp(withGit([big]), { repair: true }).findings).toEqual([]);
    const small = commit("eee5555", "config/modules.php", "routes/ai.php", "lang/en.json", ...others(5));
    expect(checkUp(withGit([small]), { repair: true }).findings.map((f) => f.text.split(" ")[0])).toEqual(["shared/t1", "three/t1"]);
  });
  const listing2 = () => agent().addGoal("Three", [{ title: "All", code: ["config/modules.php", "routes/ai.php", "lang/en.json"] }]);

  it("leaves out commits already recorded on another Task", () => {
    addThree();
    const p = withGit([commit("abc1234", ...three, "src/route.ts")]);
    p.claimGoal("login");
    p.startTask("t2");
    p.completeTask("t2");
    p.recordEvidence("t2", "login", { commits: ["abc1234"] });
    expect(checkUp(p, { repair: true }).findings.filter((f) => f.kind === "already landed")).toEqual([]);
  });

  it("says nothing when no commit touched the files, when git cannot say, or when the task lists no files", () => {
    expect(checkUp(withGit([]), { repair: true }).findings).toEqual([]);
    expect(checkUp(withGit(undefined), { repair: true }).findings).toEqual([]);
  });

  it("leaves finished tasks and finished goals alone", () => {
    const p = withGit([commit("abc1234", "src/route.ts")]);
    p.claimGoal("login");
    p.completeTask("t1");
    p.completeTask("t2");
    expect(kinds(checkUp(p, { repair: true }))).not.toContain("already landed");
  });

  it("counts every file of a commit from git, not only the listed one", { timeout: 30_000 }, () => {
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: root, stdio: "pipe" });
    git("init", "-q", "-b", "main");
    git("commit", "-q", "--allow-empty", "-m", "start");
    listing("list.txt");
    for (const f of ["list.txt", ...Array.from({ length: 12 }, (_, i) => `f${i}.txt`)]) writeFileSync(join(root, f), "x");
    git("add", "list.txt", "*.txt");
    git("commit", "-q", "-m", "a large change");
    expect(checkUp(agent(), { repair: false }).findings.filter((f) => f.kind === "already landed")).toEqual([]);
  });

  it("reads the files of each commit from git, those a merge brought in too", { timeout: 30_000 }, () => {
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: root, stdio: "pipe" });
    const write = (file: string) => {
      mkdirSync(join(root, "src"), { recursive: true });
      writeFileSync(join(root, file), "x");
      git("add", file);
      git("commit", "-q", "-m", file);
    };
    git("init", "-q", "-b", "main");
    git("commit", "-q", "--allow-empty", "-m", "start");
    agent().addGoal("Merged", [{ title: "Two files", code: ["src/a.ts", "src/b.ts"] }]);
    git("checkout", "-q", "-b", "work");
    write("src/a.ts");
    write("src/b.ts");
    git("checkout", "-q", "main");
    expect(checkUp(agent(), { repair: false }).findings.filter((f) => f.kind === "already landed")).toEqual([]);
    git("merge", "-q", "--no-ff", "-m", "merge work", "work");
    const found = checkUp(agent(), { repair: false }).findings.filter((f) => f.kind === "already landed");
    expect(found).toHaveLength(1);
    expect(found[0]!.text).toContain("merged/t1");
  });
});

describe("the health check through get_status", () => {
  async function connect(settingsFile?: string) {
    const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
    const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
    const { createServer } = await import("../src/server.js");
    const server = createServer(agent(), { settingsFile: settingsFile ?? join(tempDir("progressor-set-"), "settings.json") });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "t", version: "1" });
    await client.connect(b);
    return async (args: Record<string, unknown> = {}) =>
      ((await client.callTool({ name: "get_status", arguments: args })) as { content: { text: string }[] }).content.map((c) => c.text).join("\n");
  }

  it("repairs once per Session by itself and says so in one line; check: true lists everything", async () => {
    const file = join(dir(), "roadmap.md");
    writeFileSync(file, readFileSync(file, "utf8").replace("\n", "\r\n"));
    const status = await connect();
    expect(await status()).toContain("Health check: fixed 1 thing.");
    writeFileSync(file, readFileSync(file, "utf8").replace("\n", "\r\n"));
    expect(await status()).not.toContain("Health check");
    expect(await status({ check: true })).toContain("- Fixed: roadmap.md mixed Windows and plain line endings");
  });

  it("does nothing by itself when that setting is off, and only reports when repairs are off", async () => {
    const { writeSettings } = await import("../src/settings.js");
    const settings = join(tempDir("progressor-set-"), "settings.json");
    writeSettings(settings, "checkup", { onStatus: false, autoRepair: false });
    const file = join(dir(), "roadmap.md");
    writeFileSync(file, readFileSync(file, "utf8").replace("\n", "\r\n"));
    const status = await connect(settings);
    expect(await status()).not.toContain("Health check");
    const listed = await status({ check: true });
    expect(listed).toContain("- roadmap.md mixed Windows and plain line endings");
    expect(listed).not.toContain("Fixed:");
  });
});

describe("the health check on the dashboard", () => {
  it("shows the last result, and runs it only from the dashboard's own page", async () => {
    const { startDashboard } = await import("../src/dashboard/http.js");
    const registry = join(tempDir("progressor-reg-"), "projects.json");
    const dash = await startDashboard({ project: agent(), registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000) });
    try {
      const id = (await (await fetch(new URL("/api/projects", dash.url!))).json())[0].id as string;
      const url = new URL(`/api/projects/${id}/checkup`, dash.url!);
      expect((await (await fetch(url)).json()).last).toBeNull();
      expect((await fetch(url, { method: "POST" })).status).toBe(403);
      const ran = await fetch(url, { method: "POST", headers: { origin: new URL(dash.url!).origin, "x-progressor": "checkup", "content-type": "application/json" }, body: "{}" });
      expect(ran.status).toBe(200);
      expect((await (await fetch(url)).json()).last.findings).toEqual([]);
    } finally {
      await dash.close();
    }
  });
});

describe("a plan that git still tracks", () => {
  const git = (args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: root, stdio: "pipe" });
  const commitPlan = () => {
    git(["init", "-q", "-b", "main"]);
    git(["add", "-f", ".progressor"]);
    git(["commit", "-q", "-m", "plan"]);
  };
  const tracked = (r: ReturnType<typeof checkUp>) => r.findings.filter((f) => f.kind === "tracked by git");

  it("is reported, with how to stop it, when the plan is meant to stay on this computer", { timeout: 30_000 }, () => {
    commitPlan(); // committed before the plan was kept out of git; the * line doesn't untrack it
    const found = tracked(checkUp(agent(), { repair: true }));
    expect(found).toHaveLength(1);
    expect(found[0]!.fixed).toBe(false);
    expect(found[0]!.text).toMatch(/git rm -r --cached \.progressor/);
    expect(found[0]!.text).toMatch(/unsaved/);
  });

  it("is reported for an older plan with no .gitignore of its own", { timeout: 30_000 }, () => {
    rmSync(join(dir(), ".gitignore"));
    commitPlan();
    expect(tracked(checkUp(agent(), { repair: false }))).toHaveLength(1);
  });

  it("is left alone when the plan is shared through git on purpose", { timeout: 30_000 }, () => {
    writeFileSync(join(dir(), ".gitignore"), "# shared with the team\nhistory/\n");
    commitPlan();
    expect(tracked(checkUp(agent(), { repair: false }))).toEqual([]);
  });

  it("is quiet once git no longer tracks the plan", { timeout: 30_000 }, () => {
    commitPlan();
    git(["rm", "-r", "-q", "--cached", ".progressor"]);
    expect(tracked(checkUp(agent(), { repair: false }))).toEqual([]);
  });
});
