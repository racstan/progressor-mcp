// Plan sync must never lose a plan: each case here once deleted or overwrote one without a word.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { writeSettings } from "../src/settings.js";
import { syncOnce } from "../src/sync/run.js";
import { ROADMAP, T2, bareRepo, computer, git, goalFile } from "./syncHelpers.js";
import { tempDir } from "./tmp.js";

vi.setConfig({ testTimeout: 90_000 });

async function pair() {
  const bare = bareRepo();
  const a = await computer("laptop", bare);
  const b = await computer("desktop", bare);
  a.write("roadmap.md", ROADMAP);
  a.write("goals/login.md", goalFile());
  await a.sync();
  await b.sync();
  return { bare, a, b };
}

describe("plan files that went missing are put back, never deleted elsewhere", () => {
  it("the plan's files are gone on one computer", async () => {
    const { a, b } = await pair();
    rmSync(join(b.root, ".progressor", "roadmap.md"));
    rmSync(join(b.root, ".progressor", "goals"), { recursive: true });
    expect((await b.sync()).ok).toBe(true);
    await a.sync();
    for (const c of [a, b]) {
      expect(c.read("roadmap.md"), c.name).toBe(ROADMAP);
      expect(c.read("goals/login.md"), c.name).toBe(goalFile());
    }
  });

  it("the Roadmap is there but empty", async () => {
    const { a, b } = await pair();
    b.write("roadmap.md", "\n");
    await b.sync();
    await a.sync();
    for (const c of [a, b]) expect(c.read("roadmap.md"), c.name).toBe(ROADMAP);
  });

  it("one goal's file is gone though the Roadmap still lists the goal", async () => {
    const { a, b } = await pair();
    rmSync(join(b.root, ".progressor", "goals", "login.md"));
    await b.sync();
    await a.sync();
    for (const c of [a, b]) expect(c.read("goals/login.md"), c.name).toBe(goalFile());
  });

  it("the whole project folder is gone: its plan stays in the repo, and the folder is not made again", async () => {
    const { a, b } = await pair();
    const deps = { ...b.deps(), remote: () => "https://github.com/acme/app.git" };
    rmSync(b.root, { recursive: true, force: true });
    expect((await syncOnce(deps)).ok).toBe(true);
    await a.sync();
    expect(a.read("roadmap.md")).toBe(ROADMAP);
    expect(existsSync(b.root)).toBe(false);
  });

  it("the plan is gone from the repo itself: it is uploaded again", async () => {
    const { bare, a, b } = await pair();
    const w = join(tempDir("w-"), "c");
    git(tempDir("w-"), "clone", "-q", "-b", "main", bare, w);
    git(w, "rm", "-rq", "github.com");
    git(w, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "gone");
    git(w, "push", "-q", "origin", "HEAD:main");
    await a.sync();
    await b.sync();
    for (const c of [a, b]) expect(c.read("goals/login.md"), c.name).toBe(goalFile());
    expect(git(bare, "ls-tree", "-r", "--name-only", "main")).toContain("github.com/acme/app/roadmap.md");
  });
});

describe("the rules for every project", () => {
  it("come back when their file is missing here", async () => {
    const { a, b } = await pair();
    const rules = (c: typeof a) => join(c.settingsFile, "..", "global.json");
    writeFileSync(rules(a), '{"instructions":[]}\n');
    await a.sync();
    await b.sync();
    rmSync(rules(b));
    await b.sync();
    await a.sync();
    for (const c of [a, b]) expect(readFileSync(rules(c), "utf8"), c.name).toBe('{"instructions":[]}\n');
  });
});

describe("a plans repo that was replaced", () => {
  it("does not empty the plans here; they are uploaded again", async () => {
    const { bare, a, b } = await pair();
    const w = tempDir("w-");
    git(w, "init", "-q", "-b", "main");
    writeFileSync(join(w, "README.md"), "new");
    git(w, "add", "-A");
    git(w, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "new");
    git(w, "push", "-q", "--force", bare, "HEAD:main");
    expect((await a.sync()).ok).toBe(true);
    await b.sync();
    for (const c of [a, b]) {
      expect(c.read("roadmap.md"), c.name).toBe(ROADMAP);
      expect(c.read("goals/login.md"), c.name).toBe(goalFile());
    }
    expect(git(bare, "ls-tree", "-r", "--name-only", "main")).toContain("github.com/acme/app/goals/login.md");
  });
});

describe("a project taken out of sync and put back", () => {
  const change = async (b: Awaited<ReturnType<typeof computer>>, a: typeof b) => {
    writeSettings(b.settingsFile, "sync", { projects: ["folder/other"] });
    a.write("goals/login.md", goalFile("Changed while B did not sync", "Add tests", T2));
    a.write("goals/new.md", goalFile());
    await a.sync();
    await b.sync();
    writeSettings(b.settingsFile, "sync", { projects: [] });
  };
  const both = (a: Awaited<ReturnType<typeof computer>>, b: typeof a) => {
    for (const c of [a, b]) {
      expect(c.read("goals/login.md"), c.name).toContain("Changed while B did not sync");
      expect(c.exists("goals/new.md"), c.name).toBe(true);
    }
  };

  it("takes up what changed meanwhile", async () => {
    const { a, b } = await pair();
    await change(b, a);
    await b.sync();
    await a.sync();
    both(a, b);
  });

  it("also when an older version kept only one note for all projects", async () => {
    const { a, b } = await pair();
    await change(b, a);
    writeFileSync(join(b.plansDir, ".git", "progressor-synced.json"), JSON.stringify(["github.com/acme/app", ".global"]));
    git(b.plansDir, "update-ref", "refs/progressor/agreed", "origin/main");
    await b.sync();
    await a.sync();
    both(a, b);
  });

  it("updating from an older version still takes a deletion made here as one", async () => {
    const { a, b } = await pair();
    b.write("goals/old.md", goalFile());
    await b.sync();
    await a.sync();
    writeFileSync(join(b.plansDir, ".git", "progressor-synced.json"), JSON.stringify(["github.com/acme/app", ".global"]));
    rmSync(join(b.root, ".progressor", "goals", "old.md"));
    await b.sync();
    await a.sync();
    for (const c of [a, b]) expect(c.exists("goals/old.md"), c.name).toBe(false);
  });
});

describe("messages and screenshots turned on later", () => {
  it("brings in what other computers shared, instead of deleting it", async () => {
    const { a, b } = await pair();
    writeSettings(a.settingsFile, "sync", { talk: true });
    a.write("talk/login.md", "- hello\n");
    await a.sync();
    await b.sync(); // messages are still off here
    expect(b.exists("talk/login.md")).toBe(false);
    writeSettings(b.settingsFile, "sync", { talk: true });
    await b.sync();
    await a.sync();
    for (const c of [a, b]) expect(c.read("talk/login.md"), c.name).toBe("- hello\n");
  });
});
