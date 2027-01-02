// Rules and context for everything: the Developer's lasting rules that hold in all their projects
// and anywhere the AI uses Progressor on this computer ("in all my projects, ..."), and two short texts
// of background: about this computer (setup facts) and about the Developer and how they work. They
// live in one file for the user beside the project list (`~/.progressor/global.json`, or next to the
// file PROGRESSOR_REGISTRY names), not in any project's .progressor/, so the same ones hold
// everywhere. The server's instructions (sent when an app connects), get_status (and get_status with for_helper) show
// them before a project's own rules, even in a folder with no plan yet.
//
// Global rules have IDs g1, g2... (project rules are s1, s2...) and a hard flag like a project's
// Project rules. The file is read fresh each time; writes are whole-file, temp file then
// rename, under the same hold on the folder as the settings (lock.ts).
import { normaliseTags } from "./notes.js";
import { inFull, topicLine } from "./ruleTopics.js";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { defaultRegistryFile } from "./dashboard/registry.js";
import { queueGlobalNotice } from "./globalNotice.js";
import { withLock } from "./lock.js";
import { MAX_CONTEXT_LENGTH } from "./project.js";
import { hardFirst } from "./roadmap.js";

export interface GlobalRule {
  /** g1, g2...: never given out again while a higher one exists. */
  id: string;
  text: string;
  /** A hard rule must never be broken; any other is a preference. */
  hard: boolean;
  /** With it, the rule is the subagent limit in every project: at most this many subagents at once. */
  helpersAtOnce?: number;
  /** Its topics (ruleTopics.ts). */
  tags?: string[];
}

/** The two parts of the context for everything. */
export type ContextPart = "computer" | "me";
export const CONTEXT_PARTS: ContextPart[] = ["computer", "me"];
/** Each part's heading, as the AI and the Developer read it. */
export const PART_TITLE: Record<ContextPart, string> = { computer: "About this computer", me: "About me and how I work" };

export interface GlobalNotes {
  /** In the order they were added; show them with hardFirst. */
  rules: GlobalRule[];
  /** Setup facts: the operating system, tools, where CI runs, hardware. Empty when there are none. */
  computer: string;
  /** The Developer's preferences and how they work. Empty when there are none. */
  me: string;
}

const EMPTY = (): GlobalNotes => ({ rules: [], computer: "", me: "" });

/** `global.json` next to the project list. */
export function globalFileFor(registryFile: string): string {
  return join(dirname(registryFile), "global.json");
}

export const defaultGlobalFile = () => globalFileFor(defaultRegistryFile());

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const RULE_ID = /^g(\d+)$/;

/** The rules and context for everything; none when the file is missing or unreadable. */
export function readGlobal(file = defaultGlobalFile()): GlobalNotes {
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as { rules?: unknown; computer?: unknown; me?: unknown };
    const rules = Array.isArray(data.rules)
      ? data.rules
          .filter((r): r is GlobalRule => typeof r?.id === "string" && RULE_ID.test(r.id) && typeof r?.text === "string" && r.text.trim() !== "")
          .map((r) => ({
            id: r.id,
            text: oneLine(r.text),
            hard: r.hard === true,
            ...(Number.isInteger(r.helpersAtOnce) && r.helpersAtOnce! > 0 ? { helpersAtOnce: r.helpersAtOnce } : {}),
            ...(Array.isArray(r.tags) && r.tags.length ? { tags: normaliseTags(r.tags.filter((t) => typeof t === "string")) } : {}),
          }))
      : [];
    const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    return { rules, computer: text(data.computer), me: text(data.me) };
  } catch {
    return EMPTY();
  }
}

function write(file: string, notes: GlobalNotes): void {
  mkdirSync(dirname(file), { recursive: true });
  const text = `${JSON.stringify(notes, null, 2)}\n`;
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  try {
    renameSync(tmp, file);
  } catch {
    writeFileSync(file, text);
  }
}

/**
 * Reads, changes and saves the file while holding the folder's lock, then tells the projects with an
 * AI chat running what changed (globalNotice.ts), in the words `said` gives for the result.
 */
function change<T>(file: string, body: (notes: GlobalNotes) => T, said: (result: T) => string | undefined): T {
  const result = withLock(dirname(file), () => {
    const notes = readGlobal(file);
    const result = body(notes);
    write(file, notes);
    return result;
  });
  const what = said(result);
  if (what) queueGlobalNotice(file, what);
  return result;
}

/** A rule's text as a notice quotes it, cut short when long. */
const quoted = (text: string) => `"${text.length > 100 ? `${text.slice(0, 100).trimEnd()}…` : text}"`;

/** Adds a rule for everything. */
export function addGlobalRule(file: string, text: string, hard = false, helpersAtOnce?: number, tags: string[] = []): GlobalRule {
  const clean = oneLine(text);
  if (!clean) throw new Error("Write the rule first.");
  return change(file, (notes) => {
    const top = Math.max(0, ...notes.rules.map((r) => Number(RULE_ID.exec(r.id)![1])));
    const rule: GlobalRule = { id: `g${top + 1}`, text: clean, hard, ...(helpersAtOnce && helpersAtOnce > 0 ? { helpersAtOnce } : {}), ...(normaliseTags(tags).length ? { tags: normaliseTags(tags) } : {}) };
    notes.rules.push(rule);
    return rule;
  }, (r) => `added ${r.hard ? "HARD RULE " : ""}${r.id} ${quoted(r.text)}`);
}

/**
 * Rewords a rule for everything, or makes it hard (or a preference again); an empty text removes
 * it, and then undefined is given back.
 */
export function updateGlobalRule(file: string, id: string, changes: { text?: string; hard?: boolean; helpersAtOnce?: number; tags?: string[] }): GlobalRule | undefined {
  const key = id.trim().toLowerCase();
  let before: GlobalRule | undefined;
  return change(file, (notes) => {
    const at = notes.rules.findIndex((r) => r.id === key);
    if (at < 0) throw new Error(`No Global rule ${id}. The IDs (g1, g2...) are in get_status.`);
    if (changes.text !== undefined && !oneLine(changes.text)) {
      notes.rules.splice(at, 1);
      return undefined;
    }
    const rule = notes.rules[at]!;
    before = { ...rule };
    if (changes.text !== undefined) rule.text = oneLine(changes.text);
    if (changes.hard !== undefined) rule.hard = changes.hard;
    if (changes.helpersAtOnce !== undefined) {
      if (changes.helpersAtOnce > 0) rule.helpersAtOnce = changes.helpersAtOnce;
      else delete rule.helpersAtOnce;
    }
    if (changes.tags !== undefined) {
      if (normaliseTags(changes.tags).length) rule.tags = normaliseTags(changes.tags);
      else delete rule.tags;
    }
    return { ...rule };
  }, (r) => {
    if (!r) return `removed ${key}`;
    const said = [
      ...(r.text !== before?.text ? [`changed ${r.id} to ${quoted(r.text)}`] : []),
      ...(r.hard !== before?.hard ? [r.hard ? `made ${r.id} a HARD RULE` : `made ${r.id} a preference`] : []),
      ...(r.helpersAtOnce !== before?.helpersAtOnce ? [r.helpersAtOnce ? `set ${r.id}'s subagent limit to ${r.helpersAtOnce}` : `took away ${r.id}'s subagent limit`] : []),
    ];
    return said.length > 0 ? said.join(", ") : undefined;
  });
}

/** Replaces one part of the context for everything; an empty text clears it. Gives the text saved. */
export function setGlobalContext(file: string, part: ContextPart, text: string): string {
  if (!CONTEXT_PARTS.includes(part)) throw new Error(`Say which part: ${CONTEXT_PARTS.map((p) => `"${p}"`).join(" or ")}.`);
  const context = text.trim();
  if (context.length > MAX_CONTEXT_LENGTH)
    throw new Error(`"${PART_TITLE[part]}" is too long: ${context.length} characters, and the limit is ${MAX_CONTEXT_LENGTH}. Make it shorter.`);
  return change(file, (notes) => {
    notes[part] = context;
    return context;
  }, (saved) => `${saved ? "changed" : "cleared"} "${PART_TITLE[part]}"`);
}

/** A global rule as the AI reads it in a list: `g1 text`, or `HARD RULE g2: text`. */
export const globalRuleText = (r: GlobalRule) =>
  (r.hard ? `HARD RULE ${r.id}: ${r.text}` : `${r.id} ${r.text}`) + (r.helpersAtOnce ? ` (limit: at most ${r.helpersAtOnce} subagents at once)` : "");

const RULES_HEADING = (hard: boolean) =>
  `Global rules (the Developer's: they apply in every project and anywhere you use Progressor on this computer${hard ? "; a HARD RULE must never be broken" : ""}):`;

/** The two context parts that have text, each under its heading. */
export function contextLines(notes: GlobalNotes, cut?: number): string[] {
  return CONTEXT_PARTS.flatMap((part) => {
    const text = notes[part];
    if (!text) return [];
    const shown = cut !== undefined && text.length > cut ? `${text.slice(0, cut).trimEnd()}… (get_status with for_helper has all of it)` : text;
    return [`${PART_TITLE[part]} (for everything):`, shown];
  });
}

/** A rule's words for comparing: case, spaces and punctuation don't count. */
const ruleWords = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** A project's rules without those that say the same as a rule for everything, so each is listed once. */
export function notEverywhere<T extends { text: string }>(rules: T[], notes: GlobalNotes | undefined): T[] {
  const everywhere = new Set((notes?.rules ?? []).map((r) => ruleWords(r.text)));
  return everywhere.size === 0 ? rules : rules.filter((r) => !everywhere.has(ruleWords(r.text)));
}

/** What get_status shows of the rules and context for everything, before a project's own; nothing when there are none. */
export function globalStatusLines(notes: GlobalNotes | undefined, topics = false): string[] {
  if (!notes) return [];
  const rules = hardFirst(inFull(notes.rules, topics));
  return [
    ...(rules.length > 0 ? [RULES_HEADING(rules.some((r) => r.hard)), ...rules.map((r) => `- ${globalRuleText(r)}`)] : []),
    ...contextLines(notes),
  ];
}

/** How many rules that are not hard the server's instructions list before saying how many more there are. */
export const INSTRUCTION_RULES = 10;
/** How much of each context part the server's instructions quote. */
export const INSTRUCTION_CONTEXT = 600;

/**
 * The rules and context for everything as the server's instructions end with them, sent when an app
 * connects, so they hold even in a folder with no plan: every hard rule, the others up to
 * INSTRUCTION_RULES, and each context part up to INSTRUCTION_CONTEXT characters. Empty when there are none.
 */
export function globalInstructions(notes: GlobalNotes, topics = false): string {
  const full = inFull(notes.rules, topics);
  const hard = full.filter((r) => r.hard);
  const other = full.filter((r) => !r.hard);
  const byTopic = topicLine(notes.rules, topics);
  const shown = other.slice(0, INSTRUCTION_RULES);
  const more = other.length - shown.length;
  const lines = [
    ...(full.length > 0 ? [RULES_HEADING(hard.length > 0), ...[...hard, ...shown].map((r) => `- ${globalRuleText(r)}`)] : []),
    ...(more > 0 ? [`- and ${more} more; get_status with for_helper lists them all.`] : []),
    ...(byTopic ? [byTopic] : []),
    ...contextLines(notes, INSTRUCTION_CONTEXT),
  ];
  return lines.join("\n");
}
