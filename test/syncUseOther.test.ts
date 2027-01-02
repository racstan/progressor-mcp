// Plan sync: "Use this one instead", which brings back the change that lost a clash (and swaps back).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { listHistory } from "../src/history.js";
import { Project } from "../src/project.js";
import { readSettings } from "../src/settings.js";
import { runSyncCommand } from "../src/syncCommand.js";
import { shortId, usable, useOther } from "../src/sync/clashes.js";
import { forgetRemotes } from "../src/sync/identity.js";
import { type StoredConflict, readSyncState, syncStateFileFor } from "../src/sync/run.js";
import { type Computer, ROADMAP, T2, T3, bareRepo, computer, git, goalFile } from "./syncHelpers.js";

vi.setConfig({ testTimeout: 90_000 });

let dash: Dashboard | undefined;
afterEach(async () => {
  await dash?.close();
  // the round the dashboard started on opening may still be running git in the temp folders
  await dash?.syncIdle();
  dash = undefined;
});

const conflicts = (c: Computer) => readSyncState(syncStateFileFor(c.settingsFile)).conflicts;
const last = (c: Computer) => conflicts(c).at(-1)!;
const use = (c: Computer, ref = shortId(last(c))) =>
  useOther(ref, { stateFile: syncStateFileFor(c.settingsFile), settingsFile: c.settingsFile, globalFile: join(c.settingsFile, "..", "global.json"), projects: [c.root], linksFile: c.deps().linksFile });

/** Two computers that changed the first task apart; the second one's (B) is kept, on both. */
async function clashed() {
  const bare = bareRepo();
  const a = await computer("laptop", bare);
  const b = await computer("desktop", bare);
  a.write("roadmap.md", ROADMAP);
  a.write("goals/login.md", goalFile());
  await a.sync();
  await b.sync();
  a.write("goals/login.md", goalFile("From A", "Add tests", T2));
  b.write("goals/login.md", goalFile("From B", "Add tests", T3));
  await a.sync();
  await b.sync();
  return { bare, a, b };
}

describe("use this one instead", () => {
  it("brings the other version back, notes it in the history, reaches the other computer, and swaps back", async () => {
    const { a, b } = await clashed();
    const before = last(b);
    use(b);
    expect(b.read("goals/login.md")).toContain("- [ ] From A ^t1");
    expect(b.read("goals/login.md")).not.toContain(T2);
    expect(last(b)).toMatchObject({ at: before.at, kept: "theirs", id: "t1" });
    expect(last(b).lost).toContain("From B");
    expect(listHistory(join(b.root, ".progressor", "history"))[0]).toMatchObject({ label: "sync_use" });
    await b.sync();
    await a.sync();
    expect(a.read("goals/login.md")).toContain("From A");
    expect(b.read("goals/login.md")).toContain("From A");
    use(b);
    expect(b.read("goals/login.md")).toContain("- [ ] From B ^t1");
    await b.sync();
    await a.sync();
    expect(a.read("goals/login.md")).toContain("From B");
  });

  it("adds a removed task back; finds a project by the key it had before; refuses what it can't use", async () => {
    const { b } = await clashed();
    b.write("goals/login.md", b.read("goals/login.md")!.replace(/- \[ \] From B[\s\S]*?(?=- \[ \] Add)/, ""));
    const file = syncStateFileFor(b.settingsFile);
    const state = readSyncState(file);
    const stored = state.conflicts.at(-1)!;
    const set = (c: StoredConflict) => writeFileSync(file, JSON.stringify({ ...state, conflicts: [c] }));
    forgetRemotes();
    const root = b.root.split(/[\\/]/).at(-1)!.toLowerCase();
    set({ ...stored, project: `folder/${root}` });
    use(b);
    expect(b.read("goals/login.md")).toContain("- [ ] From A ^t1");
    expect(b.read("goals/login.md")).toContain("Add tests");

    expect(() => use(b, "00000000")).toThrow(/No clash/);
    const bad = { ...stored, file: "../../evil.md" };
    set(bad);
    expect(usable(bad)).toBe(false);
    expect(() => use(b)).toThrow(/can't/i);
    set({ ...stored, lost: "" });
    expect(() => use(b)).toThrow(/nothing to bring back|can't/i);
    set({ ...stored, project: "github.com/acme/elsewhere" });
    expect(() => use(b)).toThrow(/isn't on this computer/);
  });

  it("swaps the whole global rules", async () => {
    const { a, b } = await clashed();
    const rules = (c: Computer) => join(c.settingsFile, "..", "global.json");
    writeFileSync(rules(a), '{"from":"a"}\n');
    writeFileSync(rules(b), '{"from":"b"}\n');
    await a.sync();
    await b.sync();
    const other = last(b).lost;
    use(b);
    expect(readFileSync(rules(b), "utf8")).toBe(other);
  });
});

describe("from the dashboard and the command line", () => {
  it("POST /api/sync/use, only from the dashboard's page; the view lists computers and what can be used", async () => {
    const { b } = await clashed();
    const project = new Project({ root: b.root, session: { id: "s", pid: process.pid } });
    dash = await startDashboard({ project, registryFile: join(b.settingsFile, "..", "projects.json"), settingsFile: b.settingsFile, port: 20000 + Math.floor(Math.random() * 20000) });
    const d = dash;
    const get = async () => (await (await fetch(new URL("/api/sync", d.url))).json()) as { clash: string; computers: { name: string; here: boolean }[]; state: { conflicts: { short: string; usable: boolean }[] } };
    const view = await get();
    expect(view.clash).toBe("newest");
    expect(view.computers.filter((c) => c.here)).toHaveLength(1);
    expect(view.computers).toHaveLength(2);
    const ref = view.state.conflicts.at(-1)!;
    expect(ref.usable).toBe(true);
    const post = (header: string) =>
      fetch(new URL("/api/sync/use", d.url), { method: "POST", headers: { origin: new URL(d.url).origin, "x-progressor": header, "content-type": "application/json" }, body: JSON.stringify({ id: ref.short }) });
    expect((await post("other")).status).toBe(403);
    expect((await post("sync")).status).toBe(200);
    expect(b.read("goals/login.md")).toContain("From A");
    expect((await post("sync")).status).toBeGreaterThanOrEqual(400); // the clash has a new ID now
  });

  it("sync clashes lists them and sets the way; sync use brings one back", async () => {
    const { b } = await clashed();
    const run = async (...args: string[]) => {
      const out: string[] = [];
      const log = vi.spyOn(console, "log").mockImplementation((m) => void out.push(String(m)));
      const err = vi.spyOn(console, "error").mockImplementation((m) => void out.push(String(m)));
      const code = await runSyncCommand(args, b.root, b.settingsFile);
      log.mockRestore();
      err.mockRestore();
      return { code, text: out.join("\n") };
    };
    const ref = shortId(last(b));
    expect((await run("clashes")).text).toMatch(new RegExp(`newest[\\s\\S]*1\\. ${ref} `, "i"));
    expect((await run("status")).text).toMatch(/newest change wins/i);
    expect((await run("clashes", "both")).code).toBe(0);
    expect(readSettings(b.settingsFile).sync.clash).toBe("both");
    await run("clashes", "main");
    expect(readSettings(b.settingsFile).sync).toMatchObject({ clash: "main", main: expect.stringMatching(/^[a-f0-9]{16}$/) });
    expect(readSettings(b.settingsFile).sync.clashAt).not.toBe("");
    expect((await run("use", ref)).code).toBe(0);
    expect(b.read("goals/login.md")).toContain("From A");
    expect((await run("use", "nope")).code).toBe(1);
  });
});
