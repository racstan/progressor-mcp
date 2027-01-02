// Tagged notes through the AI's tools: save_note, find_notes, the tag line, and the switch that keeps all
// of it out until it is turned on (it starts off).
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { runHook } from "../src/hooks.js";
import { writeSettings } from "../src/settings.js";
import { tempDir } from "./tmp.js";

async function connect(on = true) {
  const dir = tempDir("progressor-reg-");
  const registry = join(dir, "projects.json");
  const settings = join(dir, "settings.json");
  if (on) writeSettings(settings, "features", { taggedNotes: true });
  const project = new Project({ root: tempDir("progressor-"), session: { id: "s-a", pid: process.pid } });
  const server = createServer(project, { settingsFile: settings, registryFile: registry });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return { text: r.content.map((c) => c.text).join("\n"), isError: r.isError ?? false };
  };
  const said = async (name: string, args: Record<string, unknown> = {}) => (await call(name, args)).text;
  const tools = async () => (await client.listTools()).tools;
  const tool = async (name: string) => (await tools()).find((t) => t.name === name)!;
  const toggle = (value: boolean) => writeSettings(settings, "features", { taggedNotes: value });
  return { call, said, tools, tool, toggle, project, registry };
}

/** save_note as it was listed before tagged notes. */
const OLD_SAVE_NOTE = {
  description:
    "Note something that belongs to any Goal to deal with later, such as a bug found during cleanup; get_status shows held Goals' open notes. With id: resolve it (resolved: true), reopen it (false), reword it, or remove it with an empty text. Not for a choice made (save_decision).",
  fields: ["goal", "id", "text", "resolved", "project"],
};

describe("switched off (how it starts)", () => {
  it("lists no new tool, and save_note as it was", async () => {
    const c = await connect(false);
    expect((await c.tools()).map((t) => t.name)).not.toContain("find_notes");
    const save = await c.tool("save_note");
    expect(save.description).toBe(OLD_SAVE_NOTE.description);
    expect(Object.keys(save.inputSchema.properties!)).toEqual(OLD_SAVE_NOTE.fields);
    expect(save.inputSchema.required).toEqual(["goal"]);
    expect((save.inputSchema.properties!.goal as { description: string }).description).toBe("The Goal it belongs to.");
    expect(save.inputSchema.additionalProperties).toBe(false);
  });

  it("refuses the new fields and a note with no goal, saving nothing", async () => {
    const c = await connect(false);
    expect((await c.call("save_note", { text: "x", tags: ["a"] })).isError).toBe(true);
    expect((await c.call("save_note", { text: "x" })).isError).toBe(true);
    expect((await c.call("find_notes")).text).toMatch(/switched off/);
    expect(c.project.projectNotes().notes).toEqual([]);
  });

  it("keeps stored notes, says nothing of them, and shows them again when switched on", async () => {
    const c = await connect(true);
    await c.said("save_note", { text: "Buttons are green", tags: ["buttons"] });
    const file = join(c.project.root, ".progressor", "notes.md");
    const stored = readFileSync(file, "utf8");
    c.toggle(false);
    expect(await c.said("get_status", { full: true })).not.toMatch(/Notes by tag|find_notes/);
    expect(readFileSync(file, "utf8")).toBe(stored);
    c.toggle(true);
    expect(await c.said("get_status", { full: true })).toContain("Notes by tag: buttons (1). Open one with find_notes.");
  });

  it("keeps Goal notes working, on or off", async () => {
    for (const on of [false, true]) {
      const c = await connect(on);
      await c.said("add_goal", { id: "login", title: "Login", claim: true, tasks: [{ title: "Route", estimate: "1h" }] });
      expect(await c.said("save_note", { goal: "login", text: "Logout is broken" })).toMatch(/^Saved note n1 in Goal login: Logout is broken/);
      expect(await c.said("save_note", { goal: "login", id: "n1", resolved: true })).toMatch(/^Resolved note n1/);
      expect(existsSync(join(c.project.root, ".progressor", "notes.md"))).toBe(false);
    }
  });
});

describe("save_note with tags", () => {
  it("needs no Goal, takes the Developer's words and what a tag is about", async () => {
    const c = await connect();
    expect((await c.tool("save_note")).inputSchema.required ?? []).toEqual([]);
    const said = await c.said("save_note", { text: "Buttons are green", tags: ["Buttons"], words: "green please", tag_descriptions: { buttons: "Button looks" } });
    expect(said).toMatch(/^Saved note k1 \[buttons\]: Buttons are green/);
    expect(c.project.projectNotes()).toMatchObject({ notes: [{ id: "k1", words: "green please" }], descriptions: { buttons: "Button looks" } });
  });

  it("saves several in one call and names close tags", async () => {
    const c = await connect();
    await c.said("save_note", { text: "One", tags: ["buttons"] });
    const said = await c.said("save_note", { notes: [{ text: "Two", tags: ["button"] }, { text: "Three", tags: ["ui-buttons", "nifty"] }] });
    expect(said).toContain("Saved 2 notes: k2, k3.");
    expect(said).toContain('New tag "button" is close to "buttons"');
    expect(said).toContain('New tag "ui-buttons" is close to "buttons"');
    expect(said).not.toContain('New tag "nifty"');
  });

  it("changes and removes a project note by its ID", async () => {
    const c = await connect();
    await c.said("save_note", { text: "One", tags: ["a"] });
    expect(await c.said("save_note", { id: "k1", text: "Uno", tags: ["b"] })).toMatch(/^Changed note k1 \[b\]: Uno/);
    expect(await c.said("save_note", { id: "k1", tag_descriptions: { b: "Bee" } })).toMatch(/^Changed note k1/);
    expect(await c.said("save_note", { id: "k1", text: "" })).toMatch(/^Removed note k1\./);
    expect(c.project.projectNotes().notes).toEqual([]);
  });

  it("describes a tag without a note, and says what is wrong", async () => {
    const c = await connect();
    await c.said("save_note", { text: "One", tags: ["a"] });
    expect(await c.said("save_note", { tag_descriptions: { a: "Ay" } })).toContain("Described: a.");
    expect((await c.call("save_note", { text: "No tags" })).text).toMatch(/tag/);
    expect((await c.call("save_note", { goal: "login", id: "n1", tags: ["a"] })).text).toMatch(/Goal notes take no tags/);
    expect((await c.call("save_note", { id: "k1", resolved: true })).text).toMatch(/can't be marked dealt with/);
    expect((await c.call("save_note", { text: "x", tags: ["a"], notes: [{ text: "y", tags: ["a"] }] })).isError).toBe(true);
    expect((await c.call("save_note", {})).isError).toBe(true);
  });
});

describe("find_notes", () => {
  async function filled() {
    const c = await connect();
    await c.said("add_goal", { id: "old", title: "Old look", done: true, tasks: [{ title: "x", done: true }] });
    await c.said("add_goal", { id: "login", title: "Login", claim: true, tasks: [{ title: "Route", estimate: "1h" }] });
    await c.said("save_note", { goal: "old", text: "The green button clips" });
    await c.said("save_decision", { text: "Buttons stay round" });
    await c.said("save_standing_instruction", { text: "Every button has a label" });
    await c.said("save_note", {
      notes: [
        { text: "Buttons are green", tags: ["buttons"], words: "green please" },
        { text: "Nifty opens at 9:15", tags: ["nifty"], goal: "login" },
      ],
      tag_descriptions: { buttons: "Button looks" },
    });
    return c;
  }

  it("with nothing, lists the tags with counts and what they are about", async () => {
    const said = await (await filled()).said("find_notes");
    expect(said).toContain("- buttons (1): Button looks");
    expect(said).toContain("- nifty (1)");
    expect(said).not.toContain("Nifty opens");
  });

  it("with tags, opens their notes", async () => {
    const c = await filled();
    const said = await c.said("find_notes", { tags: ["Nifty"] });
    expect(said).toContain("k2 [nifty] Nifty opens at 9:15");
    expect(said).not.toContain("Buttons are green");
    expect(await c.said("find_notes", { tags: ["zzz"] })).toMatch(/Nothing is tagged zzz/);
  });

  it("with a query, searches notes, Goal notes, decisions and rules, finished Goals too", async () => {
    const said = await (await filled()).said("find_notes", { query: "button" });
    expect(said).toContain("k1 [buttons] Buttons are green (Developer's words: green please)");
    expect(said).toContain("old n1: The green button clips");
    expect(said).toContain("login c1: Buttons stay round");
    expect(said).toContain("rule s1: Every button has a label");
  });

  it("wants every word, and falls back to any of them", async () => {
    const c = await filled();
    const both = await c.said("find_notes", { query: "green buttons" });
    expect(both).toContain("Buttons are green");
    expect(both).not.toContain("Buttons stay round");
    expect(await c.said("find_notes", { query: "round zebra" })).toMatch(/No entry has every word[\s\S]*Buttons stay round/);
    expect(await c.said("find_notes", { query: "zebra" })).toBe("Nothing found.");
  });

  it("caps what it shows, says how many more, and skips to them", async () => {
    const c = await connect();
    await c.said("save_note", { notes: Array.from({ length: 30 }, (_, i) => ({ text: `Point ${i + 1}`, tags: ["p"] })) });
    const first = await c.said("find_notes", { tags: ["p"] });
    expect(first).toContain("and 10 more (skip: 20");
    expect(first).toContain("[p] Point 30"); // newest first
    expect(first).not.toContain("[p] Point 10");
    expect(await c.said("find_notes", { tags: ["p"], skip: 20 })).toContain("[p] Point 10");
    const long = await connect();
    await long.said("save_note", { notes: Array.from({ length: 20 }, (_, i) => ({ text: `${i} ${"word ".repeat(200)}`, tags: ["p"] })) });
    expect((await long.said("find_notes", { tags: ["p"] })).length).toBeLessThan(9000);
  });
});

describe("the start of a chat", () => {
  it("get_status and the session-start hook name the tags, never the notes", async () => {
    const c = await connect();
    await c.said("save_note", { notes: [{ text: "Secret point", tags: ["nifty"] }] });
    const status = await c.said("get_status", { full: true });
    expect(status).toContain("Notes by tag: nifty (1). Open one with find_notes.");
    expect(status).not.toContain("Secret point");
    const hook = () => runHook({ event: "session-start", input: JSON.stringify({ cwd: c.project.root }), env: { PROGRESSOR_REGISTRY: c.registry }, sessionOf: () => undefined, shared: false, canRun: () => true });
    expect(hook()).toContain("Notes by tag: nifty (1). Open one with find_notes.");
    expect(hook()).not.toContain("Secret point");
    c.toggle(false);
    expect(hook()).not.toContain("Notes by tag");
  });
});
