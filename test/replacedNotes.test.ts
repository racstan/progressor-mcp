// A note that replaces an older one: the older is kept with a link each way, left out unless asked, and
// a note's number is never used again.
import { describe, expect, it } from "vitest";
import { currentNotes, formatNotes, parseNotes, replacedBy, tagCounts } from "../src/notes.js";
import { mergePlanFile } from "../src/sync/merge.js";
import { shownNotes } from "../src/ui/projectNotes.js";
import { connect } from "./taggedWork.test.js";

const ids = (list: { id: string }[]) => list.map((n) => n.id);

async function three() {
  const c = await connect();
  await c.said("save_note", { text: "Buttons are green", tags: ["buttons"], words: "green buttons" });
  await c.said("save_note", { text: "Buttons are blue", replaces: "k1" });
  await c.said("save_note", { text: "Buttons are accent-coloured", tags: ["buttons", "look"], replaces: "k2" });
  return c;
}

describe("a note that replaces an older one", () => {
  it("keeps the older one with a link each way, and takes its tags when none are given", async () => {
    const c = await three();
    const { notes } = c.project.projectNotes();
    expect(ids(notes)).toEqual(["k1", "k2", "k3"]);
    expect(notes[1]).toMatchObject({ replaces: "k1", tags: ["buttons"] });
    expect([...replacedBy(notes)]).toEqual([["k1", ["k2"]], ["k2", ["k3"]]]);
    expect(ids(currentNotes(notes))).toEqual(["k3"]);
  });

  it("leaves replaced notes out of find_notes and the counts unless asked", async () => {
    const c = await three();
    expect(tagCounts(c.project.projectNotes())).toMatchObject([{ tag: "buttons", count: 1 }, { tag: "look", count: 1 }]);
    const found = await c.said("find_notes", { tags: ["buttons"] });
    expect(found).toContain("k3 [buttons, look] Buttons are accent-coloured (replaces k2)");
    expect(found).not.toContain("are blue");
    expect(await c.said("find_notes", { query: "green" })).toBe("Nothing found.");
    const all = await c.said("find_notes", { tags: ["buttons"], replaced: true });
    expect(all).toContain("k1 [buttons] (replaced by k2) Buttons are green");
    expect(all).toContain("k2 [buttons] (replaced by k3) Buttons are blue");
    expect(await c.said("find_notes")).toContain("- buttons (1)");
  });

  it("refuses a circle, itself, a note already replaced and a note that is not there", async () => {
    const c = await three();
    const refused = async (args: Record<string, unknown>) => {
      const r = await c.call("save_note", args);
      expect(r.isError).toBe(true);
      return r.text;
    };
    expect(await refused({ id: "k1", replaces: "k3" })).toContain("circle");
    expect(await refused({ id: "k3", replaces: "k3" })).toContain("itself");
    expect(await refused({ text: "x", replaces: "k1" })).toContain("already replaced by k2");
    expect(await refused({ text: "x", replaces: "k9" })).toContain("No note k9");
    expect(ids(c.project.projectNotes().notes)).toEqual(["k1", "k2", "k3"]);
  });

  it("copes with a removed end of a link, and never gives a number out twice", async () => {
    const c = await three();
    expect(await c.said("save_note", { id: "k3", text: "" })).toContain("k2 is current again");
    expect(ids(currentNotes(c.project.projectNotes().notes))).toEqual(["k2"]);
    expect(await c.said("save_note", { text: "New", tags: ["a"] })).toContain("note k4 ");
    expect((await c.call("save_note", { text: "x", replaces: "k3" })).text).toContain("was removed");
    await c.said("save_note", { id: "k1", text: "" });
    const { notes } = c.project.projectNotes();
    expect(ids(notes)).toEqual(["k2", "k4"]);
    expect(notes[0]!.replaces).toBe("k1");
    expect(await c.said("find_notes", { tags: ["buttons"] })).toContain("k2 [buttons] Buttons are blue (replaces k1, removed)");
    const data = c.project.projectNotes();
    expect(parseNotes(formatNotes(data))).toEqual(data);
  });

  it("removes a link with an empty replaces", async () => {
    const c = await three();
    await c.said("save_note", { id: "k3", replaces: "" });
    expect(ids(currentNotes(c.project.projectNotes().notes))).toEqual(["k2", "k3"]);
  });

  it("hides nothing when links made on two computers go in a circle", () => {
    const notes = [
      { id: "k1", text: "a", tags: ["a"], replaces: "k2" },
      { id: "k2", text: "b", tags: ["a"], replaces: "k1" },
    ];
    expect(ids(currentNotes(notes))).toEqual(["k1", "k2"]);
  });

  it("is listed on the Notes page only on request", () => {
    const notes = [
      { id: "k1", text: "old", tags: ["a"] },
      { id: "k2", text: "new", tags: ["a"], replaces: "k1" },
    ];
    expect(ids(shownNotes(notes, [], "", () => undefined))).toEqual(["k2"]);
    expect(ids(shownNotes(notes, [], "", () => undefined, true))).toEqual(["k2", "k1"]);
  });

  it("keeps links right when two computers' notes are merged", async () => {
    const c = await connect();
    const p = c.project;
    p.saveProjectNotes([{ text: "Old", tags: ["a"] }]);
    const file = () => formatNotes(p.projectNotes());
    const base = file();
    p.saveProjectNotes([{ text: "Mine", tags: ["a"], replaces: "k1" }]);
    const ours = file();
    p.rewritePlanFile("notes.md", base);
    await new Promise((done) => setTimeout(done, 5));
    p.saveProjectNotes([{ text: "Theirs", tags: ["a"] }]);
    p.saveProjectNotes([{ text: "Theirs newer", tags: ["a"], replaces: "k2" }]);
    const merged = parseNotes(mergePlanFile(base, ours, file()).text).notes;
    const by = Object.fromEntries(merged.map((n) => [n.text, n]));
    expect(new Set(ids(merged)).size).toBe(4);
    expect(by.Mine!.replaces).toBe(by.Old!.id);
    expect(by["Theirs newer"]!.replaces).toBe(by.Theirs!.id);
  });
});
