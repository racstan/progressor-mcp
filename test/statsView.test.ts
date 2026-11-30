import { describe, expect, it } from "vitest";
import { dailyLead, dailySum, dailyValues, fitWords, hoursWords, levelOf, readShow, spanWords, tokensShort } from "../src/ui/statsView.js";

describe("the words under the Statistics charts", () => {
  it("shades a calendar day by minutes against the busiest day", () => {
    expect(levelOf(0, 0, 100)).toBe(0);
    expect(levelOf(0, 2, 100)).toBe(1);
    expect(levelOf(10, 0, 100)).toBe(1);
    expect(levelOf(40, 0, 100)).toBe(2);
    expect(levelOf(60, 0, 100)).toBe(3);
    expect(levelOf(100, 0, 100)).toBe(4);
  });

  it("says a stretch of time", () => {
    expect(spanWords(45)).toBe("45 m");
    expect(spanWords(320)).toBe("5 h 20 m");
    expect(spanWords(5760)).toBe("4 days");
    expect(spanWords(20 * 1440)).toBe("20 days");
  });

  it("says when in the day work happens", () => {
    const hours = Array(24).fill(0);
    hours[14] = 90;
    hours[10] = 30;
    expect(hoursWords(hours)).toBe("Most of the work happens in the afternoon (75%), busiest from 2 pm to 3 pm.");
    expect(hoursWords(Array(24).fill(0))).toBe("No work was recorded in this range.");
  });

  it("shortens big token counts", () => {
    expect(tokensShort(950)).toBe("950");
    expect(tokensShort(12_400)).toBe("12K");
    expect(tokensShort(3_225_778_176)).toBe("3.2B");
    expect(tokensShort(764_565_760)).toBe("765M");
  });

  it("says how estimates came out", () => {
    const b = (a: number, c: number, d: number, e: number, f: number) =>
      (["much faster", "faster", "about right", "slower", "much slower"] as const).map((id, i) => ({ id, count: [a, c, d, e, f][i]! }));
    expect(fitWords(b(1, 2, 7, 1, 1))).toBe("Of 12 steps, 7 finished about right, 3 faster and 2 slower than estimated.");
    expect(fitWords(b(0, 0, 0, 0, 0))).toBe("No finished steps with an estimate in this range.");
  });
});

describe("the daily chart's Show picker", () => {
  const rows = [
    { day: "2026-11-01", steps: 2, goals: 1, minutes: 90, tokens: 1_500_000 },
    { day: "2026-11-02", steps: 0, goals: 0, minutes: 0, tokens: 0 },
  ];

  it("picks the number each choice shows, and says it in words", () => {
    const steps = dailyValues(rows, "steps");
    expect(steps.map((r) => r.value)).toEqual([2, 0]);
    expect(dailyValues(rows, "goals")[0]!.value).toBe(1);
    expect(dailyValues(rows, "time")[0]!).toMatchObject({ value: 90, words: "1 h 30 m worked", short: "1 h 30 m" });
    expect(dailyValues(rows, "tokens")[0]).toMatchObject({ value: 1_500_000, words: "1.5M tokens used", short: "1.5M" });
    expect(dailyValues(rows, "steps")[0]!.words).toBe("2 steps finished");
    expect(dailyValues(rows, "goals")[0]!.words).toBe("1 goal finished");
    expect(dailyValues(rows, "steps")[1]!.words).toBe("0 steps finished");
  });

  it("says what a quiet range looks like", () => {
    expect(dailySum(rows, "steps")).toBe(2);
    expect(dailyLead(rows, "steps", "in the last 7 days")).toBe("2 steps finished in the last 7 days.");
    expect(dailyLead(rows.slice(1), "tokens", "in the last 7 days")).toBe("No tokens used in the last 7 days.");
    expect(dailyLead(rows, "time", "over all time")).toBe("1 h 30 m of work over all time.");
  });

  it("reads a kept choice, and falls back to steps", () => {
    expect(readShow("tokens")).toBe("tokens");
    expect(readShow("nonsense")).toBe("steps");
    expect(readShow(null)).toBe("steps");
  });
});
