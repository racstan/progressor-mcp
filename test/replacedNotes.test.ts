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

describe("merging when a replaced note gets a new number", () => {
  const note = (id: string, text: string, at: string, more: { replaces?: string; words?: string } = {}) => ({ id, text, tags: ["a"], ...more, added: { at, by: "AI" as const } });
  const file = (...notes: ReturnType<typeof note>[]) => formatNotes({ notes, descriptions: {} });
  const old = note("k1", "Old", "2027-01-01T08:00:00.000Z");
  const base = file(old);
  // a chain: k4 replaces k3, which replaces k2; the wording that only looks like a link stays as it is
  const mine = file(
    old,
    note("k2", "Mine, which replaces: k2", "2027-01-01T10:00:00.000Z", { replaces: "k1", words: "replaces: k2" }),
    note("k3", "Mine newer", "2027-01-01T10:01:00.000Z", { replaces: "k2" }),
    note("k4", "Mine newest", "2027-01-01T10:02:00.000Z", { replaces: "k3" }),
  );
  const theirs = file(old, note("k2", "Theirs", "2027-01-01T11:00:00.000Z"), note("k3", "Theirs newer", "2027-01-01T11:01:00.000Z", { replaces: "k2" }));

  it.each([
    ["one way", mine, theirs],
    ["the other way", theirs, mine],
  ])("keeps every link on its own note, %s", (_way, ours, other) => {
    const merged = parseNotes(mergePlanFile(base, ours, other).text).notes;
    const by = Object.fromEntries(merged.map((n) => [n.text, n]));
    const link = (from: string) => merged.find((n) => n.id === by[from]!.replaces)?.text;
    expect(new Set(ids(merged)).size).toBe(6);
    expect(link("Mine newest")).toBe("Mine newer");
    expect(link("Mine newer")).toBe("Mine, which replaces: k2");
    expect(link("Mine, which replaces: k2")).toBe("Old");
    expect(link("Theirs newer")).toBe("Theirs");
    expect(by["Mine, which replaces: k2"]!.words).toBe("replaces: k2");
  });

  it("follows in a link both sides already had", () => {
    const shared = note("k3", "Shared newer", "2027-01-01T09:01:00.000Z", { replaces: "k2" });
    const was = file(old, note("k2", "Shared", "2027-01-01T09:00:00.000Z"), shared);
    // on theirs the shared note got another number in an earlier merge
    const moved = file(old, note("k4", "Shared", "2027-01-01T09:00:00.000Z"), { ...shared, replaces: "k4" });
    for (const [ours, other] of [[was, moved], [moved, was]]) {
      const merged = parseNotes(mergePlanFile(was, ours!, other!).text).notes;
      expect(merged.find((n) => n.id === merged.find((m) => m.text === "Shared newer")!.replaces)?.text).toBe("Shared");
    }
  });
});
