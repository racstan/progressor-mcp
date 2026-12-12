// Home's answers kept per project (Hub.cachedFor): only while they are fresh (memory rule s11).
import { describe, expect, it } from "vitest";
import { dropStaleAnswers } from "../src/dashboard/http.js";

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
});
