// The archive (finished goals' plan files, one file per year) and the reports, merged for plan sync.
// Both hold things only ever added, so nothing in them is dropped because one side lacks it.
import { type ArchivedGoal, formatArchive, isArchiveFile, parseArchive } from "../archive.js";

type Files = Map<string, Buffer>;

export const isArchivePath = (rel: string): boolean => rel.startsWith("archive/") && isArchiveFile(rel.slice("archive/".length));

interface Entry extends ArchivedGoal {
  year: number;
}

function entries(files: Files): Map<string, Entry> {
  const all = new Map<string, Entry>();
  for (const [rel, data] of files) {
    if (!isArchivePath(rel)) continue;
    const year = Number(rel.slice(-7, -3));
    for (const g of parseArchive(data.toString("utf8").replace(/\r\n/g, "\n"))) {
      const had = all.get(g.id);
      if (!had || g.archivedAt > had.archivedAt) all.set(g.id, { ...g, year });
    }
  }
  return all;
}

export interface MergedArchive {
  /** The year files with these goals left out. */
  files: (live: (id: string) => boolean) => Files;
  has: (id: string) => boolean;
  /** Goals archived with different texts on the two sides: the one that lost. */
  clashes: { id: string; kept: "ours" | "theirs"; lost: string }[];
}

/** Every goal archived on either side; the later one when both have it with different texts. */
export function mergeArchives(base: Files, ours: Files, theirs: Files, prefer?: (rel: string) => "ours" | "theirs" | undefined): MergedArchive {
  const [b, o, t] = [entries(base), entries(ours), entries(theirs)];
  const merged = new Map<string, Entry>();
  const clashes: MergedArchive["clashes"] = [];
  for (const id of new Set([...t.keys(), ...o.keys()])) {
    const [mine, other] = [o.get(id), t.get(id)];
    if (!mine || !other) {
      merged.set(id, (mine ?? other)!);
      continue;
    }
    const later = mine.archivedAt > other.archivedAt ? "ours" : "theirs";
    const was = b.get(id)?.text;
    const kept = mine.text === other.text ? later : mine.text === was ? "theirs" : other.text === was ? "ours" : (prefer?.(`archive/${other.year}.md`) ?? later);
    merged.set(id, kept === "ours" ? mine : other);
    if (mine.text !== other.text && mine.text !== was && other.text !== was) clashes.push({ id, kept, lost: (kept === "ours" ? other : mine).text });
  }
  return {
    has: (id) => merged.has(id),
    clashes,
    files: (live) => {
      const years = new Map<number, Entry[]>();
      for (const e of merged.values()) if (!live(e.id)) years.set(e.year, [...(years.get(e.year) ?? []), e]);
      const out: Files = new Map();
      for (const [year, list] of years) {
        const rel = `archive/${year}.md`;
        // a side that already holds exactly these keeps its own text, so two computers never keep reordering it
        const holds = (files: Files): Buffer | undefined => {
          const data = files.get(rel);
          const have = data && parseArchive(data.toString("utf8").replace(/\r\n/g, "\n"));
          return have && have.length === list.length && list.every((e) => have.some((h) => h.id === e.id && h.archivedAt === e.archivedAt && h.text === e.text)) ? data : undefined;
        };
        list.sort((x, y) => x.archivedAt.localeCompare(y.archivedAt) || x.id.localeCompare(y.id));
        out.set(rel, holds(theirs) ?? holds(ours) ?? Buffer.from(formatArchive(year, list), "utf8"));
      }
      return out;
    },
  };
}

/**
 * Ours with new names for the reports and handoffs that only share a name with a different one of
 * theirs: each computer calls a goal's next report r1, r2..., so two written apart have one name.
 */
export function renameNew(base: Files, ours: Files, theirs: Files): Files {
  const out: Files = new Map();
  const taken = new Set([...base.keys(), ...ours.keys(), ...theirs.keys()]);
  for (const [rel, data] of ours) {
    const other = theirs.get(rel);
    const m = /^(reports\/[^/]+\/r)(\d+)\.md$/.exec(rel);
    if (!other || base.has(rel) || data.equals(other) || !(m || rel.startsWith("handoffs/"))) {
      out.set(rel, data);
      continue;
    }
    let n = m ? Number(m[2]) + 1 : 2;
    const name = () => (m ? `${m[1]}${n}.md` : rel.replace(/\.md$/, `-${n}.md`));
    while (taken.has(name())) n++;
    taken.add(name());
    out.set(name(), data);
  }
  return out;
}
