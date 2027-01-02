/**
 * Merging two versions of a plan, goal by goal and step by step (plan sync).
 *
 * A plan file is split into sections (at `## ` headings) and each section into blocks (a `- ` item with
 * its indented lines). Each unit is merged three ways against the version both sides last agreed on, so
 * two computers that changed different goals or steps both keep their changes. Where both changed the
 * same unit, the newer one is kept and the other is reported as a conflict so it is not lost silently.
 * Pure text in, text out: nothing here touches git or the disk.
 */

export interface MergeConflict {
  /** The section's title (`Tasks`), or "" for the text above the first `## ` heading. */
  section: string;
  /** The block's ID (`t1`), its first line when it has none, or "" for a whole section or file. */
  id: string;
  kept: "ours" | "theirs";
  /** The text of the version that lost; "" when the other side deleted it. */
  lost: string;
  /** The loser was added to the plan, so there is nothing to bring back. */
  copied?: boolean;
  /** A goal whose name or outcome was changed on both sides, with the wording that lost (keep both). */
  goal?: { id: string; title: string; outcome: string };
}

export interface MergeOptions {
  /** When the caller's version of the file last changed (ms since 1970); breaks ties when no block carries a time. */
  oursTime?: number;
  theirsTime?: number;
  /** Which side wins a clash whatever the times (one computer is the main one); unset: the newer. */
  prefer?: "ours" | "theirs";
  /** Keep both: what lost is added beside what won, under these computers' names. */
  both?: { ours: string; theirs: string; freeText?: boolean };
}

/** What one file's merge collects as it goes. */
interface Merging {
  opts: MergeOptions;
  conflicts: MergeConflict[];
  /** Every ID number taken in any of the three versions. */
  used: Set<string>;
}

interface Block {
  key: string;
  id: string;
  lines: string[];
}

interface Section {
  /** The `## ` line, or undefined for the header above the first heading. */
  heading: string | undefined;
  /** Lines between the heading and the first item (or all of the body when there are no items). */
  pre: string[];
  blocks: Block[];
  /** Blank lines that end the section (for the last section, the file's final newline). */
  tail: string[];
}

const ITEM = /^- /;
const ID_AT_END = /\^([A-Za-z0-9_-]+)\s*$/;
const TIME_LINE = /^\s+- [^:\n]+:\s*(\d{4}-\d{2}-\d{2}T[0-9:.]+(?:Z|[+-]\d{2}:?\d{2})?)/;
const blank = (line: string): boolean => /^\s*$/.test(line);

function splitBody(body: string[], heading: string | undefined): Section {
  let end = body.length;
  while (end > 0 && blank(body[end - 1]!)) end--;
  const tail = body.slice(end);
  const used = body.slice(0, end);
  const starts: number[] = [];
  used.forEach((line, i) => {
    if (ITEM.test(line)) starts.push(i);
  });
  const pre = used.slice(0, starts[0] ?? used.length);
  const seen = new Map<string, number>();
  const blocks: Block[] = starts.map((s, i) => {
    const lines = used.slice(s, starts[i + 1] ?? used.length);
    const first = lines[0]!;
    const found = ID_AT_END.exec(first)?.[1];
    const id = found ?? first;
    let key = found ? `id:${found}` : `line:${first}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n > 1) key += `#${n}`;
    return { key, id, lines };
  });
  return { heading, pre, blocks, tail };
}

function parse(text: string): Section[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const sections: Section[] = [];
  let heading: string | undefined;
  let body: string[] = [];
  const flush = (): void => {
    sections.push(splitBody(body, heading));
  };
  for (const line of lines) {
    if (line.startsWith("## ")) {
      flush();
      heading = line;
      body = [];
    } else {
      body.push(line);
    }
  }
  flush();
  return sections;
}

function sectionLines(s: Section): string[] {
  return [...(s.heading === undefined ? [] : [s.heading]), ...s.pre, ...s.blocks.flatMap((b) => b.lines), ...s.tail];
}

function serialise(sections: Section[]): string {
  return sections.flatMap(sectionLines).join("\n");
}

const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** The latest time written on a `  - key: <ISO time>` line, in ms; undefined when there is none. */
function latestTime(lines: string[]): number | undefined {
  let best: number | undefined;
  for (const line of lines) {
    const m = TIME_LINE.exec(line);
    if (!m) continue;
    const t = Date.parse(m[1]!);
    if (!Number.isNaN(t) && (best === undefined || t > best)) best = t;
  }
  return best;
}

function newer(o: string[], t: string[], opts: MergeOptions): "ours" | "theirs" {
  if (opts.prefer) return opts.prefer;
  const ot = latestTime(o);
  const tt = latestTime(t);
  if (ot !== undefined && tt === undefined) return "ours";
  if (ot === undefined && tt !== undefined) return "theirs";
  if (ot !== undefined && tt !== undefined && ot !== tt) return ot > tt ? "ours" : "theirs";
  if (opts.oursTime !== undefined && opts.theirsTime !== undefined && opts.oursTime !== opts.theirsTime) {
    return opts.theirsTime > opts.oursTime ? "theirs" : "ours";
  }
  return "ours";
}

/** Three-way merge of one chunk of lines; `base` undefined means nobody had it before. */
function mergeLines(base: string[] | undefined, o: string[], t: string[], opts: MergeOptions, onConflict?: (kept: "ours" | "theirs", lost: string[]) => void): string[] {
  if (same(o, t)) return o;
  if (base && same(o, base)) return t;
  if (base && same(t, base)) return o;
  const kept = newer(o, t, opts);
  onConflict?.(kept, kept === "ours" ? t : o);
  return kept === "ours" ? o : t;
}

interface Item<V> {
  key: string;
  val: V;
}

/**
 * Merge two ordered lists of keyed units against a base. Ours' order wins; a unit only theirs has goes
 * right after the unit that precedes it in theirs.
 */
function mergeOrdered<V>(
  base: Item<V>[],
  ours: Item<V>[],
  theirs: Item<V>[],
  eq: (a: V, b: V) => boolean,
  both: (b: V | undefined, o: V, t: V) => V,
  oneSideChanged: (key: string, kept: "ours" | "theirs") => void,
): Item<V>[] {
  const bm = new Map(base.map((i) => [i.key, i.val]));
  const om = new Map(ours.map((i) => [i.key, i.val]));
  const tm = new Map(theirs.map((i) => [i.key, i.val]));
  const result: Item<V>[] = [];
  for (const o of ours) {
    const t = tm.get(o.key);
    const b = bm.get(o.key);
    if (t === undefined) {
      if (b !== undefined && eq(o.val, b)) continue; // deleted by theirs, unchanged here
      if (b !== undefined) oneSideChanged(o.key, "ours"); // deleted by theirs, changed here
      result.push(o);
    } else if (eq(o.val, t)) result.push(o);
    else if (b !== undefined && eq(o.val, b)) result.push({ key: o.key, val: t });
    else if (b !== undefined && eq(t, b)) result.push(o);
    else result.push({ key: o.key, val: both(b, o.val, t) });
  }
  theirs.forEach((t, i) => {
    if (om.has(t.key)) return;
    const b = bm.get(t.key);
    if (b !== undefined) {
      if (eq(t.val, b)) return; // deleted by ours, unchanged there
      oneSideChanged(t.key, "theirs");
    }
    let at = 0;
    for (let j = i - 1; j >= 0 && at === 0; j--) {
      const idx = result.findIndex((r) => r.key === theirs[j]!.key);
      if (idx >= 0) at = idx + 1;
    }
    result.splice(at, 0, t);
  });
  return result;
}

const nameOf = (s: Section): string => (s.heading === undefined ? "" : s.heading.replace(/^##\s+/, "").trim());
const EMPTY = (heading: string | undefined): Section => ({ heading, pre: [], blocks: [], tail: [] });

const NUMBERED = /^([a-z]+)(\d+)$/;
const GOAL_LINK = /\]\(goals\//;

/** The next number for an ID like `t3` that no version has, taken from then on. */
function nextFree(used: Set<string>, id: string): string {
  const m = NUMBERED.exec(id)!;
  let n = Number(m[2]) + 1;
  while (used.has(`${m[1]}${n}`)) n++;
  used.add(`${m[1]}${n}`);
  return `${m[1]}${n}`;
}

const titleOf = (line: string): string => line.replace(/^- (\[.\] )?/, "").replace(/\s*\^[A-Za-z0-9_-]+\s*$/, "");
/** What a person wrote of an item: its first line and its summary or outcome, not its status or times. */
const wording = (lines: string[]): string => [titleOf(lines[0]!), ...lines.filter((l) => /^ {2}- (summary|outcome):/.test(l)).map((l) => l.trim())].join("\n");

/** The loser as a new item of its own: not under way, whatever it was. */
function copyOf(b: Block, id: string, from: string): Block {
  const started = b.lines[0]!.startsWith("- [/]");
  const marker = /^- (\[.\] )?/.exec(b.lines[0]!)![0].replace("[/]", "[ ]");
  const rest = b.lines.slice(1).filter((l) => !(started && /^ {2}- (state|timing since):/.test(l)));
  while (rest.length && blank(rest.at(-1)!)) rest.pop();
  return { key: `id:${id}`, id, lines: [`${marker}${titleOf(b.lines[0]!)} (from ${from}) ^${id}`, ...rest] };
}

/** The winner's lines with, under the other computer's name, those only the loser has. */
function withOthers(kept: string[], lost: string[], from: string): string[] {
  const extra = lost.filter((l) => !blank(l) && !kept.includes(l));
  if (!extra.length) return kept;
  let end = kept.length;
  while (end > 0 && blank(kept[end - 1]!)) end--;
  return [...kept.slice(0, end), ...(end ? [""] : []), `From ${from}:`, ...extra, ...kept.slice(end)];
}

function mergeSection(base: Section | undefined, o: Section, t: Section, m: Merging): Section {
  const { opts, conflicts } = m;
  const name = nameOf(o);
  const b = base ?? EMPTY(o.heading);
  const loserName = (kept: "ours" | "theirs") => (kept === "ours" ? opts.both!.theirs : opts.both!.ours);
  let other: { kept: "ours" | "theirs"; lost: string[] } | undefined;
  let pre = mergeLines(b.pre, o.pre, t.pre, opts, (kept, lost) => {
    other = { kept, lost };
    conflicts.push({ section: name, id: "(intro)", kept, lost: lost.join("\n") });
  });
  if (other && opts.both?.freeText) {
    pre = withOthers(pre, other.lost, loserName(other.kept));
    conflicts.at(-1)!.copied = true;
  }
  const copies: { after: string; block: Block }[] = [];
  /** Keep both, for one item: the block to keep, with what lost noted or set aside to be added after it. */
  const keepBoth = (before: Block | undefined, winner: Block, loser: Block, conflict: MergeConflict): Block => {
    if (!opts.both) return winner;
    const from = loserName(conflict.kept);
    const goal = GOAL_LINK.test(winner.lines[0]!) || name === "Goals";
    if (wording(winner.lines) === wording(loser.lines)) return winner;
    if (goal) {
      if (before) {
        const title = titleOf(loser.lines[0]!);
        const outcome = loser.lines.map((l) => /^ {2}- outcome:\s*(.*)$/.exec(l)?.[1]).find(Boolean) ?? "";
        conflict.goal = { id: winner.id, title: /^\[(.*)\]\(goals\/[^)]*\)$/.exec(title)?.[1] ?? title, outcome };
      }
      return winner;
    }
    if (!NUMBERED.test(winner.id)) {
      if (!opts.both.freeText) return winner;
      conflict.copied = true;
      return { ...winner, lines: withOthers(winner.lines, loser.lines, from) };
    }
    conflict.copied = true;
    const copy = copyOf(loser, winner.id, from);
    // copied before (by a computer that had no record of it): not again
    if (![...o.blocks, ...t.blocks].some((x) => wording(x.lines) === wording(copy.lines))) copies.push({ after: winner.key, block: copyOf(loser, nextFree(m.used, winner.id), from) });
    return winner;
  };
  const tail = mergeLines(b.tail, o.tail, t.tail, opts);
  const blocks = mergeOrdered<Block>(
    b.blocks.map((x) => ({ key: x.key, val: x })),
    o.blocks.map((x) => ({ key: x.key, val: x })),
    t.blocks.map((x) => ({ key: x.key, val: x })),
    (x, y) => same(x.lines, y.lines),
    (before, x, y) => {
      const kept = newer(x.lines, y.lines, opts);
      const [winner, loser] = kept === "ours" ? [x, y] : [y, x];
      const conflict: MergeConflict = { section: name, id: x.id, kept, lost: loser.lines.join("\n") };
      conflicts.push(conflict);
      return keepBoth(before, winner, loser, conflict);
    },
    (key, kept) => {
      const src = (kept === "ours" ? o : t).blocks.find((x) => x.key === key)!;
      conflicts.push({ section: name, id: src.id, kept, lost: "" });
    },
  ).map((i) => i.val);
  for (const c of copies) blocks.splice(blocks.findIndex((x) => x.key === c.after) + 1, 0, c.block);
  return { heading: o.heading, pre, blocks, tail };
}

/** Every ID in these texts, without the `^`. */
const idsIn = (lines: string[]): Set<string> => new Set((lines.join("\n").match(/\^[a-z]+\d+/g) ?? []).map((id) => id.slice(1)));

const addedAt = (b: Block): string | undefined => b.lines.map((l) => /^ {2}- added:\s*(\S+)/.exec(l)?.[1]).find(Boolean);

type Placed = Block & { section?: string };

/** The one of `others` that is the same item as each of `items`, by when they were added, whatever their numbers are now. */
function pairUp(items: Placed[], others: Placed[]): Map<Placed, Placed> {
  const pairs = new Map<Placed, Placed>();
  const taken = new Set<Placed>();
  const title = (b: Block) => b.lines[0]!.replace(/^- \[.\] /, "").replace(ID_AT_END, "").trim();
  const free = (list: Placed[], x: Placed, used: (b: Placed) => boolean) => list.filter((b) => !used(b) && b.section === x.section && addedAt(b) === addedAt(x));
  const pass = (pick: (x: Placed, found: Placed[]) => Placed | undefined): void => {
    for (const x of items) {
      if (pairs.has(x) || !addedAt(x)) continue;
      const y = pick(x, free(others, x, (b) => taken.has(b)));
      if (!y) continue;
      pairs.set(x, y);
      taken.add(y);
    }
  };
  // several added at once have one time, so the wording is looked at first
  pass((x, found) => found.find((y) => y.key === x.key && title(y) === title(x)) ?? found.find((y) => title(y) === title(x)));
  pass((x, found) => found.find((y) => y.key === x.key));
  pass((x, found) => (found.length === 1 && free(items, x, (b) => pairs.has(b)).length === 1 ? found[0] : undefined));
  return pairs;
}

/**
 * Ours, and the version both had, with theirs' IDs: each computer gives a new Task the next number, so two
 * Tasks added apart are both t3, and one of them got another number on whichever computer merged them first.
 * Items are told apart by when they were added. Theirs keeps its IDs, as other computers may already have them.
 */
function renumber(base: string | undefined, ours: string, ts: Section[]): { base: string | undefined; ours: string } {
  const all = (list: Section[]): Placed[] =>
    list.filter((s) => s.heading?.trim() !== "## Goals").flatMap((s) => s.blocks.filter((b) => NUMBERED.test(b.id) && !GOAL_LINK.test(b.lines[0]!)).map((b) => ({ ...b, section: s.heading?.trim() })));
  const [bs, os] = [parse(base ?? ""), parse(ours)];
  const [was, mine, theirs] = [all(bs), all(os), all(ts)];
  const used = idsIn([...bs, ...os, ...ts].flatMap(sectionLines));
  // a note's `replaces` line and a decision's `task` line name another item without the ^, so they are rewritten too; the same words elsewhere are not
  const change = (text: string, ids: Map<string, string>) =>
    ids.size
      ? text
          .replace(/\^([a-z]+\d+)(?![A-Za-z0-9_-])/g, (whole, id: string) => (ids.has(id) ? `^${ids.get(id)}` : whole))
          .replace(/^( {2}- (?:replaces: (?=k)|task: (?=t)))([kt]\d+)(?=\r?$)/gm, (whole, line: string, id: string) => (ids.has(id) ? `${line}${ids.get(id)}` : whole))
      : text;

  const pairs = pairUp(mine, theirs);
  const taken = new Set([...pairs.values()].map((t) => t.id));
  const oursNow = new Map<string, string>();
  for (const o of mine) {
    const same = pairs.get(o);
    const there = theirs.find((t) => t.id === o.id);
    const [at, other] = [addedAt(o), there && addedAt(there)];
    if (same) {
      if (same.id !== o.id) oursNow.set(o.id, same.id);
    } else if (there && (taken.has(o.id) || (at && other && at !== other && there.section === o.section))) oursNow.set(o.id, nextFree(used, o.id));
  }

  const [toOurs, toTheirs] = [pairUp(was, mine), pairUp(was, theirs)];
  const wasNow = new Map<string, string>();
  for (const b of was) {
    const o = toOurs.get(b);
    const to = toTheirs.get(b)?.id ?? (o && (oursNow.get(o.id) ?? o.id));
    if (to) {
      if (to !== b.id) wasNow.set(b.id, to);
      continue;
    }
    // gone on both sides: its number may be another item's now
    const at = addedAt(b);
    const others = [...mine.filter((x) => (oursNow.get(x.id) ?? x.id) === b.id), ...theirs.filter((x) => x.id === b.id)];
    if (at && others.some((x) => addedAt(x) && addedAt(x) !== at)) wasNow.set(b.id, nextFree(used, b.id));
  }
  return { base: base === undefined ? undefined : change(base, wasNow), ours: change(ours, oursNow) };
}

/**
 * Merge one plan file (roadmap.md, a goal's file, wishlist.md, notes.md or context.md). `base` is the version both
 * sides last agreed on; without one, only blocks both sides have and differ on are conflicts.
 */
export function mergePlanFile(base: string | undefined, ours: string, theirs: string, opts: MergeOptions = {}): { text: string; conflicts: MergeConflict[] } {
  const conflicts: MergeConflict[] = [];
  const ts = parse(theirs);
  const named = renumber(base, ours, ts);
  const bs = named.base === undefined ? [] : parse(named.base);
  const os = parse(named.ours);
  const m: Merging = { opts, conflicts, used: idsIn([...bs, ...os, ...ts].flatMap(sectionLines)) };
  const header = mergeSection(bs[0], os[0]!, ts[0]!, m);
  const sectionItems = (list: Section[]): Item<Section>[] => list.slice(1).map((s) => ({ key: s.heading!.trim(), val: s }));
  const rest = mergeOrdered<Section>(
    sectionItems(bs),
    sectionItems(os),
    sectionItems(ts),
    (x, y) => same(sectionLines(x), sectionLines(y)),
    (b, x, y) => mergeSection(b, x, y, m),
    (key, kept) => conflicts.push({ section: key.replace(/^##\s+/, "").trim(), id: "", kept, lost: "" }),
  ).map((i) => i.val);
  return { text: serialise([header, ...rest]), conflicts };
}

export interface FolderTimes {
  oursTimes?: Map<string, number>;
  theirsTimes?: Map<string, number>;
  /** How each file's clashes are settled. */
  each?: (file: string) => MergeOptions;
}

/** Merge every plan file in a project's plan folder, keyed by path inside it (`roadmap.md`, `goals/x.md`). */
export function mergePlanFolder(
  base: Map<string, string>,
  ours: Map<string, string>,
  theirs: Map<string, string>,
  times: FolderTimes = {},
): { files: Map<string, string>; conflicts: (MergeConflict & { file: string })[] } {
  const files = new Map<string, string>();
  const conflicts: (MergeConflict & { file: string })[] = [];
  const paths = new Set([...ours.keys(), ...theirs.keys()]);
  for (const file of [...paths].sort()) {
    const b = base.get(file);
    const o = ours.get(file);
    const t = theirs.get(file);
    if (o !== undefined && t !== undefined) {
      const r = mergePlanFile(b, o, t, { ...times.each?.(file), oursTime: times.oursTimes?.get(file), theirsTime: times.theirsTimes?.get(file) });
      files.set(file, r.text);
      for (const c of r.conflicts) conflicts.push({ file, ...c });
      continue;
    }
    const only = (o ?? t)!;
    const kept = o !== undefined ? "ours" : "theirs";
    if (b === undefined) files.set(file, only); // added on one side
    else if (b.replace(/\r\n/g, "\n") === only.replace(/\r\n/g, "\n")) continue; // deleted on one side, unchanged on the other
    else {
      files.set(file, only); // deleted on one side, changed on the other: keep it
      conflicts.push({ file, section: "", id: "", kept, lost: "" });
    }
  }
  return { files, conflicts };
}

/**
 * A plan file with one unit's text put in place of what it has now: an item by its ID (or first line),
 * or the text above a section's first item (`(intro)`). An item that is gone is added to its section.
 * `was` is what stood there, "" when nothing did.
 */
export function replaceUnit(text: string, section: string, id: string, next: string): { text: string; was: string } {
  const sections = parse(text);
  let s = sections.find((x) => nameOf(x) === section);
  if (!s) {
    const last = sections.at(-1)!;
    if (last.tail.length < 1) last.tail = [""];
    s = { heading: `## ${section}`, pre: [""], blocks: [], tail: [""] };
    sections.push(s);
  }
  const lines = next.split("\n");
  let was = "";
  if (id === "(intro)") {
    was = s.pre.join("\n");
    s.pre = lines;
  } else {
    const i = s.blocks.findIndex((b) => b.id === id);
    if (i >= 0) {
      was = s.blocks[i]!.lines.join("\n");
      s.blocks[i] = { ...s.blocks[i]!, lines };
    } else s.blocks.push({ key: `id:${id}`, id, lines });
  }
  return { text: serialise(sections), was };
}
