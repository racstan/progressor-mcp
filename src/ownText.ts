// Small texts that stay in memory for long (memory rule s11). V8 makes a piece cut out of a string (a title
// out of a plan file, by a regular expression, slice or split) point into the whole string, so one kept
// title keeps its whole file. What is kept for long is therefore kept as copies of its own.

/** Shorter pieces are copied by V8 itself. */
const POINTS_FROM = 13;

/** The same text in memory of its own. */
export const ownText = (s: string): string => (s.length < POINTS_FROM ? s : Buffer.from(s, "utf16le").toString("utf16le"));

/** The same lists and plain objects with every text in memory of its own; anything else (a Set, a Date) is left as it is. */
export function ownTexts<T>(value: T): T {
  if (typeof value === "string") return ownText(value) as T;
  if (Array.isArray(value)) return value.map(ownTexts) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, ownTexts(v)])) as T;
  return value;
}
