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

  it("prices the models the other AI apps use (input, output, cache read and cache write)", () => {
    expect(pin("gpt-5.6-luna")).toEqual([0.2, 1.2, 0.02, 0.25, 0.25]);
    expect(pin("gpt-5.5")).toEqual([5, 30, 0.5, 5, 5]);
    expect(pin("gpt-5.4-mini")).toEqual([0.75, 4.5, 0.075, 0.75, 0.75]);
    expect(pin("gpt-5.1-codex-mini")).toEqual([0.25, 2, 0.025, 0.25, 0.25]);
    expect(pin("gpt-5-codex")).toEqual([1.25, 10, 0.125, 1.25, 1.25]);
    expect(pin("openai/gpt-6-luna")).toEqual([0.1, 0.5, 0.01, 0.125, 0.125]);
    expect(pin("o3")).toEqual([2, 8, 0.5, 2, 2]);
    expect(pin("o3-mini")).toEqual([1.1, 4.4, 0.55, 1.1, 1.1]);
    expect(pin("gemini-3-pro-preview")).toEqual([2, 12, 0.2, 2, 2]);
    expect(pin("gemini-2.5-flash-lite")).toEqual([0.1, 0.4, 0.01, 0.1, 0.1]);
    expect(pin("gemini-2.5-flash")).toEqual([0.3, 2.5, 0.03, 0.3, 0.3]);
    expect(pin("deepseek-v4.1-flash")).toEqual([0.0868, 0.21, 0.007, 0.0868, 0.0868]);
    expect(pin("kimi-k2.6")).toEqual([0.95, 4, 0.16, 1.1875, 1.1875]);
    expect(pin("glm-5")).toEqual([0.89637, 3.2, 0.22409, 0, 0]);
    expect(pin("qwen3-coder-plus")).toEqual([1, 5, 0.2, 1, 1]);
    expect(pin("grok-4")).toEqual([3, 15, 0.75, 3, 3]);
  });

  it("does not know a model it has no price for (nothing is guessed), and holds every price in one table", () => {
    expect(modelPrice("mystery-1")).toBeUndefined();
    expect(modelPrice("big-pickle")).toBeUndefined();
    expect(modelPrice("mimo-v2.5-free")).toBeUndefined();
    expect(modelPrice("deepseek-v4.1-flash-free")).toBeUndefined(); // a free model has no price, though its paid sibling has
    expect(modelPrice("grok-4-fast")).toBeUndefined(); // ccusage has no price for it
    for (const m of ["deepseek-v4-flash", "deepseek-v4-pro", "gemini-2.5-pro", "grok-code-fast-1"]) expect(modelPrice(m), m).toBeUndefined(); // their price changes with the date or the hour
    expect(MODEL_PRICES.length).toBe(58);
  });
});

describe("pricing tokens", () => {
  it("uses the cost an app recorded as it is, and prices only the tokens it did not record", () => {
    const p = modelPrice("gpt-5")!;
    const recorded = { input: 100, output: 10, cacheWrite: 0, cacheRead: 0, paid: { cost: 0.5, input: 100, output: 10, cacheWrite: 0, cacheRead: 0 } };
    expect(priceUsage(recorded, p)).toBeCloseTo(0.5);
    expect(priceUsage({ ...recorded, input: 1_000_100, output: 10 }, p)).toBeCloseTo(0.5 + 1.25);
  });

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
