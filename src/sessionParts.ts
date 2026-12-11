// The session-start text as parts, each with its own limit, fitted into Claude Code's budget by
// shortening the least important parts first, instead of cutting the tail. Hard rules are never
// shortened: they are kept when everything else has to give.

/** One block of the text. `rank` 0 is never shortened; higher ranks are shortened first. */
export interface Part {
  lines: string[];
  rank: number;
  /** The part in at most `room` characters (each line counts one more for its line break). */
  shrink?: (room: number) => string[];
  /** Set by fitParts when the part had to be shortened. */
  shortened?: boolean;
}

export const MORE = "more in get_status";

/** Characters the lines take, each with its line break. */
export const size = (lines: string[]) => lines.reduce((n, l) => n + l.length + 1, 0);

/**
 * `label: a; b; c` in at most `room` characters: the first `keep` items always, then as many as fit,
 * and `; N more in get_status` for the rest, which is kept even when nothing else fits. Nothing when there are no items.
 */
export function listLine(label: string, items: string[], room: number, keep = 0): string[] {
  if (items.length === 0) return [];
  const line = (shown: string[]) => {
    const more = items.length - shown.length;
    const tail = more > 0 ? `${shown.length > 0 ? "; " : ""}${more} ${MORE}` : "";
    return `${label}: ${shown.join("; ")}${tail}`;
  };
  if (line(items).length + 1 <= room) return [line(items)];
  const shown = items.slice(0, keep);
  for (const item of items.slice(keep)) {
    if (line([...shown, item]).length + 1 > room) break;
    shown.push(item);
  }
  // The pointer to the rest is kept even when nothing else fits: it takes a few characters.
  return [line(shown)];
}

/** A list part with its own cap, shortened further when the whole text needs room. */
export function listPart(label: string, items: string[], rank: number, cap: number, keep = 0): Part {
  return { lines: listLine(label, items, cap, keep), rank, shrink: (room) => listLine(label, items, Math.min(room, cap), keep) };
}

/** A heading and a block of text (Important context), cut short with a pointer to the rest when needed. */
export function textPart(title: string, text: string, rank: number): Part {
  const lines = [title, text];
  return {
    lines,
    rank,
    shrink: (room) => {
      const tail = `… (${MORE})`;
      const left = room - title.length - 1 - tail.length - 1;
      return left >= 40 ? [title, `${text.slice(0, left).trimEnd()}${tail}`] : [`${title} ${MORE}`];
    },
  };
}

/** Lines kept from the top while they fit, and a line saying the rest is in get_status. */
export function linesPart(lines: string[], rank: number): Part {
  return {
    lines,
    rank,
    shrink: (room) => {
      const kept: string[] = [];
      const more = `(${MORE})`;
      for (const l of lines) {
        if (size([...kept, l, more]) > room) break;
        kept.push(l);
      }
      return lines.length === 0 ? [] : [...kept, more];
    },
  };
}

export const fixed = (lines: string[]): Part => ({ lines, rank: 0 });

/**
 * The parts joined, in their order, in at most `budget` characters when that can be done without
 * shortening a rank-0 part: the highest ranks are shortened first, later parts before earlier ones.
 */
export function fitParts(parts: Part[], budget: number): string {
  const total = () => size(parts.flatMap((p) => p.lines)) - 1;
  const order = parts
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.rank > 0 && p.shrink)
    .sort((a, b) => b.p.rank - a.p.rank || b.i - a.i);
  for (const { p } of order) {
    const over = total() - budget;
    if (over <= 0) break;
    const own = size(p.lines);
    if (own === 0) continue;
    const next = p.shrink!(Math.max(0, own - over));
    if (next.join("\n") === p.lines.join("\n")) continue;
    p.lines = next;
    p.shortened = true;
  }
  return parts.flatMap((p) => p.lines).join("\n");
}
