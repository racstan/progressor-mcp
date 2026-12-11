import { describe, expect, it } from "vitest";
import { BOARD_COLUMNS, COLUMN_TITLE, DONE_SHOWN, boardColumns, cardWaits, columnOf, doneList } from "../src/ui/board.js";

interface G {
  id: string;
  title: string;
  status: string;
  done: number;
  total: number;
  waitingOnYou: boolean;
  openQuestions?: number;
  untriedTests?: number;
  waitingSteps?: number;
  currentStep?: string;
  blocked?: boolean;
  waiting?: { raw: string; state: string; title?: string }[];
  updated?: { at: string };
  added?: { at: string };
}

const goal = (id: string, status: string, more: Partial<G> = {}): G => ({ id, title: `Goal ${id}`, status, done: 0, total: 3, waitingOnYou: false, ...more });
const ids = (list: { id: string }[]) => list.map((g) => g.id);
const options = { finished: "auto" as const, seen: {}, hidden: [] as string[], putOff: {}, sort: "finished-new" as const };

describe("the board's columns", () => {
  it("are Planned, Under way, Needs you and Done, in that order", () => {
    expect(BOARD_COLUMNS.map((c) => COLUMN_TITLE[c])).toEqual(["Planned", "Under way", "Needs you", "Done"]);
  });

  it("put each goal in the column for where it stands", () => {
    expect(columnOf(goal("a", "planned"))).toBe("planned");
    expect(columnOf(goal("b", "active", { done: 1 }))).toBe("underway");
    expect(columnOf(goal("c", "active", { waitingOnYou: true, openQuestions: 1 }))).toBe("needs");
    expect(columnOf(goal("d", "testing", { done: 3 }))).toBe("needs");
    expect(columnOf(goal("e", "done", { done: 3 }))).toBe("done");
    expect(columnOf(goal("f", "dropped"))).toBeUndefined();
  });

  it("keeps a paused goal under way once some of it is done, and planned before that", () => {
    expect(columnOf(goal("a", "paused", { done: 1 }))).toBe("underway");
    expect(columnOf(goal("b", "paused", { currentStep: "Board" }))).toBe("underway");
    expect(columnOf(goal("c", "paused"))).toBe("planned");
  });

  it("leaves a goal in its own column once the Developer put its manual tests off", () => {
    const g = goal("a", "active", { done: 1, waitingOnYou: true, untriedTests: 2 });
    expect(columnOf(g)).toBe("needs");
    expect(columnOf(g, 2)).toBe("underway");
  });

  it("follows the hidden list and the finished-goal setting, newest finished first", () => {
    const goals = [
      goal("old", "done", { done: 3, updated: { at: "2026-01-01T00:00:00Z" } }),
      goal("new", "done", { done: 3, updated: { at: "2026-03-01T00:00:00Z" } }),
      goal("hid", "done", { done: 3, updated: { at: "2026-04-01T00:00:00Z" } }),
      goal("p", "planned"),
      goal("x", "dropped"),
    ];
    const board = boardColumns(goals, { ...options, hidden: ["hid"] });
    expect(ids(board.done)).toEqual(["new", "old"]);
    expect(ids(board.planned)).toEqual(["p"]);
    expect(board.fresh.size).toBe(0);
  });

  it("puts a finished goal not looked at yet first in Done, marked fresh, when finished goals wait for a look", () => {
    const goals = [goal("seen", "done", { done: 3, updated: { at: "2026-03-01T00:00:00Z" } }), goal("unseen", "done", { done: 3, updated: { at: "2026-01-01T00:00:00Z" } })];
    const board = boardColumns(goals, { ...options, finished: "review", seen: { seen: "3/3" } });
    expect(ids(board.done)).toEqual(["unseen", "seen"]);
    expect([...board.fresh]).toEqual(["unseen"]);
  });

  it("orders Done by the sort chosen for finished goals", () => {
    const goals = [goal("b", "done", { title: "Beta" }), goal("a", "done", { title: "Alpha" })];
    expect(ids(boardColumns(goals, { ...options, sort: "name" }).done)).toEqual(["a", "b"]);
  });
});

describe("Done on the board", () => {
  const many = Array.from({ length: 185 }, (_, i) => goal(`g${i}`, "done"));

  it("shows the latest few and says how many more there are", () => {
    const { shown, more } = doneList(many, false);
    expect(shown).toHaveLength(DONE_SHOWN);
    expect(more).toBe(185 - DONE_SHOWN);
  });

  it("shows every one after Show all", () => {
    expect(doneList(many, true)).toEqual({ shown: many, more: 0 });
  });

  it("has nothing more to show when it is short", () => {
    expect(doneList(many.slice(0, 2), false)).toEqual({ shown: many.slice(0, 2), more: 0 });
  });
});

describe("what a card says waits", () => {
  it("names what the Developer is asked for", () => {
    expect(cardWaits(goal("a", "active", { waitingOnYou: true, openQuestions: 1, untriedTests: 2 }))).toBe("A question for you · 2 manual tests");
    expect(cardWaits(goal("b", "testing", { done: 3 }))).toBe("Waiting on your tests");
  });

  it("names the goal a planned goal waits on", () => {
    expect(cardWaits(goal("a", "planned", { blocked: true, waiting: [{ raw: "ship", state: "open", title: "Ship it" }] }))).toBe("Waits on Ship it");
    expect(cardWaits(goal("b", "planned", { blocked: true, waiting: [{ raw: "other/ship", state: "open" }] }))).toBe("Waits on other/ship");
  });

  it("says a paused goal is paused, and nothing for the rest", () => {
    expect(cardWaits(goal("a", "paused", { done: 1 }))).toBe("Paused");
    expect(cardWaits(goal("b", "active", { done: 1 }))).toBe("");
    expect(cardWaits(goal("c", "done", { done: 3 }))).toBe("");
  });
});
