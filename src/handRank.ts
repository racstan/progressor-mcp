// How manual tests are ranked: the ones marked "try now" first, then high, normal and low priority,
// and otherwise the order they came in. Pure, so it is tested; the tools, the plan and the dashboard share it.
import type { HandPriority } from "./planFile.js";

export interface Ranked {
  priority?: HandPriority | undefined;
  tryNow?: boolean | undefined;
}

const WEIGHT: Record<HandPriority, number> = { high: 0, normal: 1, low: 2 };

/** Negative when `a` should be tried before `b`; zero when they rank the same. */
export function compareRank(a: Ranked, b: Ranked): number {
  return Number(b.tryNow === true) - Number(a.tryNow === true) || WEIGHT[a.priority ?? "normal"] - WEIGHT[b.priority ?? "normal"];
}

/** The list in rank order; tests that rank the same keep their order. */
export function byRank<T extends Ranked>(list: readonly T[]): T[] {
  return list.map((item, at) => ({ item, at })).sort((x, y) => compareRank(x.item, y.item) || x.at - y.at).map((x) => x.item);
}

/** "high", "low" or "try now" as a short word for a line of text; empty for a normal test that is not highlighted. */
export function rankWords(r: Ranked): string {
  return [r.tryNow ? "try now" : "", r.priority === "high" ? "high priority" : r.priority === "low" ? "low priority" : ""].filter(Boolean).join(", ");
}
