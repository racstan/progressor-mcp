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
];

/** The price of a model, or undefined when it is not one Progressor knows. */
export const modelPrice = (model: string): ModelPrice | undefined => MODEL_PRICES.find(([re]) => re.test(model))?.[1];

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
