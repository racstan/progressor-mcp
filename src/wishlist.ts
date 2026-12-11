/**
 * The Developer's wishlist: what they want from the project as a whole, apart from Goals and Tasks.
 * Kept in .progressor/wishlist.md as a checklist, one wish per line:
 *
 *   # Wishlist
 *
 *   - [ ] Dark mode on phones ^w1
 *   - [x] Export to PDF ^w2
 *
 * Only the Developer changes it, from the dashboard; the Agent reads it and may suggest Goals from it.
 */

export const WISHLIST_FILE = "wishlist.md";
const HEADING = "# Wishlist";

/** A file the Developer attached to a wish, kept in `.progressor/attachments/<wish>/`. */
export interface Attachment {
  /** The stored name, such as "1-logo.png" (never the name it came with). */
  file: string;
  /** The name it came with, such as "logo.png". */
  name: string;
  /** In bytes. */
  size: number;
  /** Where it is, from the project's folder with forward slashes: all the AI is given, never the contents. */
  path: string;
}

export interface Wish {
  /** Such as `w3`. */
  id: string;
  text: string;
  /** Ticked off by the Developer: they have what they wished for. */
  granted: boolean;
  /** Files attached to it; left out when there are none (read from the attachments folder, not the wishlist file). */
  attachments?: Attachment[];
}

const ITEM = /^\s*[-*]\s+(?:\[([ xX])\]\s+)?(.*?)\s*$/;
const ID = /^(.*?)\s+\^(w\d+)$/;

const idNumber = (id: string) => Number(id.slice(1));

/** The lines of a long wish after its first are written under it, indented, so they are never read as new wishes. */
const CONTINUATION = /^(?: {4}|\t)(.*)$/;
const INDENT = "    ";

/** The wishes in a wishlist file; a line written by hand without an ID gets the next free one. */
export function parseWishlist(text: string): Wish[] {
  const items: { id?: string; text: string; granted: boolean }[] = [];
  let blanks = 0; // blank lines since the last line of the current wish; kept only if more of that wish follows
  for (const line of text.split(/\r?\n/)) {
    const more = CONTINUATION.exec(line);
    const last = items[items.length - 1];
    if (more && last) {
      last.text += "\n".repeat(blanks + 1) + more[1]!.trimEnd();
      blanks = 0;
      continue;
    }
    if (line.trim() === "") {
      blanks++;
      continue;
    }
    blanks = 0;
    const m = ITEM.exec(line);
    if (!m || !m[2]) continue;
    const id = ID.exec(m[2]);
    items.push({ id: id?.[2], text: id ? id[1]! : m[2], granted: m[1] !== undefined && m[1] !== " " });
  }
  let next = Math.max(0, ...items.flatMap((w) => (w.id ? [idNumber(w.id)] : []))) + 1;
  const seen = new Set<string>();
  return items.map((w) => {
    // A repeated ID, from a line copied by hand, would make two wishes one; give the copy its own.
    const id = w.id && !seen.has(w.id) ? w.id : `w${next++}`;
    seen.add(id);
    return { id, text: w.text, granted: w.granted };
  });
}

export function formatWishlist(wishes: Wish[]): string {
  if (wishes.length === 0) return `${HEADING}\n`;
  const lines = wishes.flatMap((w) => {
    const [first = "", ...rest] = w.text.split("\n");
    return [`- [${w.granted ? "x" : " "}] ${first} ^${w.id}`, ...rest.map((l) => (l ? INDENT + l : ""))];
  });
  return `${HEADING}\n\n${lines.join("\n")}\n`;
}

/** The next wish's ID: one past the highest in use. */
export function nextWishId(wishes: Wish[]): string {
  return `w${Math.max(0, ...wishes.map((w) => idNumber(w.id))) + 1}`;
}

/** Whether this is a wish's ID (w1, w2, ...): the only kind that may be used to build a path. */
export const isWishId = (id: string): boolean => /^w\d+$/.test(id);

/** The most characters a wish may have: far more than anyone writes, so a runaway request cannot fill the plan. */
export const MAX_WISH_CHARS = 500_000;

/** A wish's words as one trimmed line, however long, or an error a person can act on. */
export function wishText(text: string): string {
  // Line breaks stay; a run of blank lines shrinks to one, and each line loses its trailing spaces.
  const kept = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!kept) throw new Error("Write the idea first.");
  if (kept.length > MAX_WISH_CHARS) throw new Error(`That idea is too long: keep it under ${MAX_WISH_CHARS.toLocaleString("en-US")} characters.`);
  return kept;
}
