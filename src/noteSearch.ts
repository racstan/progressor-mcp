// What find_notes answers: the tags, the notes under some tags, or a search through project notes, Goal
// notes, decisions and rules of every Goal, finished and archived ones too. The answer is capped, and says
// how many more there are. Goals are read one at a time and only what matches is kept (memory rule s11).
import { type ProjectNote, type TaggedItem, currentNotes, normaliseTags, replacedBy, tagCounts } from "./notes.js";
import type { Project } from "./project.js";
import type { StandingInstruction } from "./roadmap.js";

/** The most entries, and characters, one answer holds. */
const MOST = 20;
const MOST_CHARS = 7000;
/** The longest one entry may be; longer text is cut. */
const ENTRY_CHARS = 600;
const MOST_TAGS = 60;

const cut = (text: string) => (text.length > ENTRY_CHARS ? `${text.slice(0, ENTRY_CHARS).trimEnd()}…` : text);

/** One note as an answer shows it; `all` is every note, for the links between them. */
const noteShown = (all: ProjectNote[]) => {
  const by = replacedBy(all);
  const there = new Set(all.map((n) => n.id));
  return (n: ProjectNote): string => {
    const about = [
      ...(n.replaces ? [`replaces ${n.replaces}${there.has(n.replaces) ? "" : ", removed"}`] : []),
      ...(n.words ? [`Developer's words: ${n.words}`] : []),
      ...(n.goal ? [`goal: ${n.goal}`] : []),
    ].join("; ");
    const newer = by.get(n.id);
    return `${n.id} [${n.tags.join(", ")}]${newer ? ` (replaced by ${newer.join(", ")})` : ""} ${cut(n.text)}${about ? ` (${cut(about)})` : ""}`;
  };
};

export const itemEntry = (i: TaggedItem): string =>
  `${i.goal} ${i.id} ${i.kind === "Task" ? `Task (${i.state})` : "Decision"} [${i.tags.join(", ")}]: ${cut(i.text)}`;

/** One thing that can be found: how it is shown, and what is searched. */
interface Entry {
  shown: string;
  words: string;
}

type Rule = Pick<StandingInstruction, "id" | "text" | "tags"> & { hard?: boolean };

/** Project notes first, newest first, then each Goal's notes and decisions, then the rules. */
function entries(project: Project, notes: ProjectNote[], shown: (n: ProjectNote) => string, rules: Rule[], tagged: { items: TaggedItem[]; rules: Rule[] } | undefined): (() => Entry[])[] {
  const roadmap = project.roadmap();
  const ofNotes = () => [...notes].reverse().map((n) => ({ shown: shown(n), words: `${n.text} ${n.words ?? ""} ${n.tags.join(" ")} ${n.goal ?? ""}` }));
  // with tags, only what is filed under them
  if (tagged) {
    // a topic's rules come first, and in full: they are to be followed
    const ofTopic = () => tagged.rules.map((r) => ({ shown: `${r.hard ? "HARD RULE" : "rule"} ${r.id} [${r.tags!.join(", ")}]: ${r.text}`, words: `${r.text} ${r.tags!.join(" ")}` }));
    return [ofTopic, ofNotes, () => tagged.items.map((i) => ({ shown: itemEntry(i), words: `${i.text} ${i.goalTitle} ${i.tags.join(" ")}` }))];
  }
  const ofGoals = roadmap.goals.map((g) => () => {
    try {
      const plan = project.plan(g.id);
      return [
        ...plan.notes.map((n) => ({ shown: `${g.id} ${n.id}${n.resolved ? " (dealt with)" : ""}: ${cut(n.text)}`, words: `${n.text} ${g.title}` })),
        ...plan.decisions.map((d) => ({ shown: `${g.id} ${d.id}: ${cut(d.text)}`, words: `${d.text} ${g.title}` })),
      ];
    } catch {
      return []; // a Goal whose plan file can't be read has nothing to find
    }
  });
  const ofRules = () => [...rules, ...roadmap.standingInstructions].map((r) => ({ shown: `rule ${r.id}: ${cut(r.text)}`, words: r.text }));
  return [ofNotes, ...ofGoals, ofRules];
}

/** The words searched for; a plural also finds the singular. */
const queryWords = (query: string): string[] =>
  query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));

function capped(found: string[], skip: number, hint: string): string[] {
  const shown: string[] = [];
  let chars = 0;
  for (const line of found.slice(skip)) {
    if (shown.length >= MOST || (shown.length > 0 && chars + line.length > MOST_CHARS)) break;
    shown.push(line);
    chars += line.length;
  }
  const more = found.length - skip - shown.length;
  if (more > 0) shown.push(`…and ${more} more (skip: ${skip + shown.length} to see them; ${hint}).`);
  return shown;
}

export interface FindNotes {
  tags?: string[] | undefined;
  query?: string | undefined;
  skip?: number | undefined;
  /** Replaced notes too. */
  replaced?: boolean | undefined;
}

/** find_notes's answer. `rules` are those for every project, searched with this one's; `topics`: rules by topic is on. */
export function findNotes(project: Project, { tags, query, skip = 0, replaced = false }: FindNotes, rules: Rule[], topics = false): string {
  const data = project.projectNotes();
  const wanted = normaliseTags(tags ?? []);
  const words = queryWords(query ?? "");
  const topicRules = topics ? [...rules, ...project.roadmap().standingInstructions].filter((r) => r.tags?.length) : [];
  if (wanted.length === 0 && words.length === 0) {
    const all = tagCounts(data, [...project.taggedItems(), ...topicRules.map((r) => ({ tags: r.tags! }))], replaced);
    if (all.length === 0) return "No project notes yet. Save an important point with save_note and tags.";
    return [
      `Tags (${all.length}); open them with tags, or search with query:`,
      ...all.slice(0, MOST_TAGS).map((t) => `- ${t.tag} (${t.count})${t.description ? `: ${t.description}` : ""}`),
      ...(all.length > MOST_TAGS ? [`…and ${all.length - MOST_TAGS} more tags.`] : []),
    ].join("\n");
  }
  // With tags, only their notes: the one with the most of them first, then the newest.
  const hits = (n: ProjectNote) => n.tags.filter((t) => wanted.includes(t)).length;
  const kept = replaced ? data.notes : currentNotes(data.notes);
  const notes = wanted.length ? kept.filter((n) => hits(n) > 0).sort((a, b) => hits(a) - hits(b)) : kept;
  const under = (t: string[]) => t.some((x) => wanted.includes(x));
  const tagged = wanted.length ? { items: project.taggedItems().filter((i) => under(i.tags)), rules: topicRules.filter((r) => under(r.tags!)) } : undefined;
  if (tagged && notes.length === 0 && tagged.items.length === 0 && tagged.rules.length === 0) return `Nothing is tagged ${wanted.join(" or ")}. Call find_notes with nothing to see the tags.`;
  const every: string[] = [];
  const some: { shown: string; score: number }[] = [];
  for (const part of entries(project, notes, noteShown(data.notes), rules, tagged)) {
    for (const e of part()) {
      const text = e.words.toLowerCase();
      const score = words.filter((w) => text.includes(w)).length;
      if (score === words.length) every.push(e.shown);
      else if (score > 0 && every.length === 0) some.push({ shown: e.shown, score });
    }
  }
  const hint = "narrow it with tags or a query";
  if (every.length > 0) return capped(every, skip, hint).join("\n");
  if (some.length === 0) return "Nothing found.";
  const ranked = some.sort((a, b) => b.score - a.score).map((s) => s.shown);
  return ["No entry has every word; these have some:", ...capped(ranked, skip, hint)].join("\n");
}
