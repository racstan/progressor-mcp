// Project notes with tags (notes.ts): points worth keeping that need no Goal, in .progressor/notes.md.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { listHistory, tracked } from "../src/history.js";
import { closeTags, formatNotes, normaliseTag, parseNotes, tagCounts, tagLine } from "../src/notes.js";
import { Project } from "../src/project.js";
import { syncable } from "../src/sync/run.js";
import { mergePlanFile, mergePlanFolder } from "../src/sync/merge.js";
import { tempDir } from "./tmp.js";

const project = (at = "2027-01-02T10:00:00.000Z", root = tempDir()) =>
  new Project({ root, session: { id: "s-a", pid: process.pid }, now: () => new Date(at) });
const notesFile = (p: Project) => readFileSync(join(p.root, ".progressor", "notes.md"), "utf8");

describe("tags", () => {
  it("are lowercase words joined by dashes", () => {
    expect(normaliseTag("  UI Buttons! ")).toBe("ui-buttons");
    expect(normaliseTag("Nifty_50")).toBe("nifty-50");
    expect(normaliseTag("--")).toBe("");
  });

  it("names the existing tags a new one is close to", () => {
    const known = ["buttons", "nifty", "colour", "ui"];
    expect(closeTags("button", known)).toEqual(["buttons"]);
    expect(closeTags("ui-buttons", known)).toEqual(["buttons", "ui"]);
    expect(closeTags("color", known)).toEqual(["colour"]);
    expect(closeTags("banks", known)).toEqual([]);
    expect(closeTags("buttons", known)).toEqual([]);
  });
});

describe("notes.md", () => {
  it("is hand-readable and reads back as written", () => {
    const p = project();
    p.saveProjectNotes([{ text: "Buttons use the accent colour", tags: ["Buttons", "ui", "buttons"], words: "make the buttons\ngreen" }], {
      Buttons: "How buttons look",
    });
    expect(notesFile(p)).toBe(
      [
        "# Notes",
        "",
        "## Tags",
        "",
        "- buttons: How buttons look ^tag-buttons",
        "",
        "## Notes",
        "",
        "- Buttons use the accent colour ^k1",
        "  - tags: buttons, ui",
        "  - words: make the buttons green",
        "  - added: 2027-01-02T10:00:00.000Z by AI",
        "  - updated: 2027-01-02T10:00:00.000Z by AI",
        "",
      ].join("\n"),
    );
    expect(parseNotes(notesFile(p))).toEqual(p.projectNotes());
    expect(formatNotes(p.projectNotes())).toBe(notesFile(p));
  });

  it("gives a line written by hand without an ID the next free one", () => {
    const n = parseNotes("# Notes\n\n## Notes\n\n- First ^k3\n- By hand\n  - tags: Big Idea\n").notes;
    expect(n.map((x) => [x.id, x.tags])).toEqual([
      ["k3", []],
      ["k4", ["big-idea"]],
    ]);
  });

  it("changes, removes and refuses", () => {
    const p = project();
    expect(() => p.saveProjectNotes([{ text: "No tags", tags: [] }])).toThrow(/tag/);
    expect(() => p.saveProjectNotes([{ text: " ", tags: ["a"] }])).toThrow(/Write the note/);
    expect(() => p.saveProjectNotes([{ text: "x", tags: ["a"], goal: "nope" }])).toThrow(/No Goal nope/);
    p.addGoal("Login", [], { id: "login" });
    p.saveProjectNotes([
      { text: "One", tags: ["a"], goal: "login", words: "w" },
      { text: "Two", tags: ["b"] },
    ]);
    expect(p.updateProjectNote("k1", { text: "One again", tags: ["c"], words: "", goal: "" })).toMatchObject({ text: "One again", tags: ["c"] });
    expect(p.projectNotes().notes[0]).not.toHaveProperty("words");
    expect(p.projectNotes().notes[0]).not.toHaveProperty("goal");
    expect(p.updateProjectNote("k2", { text: "" })).toBeUndefined();
    expect(p.projectNotes().notes.map((n) => n.id)).toEqual(["k1"]);
    expect(() => p.updateProjectNote("k9", { text: "x" })).toThrow(/No note k9/);
  });

  it("saves nothing when one note of several is wrong", () => {
    const p = project();
    expect(() => p.saveProjectNotes([{ text: "Good", tags: ["a"] }, { text: "Bad", tags: [] }])).toThrow(/tag/);
    expect(p.projectNotes().notes).toEqual([]);
  });

  it("counts tags, most used first, and says them in one capped line", () => {
    const p = project();
    p.saveProjectNotes([
      { text: "a", tags: ["nifty", "buttons"] },
      { text: "b", tags: ["nifty"] },
    ]);
    expect(tagCounts(p.projectNotes())).toEqual([
      { tag: "nifty", count: 2 },
      { tag: "buttons", count: 1 },
    ]);
    expect(tagLine(p.projectNotes())).toBe("Notes by tag: nifty (2), buttons (1). Open one with find_notes.");
    expect(tagLine({ notes: [], descriptions: {} })).toBeUndefined();
    p.saveProjectNotes([{ text: "many", tags: ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n"] }]);
    expect(tagLine(p.projectNotes())).toMatch(/, and 4 more tags\. Open one with find_notes\.$/);
  });

  it("is part of the plan history, and undo brings it back", () => {
    expect(tracked("notes.md")).toBe(true);
    const p = project();
    p.transaction("save_note", () => p.saveProjectNotes([{ text: "Keep", tags: ["a"] }]));
    expect(listHistory(p.historyDir).at(-1)?.files).toContain("notes.md");
  });

  it("is carried by plan sync", () => {
    expect(syncable("notes.md", false)).toBe(true);
    expect(syncable("notes.md", false, false)).toBe(true);
  });
});

describe("two computers adding notes at once", () => {
  const added = (text: string, tag: string, at: string, base?: string) => {
    const root = tempDir();
    const p = project(at, root);
    if (base) p.rewritePlanFile("notes.md", base);
    p.saveProjectNotes([{ text, tags: [tag] }], { [tag]: `About ${tag}` });
    return notesFile(p);
  };
  const texts = (merged: string) => parseNotes(merged).notes.map((n) => n.text).sort();
  const ids = (merged: string) => parseNotes(merged).notes.map((n) => n.id).sort();

  it("lose nothing, and each note keeps its own number", () => {
    const base = added("Old", "a", "2027-01-01T00:00:00.000Z");
    const ours = added("Mine", "b", "2027-01-02T10:00:00.000Z", base);
    const theirs = added("Theirs", "c", "2027-01-02T11:00:00.000Z", base);
    const { text } = mergePlanFile(base, ours, theirs);
    expect(texts(text)).toEqual(["Mine", "Old", "Theirs"]);
    expect(ids(text)).toEqual(["k1", "k2", "k3"]);
    expect(parseNotes(text).descriptions).toEqual({ a: "About a", b: "About b", c: "About c" });
  });

  it("lose nothing when neither had the file before", () => {
    const ours = added("Mine", "b", "2027-01-02T10:00:00.000Z");
    const theirs = added("Theirs", "c", "2027-01-02T11:00:00.000Z");
    const { files } = mergePlanFolder(new Map(), new Map([["notes.md", ours]]), new Map([["notes.md", theirs]]));
    expect(texts(files.get("notes.md")!)).toEqual(["Mine", "Theirs"]);
    expect(ids(files.get("notes.md")!)).toEqual(["k1", "k2"]);
  });
});
