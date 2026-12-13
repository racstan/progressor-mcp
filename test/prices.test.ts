import { describe, expect, it } from "vitest";
import { type ModelPrice, MODEL_PRICES, modelPrice, money, priceUsage } from "../src/costWords.js";

// Dollars per million tokens: input, output, cache read, 5-minute cache write, 1-hour cache write.
// Taken from ccusage's bundled price data (scripts/compare-usage.mjs --prices checks them against it).
const pin = (model: string): number[] => {
  const p = modelPrice(model) as ModelPrice;
  expect(p, model).toBeDefined();
  return [p.input, p.output, p.cacheRead, p.write5m, p.write1h];
};

describe("the price table", () => {
  it("prices the current families", () => {
    expect(pin("claude-opus-5-5")).toEqual([4, 20, 0.2, 5, 8]);
    expect(pin("claude-sonnet-5-5")).toEqual([2, 10, 0.1, 2.5, 4]);
    expect(pin("claude-haiku-5-5")).toEqual([0.1, 0.5, 0.01, 0.125, 0.2]);
    expect(pin("claude-fable-5-2")).toEqual([8, 40, 0.2, 10, 16]);
    expect(pin("claude-fable-5-1")).toEqual([10, 50, 0.25, 12.5, 20]);
    expect(pin("claude-fable-5")).toEqual([10, 50, 1, 12.5, 20]);
  });

  it("tells a model from the version before it, with or without a date after it", () => {
    expect(pin("claude-opus-5")).toEqual([5, 25, 0.5, 6.25, 10]);
    expect(pin("claude-opus-5-5-20270101")).toEqual([4, 20, 0.2, 5, 8]);
    expect(pin("claude-sonnet-5")).toEqual([2, 10, 0.2, 2.5, 4]);
    expect(pin("claude-sonnet-5-20270101")).toEqual([2, 10, 0.2, 2.5, 4]);
    expect(pin("claude-opus-4-8")).toEqual([5, 25, 0.5, 6.25, 10]);
    expect(pin("claude-opus-4-5-20251101")).toEqual([5, 25, 0.5, 6.25, 10]);
  });

  it("prices the older families", () => {
    expect(pin("claude-opus-4-1-20250805")).toEqual([15, 75, 1.5, 18.75, 30]);
    expect(pin("claude-opus-4-20250514")).toEqual([15, 75, 1.5, 18.75, 30]);
    expect(pin("claude-sonnet-4-5-20250929")).toEqual([3, 15, 0.3, 3.75, 6]);
    expect(pin("claude-3-7-sonnet-20250219")).toEqual([3, 15, 0.3, 3.75, 6]);
    expect(pin("claude-haiku-4-5-20251001")).toEqual([1, 5, 0.1, 1.25, 2]);
    expect(pin("claude-3-5-haiku-20241022")).toEqual([0.8, 4, 0.08, 1, 1.6]);
    expect(pin("claude-3-haiku-20240307")).toEqual([0.25, 1.25, 0.03, 0.3, 0.5]);
  });

  it("does not know a model it has no price for, and holds every price in one table", () => {
    expect(modelPrice("mystery-1")).toBeUndefined();
    expect(modelPrice("gpt-5")).toBeUndefined();
    expect(MODEL_PRICES.length).toBe(14);
  });
});

describe("pricing tokens", () => {
  const million = { input: 1_000_000, output: 1_000_000, cacheWrite: 1_000_000, cacheRead: 1_000_000 };
  it("charges the 1-hour part of the cache writes at its own price", () => {
    const p = modelPrice("claude-opus-5-5")!;
    expect(priceUsage(million, p)).toBeCloseTo(4 + 20 + 0.2 + 5);
    expect(priceUsage({ ...million, cacheWrite1h: 600_000 }, p)).toBeCloseTo(4 + 20 + 0.2 + 0.4 * 5 + 0.6 * 8);
  });

  it("prices a Settings price with the usual ratios (cache read a tenth, writes 1.25 and 2 times input)", () => {
    expect(money(million, { input: 2, output: 10 })).toBeCloseTo(2 + 10 + 0.2 + 2.5);
    expect(money({ ...million, cacheWrite1h: 1_000_000 }, { input: 2, output: 10 })).toBeCloseTo(2 + 10 + 0.2 + 4);
    expect(money(million, { input: 0, output: 0 })).toBeUndefined();
  });
});
