// Cost in plain words: tokens briefly, and money when a price is set. No Node imports, so the
// dashboard's page uses it too.
import type { Usage } from "./cost.js";

/** "950 tokens", "12k tokens", "3.5M tokens". */
export function tokenWords(n: number): string {
  if (n < 1000) return `${n} tokens`;
  if (n < 1_000_000) return `${Math.round(n / 1000)}k tokens`;
  if (n < 1_000_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M tokens`;
  return `${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, "")}B tokens`;
}

/** Prices per million tokens, as the AI's provider charges them (what Settings holds). */
export interface Prices {
  input: number;
  output: number;
}

/** One model's prices in dollars per million tokens, by kind of token. */
export interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  /** Cache writes that last 5 minutes. */
  write5m: number;
  /** Cache writes that last an hour. */
  write1h: number;
}

const at = (input: number, output: number, cacheRead: number, write5m = input * 1.25, write1h = input * 2): ModelPrice => ({ input, output, cacheRead, write5m, write1h });

/** A model with one price for cache writes, whatever their length (the non-Claude ones); `write` is the input price when not given. */
const flat = (input: number, output: number, cacheRead: number, write = input): ModelPrice => at(input, output, cacheRead, write, write);

/** A model's version ends here: not followed by one more number (a date such as -20251001 is not a version). */
const END = String.raw`(?!-\d{1,2}(?!\d))`;

/**
 * Every model price Progressor knows, newest family first (the first match wins). Taken from ccusage's
 * bundled price data (ccusage 20.1.2, read 2026-12-13) so the usage page and ccusage agree; the test
 * pins each one and scripts/compare-usage.mjs --prices checks them against a ccusage on the same machine.
 * Prices above 200k tokens in one request (only some older models have them) are not modelled.
 */
export const MODEL_PRICES: [RegExp, ModelPrice][] = [
  [/(?:fable|mythos)-5-2/, at(8, 40, 0.2)],
  [/fable-5-1/, at(10, 50, 0.25)],
  [/fable/, at(10, 50, 1)],
  [/opus-5-5/, at(4, 20, 0.2)],
  [new RegExp(`opus-5${END}`), at(5, 25, 0.5)],
  [/opus-4-[5-8](?!\d)/, at(5, 25, 0.5)],
  [/opus/, at(15, 75, 1.5)],
  [/sonnet-5-5/, at(2, 10, 0.1)],
  [new RegExp(`sonnet-5${END}`), at(2, 10, 0.2)],
  [/sonnet/, at(3, 15, 0.3)],
  [/haiku-5-5/, at(0.1, 0.5, 0.01)],
  [/haiku-4-5/, at(1, 5, 0.1)],
  [/3-5-haiku|haiku-3-5/, at(0.8, 4, 0.08)],
  [/haiku/, at(0.25, 1.25, 0.03, 0.3, 0.5)],
  // The models the other AI apps use. Read from ccusage 20.1.2 on 2026-12-13 by running replies of each model through its OpenCode reader
  // (scripts/compare-usage.mjs --prices does it again); a model it could not price (grok-4-fast) is not here, and neither are
  // the models whose price changes with the date or the hour (gemini-2.5-pro, grok-code-fast-1, deepseek-v4-flash and -pro), so
  // they show as unpriced, not guessed.
  // OpenAI
  [/gpt-6\.1-sol/, flat(2, 10, 0.1, 2.5)],
  [/gpt-6\.1-terra/, flat(1, 5, 0.05, 1.25)],
  [/gpt-6-astra/, flat(10, 50, 1, 12.5)],
  [/gpt-6-sol/, flat(2, 10, 0.2, 2.5)],
  [/gpt-6-luna/, flat(0.1, 0.5, 0.01, 0.125)],
  [/gpt-5\.6-sol/, flat(4, 20, 0.4, 5)],
  [/gpt-5\.6-terra/, flat(2, 12, 0.2, 2.5)],
  [/gpt-5\.6-luna/, flat(0.2, 1.2, 0.02, 0.25)],
  [/gpt-5\.5/, flat(5, 30, 0.5)],
  [/gpt-5\.4-mini/, flat(0.75, 4.5, 0.075)],
  [/gpt-5\.4/, flat(2.5, 15, 0.25)],
  [/gpt-5\.[23]/, flat(1.75, 14, 0.175)],
  [/gpt-5(?:\.1)?-(?:codex-)?mini/, flat(0.25, 2, 0.025)],
  [/gpt-5-nano/, flat(0.05, 0.4, 0.005)],
  [/gpt-5/, flat(1.25, 10, 0.125)],
  [/gpt-4\.1-mini/, flat(0.4, 1.6, 0.1)],
  [/gpt-4\.1-nano/, flat(0.1, 0.4, 0.025)],
  [/gpt-4\.1/, flat(2, 8, 0.5)],
  [/gpt-4o-mini/, flat(0.15, 0.6, 0.075)],
  [/gpt-4o/, flat(2.5, 10, 1.25)],
  [/o4-mini/, flat(1.1, 4.4, 0.275)],
  [/o3-mini/, flat(1.1, 4.4, 0.55)],
  [/(?:^|[/:])o3(?![\w.-])/, flat(2, 8, 0.5)],
  [/codex-mini/, flat(1.5, 6, 0.375)],
  // Google
  [/gemini-3\.5-flash/, flat(1.5, 9, 0.15)],
  [/gemini-3(?:\.1)?-pro/, flat(2, 12, 0.2)],
  [/gemini-3-flash/, flat(0.5, 3, 0.05)],
  [/gemini-2\.5-flash-lite/, flat(0.1, 0.4, 0.01)],
  [/gemini-2\.5-flash/, flat(0.3, 2.5, 0.03)],
  // DeepSeek, Moonshot (Kimi), Z.ai (GLM), Qwen, xAI, MiniMax
  [/deepseek-v4\.1-flash/, flat(0.0868, 0.21, 0.007)],
  [/deepseek-(?:chat|reasoner)/, flat(0.28, 0.42, 0.028)],
  [/kimi-k2\.6/, flat(0.95, 4, 0.16, 1.1875)],
  [/kimi-k2\.5/, flat(0.6, 3, 0.1, 0.75)],
  [/kimi-k2-thinking/, flat(0.6, 2.5, 0.15)],
  [/kimi-k2/, flat(0.57, 2.3, 0.5, 0.7125)],
  [/glm-5/, flat(0.89637, 3.2, 0.22409, 0)],
  [/glm-4\.7/, flat(0.59758, 2.2, 0.11952, 0)],
  [/glm-4\.6/, flat(0.6, 2.2, 0.11, 0)],
  [/qwen3-coder-plus/, flat(1, 5, 0.2)],
  [/qwen3-coder-flash/, flat(0.5, 1.5, 0.1, 0.625)],
  [/qwen3-coder-480b/, flat(1.29, 3.43, 0.258)],
  [/qwen3-max/, flat(0.902, 2.7048, 0.1804, 1.1275)],
  [/grok-4(?!-fast)/, flat(3, 15, 0.75)],
  [/minimax-m2/, flat(0.3, 1.2, 0.06)],
];

/** The price of a model, or undefined when it is not one Progressor knows. */
export const modelPrice = (model: string): ModelPrice | undefined => (FREE.test(model) ? undefined : MODEL_PRICES.find(([re]) => re.test(model))?.[1]);

/** A model an app marks as free ("big-pickle" aside, such names end in -free or :free): ccusage has no price for it, so none is made up. */
const FREE = /(?:-|:)free$/;

/** What the tokens cost at a model's prices; the 1-hour part of the cache writes (cacheWrite1h) is charged at its own price. */
export function priceUsage(u: Usage, p: ModelPrice): number {
  const paid = u.paid;
  if (paid) {
    // what the app recorded is taken as it is; only the tokens it did not record are priced
    const rest: Usage = { input: u.input - paid.input, output: u.output - paid.output, cacheWrite: u.cacheWrite - paid.cacheWrite, cacheRead: u.cacheRead - paid.cacheRead };
    return paid.cost + priceUsage(rest, p);
  }
  const write1h = Math.min(u.cacheWrite1h ?? 0, u.cacheWrite);
  return (u.input * p.input + u.output * p.output + u.cacheRead * p.cacheRead + (u.cacheWrite - write1h) * p.write5m + write1h * p.write1h) / 1_000_000;
}

/** A price set in Settings as a full model price, with the usual ratios: cache reads a tenth of input, cache writes 1.25 and 2 times input. */
export const settingsPrice = (p: Prices): ModelPrice => at(p.input, p.output, p.input * 0.1);

/** What the tokens cost at the Settings prices; undefined with no price set. */
export function money(u: Usage, prices: Prices): number | undefined {
  if (!(prices.input > 0) && !(prices.output > 0)) return undefined;
  return priceUsage(u, settingsPrice(prices));
}

/** "$3.40", or "under $0.01". */
export const moneyWords = (amount: number): string =>
  amount < 0.01 ? "under $0.01" : `$${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "Used 1.2M tokens", with "(about $3.40)" when priced. */
export function costWords(line: { tokens: number; money?: number }): string {
  return `Used ${tokenWords(line.tokens)}${line.money !== undefined ? ` (about ${moneyWords(line.money)})` : ""}`;
}
