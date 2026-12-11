import { beforeEach, describe, expect, it } from "vitest";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

// After the dashboard restarts, a chat's new Session holds nothing while its Goal names the old Session.

let root: string;
const NOW = new Date("2026-12-11T10:00:00.000Z");
const chat = (id: string, pid: number, isAlive: (p: number) => boolean = () => true, sessionOf?: (pid: number) => string | string[] | undefined) =>
  new Project({ root, session: { id, pid }, isAlive, now: () => NOW, ...(sessionOf ? { sessionOf } : {}) });

beforeEach(() => {
  root = tempDir("progressor-takeback-");
});

describe("a Goal held by a chat that ended in a restart", () => {
  it("is taken back when its pid is dead and it is the only one", () => {
    const old = chat("s-old", 100);
    old.addGoal("Login", [{ title: "Route" }]);
    old.claimGoal("login");
    const fresh = chat("s-new", 200, (pid) => pid !== 100);
    const added = fresh.addTasks([{ title: "More" }]);
    expect(added.length).toBe(1);
    expect(fresh.roadmap().goal("login")!.claim).toMatchObject({ session: "s-new", pid: 200 });
    expect(fresh.takeNotices().join(" ")).toMatch(/Took back Goal login, held by a chat that ended when the dashboard restarted/);
    expect(fresh.takeNotices()).toEqual([]);
  });

  it("is taken back when the same process no longer lists its Session", () => {
    const old = chat("s-old", 100, () => true, () => ["s-old"]);
    old.addGoal("Login", [{ title: "Route" }]);
    old.claimGoal("login");
    const fresh = chat("s-new", 100, () => true, () => ["s-new"]);
    fresh.addTasks([{ title: "More" }]);
    expect(fresh.roadmap().goal("login")!.claim!.session).toBe("s-new");
  });

  it("is never taken from a Session that may still run", () => {
    const old = chat("s-old", 100);
    old.addGoal("Login", [{ title: "Route" }]);
    old.claimGoal("login");
    const fresh = chat("s-new", 200);
    expect(() => fresh.addTasks([{ title: "More" }])).toThrow(/no Goal/);
    expect(fresh.roadmap().goal("login")!.claim!.session).toBe("s-old");
    expect(fresh.takeNotices()).toEqual([]);
  });

  it("is not guessed when two have ended: the error lists them", () => {
    const old = chat("s-old", 100);
    old.addGoal("Login", [{ title: "Route" }]);
    old.addGoal("Search", [{ title: "Index" }]);
    old.claimGoal("login");
    old.claimGoal("search");
    const fresh = chat("s-new", 200, (pid) => pid !== 100);
    expect(() => fresh.addTasks([{ title: "More" }])).toThrow(/login, search/);
    expect(fresh.roadmap().goal("login")!.claim!.session).toBe("s-old");
  });

  it("takes back the named one when it has ended, even beside another that has too", () => {
    const old = chat("s-old", 100);
    old.addGoal("Login", [{ title: "Route" }]);
    old.addGoal("Search", [{ title: "Index" }]);
    old.claimGoal("login");
    old.claimGoal("search");
    const fresh = chat("s-new", 200, (pid) => pid !== 100);
    fresh.addTasks([{ title: "More" }], "search");
    expect(fresh.roadmap().goal("search")!.claim!.session).toBe("s-new");
    expect(fresh.roadmap().goal("login")!.claim!.session).toBe("s-old");
  });
});
