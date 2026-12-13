import { describe, expect, it } from "vitest";
import { dayWords, driftWords, expectedWords, isLate, milestoneStateWords } from "../src/ui/milestones.js";
import { PAGE_HASH, pageHeading, routeFromHash } from "../src/ui/route.js";

describe("the Milestones page", () => {
  it("has its own address and heading", () => {
    expect(routeFromHash(PAGE_HASH.milestones)).toEqual({ page: "milestones" });
    expect(pageHeading("milestones", "Bindery")).toBe("Bindery Milestones");
  });

  it("writes days plainly", () => {
    expect(dayWords("2026-12-01")).toBe("1 Dec 2026");
    expect(dayWords(undefined)).toBe("No date");
  });

  it("says how far a milestone drifted from its plan", () => {
    const planned = { target: "2026-12-01" };
    expect(driftWords({ driftDays: 0, reached: true, planned })).toBe("On time");
    expect(driftWords({ driftDays: 9, reached: true, planned })).toBe("9 days late");
    expect(driftWords({ driftDays: -1, reached: true, planned })).toBe("1 day early");
    expect(driftWords({ driftDays: 3, reached: false, planned })).toBe("Running 3 days late");
    expect(driftWords({ reached: false, planned: {} })).toBeUndefined();
    expect([isLate({ driftDays: 2 }), isLate({ driftDays: -2 }), isLate({})]).toEqual([true, false, false]);
  });

  it("says where a milestone stands and when it should be reached", () => {
    expect(milestoneStateWords({ status: "open", reached: false, finished: 1, total: 3 })).toBe("1 of 3 goals built");
    expect(milestoneStateWords({ status: "dropped", reached: false, finished: 0, total: 1 })).toBe("Cancelled");
    expect(milestoneStateWords({ status: "open", reached: false, finished: 0, total: 0 })).toBe("No goals yet");
    expect(milestoneStateWords({ status: "open", reached: true, reachedAt: "2026-12-10", finished: 1, total: 1 })).toBe("Reached 10 Dec 2026");
    expect(expectedWords({ status: "open", reached: false, total: 2 })).toBe("Not enough estimates to say when");
    expect(expectedWords({ status: "open", reached: false, total: 2, expected: "2026-12-15" })).toBe("Expected 15 Dec 2026");
    expect(expectedWords({ status: "open", reached: false, total: 2, paused: true })).toBe("Paused, no date");
  });
});
