import { describe, expect, it } from "vitest";
import { layoutFor, movedProject, orderNow, orderProjects, sortProjects } from "../src/ui/projectList.js";
import { EMPTY_LAYOUT } from "../src/projectLayout.js";

const project = (name: string, statuses: string[] = []) => ({
  id: name.toLowerCase(),
  name,
  root: `C:\work\${name}`,
  goals: statuses.map((status, i) => ({ id: `g${i}`, status })),
});

describe("sortProjects", () => {
  it("puts projects with a Goal in progress first, then the rest, each by name", () => {
    const sorted = sortProjects([
      project("zebra", ["planned"]),
      project("Winorater", ["paused"]),
      project("alpha", ["done"]),
      project("Mango", ["active", "planned"]),
      project("beta"),
    ]);
    expect(sorted.map((p) => p.name)).toEqual(["Mango", "Winorater", "alpha", "beta", "zebra"]);
  });

  it("puts a project with a step waiting on the Developer before everything else", () => {
    const waiting = { ...project("zulu", ["active"]), goals: [{ id: "g", status: "active", waitingOnYou: true }] };
    const sorted = sortProjects([project("alpha", ["active"]), waiting, project("beta", ["done"])]);
    expect(sorted.map((p) => p.name)).toEqual(["zulu", "alpha", "beta"]);
    // a finished Goal does not call for the Developer, whatever its steps said
    const over = { ...project("zulu", ["done"]), goals: [{ id: "g", status: "done", waitingOnYou: true }] };
    expect(sortProjects([project("alpha", ["active"]), over]).map((p) => p.name)).toEqual(["alpha", "zulu"]);
  });

  it("sorts by name alone when it knows nothing about Goals", () => {
    const sorted = sortProjects([{ id: "b", name: "b", root: "/b" }, { id: "a", name: "A", root: "/a" }]);
    expect(sorted.map((p) => p.id)).toEqual(["a", "b"]);
  });
});

describe("the order of the projects", () => {
  const at = (name: string, updatedAt?: number) => ({ id: name, name, root: `/${name}`, goals: updatedAt ? [{ status: "done", updatedAt: 1 }, { status: "done", updatedAt }] : [] });
  const list = [at("alpha"), at("bread", 50), at("corn", 90), at("dates", 70)];
  const names = (p: { name: string }[]) => p.map((x) => x.name);

  it("is recently used first: a changed plan or a visit here, then the rest by name", () => {
    expect(names(orderProjects(list, "recent", {}, EMPTY_LAYOUT))).toEqual(["corn", "dates", "bread", "alpha"]);
    expect(names(orderProjects(list, "recent", { alpha: 95, bread: 10 }, EMPTY_LAYOUT))).toEqual(["alpha", "corn", "dates", "bread"]);
    expect(names(orderProjects(list, "name", { dates: 99 }, EMPTY_LAYOUT))).toEqual(["alpha", "bread", "corn", "dates"]);
  });

  it("starts as recently used, keeps an order dragged before, and follows what is picked", () => {
    const dragged = { ...EMPTY_LAYOUT, order: ["bread", "alpha"] };
    expect(orderNow(undefined, EMPTY_LAYOUT)).toBe("recent");
    expect(orderNow("nonsense", EMPTY_LAYOUT)).toBe("recent");
    expect(orderNow(undefined, dragged)).toBe("own");
    expect(orderNow("recent", dragged)).toBe("recent");
    expect(names(orderProjects(list, "own", {}, dragged))).toEqual(["bread", "alpha", "corn", "dates"]);
    expect(layoutFor(dragged, "recent").order).toEqual([]);
  });

  it("becomes the person's own when a project is dropped before another, from the list as shown", () => {
    const shown = orderProjects(list, "recent", {}, EMPTY_LAYOUT);
    const moved = movedProject(EMPTY_LAYOUT, "recent", shown, "alpha", undefined, "dates");
    expect(moved.order).toBe("own");
    expect(names(orderProjects(list, moved.order, {}, moved.layout))).toEqual(["corn", "alpha", "dates", "bread"]);
  });

  it("stays as picked when a project is dropped on a group's name, keeping an order dragged before", () => {
    const layout = { groups: [{ id: "g1", name: "Food" }], order: ["dates"], groupOf: {} };
    const moved = movedProject(layout, "recent", orderProjects(list, "recent", {}, layout), "alpha", "g1", undefined);
    expect(moved.order).toBe("recent");
    expect(moved.layout.order).toEqual(["dates"]);
    expect(moved.layout.groupOf).toEqual({ alpha: "g1" });
  });
});
