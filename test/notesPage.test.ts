// The Notes page: its address, what it lists, and its dashboard routes (off while Tagged notes is off,
// and changes only from the dashboard's own page).
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pageShown } from "../src/features.js";
import { Project, PROJECT_TALK } from "../src/project.js";
import { writeSettings } from "../src/settings.js";
import { shownNotes, shownTagged, tagsOpen, typedTags } from "../src/ui/projectNotes.js";
import { PAGE_HASH, pageHeading, routeFromHash } from "../src/ui/route.js";
import { tempDir } from "./tmp.js";

describe("the Notes page", () => {
  it("has its own address and heading, and is hidden while switched off", () => {
    expect(routeFromHash(PAGE_HASH.notes)).toEqual({ page: "notes" });
    expect(pageHeading("notes", "Bindery")).toBe("Bindery Notes");
    expect(pageShown({}, "notes")).toBe(false);
    expect(pageShown({ taggedNotes: true }, "notes")).toBe(true);
  });

  it("lists the newest first, by tag and by every word searched for", () => {
    const notes = [
      { id: "k1", text: "Buttons are green", tags: ["buttons"], words: "make them green" },
      { id: "k2", text: "Nifty opens early", tags: ["nifty"], goal: "login" },
      { id: "k3", text: "Round corners", tags: ["buttons", "look"] },
    ];
    const title = () => "Sign in";
    const ids = (tags: string[], query: string) => shownNotes(notes, tags, query, title).map((n) => n.id);
    expect(ids([], "")).toEqual(["k3", "k2", "k1"]);
    expect(ids(["buttons"], "")).toEqual(["k3", "k1"]);
    expect(ids(["buttons", "nifty"], "green them")).toEqual(["k1"]);
    expect(ids([], "sign in")).toEqual(["k2"]);
  });

  it("lists tagged Tasks and decisions only under a chosen tag", () => {
    const items = [
      { kind: "Task" as const, goal: "login", goalTitle: "Sign in", id: "t1", text: "Sign-in form", state: "done", tags: ["look"] },
      { kind: "decision" as const, goal: "login", goalTitle: "Sign in", id: "d1", text: "Use a cookie", tags: ["security"] },
    ];
    expect(shownTagged(items, [], "")).toEqual([]);
    expect(shownTagged(items, ["look"], "").map((i) => i.id)).toEqual(["t1"]);
    expect(shownTagged(items, ["look", "security"], "cookie").map((i) => i.id)).toEqual(["d1"]);
  });

  it("reads typed tags, and starts the tag list closed on a phone until chosen otherwise", () => {
    expect(typedTags(" a, b ,,c ")).toEqual(["a", "b", "c"]);
    expect([tagsOpen(undefined, false), tagsOpen(undefined, true), tagsOpen("open", true), tagsOpen("closed", false)]).toEqual([true, false, true, false]);
  });
});

describe("notes on the dashboard", () => {
  it("are read and changed by the dashboard's own page only, and only while switched on", async () => {
    const { startDashboard } = await import("../src/dashboard/http.js");
    const { dashboardToken } = await import("../src/dashboard/respond.js");
    const dir = tempDir("progressor-reg-");
    const settings = join(dir, "settings.json");
    const p = new Project({ root: tempDir("progressor-"), session: { id: "s-a", pid: process.pid } });
    p.saveProjectNotes([{ text: "Green", tags: ["buttons"] }], { buttons: "Looks" });
    p.addGoal("Sign in", [{ title: "Sign-in form", tags: ["buttons"] }], { id: "login", outcome: "It signs in" });
    const dash = await startDashboard({ project: p, registryFile: join(dir, "projects.json"), port: 20000 + Math.floor(Math.random() * 20000) });
    try {
      const entry = (await (await fetch(new URL("/api/projects", dash.url!))).json())[0] as { id: string };
      const url = (rest = "") => new URL(`/api/projects/${entry.id}/notes${rest}`, dash.url!);
      const post = (rest: string, body: unknown, headers: Record<string, string> = {}) =>
        fetch(url(rest), { method: "POST", headers: { "content-type": "application/json", "x-progressor": "project-notes", "x-progressor-token": dashboardToken, origin: new URL(dash.url!).origin, ...headers }, body: JSON.stringify(body) });

      expect((await fetch(url())).status).toBe(404);
      expect((await post("", { text: "x", tags: ["a"] })).status).toBe(404);
      writeSettings(settings, "features", { taggedNotes: true });
      expect(await (await fetch(url())).json()).toMatchObject({ notes: [{ id: "k1", text: "Green" }], tags: [{ tag: "buttons", count: 2, description: "Looks" }], tagged: [{ kind: "Task", goal: "login", id: "t1", tags: ["buttons"] }] });

      expect((await post("", { text: "x", tags: ["a"] }, { "x-progressor-token": "wrong" })).status).toBe(403);
      expect((await post("/k1/delete", {}, { origin: "http://example.com" })).status).toBe(403);
      expect((await post("", { text: "x" })).status).toBe(400);
      expect((await post("", { text: "Added by hand", tags: ["a"], words: "w" })).status).toBe(200);
      expect((await post("/k2", { text: "Reworded", tags: ["b"] })).status).toBe(200);
      expect(p.projectNotes().notes[1]).toMatchObject({ text: "Reworded", tags: ["b"], words: "w", added: { by: "Developer" } });
      expect((await post("/k1/delete", {})).status).toBe(200);
      expect((await post("/k1/delete", {})).status).toBe(404);
      expect(p.projectNotes().notes.map((n) => n.id)).toEqual(["k2"]);
      expect(p.talk(PROJECT_TALK).messages.map((m) => m.text).join("\n")).toMatch(/added note k2[\s\S]*changed note k2[\s\S]*removed note k1/);
    } finally {
      await dash.close();
    }
  });
});
