// Home's answers kept per project (Hub.cachedFor): only while they are fresh (memory rule s11).
import { describe, expect, it } from "vitest";
import { dropStaleAnswers, homeAnswer } from "../src/dashboard/http.js";

describe("Home's kept answers", () => {
  it("are let go once they are too old to be used again", () => {
    const answers = new Map([
      ["overview:a", { version: 1, at: 1_000, value: {} }],
      ["stats:week:a", { version: 1, at: 100_000, value: {} }],
    ]);
    dropStaleAnswers(answers, 125_000, 120_000);
    expect([...answers.keys()]).toEqual(["stats:week:a"]);
    dropStaleAnswers(answers, 300_000, 120_000);
    expect(answers.size).toBe(0);
  });

  it("stay when they are the ones Home shows first, so it opens at once after a long while", () => {
    const answers = new Map(["overview:a", "milestones:a", "stats:30:a", "stats:90:a"].map((k) => [k, { at: 0 }]));
    dropStaleAnswers(answers, 10_000_000, 120_000, homeAnswer);
    expect([...answers.keys()]).toEqual(["overview:a", "milestones:a", "stats:30:a"]);
  });
});
