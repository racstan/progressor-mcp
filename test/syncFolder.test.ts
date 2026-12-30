// Plan sync through a folder a cloud app keeps on every computer (sync/folder.ts). Here each computer has
// its own copy of that folder, and `carry` is the cloud app: it copies files between them, one at a time.
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { readSettings, writeSettings } from "../src/settings.js";
import { cloudFolders } from "../src/sync/clouds.js";
import { connectFolder } from "../src/sync/connect.js";
import { readComputerId, readComputers } from "../src/sync/computers.js";
import { FOLDER_NAME, MARKER, folderComputers, folderStamp, openPlansFolder, parseHead } from "../src/sync/folder.js";
import { defaultLinksFile } from "../src/sync/identity.js";
import { type SyncDeps, readSyncState, startBackgroundSync, syncOnce, syncStateFileFor, workDir } from "../src/sync/run.js";
import { ROADMAP, T1, T2, T3, bareRepo, computer, git, goalFile } from "./syncHelpers.js";
import { tempDir } from "./tmp.js";

const GOAL = "goals/login.md";

interface Pc {
  name: string;
  home: string;
  cloud: string;
  folder: string;
  root: string;
  settingsFile: string;
  id: () => string;
  deps: () => SyncDeps;
  sync: () => ReturnType<typeof syncOnce>;
  read: (rel: string) => string;
  write: (rel: string, text: string) => void;
  path: (rel: string) => string;
}

let skew = 0;
/** A computer with its own copy of the cloud folder and a project with the address github.com/acme/app. */
function pc(name: string, plan = true): Pc {
  const [home, cloud, root] = [tempDir(`p-${name}-`), tempDir(`c-${name}-`), tempDir(`r-${name}-`)];
  const settingsFile = join(home, "settings.json");
  const { folder } = connectFolder(cloud, { settingsFile });
  git(root, "init", "-q");
  git(root, "remote", "add", "origin", "https://github.com/acme/app.git");
  const deps = (): SyncDeps => ({ settingsFile, plansDir: join(home, "plans"), projects: [root], host: name, linksFile: defaultLinksFile(join(home, "projects.json")), now: () => Date.now() + skew });
  const path = (rel: string) => join(root, ".progressor", ...rel.split("/"));
  const me: Pc = {
    name, home, cloud, folder, root, settingsFile, deps, path,
    id: () => readComputerId(settingsFile)!,
    sync: () => syncOnce(deps()),
    read: (rel) => (existsSync(path(rel)) ? readFileSync(path(rel), "utf8") : ""),
    write: (rel, text) => {
      mkdirSync(dirname(path(rel)), { recursive: true });
      writeFileSync(path(rel), text);
    },
  };
  if (plan) {
    me.write("roadmap.md", ROADMAP);
    me.write(GOAL, goalFile());
  }
  return me;
}

const files = (dir: string, sub = ""): string[] =>
  existsSync(join(dir, sub)) ? readdirSync(join(dir, sub), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(dir, `${sub}${e.name}/`) : [`${sub}${e.name}`])) : [];

/** The cloud app: brings `to`'s copy of `from`'s own files up to date; only some of them, in any order, with `some`. */
function carry(from: Pc, to: Pc, some?: () => number): void {
  if (!existsSync(join(from.settingsFile, "..", "computer-id"))) return;
  const [a, b] = [join(from.folder, "computers", from.id()), join(to.folder, "computers", from.id())];
  const now = files(a);
  for (const f of some ? [...now].sort(() => some() - 0.5) : now) {
    if (some && some() < 0.4) continue;
    mkdirSync(dirname(join(b, f)), { recursive: true });
    copyFileSync(join(a, f), join(b, f));
  }
  for (const f of files(b)) if (!now.includes(f) && !(some && some() < 0.4)) rmSync(join(b, f));
}
const carryAll = (pcs: Pc[]) => pcs.forEach((a) => pcs.forEach((b) => a !== b && carry(a, b)));

/** Rounds and copying until nothing changes any more; how many it took. */
async function settle(pcs: Pc[], most = 8): Promise<number> {
  for (let n = 1; n <= most; n++) {
    let changed = false;
    for (const p of pcs) {
      carryAll(pcs);
      skew += 150_000;
      changed = (await p.sync()).changed || changed;
    }
    carryAll(pcs);
    if (!changed) return n;
  }
  throw new Error("it never settles");
}
const state = (p: Pc) => readSyncState(syncStateFileFor(p.settingsFile));

describe("choosing the folder", () => {
  it("makes one inside the folder that was picked, and finds it again from either", () => {
    const cloud = tempDir();
    const made = openPlansFolder(cloud);
    expect(made).toEqual({ folder: join(cloud, FOLDER_NAME), created: true });
    expect(openPlansFolder(cloud)).toEqual({ ...made, created: false });
    expect(openPlansFolder(made.folder)).toEqual({ ...made, created: false });
    expect(() => openPlansFolder(join(cloud, "nowhere", "x"))).toThrow(/no folder/);
  });

  it("turns the repo off without touching its clone, and back", async () => {
    const bare = bareRepo();
    const a = await computer("desktop", bare);
    connectFolder(tempDir(), { settingsFile: a.settingsFile });
    expect(readSettings(a.settingsFile).sync).toMatchObject({ enabled: true, repo: bare });
    expect(existsSync(join(a.plansDir, ".git"))).toBe(true);
  });
});

describe("the folders offered", () => {
  it("are those of cloud apps found here, once each, saying which holds the plans", () => {
    const home = tempDir();
    const elsewhere = tempDir();
    for (const d of [".dropbox", "OneDrive", "MEGA"]) mkdirSync(join(home, d));
    writeFileSync(join(home, ".dropbox", "info.json"), JSON.stringify({ personal: { path: elsewhere } }));
    openPlansFolder(join(home, "MEGA"));
    expect(cloudFolders(home, { OneDrive: join(home, "OneDrive") }, "linux")).toEqual([
      { name: "Dropbox", path: elsewhere, used: false },
      { name: "OneDrive", path: join(home, "OneDrive"), used: false },
      { name: "MEGA", path: join(home, "MEGA"), used: true },
    ]);
  });
});

describe("two computers and a shared folder", () => {
  it("a second computer gets the plan, changes go both ways, and then nothing is written any more", async () => {
    const [a, b] = [pc("desktop"), pc("laptop", false)];
    expect(await a.sync()).toMatchObject({ ok: true, pushed: true });
    carry(a, b);
    expect(await b.sync()).toMatchObject({ ok: true, conflicts: 0 });
    expect(b.read(GOAL)).toBe(goalFile());
    b.write(GOAL, goalFile("Build it", "Add tests", T2));
    await b.sync();
    carry(b, a);
    await a.sync();
    expect(a.read(GOAL)).toBe(goalFile("Build it", "Add tests", T2));
    await settle([a, b]);
    const before = files(a.folder).map((f) => `${f} ${statSync(join(a.folder, f)).mtimeMs}`);
    expect(await a.sync()).toMatchObject({ ok: true, changed: false, pushed: false });
    expect(files(a.folder).map((f) => `${f} ${statSync(join(a.folder, f)).mtimeMs}`)).toEqual(before);
    expect(state(a).conflicts).toEqual([]);
    expect([...readComputers(workDir(join(a.home, "plans"), "x")).values()].map((n) => n.split(" ")[0]).sort()).toEqual(["desktop", "laptop"]);
  });

  it("never writes into another computer's part of the folder", async () => {
    const [a, b] = [pc("desktop"), pc("laptop", false)];
    await a.sync();
    carry(a, b);
    const theirs = () => files(join(b.folder, "computers", a.id())).map((f) => `${f} ${statSync(join(b.folder, "computers", a.id(), f)).mtimeMs}`);
    const before = theirs();
    await b.sync();
    b.write(GOAL, goalFile("Changed"));
    await b.sync();
    expect(theirs()).toEqual(before);
  });

  it("both changed different tasks: both are kept, and it is no clash; the same one: the newer wins once", async () => {
    const [a, b] = [pc("desktop"), pc("laptop", false)];
    await settle([a, b]);
    a.write(GOAL, goalFile("From desktop", "Add tests", T2));
    b.write(GOAL, goalFile("Build the form", "From laptop", T1, T2));
    await a.sync();
    await b.sync();
    await settle([a, b]);
    expect(a.read(GOAL)).toBe(goalFile("From desktop", "From laptop", T2, T2));
    expect(b.read(GOAL)).toBe(a.read(GOAL));
    expect([...state(a).conflicts, ...state(b).conflicts]).toEqual([]);

    a.write(GOAL, goalFile("Desktop again", "From laptop", T2, T2));
    b.write(GOAL, goalFile("Laptop later", "From laptop", T3, T2));
    await Promise.all([a.sync(), b.sync()]);
    await settle([a, b]);
    expect(a.read(GOAL)).toContain("Laptop later");
    expect(b.read(GOAL)).toBe(a.read(GOAL));
    expect([...state(a).conflicts, ...state(b).conflicts]).toHaveLength(1);
  });

  it("changed on both at the same moment: one merges and the other waits for it, so nothing is doubled", async () => {
    const [a, b] = [pc("desktop"), pc("laptop", false)];
    writeSettings(a.settingsFile, "sync", { clash: "both", clashAt: T1 });
    await settle([a, b]);
    a.write(GOAL, goalFile("Desktop wording", "Add tests", T2));
    b.write(GOAL, goalFile("Laptop wording", "Add tests", T3));
    await a.sync();
    await b.sync();
    carryAll([a, b]);
    const [first, second] = a.id() < b.id() ? [a, b] : [b, a];
    expect(await second.sync()).toMatchObject({ ok: true, soon: true });
    await first.sync();
    await settle([a, b]);
    expect(a.read(GOAL).match(/wording/g)).toHaveLength(2);
    expect(b.read(GOAL)).toBe(a.read(GOAL));
  });

  it("deletes what was deleted, but never a whole plan", async () => {
    const [a, b] = [pc("desktop"), pc("laptop", false)];
    await settle([a, b]);
    a.write(GOAL, goalFile().replace(/- \[ \] Add tests[\s\S]*?(?=\n\n)/, "").trimEnd() + "\n");
    await settle([a, b]);
    expect(b.read(GOAL)).not.toContain("Add tests");
    rmSync(join(b.root, ".progressor"), { recursive: true });
    await settle([a, b]);
    expect(a.read("roadmap.md")).toContain("Login");
    expect(b.read(GOAL)).toBe(a.read(GOAL));
  });

  it("a computer that was off for months still knows what was deleted and what is new", async () => {
    const [a, b] = [pc("desktop"), pc("laptop", false)];
    await settle([a, b]);
    b.write(GOAL, goalFile("Build the form", "Written before it was turned off", T1, T2));
    for (let i = 0; i < 45; i++) {
      a.write(GOAL, goalFile(`Change ${i}`, "Add tests", T2));
      await a.sync();
    }
    await settle([a, b]);
    expect(a.read(GOAL)).toBe(goalFile("Change 44", "Written before it was turned off", T2, T2));
    expect(b.read(GOAL)).toBe(a.read(GOAL));
    expect([...state(a).conflicts, ...state(b).conflicts]).toEqual([]);
    // and the folder does not grow with every change
    expect(files(join(a.folder, "computers", a.id(), "packs")).length).toBeLessThanOrEqual(4);
  }, 60_000);

  it("the main computer's change wins", async () => {
    const [a, b] = [pc("desktop"), pc("laptop", false)];
    await settle([a, b]);
    writeSettings(a.settingsFile, "sync", { clash: "main", main: a.id() });
    await settle([a, b]);
    expect(readSettings(b.settingsFile).sync).toMatchObject({ clash: "main", main: a.id() });
    a.write(GOAL, goalFile("Main", "Add tests", T2));
    b.write(GOAL, goalFile("Newer", "Add tests", T3));
    await b.sync();
    await settle([a, b]);
    expect([a.read(GOAL), b.read(GOAL)]).toEqual([goalFile("Main", "Add tests", T2), goalFile("Main", "Add tests", T2)]);
  });

  it("pictures go along only when chosen, and one computer that doesn't take them loses none for the others", async () => {
    const [a, b, c] = [pc("desktop"), pc("laptop", false), pc("tablet", false)];
    for (const p of [a, c]) writeSettings(p.settingsFile, "sync", { talk: true });
    const shot = Buffer.from([0x89, 0x50, 0, 255, 1, 2, 3]);
    mkdirSync(dirname(a.path("pictures/login/one.png")), { recursive: true });
    writeFileSync(a.path("pictures/login/one.png"), shot);
    await a.sync();
    carry(a, b);
    await b.sync();
    b.write(GOAL, goalFile("Changed by the one in between", "Add tests", T2));
    await b.sync();
    carry(b, c);
    await c.sync();
    await settle([a, b, c]);
    expect(existsSync(b.path("pictures/login/one.png"))).toBe(false);
    expect(readFileSync(c.path("pictures/login/one.png")).equals(shot)).toBe(true);
  });
});

describe("what a cloud app can do to the folder", () => {
  it("a head that arrives before its pack is waited for, and said", async () => {
    const [a, b] = [pc("desktop"), pc("laptop", false)];
    await settle([a, b]);
    a.write(GOAL, goalFile("New", "Add tests", T2));
    await a.sync();
    copyFileSync(join(a.folder, "computers", a.id(), "head.json"), join(b.folder, "computers", a.id(), "head.json"));
    expect(await b.sync()).toMatchObject({ ok: true, soon: true });
    skew += 11 * 60_000;
    expect((await b.sync()).problem).toMatch(/still arriving/);
    expect(b.read(GOAL)).toBe(goalFile());
    carry(a, b);
    expect(await b.sync()).toMatchObject({ ok: true });
    expect(b.read(GOAL)).toContain("New");
  });

  it("damaged files, conflicted copies and strange names are not used", async () => {
    const [a, b] = [pc("desktop"), pc("laptop", false)];
    await settle([a, b]);
    a.write(GOAL, goalFile("New", "Add tests", T2));
    await a.sync();
    carry(a, b);
    const dir = join(b.folder, "computers", a.id());
    for (const f of readdirSync(join(dir, "packs"))) appendFileSync(join(dir, "packs", f), "x");
    writeFileSync(join(dir, "head (conflicted copy).json"), "{}");
    mkdirSync(join(b.folder, "computers", "..odd"), { recursive: true });
    expect(await b.sync()).toMatchObject({ soon: true });
    expect(b.read(GOAL)).toBe(goalFile());
    carry(a, b);
    await b.sync();
    expect(b.read(GOAL)).toContain("New");
    // names that point out of the plan
    const head = { format: 1, computer: a.id(), name: "x", at: 1, keys: { "../../x": { v: {}, tree: "0".repeat(64), pack: "0".repeat(64), big: [] } } };
    expect(parseHead(JSON.stringify(head), a.id())).toBeUndefined();
  });

  it("a folder that isn't there is a problem that says so; nothing is written in its place, and no plan is touched", async () => {
    const a = pc("desktop");
    await a.sync();
    rmSync(a.folder, { recursive: true });
    const r = await a.sync();
    expect(r).toMatchObject({ ok: false, offline: false });
    expect(r.problem).toMatch(/^Your plans folder isn't there/);
    expect(existsSync(a.folder)).toBe(false);
    expect(a.read(GOAL)).toBe(goalFile());
  });

  it("an emptied or older folder is filled again from here", async () => {
    const [a, b] = [pc("desktop"), pc("laptop", false)];
    await settle([a, b]);
    cpSync(a.folder, `${a.folder}-old`, { recursive: true });
    a.write(GOAL, goalFile("New", "Add tests", T2));
    await a.sync();
    rmSync(join(a.folder, "computers"), { recursive: true });
    cpSync(join(`${a.folder}-old`, "computers"), join(a.folder, "computers"), { recursive: true });
    await a.sync();
    carry(a, b);
    await b.sync();
    expect(b.read(GOAL)).toContain("New");
    rmSync(join(a.folder, "computers"), { recursive: true });
    await settle([a, b]);
    expect(a.read(GOAL)).toBe(b.read(GOAL));
    expect(a.read(GOAL)).toContain("New");
  });

  it("two computers with one ID (a copied disk) become two", async () => {
    const a = pc("desktop");
    await a.sync();
    const b = pc("copy", false);
    for (const f of ["computer-id", "sync-state.json", "plans-folder"]) cpSync(join(a.home, f), join(b.home, f), { recursive: true });
    cpSync(join(a.root, ".progressor"), join(b.root, ".progressor"), { recursive: true });
    cpSync(a.folder, b.folder, { recursive: true });
    a.write(GOAL, goalFile("From one", "Add tests", T2));
    await a.sync();
    carry(a, b); // over the copy's own part
    b.write(GOAL, goalFile("Build the form", "From two", T1, T2));
    await b.sync();
    expect(b.id()).not.toBe(a.id());
    await settle([a, b]);
    expect(a.read(GOAL)).toBe(goalFile("From one", "From two", T2, T2));
    expect(b.read(GOAL)).toBe(a.read(GOAL));
  });

  it("this computer's own notes lost: nothing it does afterwards is overlooked", async () => {
    const [a, b] = [pc("desktop"), pc("laptop", false)];
    await settle([a, b]);
    rmSync(join(a.home, "plans-folder"), { recursive: true });
    rmSync(join(a.folder, "computers", a.id()), { recursive: true });
    a.write(GOAL, goalFile("After the loss", "Add tests", T3));
    await settle([a, b]);
    expect(b.read(GOAL)).toContain("After the loss");
  });
});

describe("moving over from the plans repo", () => {
  it("takes along the plans of projects that aren't on this computer", async () => {
    const bare = bareRepo();
    const other = await computer("laptop", bare, { remote: "https://github.com/acme/other.git" });
    other.write("roadmap.md", ROADMAP);
    other.write(GOAL, goalFile("Only on the laptop"));
    await other.sync();
    const a = await computer("desktop", bare);
    a.write("roadmap.md", ROADMAP);
    a.write(GOAL, goalFile());
    await a.sync();
    const cloud = tempDir();
    connectFolder(cloud, { settingsFile: a.settingsFile });
    expect(await a.sync()).toMatchObject({ ok: true, conflicts: 0 });
    connectFolder(cloud, { settingsFile: other.settingsFile });
    rmSync(join(other.root, ".progressor"), { recursive: true });
    rmSync(join(other.plansDir), { recursive: true, force: true });
    await other.sync();
    expect(other.read(GOAL)).toBe(goalFile("Only on the laptop"));
    expect(a.read(GOAL)).toBe(goalFile());
  });
});

describe("in the background", () => {
  it("notices within a moment that another computer's plans arrived", async () => {
    const [a, b] = [pc("desktop"), pc("laptop", false)];
    await settle([a, b]);
    const bg = startBackgroundSync({ ...b.deps(), projects: () => [b.root], everyMs: 3_600_000, watchMs: 50 });
    try {
      await bg.idle();
      await new Promise((r) => setTimeout(r, 200));
      a.write(GOAL, goalFile("Arrives", "Add tests", T2));
      await a.sync();
      carry(a, b);
      for (const end = Date.now() + 8000; Date.now() < end && !b.read(GOAL).includes("Arrives"); ) await new Promise((r) => setTimeout(r, 50));
      expect(b.read(GOAL)).toContain("Arrives");
    } finally {
      bg.stop();
      await bg.idle();
    }
    expect(await folderStamp(join(b.folder, "none"), undefined)).toBe("");
    expect(folderComputers(b.folder).map((c) => c.name.split(" ")[0]).sort()).toEqual(["desktop", "laptop"]);
    expect(readFileSync(join(b.folder, MARKER), "utf8")).toContain("Progressor");
  });
});

/** The same numbers every time, so a failure can be run again. */
function numbers(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe("three computers, any order, files arriving in part", () => {
  it.each(process.env.SEEDS?.split(",").map(Number) ?? [1, 2, 3, 4])("lose nothing and end up the same (run %i)", async (seed) => {
    const r = numbers(seed * 7919);
    const pcs = [pc("one"), pc("two", false), pc("three", false)];
    await settle(pcs);
    const added: string[] = [];
    for (let i = 0; i < 18; i++) {
      const p = pcs[Math.floor(r() * 3)]!;
      const what = r();
      if (what < 0.45) {
        const title = `Task ${p.name} ${i}`;
        const n = Math.max(0, ...[...p.read(GOAL).matchAll(/\^t(\d+)/g)].map((m) => Number(m[1]))) + 1;
        p.write(GOAL, p.read(GOAL).replace("\n## Notes", `- [ ] ${title} ^t${n}\n  - added: 2026-04-01T10:00:${String(i).padStart(2, "0")}.000Z by AI\n  - updated: 2026-04-01T10:00:${String(i).padStart(2, "0")}.000Z by AI\n\n## Notes`).replace("\n\n- [ ] Task", "\n- [ ] Task"));
        added.push(title);
      } else if (what < 0.65) {
        const title = `Goal ${p.name} ${i}`;
        // often the same ID on two computers, as a goal's ID comes from its title
        const wanted = `shared${i % 3}`;
        const id = p.read("roadmap.md").includes(`^${wanted}\n`) ? `g${p.name}${i}` : wanted;
        p.write("roadmap.md", `${p.read("roadmap.md").trimEnd()}\n- [ ] ${title} ^${id}\n  - outcome: x\n  - added: 2026-04-01T10:00:${String(i).padStart(2, "0")}.000Z by AI\n  - updated: 2026-04-01T10:00:${String(i).padStart(2, "0")}.000Z by AI\n`);
        added.push(title);
      }
      if (r() < 0.6) await p.sync();
      for (const a of pcs) for (const b of pcs) if (a !== b && r() < 0.4) carry(a, b, r);
      skew += Math.floor(r() * 200_000);
    }
    await settle(pcs);
    const all = pcs.map((p) => files(join(p.root, ".progressor")).filter((f) => f === "roadmap.md" || f.startsWith("goals/")).sort().map((f) => `${f}\n${p.read(f)}`).join("\n"));
    expect(all[1]).toBe(all[0]);
    expect(all[2]).toBe(all[0]);
    for (const title of added) expect(all[0]!.split(`${title} ^`).length - 1, title).toBe(1);
  }, 60_000);
});
