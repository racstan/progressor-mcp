// Plan sync keeps new items made on both computers, and brings a plan to a project that has none yet.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { projectEntry } from "../src/dashboard/registry.js";
import { writeSettings } from "../src/settings.js";
import { mergePlanFile } from "../src/sync/merge.js";
import { projectFolders } from "../src/sync/find.js";
import { syncOnce } from "../src/sync/run.js";
import { ROADMAP, T1, T2, T3, bareRepo, computer, git, goalFile } from "./syncHelpers.js";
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

describe("two new items that got the same ID", () => {
  const add = (title: string, at: string) =>
    goalFile().replace("\n## Notes\n", `- [ ] ${title} ^t3\n  - added: ${at} by AI\n\n## Hand tests\n\n- [ ] Try ${title} ^h1\n  - task: ^t3\n  - added: ${at} by AI\n\n## Notes\n`);

  it("are both kept, and what points at the renumbered one follows", async () => {
    const { a, b } = await pair();
    a.write("goals/login.md", add("made on A", T2));
    b.write("goals/login.md", add("made on B", T3));
    await a.sync();
    const r = await b.sync();
    await a.sync();
    expect(r.conflicts).toBe(0);
    for (const c of [a, b]) {
      const text = c.read("goals/login.md")!;
      expect(text, c.name).toContain("- [ ] made on A ^t3");
      expect(text, c.name).toContain("- [ ] made on B ^t4");
      expect(text, c.name).toMatch(/Try made on A \^h1\n {2}- task: \^t3/);
      expect(text, c.name).toMatch(/Try made on B \^h2\n {2}- task: \^t4/);
    }
    expect(a.read("goals/login.md")).toBe(b.read("goals/login.md"));
  });

  it("one that got another number elsewhere is still one item, also when both changed it", () => {
    const at = ["2026-04-01T10:00:01.000Z", "2026-04-01T10:00:02.000Z", "2026-04-01T10:00:03.000Z"];
    const item = (title: string, n: number, when: string) => `- [ ] ${title} ^t${n}\n  - added: ${when} by AI\n`;
    const file = (...items: string[]) => `## Tasks\n\n${items.join("")}`;
    const [x, y, z] = at as [string, string, string];
    // merged the other way round on two computers
    const swapped = mergePlanFile(undefined, file(item("X", 1, x), item("Y", 2, y)), file(item("Y", 1, y), item("X", 2, x)));
    expect(swapped.conflicts).toEqual([]);
    expect(swapped.text.match(/\[ \] X/g)).toHaveLength(1);
    expect(swapped.text.match(/\[ \] Y/g)).toHaveLength(1);
    // with a version both had, in which X was still t1: changed here, only renumbered there
    const moved = mergePlanFile(file(item("X", 1, x)), file(item("X better", 1, x)), file(item("Z", 1, z), item("X", 2, x)));
    expect(moved.conflicts).toEqual([]);
    expect(moved.text).toBe(file(item("Z", 1, z), item("X better", 2, x)));
    // several added at once share one time
    const batch = mergePlanFile(undefined, file(item("A", 1, x), item("B", 2, x)), file(item("Z", 1, z), item("A", 2, x), item("B", 3, x)));
    expect(batch.text).toBe(file(item("Z", 1, z), item("A", 2, x), item("B", 3, x)));
  });

  it("one item changed on both sides is still one item", () => {
    const item = (title: string, at: string) => `## Tasks\n\n- [ ] ${title} ^t1\n  - added: ${T1} by AI\n  - updated: ${at} by AI\n`;
    const r = mergePlanFile(undefined, item("old wording", T2), item("new wording", T3));
    expect(r.text).toBe(item("new wording", T3));
    expect(r.conflicts).toHaveLength(1);
  });
});

describe("a project that is on this computer but has no plan here yet", () => {
  async function withFolder() {
    const bare = bareRepo();
    const a = await computer("laptop", bare);
    a.write("roadmap.md", ROADMAP);
    a.write("goals/login.md", goalFile());
    await a.sync();
    const b = await computer("desktop", bare);
    const code = tempDir("code-");
    const app = join(code, "app");
    const other = join(code, "other");
    for (const [dir, url] of [[app, "git@github.com:Acme/App.git"], [other, "https://github.com/acme/other.git"]] as const) {
      mkdirSync(dir);
      git(dir, "init", "-q");
      git(dir, "remote", "add", "origin", url);
    }
    const registry = join(tempDir("reg-"), "projects.json");
    writeFileSync(registry, JSON.stringify({ projects: [projectEntry(other)] }));
    const claude = join(tempDir("cl-"), "claude.json");
    return { a, b, app, other, registry, claude };
  }

  it("gets it from the plans repo, matched by its git address, kept out of the project's git", async () => {
    const { b, app, other, registry, claude } = await withFolder();
    const found: string[] = [];
    const deps = { ...b.deps(), projects: [], find: () => projectFolders(registry, claude), onFound: (r: string) => found.push(r) };
    expect((await syncOnce(deps)).ok).toBe(true);
    expect(readFileSync(join(app, ".progressor", "goals", "login.md"), "utf8")).toBe(goalFile());
    expect(found).toEqual([app]);
    expect(git(app, "status", "--porcelain")).toBe("");
    expect(existsSync(join(other, ".progressor"))).toBe(false);
  });

  it("is left alone when it was removed from the dashboard, or isn't one of the chosen projects", async () => {
    const { b, app, registry, claude } = await withFolder();
    const deps = { ...b.deps(), projects: [], find: () => projectFolders(registry, claude) };
    writeSettings(b.settingsFile, "sync", { projects: ["github.com/acme/other"] });
    await syncOnce(deps);
    expect(existsSync(join(app, ".progressor"))).toBe(false);
    writeSettings(b.settingsFile, "sync", { projects: [] });
    writeFileSync(join(registry, "..", "hidden.json"), JSON.stringify({ hidden: [projectEntry(app)] }));
    await syncOnce(deps);
    expect(existsSync(join(app, ".progressor"))).toBe(false);
  });

  it("is found from the folders Claude Code has been used in", async () => {
    const { app, claude } = await withFolder();
    const empty = join(tempDir("reg-"), "projects.json");
    expect(projectFolders(empty, claude)).toEqual([]);
    writeFileSync(claude, JSON.stringify({ projects: { [app]: {} } }));
    expect(projectFolders(empty, claude)).toContain(app);
  });
});
