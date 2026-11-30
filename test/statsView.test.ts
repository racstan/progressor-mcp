import { describe, expect, it } from "vitest";
import { fitWords, hoursWords, levelOf, spanWords, tokensShort } from "../src/ui/statsView.js";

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
