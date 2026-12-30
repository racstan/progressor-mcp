// Plan sync: undo copies, held-back removals, and the archive, reports and handoffs.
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

describe("an undo copy before sync changes a plan", () => {
  it("is on the History page, and brings the plan back as it was", async () => {
    const { a, b } = await pair();
    a.write("goals/login.md", goalFile("Changed elsewhere", "Add tests", T2));
    await a.sync();
    expect(listHistory(join(b.root, ".progressor", "history"))).toEqual([]); // a plan that is new here has nothing to go back to
    await b.sync();
    const dir = join(b.root, ".progressor", "history");
    const [entry] = listHistory(dir);
    expect(entry).toMatchObject({ label: "sync", files: ["goals/login.md"] });
    expect(restorePlan(dir, entry!.id).files.get("goals/login.md")).toBe(goalFile());
  });

  it("stays out of git in a plan that is shared, and is not made with history off", async () => {
    const { a, b } = await pair();
    b.write(".gitignore", "sessions/\n");
    a.write("goals/login.md", goalFile("Two", "Add tests", T2));
    await a.sync();
    await b.sync();
    expect(b.read(".gitignore")).toBe("sessions/\nhistory/\n");
    writeSettings(b.settingsFile, "history", { enabled: false });
    a.write("goals/login.md", goalFile("Three", "Add tests", T3));
    await a.sync();
    await b.sync();
    expect(b.read("goals/login.md")).toContain("Three");
    expect(listHistory(join(b.root, ".progressor", "history"))).toHaveLength(1);
  });

  it("every clash is kept in a file, the global rules' too", async () => {
    const { a, b } = await pair();
    const rules = (c: Computer) => join(c.settingsFile, "..", "global.json");
    a.write("goals/login.md", goalFile("From A", "Add tests", T2));
    writeFileSync(rules(a), '{"from":"a"}\n');
    b.write("goals/login.md", goalFile("From B", "Add tests", T3));
    writeFileSync(rules(b), '{"from":"b"}\n');
    await a.sync();
    await b.sync();
    const log = readFileSync(join(b.settingsFile, "..", CLASHES_FILE), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { lost: string });
    expect(log.some((c) => c.lost.includes("From A"))).toBe(true);
    expect(log.some((c) => /"from":/.test(c.lost))).toBe(true);
  });
});

describe("many goals gone at once", () => {
  const ids = ["one", "two", "three", "four"];
  it("are put back, and it says so", async () => {
    const { a, b } = await pair(roadmap(ids), ids);
    b.write("roadmap.md", roadmap(["one"]));
    for (const id of ids.slice(1)) rmSync(join(b.root, ".progressor", "goals", `${id}.md`));
    await b.sync();
    await a.sync();
    for (const c of [a, b]) for (const id of ids) {
      expect(c.read("roadmap.md"), c.name).toContain(`^${id}`);
      expect(c.exists(`goals/${id}.md`), `${c.name} ${id}`).toBe(true);
    }
    expect(state(b).conflicts.some((c) => /3 goals were missing/.test(c.note ?? ""))).toBe(true);
  });

  it("one goal removed on purpose stays removed", async () => {
    const { a, b } = await pair(roadmap(ids), ids);
    b.write("roadmap.md", roadmap(ids.slice(1)));
    rmSync(join(b.root, ".progressor", "goals", "one.md"));
    await b.sync();
    await a.sync();
    expect(a.read("roadmap.md")).not.toContain("^one");
    expect(a.exists("goals/one.md")).toBe(false);
  });

  it("an emptied goal's file is put back", async () => {
    const { a, b } = await pair();
    b.write("goals/login.md", "");
    await b.sync();
    await a.sync();
    for (const c of [a, b]) expect(c.read("goals/login.md"), c.name).toBe(goalFile());
  });
});

describe("the archive, reports and handoffs", () => {
  const live = (c: Computer) => join(c.root, ".progressor", "goals", "login.md");

  it("a goal archived on one computer is in the archive on the other", async () => {
    const { a, b } = await pair();
    rmSync(live(a));
    a.write("archive/2026.md", archived("login"));
    await a.sync();
    await b.sync();
    expect(b.exists("goals/login.md")).toBe(false);
    expect(b.read("archive/2026.md")).toBe(a.read("archive/2026.md"));
  });

  it("goals archived apart are all kept on both, and nothing changes after that", async () => {
    const { bare, a, b } = await pair(roadmap(["one", "two"]), ["one", "two"]);
    rmSync(join(a.root, ".progressor", "goals", "one.md"));
    a.write("archive/2026.md", archived("one", T2));
    rmSync(join(b.root, ".progressor", "goals", "two.md"));
    b.write("archive/2026.md", archived("two", T3));
    await a.sync();
    await b.sync();
    await a.sync();
    expect(a.read("archive/2026.md")).toContain("archived goal: one |");
    expect(a.read("archive/2026.md")).toContain("archived goal: two |");
    expect(b.read("archive/2026.md")).toBe(a.read("archive/2026.md"));
    const at = git(bare, "rev-parse", "main");
    await b.sync();
    await a.sync();
    expect(git(bare, "rev-parse", "main")).toBe(at);
  });

  it("a goal that is changed again leaves the archive everywhere", async () => {
    const { a, b } = await pair();
    rmSync(live(a));
    a.write("archive/2026.md", archived("login"));
    await a.sync();
    await b.sync();
    rmSync(join(b.root, ".progressor", "archive", "2026.md"));
    b.write("goals/login.md", goalFile("Reopened", "Add tests", T3));
    await b.sync();
    await a.sync();
    expect(a.read("goals/login.md")).toContain("Reopened");
    expect(a.exists("archive/2026.md")).toBe(false);
  });

  it("a goal an older version archived without sharing its archive is not lost", async () => {
    const { bare, a, b } = await pair();
    await a.sync(); // the other computer's first round added its name to the repo
    rmSync(live(a));
    git(a.plansDir, "rm", "-q", "github.com/acme/app/goals/login.md"); // what 1.6.5 uploaded: the file gone, no archive
    git(a.plansDir, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "old");
    git(a.plansDir, "push", "-q", bare, "HEAD:main");
    await b.sync();
    expect(b.read("goals/login.md")).toBe(goalFile());
  });

  it("a computer that never got them does not count them as deleted", async () => {
    const { a, b } = await pair();
    a.write("reports/login/r1.md", "# Run\n");
    a.write("handoffs/2026-03-02-week.md", "# Week\n");
    a.write("archive/2026.md", archived("old"));
    await a.sync();
    const file = join(b.plansDir, ".git", "progressor-synced.json");
    git(b.plansDir, "fetch", "-q");
    // as an older version left it: agreed with everything in the repo, though these never arrived
    writeFileSync(file, JSON.stringify({ agreed: { "github.com/acme/app": git(b.plansDir, "rev-parse", "origin/main") }, talk: [] }));
    await b.sync();
    await a.sync();
    for (const c of [a, b]) for (const f of ["reports/login/r1.md", "handoffs/2026-03-02-week.md", "archive/2026.md"]) expect(c.exists(f), `${c.name} ${f}`).toBe(true);
  });

  it("two reports with one name are both kept; a removed one is removed", async () => {
    const { a, b } = await pair();
    a.write("reports/login/r1.md", "# From A\n");
    b.write("reports/login/r1.md", "# From B\n");
    await a.sync();
    await b.sync();
    await a.sync();
    for (const c of [a, b]) expect([c.read("reports/login/r1.md"), c.read("reports/login/r2.md")], c.name).toEqual(["# From A\n", "# From B\n"]);
    rmSync(join(a.root, ".progressor", "reports", "login", "r1.md"));
    await a.sync();
    await b.sync();
    expect(b.exists("reports/login/r1.md")).toBe(false);
    expect(b.exists("reports/login/r2.md")).toBe(true);
  });
});
