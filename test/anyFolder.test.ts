import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it } from "vitest";
import { listProjects, registerProject } from "../src/dashboard/registry.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { SETTINGS_DEFAULTS, readSettings, settingsFileFor, writeSettings } from "../src/settings.js";
import { launchFor } from "../src/init.js";
import { applySetup, missingChanges, planSetup } from "../src/setupFolder.js";
import { tempDir, writeSettingsAllOn } from "./tmp.js";

const launch = launchFor({ viaNpx: false, platform: "linux" });
// An empty home, so what is on this computer never decides a test.
const home = () => ({ home: tempDir("progressor-home-"), config: null });

// "here" is where the Agent works; "there" is another project it works on from here.
let registry: string;
let here: string;
let there: string;
const alive = new Set<number>();
const isAlive = (pid: number) => alive.has(pid);

function folder(name: string, plan = true): string {
  const dir = join(realpathSync(tempDir("progressor-")), name);
  mkdirSync(plan ? join(dir, ".progressor") : dir, { recursive: true });
  return dir;
}
const local = (root: string, id: string, pid: number) => {
  alive.add(pid);
  return new Project({ root, session: { id, pid }, isAlive });
};

beforeEach(() => {
  registry = join(tempDir("progressor-registry-"), "projects.json");
  writeSettingsAllOn(settingsFileFor(registry));
  here = folder("here-app");
  there = folder("there-app");
  registerProject(here, registry);
  registerProject(there, registry);
  alive.clear();
});

describe("the setting", () => {
  it("is on by default, and can be turned off", () => {
    expect(SETTINGS_DEFAULTS.anyFolder).toEqual({ enabled: true });
    const file = settingsFileFor(registry);
    expect(readSettings(file).anyFolder.enabled).toBe(true);
    writeSettings(file, "anyFolder", { enabled: false });
    expect(readSettings(file).anyFolder.enabled).toBe(false);
  });
});

describe("claiming a Goal in another project", () => {
  it("holds it for this Session, marked as made from the other folder, and lets it work on it", () => {
    const owner = local(there, "s-there", 200);
    owner.addGoal("Ship it", [{ title: "Build" }, { title: "Test" }]);
    const from = local(here, "s-here", 100).elsewhere(there, "here-app");
    const goal = from.claimGoal("ship-it");
    expect(goal.claim?.session).toBe("s-here");
    expect(goal.updatedFrom?.project).toBe("here-app");
    from.updateTasks([{ action: "complete", task: "t1" }], "ship-it");
    expect(owner.plan("ship-it").tasks[0]!.status).toBe("done");
  });

  it("is refused while a live chat in that project holds the Goal", () => {
    const owner = local(there, "s-there", 200);
    owner.addGoal("Ship it", [{ title: "Build" }]);
    owner.claimGoal("ship-it");
    const from = local(here, "s-here", 100).elsewhere(there, "here-app");
    expect(() => from.claimGoal("ship-it")).toThrow(/is claimed by Session s-there/);
    expect(owner.roadmap().goal("ship-it")!.claim?.session).toBe("s-there");
  });

  it("is possible when the holder's chat has ended, and then that project's live chat can't clash with it", () => {
    const owner = local(there, "s-there", 200);
    owner.addGoal("Ship it", [{ title: "Build" }]);
    owner.claimGoal("ship-it");
    alive.delete(200);
    const from = local(here, "s-here", 100).elsewhere(there, "here-app");
    from.claimGoal("ship-it");
    const newer = local(there, "s-there-2", 300);
    expect(() => newer.claimGoal("ship-it")).toThrow(/is claimed by Session s-here/);
    expect(newer.heldElsewhere(newer.roadmap().goal("ship-it")!)).toBe(true);
  });

  it("can be given back", () => {
    const owner = local(there, "s-there", 200);
    owner.addGoal("Ship it", [{ title: "Build" }]);
    const from = local(here, "s-here", 100).elsewhere(there, "here-app");
    from.claimGoal("ship-it");
    from.releaseGoal("ship-it");
    expect(owner.roadmap().goal("ship-it")!.claim).toBeUndefined();
  });
});

describe("starting a plan in a named folder", () => {
  it("creates the plan, and leaves a plan that is already there alone", () => {
    const bare = folder("fresh", false);
    local(here, "s-here", 100).startPlanIn(bare);
    const roadmap = join(bare, ".progressor", "roadmap.md");
    expect(readFileSync(roadmap, "utf8")).toContain("## Goals");
    writeFileSync(roadmap, "# Roadmap\n\n## Goals\n\nmine\n");
    local(here, "s-here", 100).startPlanIn(bare);
    expect(readFileSync(roadmap, "utf8")).toContain("mine");
  });

  it("refuses an unsafe folder, even one with a plan, and writes nothing", () => {
    const pretend = folder("pretend-home");
    const unsafe = (r: string) => (r === pretend ? "that is a home folder" : undefined);
    const p = new Project({ root: here, session: { id: "s-here", pid: 100 }, isAlive, unsafe });
    expect(() => planSetup(p, pretend, launch, home())).toThrow(/will not set up/);
    expect(existsSync(join(pretend, ".mcp.json"))).toBe(false);
  });

  it("plans and applies init's changes, then has nothing left to change", () => {
    const bare = folder("fresh3", false);
    const p = local(here, "s-here", 100);
    const opts = home();
    const plan = planSetup(p, bare, launch, opts);
    expect(plan.starting).toBe(true);
    expect(existsSync(join(bare, ".mcp.json"))).toBe(false);
    applySetup(p, plan);
    for (const f of [".mcp.json", ".claude/settings.json", "CLAUDE.md", "AGENTS.md", ".progressor/.gitignore", ".progressor/roadmap.md"]) expect(existsSync(join(bare, f)), f).toBe(true);
    expect(readFileSync(join(bare, ".progressor", ".gitignore"), "utf8")).toMatch(/^\*/m);
    expect(planSetup(p, bare, launch, opts).changes).toEqual([]);
  });

  it("repairs a folder that has a plan but no hooks or note, adding only what is missing", () => {
    const old = folder("old-plan");
    writeFileSync(join(old, ".progressor", "roadmap.md"), "# Roadmap\n");
    const p = local(here, "s-here", 100);
    const opts = home();
    const plan = planSetup(p, old, launch, opts);
    expect(plan.starting).toBe(false);
    // not in git, so never shared: it is also kept private (setupPrivatePlan.test.ts has the git cases)
    expect(plan.changes.map((c) => c.file).sort()).toEqual([".claude/settings.json", ".mcp.json", ".progressor/.gitignore", "AGENTS.md", "CLAUDE.md"]);
    applySetup(p, plan);
    expect(existsSync(join(old, ".progressor", ".gitignore"))).toBe(true);
    expect(planSetup(p, old, launch, opts).changes).toEqual([]);
  });
});

describe("the tools", () => {
  let client: Client;
  async function connect() {
    const server = createServer(local(here, "s-here", process.pid), { registryFile: registry, claudeHome: tempDir("progressor-home-") });
    const [a, b] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test", version: "0" });
    await Promise.all([server.connect(b), client.connect(a)]);
  }
  async function call(name: string, args: Record<string, unknown> = {}) {
    const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return { text: result.content.map((c) => c.text).join("\n"), isError: result.isError ?? false };
  }
  const off = () => writeSettings(settingsFileFor(registry), "anyFolder", { enabled: false });

  beforeEach(connect);

  it("claim_goal with project claims there, says so, and work goes on with update_tasks and complete_goal", async () => {
    local(there, "s-there", 200).addGoal("Ship it", [{ title: "Build" }]);
    const claimed = await call("claim_goal", { goal: "ship-it", project: "there-app" });
    expect(claimed.isError).toBe(false);
    expect(claimed.text).toContain("That was in project there-app; it is marked there as updated from here-app.");
    expect(claimed.text).toContain("t1 Build");
    expect(local(there, "s-there", 200).roadmap().goal("ship-it")!.claim?.session).toBe("s-here");
    const done = await call("update_tasks", { project: "there-app", goal: "ship-it", operations: [{ action: "complete", task: "t1" }] });
    expect(done.isError).toBe(false);
    const finished = await call("complete_goal", { project: "there-app", goal: "ship-it" });
    expect(finished.isError).toBe(false);
    expect(local(there, "s-there", 200).roadmap().goal("ship-it")!.status).toBe("done");
  });

  it("claim_goal with project does not clash with a live chat there", async () => {
    const owner = local(there, "s-there", 200);
    owner.addGoal("Ship it", [{ title: "Build" }]);
    owner.claimGoal("ship-it");
    const r = await call("claim_goal", { goal: "ship-it", project: "there-app" });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/still running/);
  });

  it("add_goal and add_hotfix can claim in another project", async () => {
    const g = await call("add_goal", { project: "there-app", title: "Work", claim: true });
    expect(g.isError).toBe(false);
    expect(local(there, "s-there", 200).roadmap().goal("work")!.claim?.session).toBe("s-here");
    const h = await call("add_hotfix", { project: "there-app", report: "It breaks", claim: true });
    expect(h.isError).toBe(false);
  });

  it("with the setting off, today's limits apply", async () => {
    off();
    local(there, "s-there", 200).addGoal("Ship it", [{ title: "Build" }]);
    for (const [name, args] of [
      ["claim_goal", { goal: "ship-it", project: "there-app" }],
      ["add_goal", { project: "there-app", title: "Work", claim: true }],
      ["add_hotfix", { project: "there-app", report: "x", claim: true }],
    ] as const) {
      const r = await call(name, args);
      expect(r.isError).toBe(true);
      expect(r.text).toMatch(/Work on other projects from any folder/);
    }
    expect(local(there, "s-there", 200).roadmap().goal("ship-it")!.claim).toBeUndefined();
    const start = await call("start_project", { folder: folder("fresh2", false) });
    expect(start.isError).toBe(true);
    // Changes with project that don't claim still work, as before.
    expect((await call("add_tasks", { project: "there-app", goal: "ship-it", tasks: [{ title: "More" }] })).isError).toBe(false);
  });

  describe("the other plan tools take project", () => {
    const seed = () => {
      const owner = local(there, "s-there", 200);
      owner.addGoal("Ship it", [{ title: "Build" }, { title: "Test" }]);
      owner.addGoal("Other", [{ title: "Later" }]);
      writeFileSync(join(there, "tasks.md"), "# Imported\n\n- [ ] One thing\n");
      return owner;
    };
    const calls = (): [string, Record<string, unknown>][] => [
      ["move_task", { goal: "ship-it", task: "t2", to_goal: "other", project: "there-app" }],
      ["drop_goal", { goal: "other", reason: "not needed", project: "there-app" }],
      ["update_context", { text: "Context from afar", project: "there-app" }],
      ["save_standing_instruction", { text: "Always test first", project: "there-app" }],
      ["ask_developer", { goal: "ship-it", question: "Which one?", choices: ["A", "B"], project: "there-app" }],
      ["plan_history", { project: "there-app" }],
      ["import_plan", { project: "there-app" }],
    ];

    it("change the other project's plan and say it was there", async () => {
      seed();
      expect((await call("claim_goal", { goal: "ship-it", project: "there-app" })).isError).toBe(false);
      for (const [name, args] of calls()) {
        const r = await call(name, args);
        expect(r.isError, `${name}: ${r.text}`).toBe(false);
      }
      const plan = local(there, "s-there", 200);
      expect(plan.roadmap().goal("other")!.status).toBe("dropped");
      expect(plan.plan("ship-it").tasks.map((t) => t.status)).toContain("dropped");
      expect(plan.context()).toContain("Context from afar");
      expect(readFileSync(join(there, ".progressor", "roadmap.md"), "utf8")).toContain("Always test first");
      expect(local(here, "s-here", 100).context()).not.toContain("Context from afar");
    });

    it("answer a reply, a picture and a report there too", async () => {
      seed();
      expect((await call("claim_goal", { goal: "ship-it", project: "there-app" })).isError).toBe(false);
      writeFileSync(join(there, "shot.png"), Buffer.from("89504e470d0a1a0a", "hex"));
      const pic = await call("attach_picture", { project: "there-app", goal: "ship-it", path: join(there, "shot.png"), caption: "shot", task: "t1" });
      expect(pic.isError, pic.text).toBe(false);
      expect(pic.text).toContain("That was in project there-app");
      const rep = await call("attach_report", { project: "there-app", goal: "ship-it", task: "t1", title: "Run", text: "ok" });
      expect(rep.isError, rep.text).toBe(false);
      const reply = await call("reply_to_developer", { project: "there-app", message: "m9", reply: "x", whole_project: true });
      expect(reply.text).not.toContain("That was in project here-app");
    });

    it("are refused with the setting off, and change nothing", async () => {
      seed();
      off();
      for (const [name, args] of calls()) {
        const r = await call(name, args);
        expect(r.isError, name).toBe(true);
        expect(r.text, name).toMatch(/Work on other projects from any folder/);
      }
      expect(local(there, "s-there", 200).roadmap().goal("other")!.status).not.toBe("dropped");
    });
  });

  it("start_project creates a plan in a named folder and confirms the full path", async () => {
    const bare = folder("fresh", false);
    const r = await call("start_project", { folder: bare });
    expect(r.isError).toBe(false);
    expect(r.text).toContain(bare);
    expect(existsSync(join(bare, ".progressor", "roadmap.md"))).toBe(true);
    for (const f of [".mcp.json", ".claude/settings.json", "CLAUDE.md", "AGENTS.md", ".progressor/.gitignore"]) {
      expect(existsSync(join(bare, f)), f).toBe(true);
      expect(r.text).toContain(f);
    }
    expect(listProjects(registry).some((p) => p.root === bare)).toBe(true);
    // It can be worked on from here straight away.
    const added = await call("add_goal", { project: bare, title: "First", tasks: [{ title: "Go" }], claim: true });
    expect(added.isError).toBe(false);
  });

  it("start_project refuses a folder that does not exist, and creates nothing", async () => {
    const missing = join(dirname(here), "not-a-folder", "deeper");
    const r = await call("start_project", { folder: missing });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("does not exist");
    expect(r.text).toContain("nothing was created");
    expect(existsSync(dirname(missing))).toBe(false);
  });

  it("start_project repairs a folder with a plan, and says so when nothing is missing", async () => {
    const old = folder("old2");
    writeFileSync(join(old, ".progressor", "roadmap.md"), "# Roadmap\n");
    const fixed = await call("start_project", { folder: old });
    expect(fixed.isError).toBe(false);
    expect(fixed.text).toContain("Repaired");
    expect(fixed.text).toContain(".claude/settings.json");
    const again = await call("start_project", { folder: old });
    expect(again.text).toContain("already set up");
    expect(again.text).not.toContain("Changed:");
  });

  it("start_project refuses a relative path and a file", async () => {
    expect((await call("start_project", { folder: "relative/path" })).text).toMatch(/full path/);
    const file = join(here, "a.txt");
    writeFileSync(file, "x");
    expect((await call("start_project", { folder: file })).text).toMatch(/is not a folder/);
  });
});
