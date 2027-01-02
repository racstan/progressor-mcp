// decisions: decisions and notes. One register function so the area can be switched on or off (feature-toggles).
import { topicsOn } from "../ruleTopics.js";
import { readSettings } from "../settings.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { type Note } from "../planFile.js";
import { type Goal } from "../roadmap.js";
import type { Project } from "../project.js";
import { readGlobal } from "../globalRules.js";
import { type ProjectNote, closeTagLines, currentNotes, normaliseTags } from "../notes.js";
import { findNotes } from "../noteSearch.js";
import { goalId, otherProject, heldGoal, flag, tagsInput } from "./inputs.js";
import { featuresOn, switched } from "./switched.js";
import type { ToolContext } from "./index.js";

export function registerDecisionsTools(server: McpServer, ctx: ToolContext): void {
  const { project, doneIn, respondIn, settingsFile, globalFile } = ctx;
  const taggedOn = featuresOn(project, settingsFile, "taggedNotes");

  const decisionShape = {
    goal: heldGoal,
    id: z.string().optional().describe("A decision's ID ('c2') to change; leave out to add one."),
    text: z.string().describe("The decision, in one line; with id, empty removes it."),
    project: otherProject,
  };
  const decisionTool = server.registerTool(
    "save_decision",
    {
      title: "Save decision",
      description:
        "Record a choice made for any Goal, such as 'old models get thinking on/off only', so it survives context compression (get_status shows it as c1, c2...). With id: reword it, or remove it with an empty text. Not for lasting rules (save_standing_instruction) or project background (update_context).",
      inputSchema: decisionShape,
    },
    (args) => {
      const { goal, id, text, project: wanted } = args;
      const { tags } = args as { tags?: string[] };
      return respondIn(wanted, (p) => {
        const before = tags?.length ? p.tagsInUse() : [];
        const hinted = (said: string) => [said, ...closeTagLines(tags ?? [], before)].join("\n");
        if (id) {
          const d = p.updateDecision(id, text, goal, tags);
          const said = d ? hinted(`Changed decision ${d.id}: ${d.text}`) : `Removed decision ${id}.`;
          return p === project ? said : doneIn(p, said);
        }
        if (!text.trim()) throw new Error("Write the decision first.");
        const d = p.addDecision(text, goal, undefined, tags);
        return doneIn(p, hinted(`Saved decision ${d.id} in Goal ${goal ?? p.claimedGoal()?.id}: ${d.text}`));
      });
    },
  );
  switched(decisionTool, taggedOn, () => z.strictObject({ ...decisionShape, tags: tagsInput }));

  /** A save_note call for the project's tagged notes (notes.ts): several at once, one to change, or tag descriptions. */
  const saveProjectNote = (p: Project, args: SaveNote): string => {
    const { goal, id, text, resolved, tags, words, replaces, tag_descriptions: describe, notes } = args;
    if (id && /^n\d+$/i.test(id.trim())) throw new Error("Goal notes take no tags; save a project note (leave out id) instead.");
    if (resolved !== undefined) throw new Error("A project note can't be marked dealt with; reword it, or remove it with an empty text.");
    if (notes && (id || text !== undefined || tags || words !== undefined || replaces !== undefined || goal)) throw new Error("With notes, put each note's text, tags, words, goal and replaces inside it.");
    const existing = p.tagsInUse();
    const close = (saved: ProjectNote[]) =>
      closeTagLines(saved.flatMap((n) => n.tags), existing, "move the note there (save_note with id and tags)");
    const line = (n: ProjectNote) => `note ${n.id} [${n.tags.join(", ")}]${n.replaces ? `, replacing ${n.replaces}` : ""}: ${n.text}`;
    if (id) {
      const old = p.projectNotes().notes.find((n) => n.id === id.trim().toLowerCase())?.replaces;
      const n = p.updateProjectNote(id, { text, tags, words, goal, replaces }, describe);
      if (n) return [`Changed ${line(n)}`, ...close([n])].join("\n");
      const back = old && currentNotes(p.projectNotes().notes).some((x) => x.id === old);
      return `Removed note ${id}.${back ? ` ${old} is current again.` : ""}`;
    }
    if (!notes && text === undefined && !tags && words === undefined && !replaces) {
      const described = normaliseTags(Object.keys(describe ?? {}));
      if (described.length === 0) throw new Error("Write the note first.");
      p.saveProjectNotes([], describe);
      return `Described: ${described.join(", ")}.`;
    }
    const wanted = (notes ?? [{ text, tags, words, goal, replaces }]).map((n) => ({ ...n, text: n.text ?? "", tags: n.tags ?? [] }));
    if (wanted.length === 0) throw new Error("Write the note first.");
    const saved = p.saveProjectNotes(wanted, describe);
    const said = saved.length === 1 ? `Saved ${line(saved[0]!)}` : `Saved ${saved.length} notes: ${saved.map((n) => n.id).join(", ")}.`;
    return [said, ...close(saved)].join("\n");
  };

  // save_note as it is listed and checked while tagged notes are off, and with them on. Off is how it was before.
  const noteShape = {
    goal: goalId.describe("The Goal it belongs to."),
    id: z.string().optional().describe("A note's ID ('n2') to change; leave out to add one."),
    text: z.string().optional().describe("What you spotted, in one line; with id, new wording (empty removes it)."),
    resolved: flag().optional().describe("With id: true once dealt with, false to reopen."),
    project: otherProject,
  };
  const tagList = z.array(z.string());
  const taggedShape = z.strictObject({
    ...noteShape,
    goal: goalId.optional().describe("Its Goal; not needed with tags."),
    id: z.string().optional().describe("A note to change ('n2'; 'k2' for a project note)."),
    tags: tagList.optional().describe("Makes a project note. Short; reuse existing ones."),
    words: z.string().optional().describe("The Developer's own words."),
    replaces: z.string().optional().describe("The project note ('k3') this one replaces."),
    tag_descriptions: z.record(z.string(), z.string()).optional().describe("About a new tag: {tag: line}."),
    notes: z
      .array(z.strictObject({ text: z.string(), tags: tagList.optional(), words: z.string().optional(), goal: z.string().optional(), replaces: z.string().optional() }))
      .optional()
      .describe("Several project notes at once."),
  });
  const TAGGED_DESCRIPTION =
    "Note something for later. With goal: a Goal's note, such as a bug found in cleanup. With tags: a project note, an important point any later chat finds with find_notes. " +
    "With id: reword, remove with an empty text, or resolve a Goal note. Not for a choice (save_decision).";
  const saveNote = server.registerTool(
    "save_note",
    {
      title: "Save note",
      description:
        "Note something that belongs to any Goal to deal with later, such as a bug found during cleanup; get_status shows held Goals' open notes. With id: resolve it (resolved: true), reopen it (false), reword it, or remove it with an empty text. Not for a choice made (save_decision).",
      inputSchema: noteShape,
    },
    (args) =>
      respondIn((args as SaveNote).project, (p) => {
        const { goal, id, text, resolved, tags, words, tag_descriptions, notes } = args as SaveNote;
        if (taggedOn() && (tags || notes || tag_descriptions || words !== undefined || (args as SaveNote).replaces !== undefined || /^k\d+$/i.test(id?.trim() ?? "") || (!goal && !id))) {
          const said = saveProjectNote(p, args as SaveNote);
          return doneIn(p, said);
        }
        if (!goal) throw new Error("Say which Goal the note belongs to (goal).");
        if (id) {
          const n = p.updateNote(goal, id, { text, resolved });
          const said = n ? `${resolved === true ? "Resolved" : resolved === false ? "Reopened" : "Changed"} note ${n.id}: ${n.text}` : `Removed note ${id}.`;
          return p === project ? said : doneIn(p, said);
        }
        if (!text?.trim()) throw new Error("Write the note first.");
        if (resolved !== undefined) throw new Error("A new note is open; resolve it later with its id.");
        const n = p.addNote(goal, text);
        return doneIn(p, `Saved note ${n.id} in Goal ${goal}: ${n.text}`);
      }),
  );
  switched(saveNote, taggedOn, () => taggedShape, TAGGED_DESCRIPTION);

  server.registerTool(
    "find_notes",
    {
      title: "Find notes",
      description: "With nothing: the tags of project notes. tags: their notes. query: searches notes, decisions and rules of every Goal, finished ones too.",
      inputSchema: {
        tags: tagList.optional(),
        query: z.string().optional(),
        skip: z.number().int().min(0).optional().describe("To see the rest."),
        replaced: flag().optional().describe("Replaced notes too."),
        project: otherProject,
      },
    },
    ({ project: wanted, ...what }) => respondIn(wanted, (p) => findNotes(p, what, readGlobal(globalFile).rules, topicsOn(readSettings(settingsFile, p.root).features))),
  );
}

interface SaveNote {
  goal?: string;
  id?: string;
  text?: string;
  resolved?: boolean;
  project?: string;
  tags?: string[];
  words?: string;
  replaces?: string;
  tag_descriptions?: Record<string, string>;
  notes?: { text: string; tags?: string[]; words?: string; goal?: string; replaces?: string }[];
}
