/**
 * Project notes: points worth keeping that belong to no one Goal, each under one or more tags, so any
 * later chat can find them (find_notes). Kept in .progressor/notes.md:
 *
 *   # Notes
 *
 *   ## Tags
 *
 *   - buttons: How buttons look and behave ^tag-buttons
 *
 *   ## Notes
 *
 *   - Buttons use the accent colour ^k1
 *     - tags: buttons, ui
 *     - words: make the buttons green
 *     - goal: new-look
 *     - replaces: k0
 *     - added: 2027-01-02T10:00:00.000Z by AI
 *     - updated: 2027-01-02T10:00:00.000Z by AI
 *
 * `words` is the Developer's own words, kept apart from the AI's wording. The layout is the one plan
 * sync merges item by item (sync/merge.ts), so notes added on two computers are both kept.
 * A note that replaces another says which (`replaces`); the older one stays. A removed note leaves its
 * number behind (`removed`), so it is never given to another note and no link can point at the wrong one.
 * Nothing here is kept in memory: the file is parsed when asked for (memory rule s11).
 */
import { type Stamp, formatStamp, parseStamp } from "./dates.js";

export const NOTES_FILE = "notes.md";

export interface ProjectNote {
  /** Such as `k3`. */
  id: string;
  /** The note as the AI words it (or as the Developer typed it on the dashboard), one line. */
  text: string;
  tags: string[];
  /** The Developer's own words, one line. */
  words?: string;
  /** The Goal it is about, when there is one. */
  goal?: string;
  /** The older note this one replaces. */
  replaces?: string;
  added?: Stamp;
  updated?: Stamp;
}

/** What stays of a removed note: its number, and when it came and went. */
export interface RemovedNote {
  id: string;
  added?: Stamp;
  removed: Stamp;
}

export interface NotesData {
  notes: ProjectNote[];
  /** One line about a tag, for those that have one. */
  descriptions: Record<string, string>;
  removed?: RemovedNote[];
}

/** A note to save. */
export interface NewProjectNote {
  text: string;
  tags: string[];
  words?: string | undefined;
  goal?: string | undefined;
  replaces?: string | undefined;
}

/** What to change of a note: what is left out stays; empty words, goal or replaces removes it. */
export interface ProjectNoteChanges {
  text?: string | undefined;
  tags?: string[] | undefined;
  words?: string | undefined;
  goal?: string | undefined;
  replaces?: string | undefined;
}

const TAG_LENGTH = 40;
/** Text fields as one line. */
export const noteLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** A tag as it is stored: lowercase, words joined by dashes; "" when nothing is left. */
export const normaliseTag = (tag: string): string =>
  tag
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, TAG_LENGTH)
    .replace(/-+$/, "");

export const normaliseTags = (tags: string[]): string[] => [...new Set(tags.map(normaliseTag).filter(Boolean))];

const ITEM = /^[-*]\s+(.*?)\s*$/;
const DETAIL = /^\s+[-*]\s+([a-z]+)\s*:\s*(.*?)\s*$/;
const NOTE_ID = /^(.*?)\s+\^(k\d+)$/;
const TAG_ITEM = /^(.*?)\s*:\s*(.*?)(?:\s+\^tag-\S+)?$/;

const idNumber = (id: string) => Number(id.slice(1));

/** The notes in a notes file; a line written by hand without an ID gets the next free one. */
export function parseNotes(text: string): NotesData {
  const raw: { id?: string; text: string; details: Map<string, string> }[] = [];
  const descriptions: Record<string, string> = {};
  let section = "";
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("## ")) {
      section = line.slice(3).trim().toLowerCase();
      continue;
    }
    const item = ITEM.exec(line);
    if (item && section === "tags") {
      const m = TAG_ITEM.exec(item[1]!);
      const tag = m ? normaliseTag(m[1]!) : "";
      if (tag && m![2]) descriptions[tag] = m![2];
    } else if (item && section === "notes") {
      const id = NOTE_ID.exec(item[1]!);
      raw.push({ id: id?.[2], text: id ? id[1]! : item[1]!, details: new Map() });
    } else if (section === "notes") {
      const detail = DETAIL.exec(line);
      if (detail) raw.at(-1)?.details.set(detail[1]!, detail[2]!);
    }
  }
  let next = Math.max(0, ...raw.flatMap((n) => (n.id ? [idNumber(n.id)] : []))) + 1;
  const seen = new Set<string>();
  const notes: ProjectNote[] = [];
  const removed: RemovedNote[] = [];
  for (const n of raw) {
    const id = n.id && !seen.has(n.id) ? n.id : `k${next++}`;
    seen.add(id);
    const d = n.details;
    const added = parseStamp(d.get("added"));
    const updated = parseStamp(d.get("updated"));
    const gone = parseStamp(d.get("removed"));
    if (gone) {
      removed.push({ id, ...(added ? { added } : {}), removed: gone });
      continue;
    }
    notes.push({
      id,
      text: n.text,
      tags: normaliseTags((d.get("tags") ?? "").split(",")),
      ...(d.get("words") ? { words: d.get("words")! } : {}),
      ...(d.get("goal") ? { goal: d.get("goal")! } : {}),
      ...(d.get("replaces") ? { replaces: d.get("replaces")! } : {}),
      ...(added ? { added } : {}),
      ...(updated ? { updated } : {}),
    });
  }
  return { notes, descriptions, ...(removed.length ? { removed } : {}) };
}

export function formatNotes({ notes, descriptions, removed = [] }: NotesData): string {
  const tags = Object.keys(descriptions).sort();
  const note = (n: ProjectNote) =>
    [
      `- ${n.text} ^${n.id}`,
      ...(n.tags.length ? [`  - tags: ${n.tags.join(", ")}`] : []),
      ...(n.words ? [`  - words: ${n.words}`] : []),
      ...(n.goal ? [`  - goal: ${n.goal}`] : []),
      ...(n.replaces ? [`  - replaces: ${n.replaces}`] : []),
      ...(n.added ? [`  - added: ${formatStamp(n.added)}`] : []),
      ...(n.updated ? [`  - updated: ${formatStamp(n.updated)}`] : []),
    ].join("\n");
  const gone = (r: RemovedNote) =>
    [`- (removed) ^${r.id}`, ...(r.added ? [`  - added: ${formatStamp(r.added)}`] : []), `  - removed: ${formatStamp(r.removed)}`].join("\n");
  // in number order once any were removed, so each stays where its note was
  const items = removed.length
    ? [...notes.map((n) => ({ id: n.id, text: note(n) })), ...removed.map((r) => ({ id: r.id, text: gone(r) }))].sort((a, b) => idNumber(a.id) - idNumber(b.id)).map((i) => i.text)
    : notes.map(note);
  return [
    "# Notes",
    "",
    ...(tags.length ? ["## Tags", "", ...tags.map((t) => `- ${t}: ${descriptions[t]} ^tag-${t}`), ""] : []),
    ...(items.length ? ["## Notes", "", ...items, ""] : []),
  ].join("\n");
}

export function nextNoteId({ notes, removed = [] }: NotesData): string {
  return `k${Math.max(0, ...[...notes, ...removed].map((n) => idNumber(n.id))) + 1}`;
}

/** For each replaced note, the notes that replace it. A circle, which merging two computers can make, replaces nothing. */
export function replacedBy(notes: ProjectNote[]): Map<string, string[]> {
  const byId = new Map(notes.map((n) => [n.id, n]));
  const circles = (from: ProjectNote) => {
    const seen = new Set<string>();
    for (let at = byId.get(from.replaces!); at && !seen.has(at.id); at = byId.get(at.replaces ?? "")) {
      if (at === from) return true;
      seen.add(at.id);
    }
    return false;
  };
  const by = new Map<string, string[]>();
  for (const n of notes) if (n.replaces && byId.has(n.replaces) && !circles(n)) by.set(n.replaces, [...(by.get(n.replaces) ?? []), n.id]);
  return by;
}

/** The notes no other note replaces. */
export function currentNotes(notes: ProjectNote[]): ProjectNote[] {
  const by = replacedBy(notes);
  return by.size ? notes.filter((n) => !by.has(n.id)) : notes;
}

export interface TagCount {
  tag: string;
  count: number;
  description?: string;
}

/** A Task or decision filed under tags (planFile.ts), as find_notes and the Notes page list it. */
export interface TaggedItem {
  kind: "Task" | "decision";
  goal: string;
  goalTitle: string;
  id: string;
  /** The Task's title or the decision. */
  text: string;
  /** A Task's state, such as "done". */
  state?: string;
  tags: string[];
}

/** The tags in use on notes, Tasks and decisions, most used first; replaced notes count only when asked for. */
export function tagCounts({ notes, descriptions }: NotesData, items: { tags: string[] }[] = [], replaced = false): TagCount[] {
  const counts = new Map<string, number>();
  for (const n of [...(replaced ? notes : currentNotes(notes)), ...items]) for (const t of n.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts]
    .map(([tag, count]) => ({ tag, count, ...(descriptions[tag] ? { description: descriptions[tag] } : {}) }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** How many tags the line at the start of a chat names. */
const TAGS_SAID = 12;

/** The one line a chat starts with: the tags and how many notes each has, never the notes themselves. */
export function tagLine(data: NotesData, items: TaggedItem[] = []): string | undefined {
  const all = tagCounts(data, items);
  if (all.length === 0) return undefined;
  const more = all.length - TAGS_SAID;
  const said = all.slice(0, TAGS_SAID).map((t) => `${t.tag} (${t.count})`).join(", ");
  return `Notes by tag: ${said}${more > 0 ? `, and ${more} more ${more === 1 ? "tag" : "tags"}` : ""}. Open one with find_notes.`;
}

const singular = (word: string): string => (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);
const segments = (tag: string): string[] => tag.split("-").map(singular);

/** Whether two words differ by one letter added, left out or changed. */
function oneLetterApart(a: string, b: string): boolean {
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return Math.max(a.length, b.length) - i - j <= 1;
}

/** The existing tags a new one might repeat: one letter or a plural apart, or one made of the other's words. */
export function closeTags(tag: string, existing: string[]): string[] {
  if (existing.includes(tag)) return [];
  const mine = segments(tag);
  return existing.filter((other) => {
    const theirs = segments(other);
    const [few, many] = mine.length < theirs.length ? [mine, theirs] : [theirs, mine];
    return few.every((w) => many.includes(w)) || oneLetterApart(tag, other);
  });
}

/** One line for each tag just given that looks like one there already was; `advice` says what to do. */
export function closeTagLines(given: string[], existing: string[], advice = "use that one"): string[] {
  const known = [...existing];
  return normaliseTags(given).flatMap((tag) => {
    const like = closeTags(tag, known);
    known.push(tag);
    return like.length ? [`New tag "${tag}" is close to ${like.map((t) => `"${t}"`).join(", ")}: if they mean the same, ${advice}.`] : [];
  });
}
