import type { Usage } from "../cost.js";

/**
 * A reply's tokens as ccusage counts them: `reasoning` (thinking tokens an app reports on top of its output) is priced as
 * output; whatever `total` holds beyond the parts is counted in the total but not priced (`extra`).
 */
export function tokenUsage(p: { input: number; output: number; cacheWrite?: number; cacheRead?: number; reasoning?: number; total?: number }): Usage {
  const cacheWrite = p.cacheWrite ?? 0;
  const cacheRead = p.cacheRead ?? 0;
  const reasoning = p.reasoning ?? 0;
  const extra = Math.max(0, (p.total ?? 0) - (p.input + p.output + cacheWrite + cacheRead + reasoning));
  const u: Usage = { input: p.input, output: p.output + reasoning, cacheWrite, cacheRead };
  if (extra > 0) u.extra = extra;
  return u;
}

/** The same reply with the cost the app recorded for it (dollars), which is used as it is instead of a price. */
export function withCost(u: Usage, cost: number): Usage {
  return { ...u, paid: { cost, input: u.input, output: u.output, cacheWrite: u.cacheWrite, cacheRead: u.cacheRead } };
}

/** One JSON line as an object, or undefined. */
export function parseLine(line: string): Record<string, any> | undefined {
  try {
    const v = JSON.parse(line) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : undefined;
  } catch {
    return undefined;
  }
}

export const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() !== "" ? v : undefined);
