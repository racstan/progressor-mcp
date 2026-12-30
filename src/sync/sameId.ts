// Two computers that each added a goal with the same ID made two goals, not one (plan sync): ours gets
// the next free ID, with everything filed under it, and theirs keeps the ID others may already have.
import { ROADMAP_FILE } from "../project.js";
import { goalsOf } from "./match.js";

type Files = Map<string, Buffer>;

/** Folders in a plan named after a goal. Attachments are filed under an idea, not a goal. */
export const GOAL_FOLDERS = ["reports", "pictures"];

const text = (files: Files, rel: string) => files.get(rel)?.toString("utf8") ?? "";

/** Whether each line is under `## Goals`: ideas and rules also have numbers, which the merge gives out anew itself. */
function underGoals(lines: string[]): boolean[] {
  let inside = false;
  return lines.map((line) => {
    if (line.startsWith("## ")) inside = line.trim() === "## Goals";
    return inside;
  });
}

const goalLines = (roadmap: string): string => {
  const lines = roadmap.split("\n");
  const inside = underGoals(lines);
  return lines.filter((_, i) => inside[i]).join("\n");
};

function freeId(id: string, used: Set<string>): string {
  for (let n = 2; ; n++) {
    const next = `${id.slice(0, 44)}-${n}`;
    if (!used.has(next)) return next;
  }
}

/** A path inside the plan with a goal's new ID, when it is filed under one that changed. */
function moved(rel: string, ids: Map<string, string>): string {
  const parts = rel.split("/");
  const file = /^(.+)\.md$/.exec(parts[1] ?? "")?.[1];
  if (parts.length === 2 && (parts[0] === "goals" || parts[0] === "talk") && file && ids.has(file)) return `${parts[0]}/${ids.get(file)}.md`;
  if (parts.length > 2 && GOAL_FOLDERS.includes(parts[0]!) && ids.has(parts[1]!)) return [parts[0], ids.get(parts[1]!), ...parts.slice(2)].join("/");
  return rel;
}

/** The Roadmap with a goal's line and file link, and what names it in `waits on` and `bundles`, under the new ID. */
function rewrite(roadmap: string, ids: Map<string, string>): string {
  const lines = roadmap.split("\n");
  const inside = underGoals(lines);
  return lines
    .map((line, i) => {
      if (!inside[i]) return line;
      if (/^- \[.\] /.test(line)) {
        const id = / \^([A-Za-z0-9_-]+)\s*$/.exec(line)?.[1];
        const to = id && ids.get(id);
        return to ? line.replace(`](goals/${id}.md)`, `](goals/${to}.md)`).replace(/\^[A-Za-z0-9_-]+(\s*)$/, `^${to}$1`) : line;
      }
      const list = /^( {2}- (?:waits on|bundles):)(.*?)(\r?)$/.exec(line);
      // a goal of another project is written project/goal, so only a whole name between commas is this one
      return list ? list[1] + list[2]!.split(",").map((v) => v.replace(v.trim(), ids.get(v.trim()) ?? v.trim())).join(",") + list[3] : line;
    })
    .join("\n");
}

/** An ID without the number it got when another goal had it too (`login-2`). */
const stem = (id: string): string => id.replace(/-\d+$/, "");

function renamed(files: Files, ids: Map<string, string>): Files {
  if (!ids.size) return files;
  const out: Files = new Map();
  for (const [rel, data] of files) out.set(moved(rel, ids), rel === ROADMAP_FILE ? Buffer.from(rewrite(data.toString("utf8"), ids), "utf8") : data);
  return out;
}

/**
 * Ours, with a new ID for each goal that both added apart under one ID (told by when each was added), and
 * theirs' ID for one that already got another there; and the version both had, under the same IDs as ours.
 */
export function renameSameIds(base: Files, ours: Files, theirs: Files): { base: Files; files: Files; ids: Map<string, string> } {
  const [b, o, t] = [base, ours, theirs].map((f) => goalsOf(goalLines(text(f, ROADMAP_FILE)))) as [Map<string, string>, Map<string, string>, Map<string, string>];
  const ids = new Map<string, string>();
  const used = new Set([...b.keys(), ...o.keys(), ...t.keys()]);
  for (const files of [base, ours, theirs]) for (const rel of files.keys()) used.add(rel.split("/")[1]?.replace(/\.md$/, "") ?? "");
  /** The ID a goal has in theirs, when it is another one there. */
  const there = (id: string, at: string): string | undefined => {
    if (!at || t.get(id) === at) return undefined;
    const found = [...t].filter(([other, when]) => when === at && stem(other) === stem(id) && o.get(other) !== at);
    return found.length === 1 ? found[0]![0] : undefined;
  };
  for (const [id, at] of o) {
    const to = there(id, at);
    if (to && (!o.has(to) || (o.get(to) && o.get(to) !== t.get(to)))) {
      ids.set(id, to);
      continue;
    }
    const other = t.get(id);
    if (!at || !other || at === other || (b.has(id) && b.get(id) !== at)) continue;
    const next = freeId(id, used);
    used.add(next);
    ids.set(id, next);
  }
  // a goal that had to make room for one that took its ID
  for (const id of new Set(ids.values())) if (o.has(id) && !ids.has(id)) ids.set(id, freeId(id, used));
  const was = new Map([...ids].filter(([id]) => b.has(id) && b.get(id) === o.get(id)));
  for (const [id, at] of b) {
    const to = o.has(id) ? undefined : there(id, at);
    if (to && !b.has(to)) was.set(id, to);
  }
  return { base: renamed(base, was), files: renamed(ours, ids), ids };
}
