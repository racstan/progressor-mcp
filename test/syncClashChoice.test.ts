// Plan sync: the ways a clash is settled (newest, main computer, keep both), the choice reaching every
// computer, and two different goals that got one ID.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { readSettings, writeSettings } from "../src/settings.js";
import { computerName, readComputerId, readComputers } from "../src/sync/computers.js";
import { readSyncState, syncStateFileFor } from "../src/sync/run.js";
import { type Computer, ROADMAP, T1, T2, T3, bareRepo, computer, git, goalFile } from "./syncHelpers.js";

vi.setConfig({ testTimeout: 90_000 });

const state = (c: Computer) => readSyncState(syncStateFileFor(c.settingsFile));
const choose = (c: Computer, clash: "newest" | "main" | "both", main = "") => writeSettings(c.settingsFile, "sync", { clash, ...(clash === "main" ? { main } : {}) });
const idOf = (c: Computer) => readComputerId(c.settingsFile)!;
const t1 = (c: Computer) => /^- \[.\] (.*) \^t1$/m.exec(c.read("goals/login.md")!)![1];

async function pair(plan = goalFile()) {
  const bare = bareRepo();
  const a = await computer("laptop", bare);
  const b = await computer("desktop", bare);
  a.write("roadmap.md", ROADMAP);
  a.write("goals/login.md", plan);
  await a.sync();
  await b.sync();
  return { bare, a, b };
}

/** Each changes the first task, `a` first; `a`'s time is the older. */
async function clash(a: Computer, b: Computer, mine = "From A", theirs = "From B") {
  a.write("goals/login.md", goalFile(mine, "Add tests", T2));
  b.write("goals/login.md", goalFile(theirs, "Add tests", T3));
  await a.sync();
  await b.sync();
  await a.sync();
}

/** More rounds change nothing: the repo's last commit stays. */
async function settled(bare: string, ...all: Computer[]) {
  for (const c of all) await c.sync();
  const at = git(bare, "rev-parse", "main");
  for (const c of all) await c.sync();
  expect(git(bare, "rev-parse", "main")).toBe(at);
}

describe("which change wins", () => {
  it("the newest, unless another way is chosen; each computer is known by name", async () => {
    const { bare, a, b } = await pair();
    await clash(a, b);
    expect([t1(a), t1(b)]).toEqual(["From B", "From B"]);
    expect([...readComputers(b.plansDir).values()].sort()).toEqual([computerName("desktop"), computerName("laptop")]);
    expect(git(bare, "log", "-1", "--format=%s%n%b", "main")).toContain(`Computer: ${idOf(b)}`);
  });

  it("the main computer's, when the other one syncs; only the clashing task", async () => {
    const { bare, a, b } = await pair();
    choose(a, "main", idOf(a));
    a.write("goals/login.md", goalFile("From A", "Add tests", T2));
    await a.sync();
    b.write("goals/login.md", goalFile("From B", "Only here", T3, T3));
    b.write("roadmap.md", `${ROADMAP}- [ ] [Extra](goals/extra.md) ^extra\n  - added: ${T3} by AI\n`);
    b.write("goals/extra.md", goalFile());
    await b.sync();
    await a.sync();
    for (const c of [a, b]) {
      expect(t1(c), c.name).toBe("From A");
      expect(c.read("goals/login.md"), c.name).toContain("Only here");
      expect(c.read("roadmap.md"), c.name).toContain("^extra");
      expect(c.exists("goals/extra.md"), c.name).toBe(true);
    }
    await settled(bare, a, b);
  });

  it("the main computer's, when it syncs second, though its change is older", async () => {
    const { a, b } = await pair();
    choose(a, "main", idOf(a));
    await a.sync();
    b.write("goals/login.md", goalFile("From B", "Add tests", T3));
    await b.sync();
    a.write("goals/login.md", goalFile("From A", "Add tests", T2));
    await a.sync();
    await b.sync();
    expect([t1(a), t1(b)]).toEqual(["From A", "From A"]);
  });

  it("with a third computer: the newest where the main one changed nothing", async () => {
    const { bare, a, b } = await pair();
    const c = await computer("server", bare);
    await c.sync();
    choose(a, "main", idOf(a));
    await a.sync();
    await b.sync();
    await c.sync();
    b.write("goals/login.md", goalFile("From B", "Add tests", T3));
    c.write("goals/login.md", goalFile("From C", "Add tests", T2));
    await c.sync();
    await b.sync();
    await c.sync();
    expect([t1(b), t1(c)]).toEqual(["From B", "From B"]);
  });

  it("a main computer nobody knows is settled by the newest", async () => {
    const { a, b } = await pair();
    choose(a, "main", "0123456789abcdef");
    await a.sync();
    await b.sync();
    await clash(a, b);
    expect([t1(a), t1(b)]).toEqual(["From B", "From B"]);
  });
});

describe("the choice is the same everywhere", () => {
  it("reaches the other computer, and the later choice wins", async () => {
    const { a, b } = await pair();
    choose(a, "both");
    await a.sync();
    await b.sync();
    expect(readSettings(b.settingsFile).sync).toMatchObject({ clash: "both", clashAt: readSettings(a.settingsFile).sync.clashAt });
    // an older choice made on the other side loses
    writeSettings(b.settingsFile, "sync", { clash: "newest", clashAt: T1 });
    await b.sync();
    expect(readSettings(b.settingsFile).sync.clash).toBe("both");
    await new Promise((r) => setTimeout(r, 5));
    choose(b, "main", idOf(b));
    await b.sync();
    await a.sync();
    expect(readSettings(a.settingsFile).sync).toMatchObject({ clash: "main", main: idOf(b) });
  });

  it("is not taken from a file that says nonsense, and survives a reset", async () => {
    const { a, b } = await pair();
    const file = join(a.plansDir, ".global", "clashes.json");
    choose(a, "both");
    await a.sync();
    writeFileSync(file, JSON.stringify({ clash: "mine", main: "../x", at: "2999-01-01T00:00:00.000Z" }));
    git(a.plansDir, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qam", "bad");
    git(a.plansDir, "push", "-q", "origin", "HEAD:main");
    await b.sync();
    expect(readSettings(b.settingsFile).sync).toMatchObject({ clash: "newest", clashAt: "" });
    const { resetSettings } = await import("../src/settings.js");
    resetSettings(a.settingsFile, "sync");
    expect(readSettings(a.settingsFile).sync.clash).toBe("newest");
    expect(readSettings(a.settingsFile).sync.clashAt).not.toBe("");
    expect(dirname(file)).toContain(".global");
  });
});

describe("keep both", () => {
  it("keeps the other wording as a new task, once", async () => {
    const { bare, a, b } = await pair();
    choose(a, "both");
    await a.sync();
    await b.sync();
    await clash(a, b);
    for (const c of [a, b]) {
      expect(t1(c), c.name).toBe("From B");
      expect(c.read("goals/login.md"), c.name).toContain(`- [ ] From A (from ${computerName("laptop")}) ^t3\n  - files: src/form.ts`);
    }
    await settled(bare, a, b);
    expect(b.read("goals/login.md")!.match(/From A/g)).toHaveLength(1);
    expect(state(b).conflicts.at(-1)).toMatchObject({ id: "t1", copied: true });
  });

  it("makes no copy when only the status differs", async () => {
    const { a, b } = await pair();
    choose(a, "both");
    await a.sync();
    await b.sync();
    a.write("goals/login.md", goalFile("Build the form", "Add tests", T2).replace("[ ]", "[/]"));
    b.write("goals/login.md", goalFile("Build the form", "Add tests", T3).replace("[ ]", "[x]"));
    await a.sync();
    await b.sync();
    expect(b.read("goals/login.md")).toContain("- [x] Build the form ^t1");
    expect(b.read("goals/login.md")).not.toContain("(from ");
    expect(state(b).conflicts.at(-1)?.copied).toBeUndefined();
  });

  it("notes the other wording of a goal, and adds the other lines of the Project context", async () => {
    const { bare, a, b } = await pair();
    a.write("context.md", "# Context\n\n## Stack\n\nNode.\n");
    choose(a, "both");
    await a.sync();
    await b.sync();
    const road = (outcome: string, at: string) => ROADMAP.replace("People can sign in", outcome).replace(T1, at);
    a.write("roadmap.md", road("People sign in by mail", T2));
    a.write("context.md", "# Context\n\n## Stack\n\nNode 22.\n");
    b.write("roadmap.md", road("People sign in by phone", T3));
    b.write("context.md", "# Context\n\n## Stack\n\nNode 20.\n");
    await a.sync();
    await b.sync();
    await a.sync();
    for (const c of [a, b]) {
      expect(c.read("roadmap.md"), c.name).toContain("by phone");
      expect(c.read("goals/login.md"), c.name).toContain(`- [ ] Other wording from ${computerName("laptop")}: Login. Done when: People sign in by mail ^n1`);
      expect(c.read("context.md"), c.name).toContain("Node");
      expect(c.read("context.md"), c.name).toContain("From ");
    }
    await settled(bare, a, b);
    expect(b.read("goals/login.md")!.match(/Other wording/g)).toHaveLength(1);
  });
});

describe("two goals added apart with one ID", () => {
  const road = (title: string, at: string, more = "") => `# Roadmap\n\n## Goals\n\n- [ ] [${title}](goals/login.md) ^login\n  - added: ${at} by AI\n${more}`;

  it("are both kept, the second under a new ID with its files", async () => {
    const bare = bareRepo();
    const a = await computer("laptop", bare);
    const b = await computer("desktop", bare);
    a.write("roadmap.md", "# Roadmap\n\n## Goals\n\n");
    await a.sync();
    await b.sync();
    const idea = (title: string, at: string) => `\n## Ideas\n\n- [ ] ${title} ^w1\n  - added: ${at} by AI\n`;
    a.write("roadmap.md", road("Login", T1) + idea("Dark mode", T1));
    a.write("goals/login.md", goalFile("From A"));
    a.write("reports/login/r1.md", "# A\n");
    b.write("roadmap.md", road("Sign in", T2, `- [ ] [Next](goals/next.md) ^next\n  - waits on: login\n  - added: ${T2} by AI\n`) + idea("Export", T2));
    b.write("goals/login.md", goalFile("From B"));
    b.write("goals/next.md", goalFile());
    b.write("reports/login/r1.md", "# B\n");
    b.write("talk/login.md", "# Sign in: talk with the Developer\n");
    b.write("pictures/login/index.json", "[]\n");
    await a.sync();
    await b.sync();
    await a.sync();
    for (const c of [a, b]) {
      const roadmap = c.read("roadmap.md")!;
      expect(roadmap, c.name).toContain("[Login](goals/login.md) ^login\n");
      expect(roadmap, c.name).toContain("[Sign in](goals/login-2.md) ^login-2\n");
      expect(roadmap, c.name).toContain("waits on: login-2\n");
      // ideas added apart get the next number, as before
      expect(roadmap, c.name).toContain("Dark mode ^w1");
      expect(roadmap, c.name).toContain("Export ^w2");
      expect(c.read("goals/login.md"), c.name).toContain("From A");
      expect(c.read("goals/login-2.md"), c.name).toContain("From B");
      expect([c.read("reports/login/r1.md"), c.read("reports/login-2/r1.md")], c.name).toEqual(["# A\n", "# B\n"]);
    }
    // messages and pictures stay here (not synced), under the goal's new ID
    expect([b.exists("talk/login.md"), b.exists("talk/login-2.md"), b.exists("pictures/login-2/index.json")]).toEqual([false, true, true]);
    await settled(bare, a, b);
  });
});
