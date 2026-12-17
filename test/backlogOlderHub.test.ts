import { describe, expect, it } from "vitest";
import { backlogFromHub } from "../src/ui/backlogView.js";

describe("the Manual tests page and an older dashboard server", () => {
  it("fills in what a server from before Try now leaves out", () => {
    const old = { goals: [{ id: "g", title: "G", tests: [{ id: "h1", text: "x" }] }], total: 1, closeOldDays: 30, oldCount: 0 };
    const v = backlogFromHub(old as never);
    expect(v.tryNow).toEqual([]);
    expect(v.goals).toHaveLength(1);
  });

  it("keeps a current server's answer as it is", () => {
    const now = { goals: [], tryNow: [{ goal: "g", goalTitle: "G", id: "h1", text: "x", priority: "high" as const }], total: 1, closeOldDays: 30, oldCount: 0 };
    expect(backlogFromHub(now)).toEqual(now);
  });

  it("copes with no goals list at all", () => {
    expect(backlogFromHub({ total: 0 } as never).goals).toEqual([]);
  });
});
