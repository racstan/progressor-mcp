// Importing a plan from Spec Kit, Taskmaster or a plain tasks.md (importPlan.ts), from the fixture
// files in test/fixtures/import/: a preview first, then goals and Tasks added to the plan.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { cpSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { projectEntry } from "../src/dashboard/registry.js";
import { findPlans, importPlan, parseSpecKitTasks, parseTaskmaster, parseTasksMd, readPlan } from "../src/importPlan.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { writeSettings } from "../src/settings.js";
import { tempDir } from "./tmp.js";

const FIXTURES = join(__dirname, "fixtures", "import");

/** A throwaway project holding a copy of one fixture. */
function projectWith(fixture: string): Project {
  const root = tempDir("progressor-import-");
  cpSync(join(FIXTURES, fixture), root, { recursive: true });
  return new Project({ root, session: { id: "s", pid: process.pid } });
}

describe("Spec Kit (specs/NNN-name/tasks.md)", () => {
  it("makes one goal per feature, titled from its spec, with a Task per T-numbered line", () => {
    const p = projectWith("speckit");
    const preview = readPlan(p.root, "specs");
    expect(preview.source).toBe("spec-kit");
    expect(preview.goals.map((g) => g.title)).toEqual(["Photo Albums", "Album Sharing"]);
    const albums = preview.goals[0]!;
    expect(albums.tasks.map((t) => t.title)).toEqual([
      "Create project structure per implementation plan",
      "Configure linting and formatting tools",
      "Create Album model in src/models/album.ts",
      "Implement AlbumService in src/services/albums.ts (depends on T010)",
      "Add the album grid page in src/pages/AlbumGrid.tsx",
    ]);
    expect(albums.tasks.map((t) => t.done)).toEqual([true, true, false, false, false]);
    expect(albums.tasks[2]!.code).toEqual(["src/models/album.ts"]);
    expect(albums.tasks[2]!.summary).toMatch(/T010/);
    expect(albums.tasks[2]!.summary).toMatch(/User Story 1/);
    expect(albums.outcome).toMatch(/group photos into albums by date/i);
  });

  it("reads one feature's tasks.md on its own, and the sample tasks' markers never reach the title", () => {
    const goal = parseSpecKitTasks("# Tasks: X\n\n- [ ] T005 [P] [US2] Do it in a/b.py\n", "fallback");
    expect(goal.title).toBe("X");
    expect(goal.tasks[0]).toMatchObject({ title: "Do it in a/b.py", done: false, code: ["a/b.py"] });
  });
});

describe("Taskmaster (.taskmaster/tasks/tasks.json)", () => {
  it("makes a goal per task from every tag, its subtasks the Tasks, and leaves cancelled ones out", () => {
    const p = projectWith("taskmaster");
    const preview = readPlan(p.root);
    expect(preview.source).toBe("taskmaster");
    expect(preview.from).toBe(".taskmaster/tasks/tasks.json");
    expect(preview.goals.map((g) => g.title)).toEqual(["Set up the Express server", "Add user login", "Add Stripe checkout"]);
    const login = preview.goals[1]!;
    expect(login.outcome).toBe("Let people sign in with email and password.");
    expect(login.tasks.map((t) => [t.title, t.done])).toEqual([["Users table", true], ["Login form", false]]);
    expect(login.waitsOn).toEqual(["Set up the Express server"]);
    // a task with no subtasks is one Task of its own
    expect(preview.goals[0]!.tasks).toEqual([expect.objectContaining({ title: "Set up the Express server", done: true })]);
    expect(preview.skipped).toEqual([{ title: "Old idea: fax support", reason: "cancelled in Taskmaster" }]);
  });

  it("reads the older layout, tasks/tasks.json with a top-level tasks list", () => {
    const goals = parseTaskmaster(JSON.parse('{"tasks":[{"id":1,"title":"A","description":"a","status":"pending","dependencies":[],"subtasks":[]}]}')).goals;
    expect(goals.map((g) => g.title)).toEqual(["A"]);
    const p = projectWith("taskmaster-legacy");
    expect(readPlan(p.root).goals.map((g) => g.title)).toEqual(["Create the todo list page", "Save todos in local storage"]);
  });

  it("says plainly when the file is not Taskmaster's", () => {
    expect(() => parseTaskmaster({ hello: 1 })).toThrow(/Taskmaster/);
  });
});

describe("a plain tasks.md", () => {
  it("makes a goal per ## section, with ticked items done and nested ones in their parent's summary", () => {
    const p = projectWith("plain");
    const preview = readPlan(p.root);
    expect(preview.source).toBe("tasks.md");
    expect(preview.goals.map((g) => g.title)).toEqual(["Recipe site", "Search"]);
    expect(preview.goals[0]!.tasks.map((t) => [t.title, t.done])).toEqual([["Pick a static site generator", true], ["Write the first recipe", false]]);
    expect(preview.goals[1]!.tasks[0]).toMatchObject({ title: "Index recipes by ingredient", summary: expect.stringMatching(/Also by cuisine/) });
    expect(preview.goals[1]!.tasks).toHaveLength(2);
  });

  it("uses plain bullets when nothing is a checkbox", () => {
    expect(parseTasksMd("# Todo\n\n- One\n- Two\n", "todo").map((g) => g.tasks.map((t) => t.title))).toEqual([["One", "Two"]]);
  });
});

describe("finding and adding", () => {
  it("finds what can be imported in a project", () => {
    expect(findPlans(projectWith("speckit").root)).toEqual(["specs"]);
    expect(findPlans(projectWith("taskmaster").root)).toEqual([".taskmaster/tasks/tasks.json"]);
    expect(findPlans(projectWith("plain").root)).toEqual(["tasks.md"]);
    expect(findPlans(tempDir("progressor-import-empty-"))).toEqual([]);
  });

  it("refuses a path outside the project, and says when nothing is found", () => {
    const p = projectWith("plain");
    expect(() => readPlan(p.root, "../outside.md")).toThrow(/inside the project/);
    expect(() => readPlan(tempDir("progressor-import-empty-"))).toThrow(/No Spec Kit, Taskmaster or tasks\.md/);
  });

  it("adds the goals and Tasks, with what was done already done, and never adds the same goal twice", () => {
    const p = projectWith("taskmaster");
    const first = importPlan(p, readPlan(p.root));
    expect(first.added.map((g) => g.title)).toEqual(["Set up the Express server", "Add user login", "Add Stripe checkout"]);
    const goals = p.roadmap().goals;
    expect(goals.find((g) => g.title === "Set up the Express server")!.status).toBe("done");
    const login = goals.find((g) => g.title === "Add user login")!;
    expect(login.status).toBe("planned");
    expect(p.plan(login.id).tasks.map((t) => t.status)).toEqual(["done", "pending"]);
    expect(login.waitsOn).toEqual([goals.find((g) => g.title === "Set up the Express server")!.id]);
    const again = importPlan(p, readPlan(p.root));
    expect(again.added).toEqual([]);
    expect(again.skipped.filter((s) => s.reason === "already in the plan")).toHaveLength(3);
  });
});

describe("the AI's import_plan tool", () => {
  it("shows what would be added first, then adds it with go", async () => {
    const p = projectWith("plain");
    const server = createServer(p, { settingsFile: join(tempDir("progressor-set-"), "settings.json"), registryFile: join(tempDir("progressor-reg-"), "projects.json") });
    const [x, y] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });
    await Promise.all([server.connect(y), client.connect(x)]);
    const text = async (args: Record<string, unknown>) =>
      ((await client.callTool({ name: "import_plan", arguments: args })).content as { text: string }[])[0]!.text;
    const preview = await text({});
    expect(preview).toMatch(/tasks\.md/);
    expect(preview).toMatch(/Recipe site/);
    expect(preview).toMatch(/go: true/);
    expect(p.roadmap().goals).toEqual([]);
    const done = await text({ go: true });
    expect(done).toMatch(/Added 2 goals/);
    expect(p.roadmap().goals.map((g) => g.title)).toEqual(["Recipe site", "Search"]);
    await client.close();
  });
});

describe("the dashboard's Import button", () => {
  let dash: Dashboard | undefined;
  afterEach(async () => {
    await dash?.close();
    dash = undefined;
  });

  it("previews and imports, only from the dashboard's own page, and not while the feature is off", async () => {
    const p = projectWith("speckit");
    // a project with a plan already, as the dashboard lists it
    p.addGoal("Existing work", [{ title: "One" }]);
    const registry = join(tempDir("progressor-registry-"), "projects.json");
    const settingsFile = join(tempDir("progressor-set-"), "settings.json");
    dash = await startDashboard({ project: p, registryFile: registry, settingsFile, port: 20000 + Math.floor(Math.random() * 20000) });
    const id = projectEntry(p.root).id;
    const preview = (await (await fetch(new URL(`/api/projects/${id}/import`, dash.url))).json()) as { found: string[]; preview: { goals: { title: string }[] } };
    expect(preview.found).toEqual(["specs"]);
    expect(preview.preview.goals.map((g) => g.title)).toEqual(["Photo Albums", "Album Sharing"]);
    const post = (header: string) =>
      fetch(new URL(`/api/projects/${id}/import`, dash!.url), { method: "POST", headers: { origin: new URL(dash!.url).origin, "x-progressor": header, "content-type": "application/json" }, body: JSON.stringify({ from: "specs" }) });
    expect((await post("mark")).status).toBe(403);
    expect(p.roadmap().goals.map((g) => g.title)).toEqual(["Existing work"]);
    const added = (await (await post("import")).json()) as { added: string[] };
    expect(added.added).toEqual(["Photo Albums", "Album Sharing"]);
    expect(p.roadmap().goals.map((g) => g.title)).toEqual(["Existing work", "Photo Albums", "Album Sharing"]);
    writeSettings(settingsFile, "features", { importPlans: false });
    expect((await fetch(new URL(`/api/projects/${id}/import`, dash.url))).status).toBe(404);
  });
});
