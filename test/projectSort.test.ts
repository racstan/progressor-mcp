import { describe, expect, it } from "vitest";
import { PROJECT_COLUMNS, nextSort, sortProjects } from "../src/ui/projectSort.js";

const row = (name: string, o: Partial<Parameters<typeof sortProjects>[0][number]> = {}) => ({ id: name.toLowerCase(), name, done: 0, open: 0, spent: 0, lastTwoWeeks: 0, sideTrips: 0, ...o });
const rows = [row("Shop", { done: 5, open: 2, spent: 90, lastTwoWeeks: 3, sideTrips: 1 }), row("blog", { done: 9, open: 0, spent: 30, lastTwoWeeks: 7 }), row("Admin", { done: 1, open: 8, spent: 300, sideTrips: 4 })];
const names = (r: typeof rows) => r.map((x) => x.name);

describe("the per-project table's order", () => {
  it("sorts A to Z ignoring case, and back", () => {
    expect(names(sortProjects(rows, { key: "name", dir: "asc" }))).toEqual(["Admin", "blog", "Shop"]);
    expect(names(sortProjects(rows, { key: "name", dir: "desc" }))).toEqual(["Shop", "blog", "Admin"]);
  });
  it("sorts by each number, biggest first when descending", () => {
    expect(names(sortProjects(rows, { key: "done", dir: "desc" }))).toEqual(["blog", "Shop", "Admin"]);
    expect(names(sortProjects(rows, { key: "open", dir: "desc" }))).toEqual(["Admin", "Shop", "blog"]);
    expect(names(sortProjects(rows, { key: "spent", dir: "desc" }))).toEqual(["Admin", "Shop", "blog"]);
    expect(names(sortProjects(rows, { key: "lastTwoWeeks", dir: "asc" }))).toEqual(["Admin", "Shop", "blog"]);
    expect(names(sortProjects(rows, { key: "sideTrips", dir: "desc" }))).toEqual(["Admin", "Shop", "blog"]);
  });
  it("breaks ties by name and leaves the input alone", () => {
    const tied = [row("b"), row("a")];
    expect(names(sortProjects(tied, { key: "done", dir: "desc" }))).toEqual(["a", "b"]);
    expect(names(rows)).toEqual(["Shop", "blog", "Admin"]);
  });
  it("flips a column's direction when it is picked again, else starts with its natural one", () => {
    expect(nextSort({ key: "spent", dir: "desc" }, "spent")).toEqual({ key: "spent", dir: "asc" });
    expect(nextSort({ key: "spent", dir: "asc" }, "spent")).toEqual({ key: "spent", dir: "desc" });
    expect(nextSort({ key: "spent", dir: "desc" }, "name")).toEqual({ key: "name", dir: "asc" });
    expect(nextSort({ key: "name", dir: "asc" }, "done")).toEqual({ key: "done", dir: "desc" });
  });
  it("names every column once", () => {
    expect(PROJECT_COLUMNS.map((c) => c.key)).toEqual(["name", "done", "open", "spent", "lastTwoWeeks", "sideTrips", "cost"]);
  });
});
