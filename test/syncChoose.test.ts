import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { readSettings, writeSettings } from "../src/settings.js";
import { runSyncCommand } from "../src/syncCommand.js";
import { addChosen, isChosen, removeChosen } from "../src/sync/choice.js";
import { syncKey } from "../src/sync/identity.js";
import { syncOnce } from "../src/sync/run.js";
import { ROADMAP, bareRepo, computer, git } from "./syncHelpers.js";
import { tempDir } from "./tmp.js";

vi.setConfig({ testTimeout: 90_000 });

describe("choosing which projects sync (the list)", () => {
  it("an empty list means every project", () => {
    expect(isChosen([], "github.com/a/b")).toBe(true);
    expect(isChosen(["github.com/a/b"], "github.com/a/b")).toBe(true);
    expect(isChosen(["github.com/a/b"], "github.com/a/c")).toBe(false);
  });
  it("adds once, and removes", () => {
    expect(addChosen([], "x")).toEqual(["x"]);
    expect(addChosen(["x"], "x")).toEqual(["x"]);
    expect(addChosen(["x"], "y")).toEqual(["x", "y"]);
    expect(removeChosen(["x", "y"], "x")).toEqual(["y"]);
  });
});

function second(root: string, remote: string) {
  const other = tempDir("progressor-other-project-");
  git(other, "init", "-q");
  git(other, "remote", "add", "origin", remote);
  mkdirSync(join(other, ".progressor"), { recursive: true });
  writeFileSync(join(other, ".progressor", "roadmap.md"), ROADMAP);
  return other;
}

describe("a round with chosen projects", () => {
  it("syncs only the chosen project and leaves the others' folders in the repo alone", async () => {
    const bare = bareRepo();
    const a = await computer("laptop", bare);
    a.write("roadmap.md", ROADMAP);
    const other = second(a.root, "https://github.com/acme/other.git");
    const both = () => ({ ...a.deps(), projects: [a.root, other] });
    await syncOnce(both());
    expect(git(bare, "ls-tree", "-r", "--name-only", "main")).toContain("github.com/acme/other/roadmap.md");
    // now choose only app; change both; only app goes up
    writeSettings(a.settingsFile, "sync", { projects: ["github.com/acme/app"] });
    a.write("roadmap.md", `${ROADMAP}\n- [ ] More ^more\n`);
    writeFileSync(join(other, ".progressor", "roadmap.md"), `${ROADMAP}\n- [ ] Other change ^oc\n`);
    await syncOnce(both());
    expect(git(bare, "show", "main:github.com/acme/app/roadmap.md")).toContain("More");
    expect(git(bare, "show", "main:github.com/acme/other/roadmap.md")).not.toContain("Other change");
  });

  it("with a list, a project that is not in it is not even written from the repo", async () => {
    const bare = bareRepo();
    const a = await computer("laptop", bare);
    a.write("roadmap.md", ROADMAP);
    const other = second(a.root, "https://github.com/acme/other.git");
    await syncOnce({ ...a.deps(), projects: [a.root, other] });
    const b = await computer("desktop", bare);
    writeSettings(b.settingsFile, "sync", { projects: ["github.com/acme/nothing-here"] });
    const bOther = tempDir("progressor-b-other-");
    git(bOther, "init", "-q");
    git(bOther, "remote", "add", "origin", "https://github.com/acme/other.git");
    await syncOnce({ ...b.deps(), projects: [b.root, bOther] });
    expect(b.exists("roadmap.md")).toBe(false);
    expect(git(bare, "ls-tree", "-r", "--name-only", "main")).toContain("github.com/acme/other/roadmap.md");
  });
});

describe("two folders with one key (a repo and its worktree)", () => {
  it("uses the main checkout, whatever the order", async () => {
    const bare = bareRepo();
    const a = await computer("laptop", bare);
    // a.root has a .git folder; the "worktree" has a .git file and a shorter... longer path
    const wt = tempDir("progressor-wt-");
    writeFileSync(join(wt, ".git"), "gitdir: /somewhere/.git/worktrees/x\n");
    mkdirSync(join(wt, ".progressor"), { recursive: true });
    writeFileSync(join(wt, ".progressor", "roadmap.md"), `${ROADMAP}\n- [ ] From worktree ^wt\n`);
    a.write("roadmap.md", ROADMAP);
    const remote = (): string => "https://github.com/acme/app.git";
    await syncOnce({ ...a.deps(), projects: [wt, a.root], remote });
    const up = git(bare, "show", "main:github.com/acme/app/roadmap.md");
    expect(up).not.toContain("From worktree");
  });
});

describe("sync add / remove / all / status", () => {
  const setup = () => {
    const settingsFile = join(tempDir("progressor-set-"), "settings.json");
    const folder = tempDir("progressor-folder-");
    git(folder, "init", "-q");
    git(folder, "remote", "add", "origin", "https://github.com/acme/app.git");
    return { settingsFile, folder, key: "github.com/acme/app" };
  };
  const run = async (args: string[], folder: string, settingsFile: string) => {
    const out: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((m) => void out.push(String(m)));
    const err = vi.spyOn(console, "error").mockImplementation((m) => void out.push(String(m)));
    const code = await runSyncCommand(args, folder, settingsFile);
    log.mockRestore();
    err.mockRestore();
    return { code, text: out.join("\n") };
  };

  it("add picks this project only; add again adds none twice; all clears", async () => {
    const { settingsFile, folder, key } = setup();
    expect((await run(["add"], folder, settingsFile)).code).toBe(0);
    expect(readSettings(settingsFile).sync.projects).toEqual([key]);
    await run(["add"], folder, settingsFile);
    expect(readSettings(settingsFile).sync.projects).toEqual([key]);
    expect((await run(["all"], folder, settingsFile)).code).toBe(0);
    expect(readSettings(settingsFile).sync.projects).toEqual([]);
  });

  it("remove with every project syncing explains plainly and changes nothing", async () => {
    const { settingsFile, folder } = setup();
    const r = await run(["remove"], folder, settingsFile);
    expect(r.text).toMatch(/every project/i);
    expect(r.text).toMatch(/sync add/);
    expect(readSettings(settingsFile).sync.projects).toEqual([]);
  });

  it("remove takes one out; removing the last one is refused so it doesn't turn into every project", async () => {
    const { settingsFile, folder, key } = setup();
    writeSettings(settingsFile, "sync", { projects: [key, "github.com/acme/other"] });
    await run(["remove"], folder, settingsFile);
    expect(readSettings(settingsFile).sync.projects).toEqual(["github.com/acme/other"]);
    writeSettings(settingsFile, "sync", { projects: [key] });
    const r = await run(["remove"], folder, settingsFile);
    expect(readSettings(settingsFile).sync.projects).toEqual([key]);
    expect(r.text).toMatch(/sync all|sync off/);
  });

  it("status says every project, or lists the chosen ones and whether this folder syncs", async () => {
    const { settingsFile, folder, key } = setup();
    expect((await run(["status"], folder, settingsFile)).text).toMatch(/every project/i);
    writeSettings(settingsFile, "sync", { projects: ["github.com/acme/other"] });
    const r = await run(["status"], folder, settingsFile);
    expect(r.text).toContain("github.com/acme/other");
    expect(r.text).toMatch(/this folder .*not/i);
    expect(syncKey(folder)).toBe(key);
  });
});
