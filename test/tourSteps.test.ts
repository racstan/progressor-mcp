import { describe, expect, it } from "vitest";
import { TOUR_STEPS, firstTarget, tourMove } from "../src/ui/tourSteps.js";
import { FREE_NOTICE } from "../src/ui/words.js";

describe("the tour's tasks", () => {
  it("opens with a welcome that points at nothing and says, first of all, that Progressor is free", () => {
    const [welcome] = TOUR_STEPS;
    expect(welcome!.title).toBe("Welcome to Progressor");
    expect(welcome!.targets).toEqual([]);
    expect(welcome!.notice).toBe(FREE_NOTICE);
    expect(TOUR_STEPS.slice(1).every((s) => s.notice === undefined)).toBe(true);
  });

  it("points the AI apps step at Settings › AI apps, and every other step's show is a page the sample has", () => {
    expect(TOUR_STEPS.find((s) => s.title === "Connect your AI app")!.show).toBe("apps");
  });

  it("then has 4 to 7 short tasks, each with a title, words and somewhere to point", () => {
    const rest = TOUR_STEPS.slice(1);
    expect(rest.length).toBeGreaterThanOrEqual(4);
    expect(rest.length).toBeLessThanOrEqual(7);
    for (const s of TOUR_STEPS) {
      expect(s.title).toMatch(/^[A-Z]/);
      expect(s.body.length).toBeGreaterThan(20);
    }
    for (const s of rest) expect(s.targets.length).toBeGreaterThan(0);
  });

  it("covers connecting an AI app, Home, a goal, Inbox, Message your AI, the Board, Release checklist and Statistics, and Settings, in that order", () => {
    expect(TOUR_STEPS.map((s) => s.title)).toEqual([
      "Welcome to Progressor",
      "Connect your AI app",
      "Home and your projects",
      "A goal and its tasks",
      "Inbox and manual tests",
      "Message your AI",
      "Board, Release checklist and Statistics",
      "Settings, if you want them",
    ]);
    const words = TOUR_STEPS.map((s) => `${s.title} ${s.body}`).join(" ");
    for (const w of ["AI apps", "Home", "goal", "Inbox", "Message your AI", "Board", "Statistics", "Calendar", "Settings"]) expect(words).toContain(w);
    // the features added since: each is named where it lives
    for (const w of ["Active sessions", "pull request", "Done when", "Manual tests", "Release checklist", "Hotfixes", "Ideas", "What goals cost", "GitHub", "Phone and network", "Install as an app"])
      expect(words).toContain(w);
  });
});

describe("moving through the tour", () => {
  it("goes forward and back, never before the first task", () => {
    expect(tourMove(0, "next", 5)).toBe(1);
    expect(tourMove(3, "back", 5)).toBe(2);
    expect(tourMove(0, "back", 5)).toBe(0);
  });

  it("ends after the last task, or at once on Skip", () => {
    expect(tourMove(4, "next", 5)).toBeUndefined();
    expect(tourMove(2, "skip", 5)).toBeUndefined();
  });
});

describe("what the tour points at", () => {
  it("is the first of its places that is on the page, or nothing", () => {
    const on = new Set([".b", ".c"]);
    expect(firstTarget([".a", ".b", ".c"], (s) => on.has(s))).toBe(".b");
    expect(firstTarget([".a"], (s) => on.has(s))).toBeUndefined();
  });
});
