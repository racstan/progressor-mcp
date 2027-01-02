// The project's tagged notes on the dashboard (notes.ts). The AI keeps them; the Developer may add, reword
// or remove one, and the AI hears of it. While the feature is off these answer as if there were no page.
//   GET  /api/projects/:id/notes                 the notes, and the tags with counts and descriptions
//   POST /api/projects/:id/notes                 {text, tags, words?, goal?} adds one
//   POST /api/projects/:id/notes/:note           {text?, tags?, words?, goal?} changes it
//   POST /api/projects/:id/notes/:note/delete    removes it
import { featureOn } from "../../features.js";
import { type NotesData, type ProjectNote, type TagCount, type TaggedItem, tagCounts } from "../../notes.js";
import { PROJECT_TALK, type Project } from "../../project.js";
import { readSettings } from "../../settings.js";
import type { FeatureRoute, RouteContext } from "../routes.js";

export interface NotesView {
  notes: ProjectNote[];
  tags: TagCount[];
  /** The Tasks and decisions filed under tags, shown when a tag is chosen. */
  tagged: TaggedItem[];
}

export const notesView = (data: NotesData, tagged: TaggedItem[]): NotesView => ({ notes: data.notes, tags: tagCounts(data, tagged), tagged });

function projectOf(ctx: RouteContext): Project {
  const project = ctx.project(ctx.match[1]!);
  if (!project) throw new Error("No such project on the dashboard.");
  if (!featureOn(readSettings(ctx.settingsFile, project.root).features, "taggedNotes")) throw new Error("No Notes page while Tagged notes is switched off in Settings › Features.");
  return project;
}

const quote = (text: string) => `"${text.length > 120 ? `${text.slice(0, 120).trimEnd()}…` : text}"`;

/** The fields of a note as sent; each is left out when not sent. */
function fields(body: Record<string, unknown>) {
  const { text, tags, words, goal } = body;
  for (const [name, value] of Object.entries({ text, words, goal })) if (value !== undefined && typeof value !== "string") throw new Error(`The ${name} must be text.`);
  if (tags !== undefined && !(Array.isArray(tags) && tags.every((t) => typeof t === "string"))) throw new Error("The tags must be a list of words.");
  return { text: text as string | undefined, tags: tags as string[] | undefined, words: words as string | undefined, goal: goal as string | undefined };
}

export const projectNoteRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/projects\/([^/]+)\/notes$/,
    handle(ctx) {
      const project = projectOf(ctx);
      ctx.json(200, notesView(project.projectNotes(), project.taggedItems()));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/projects\/([^/]+)\/notes$/,
    header: "project-notes",
    async handle(ctx) {
      const body = await ctx.body();
      if (!body) return;
      const { text, tags, words, goal } = fields(body);
      const project = projectOf(ctx);
      const note = await project.transactionAsync("Added a note", () => {
        const added = project.saveProjectNotes([{ text: text ?? "", tags: tags ?? [], words, goal }])[0]!;
        project.sendMessage(PROJECT_TALK, `On the dashboard I added note ${added.id} [${added.tags.join(", ")}]: ${quote(added.text)}. Follow it where it applies.`);
        return added;
      });
      ctx.json(200, { note });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/projects\/([^/]+)\/notes\/([^/]+)\/delete$/,
    header: "project-notes",
    async handle(ctx) {
      if (!(await ctx.body())) return;
      const project = projectOf(ctx);
      const id = ctx.match[2]!;
      await project.transactionAsync("Removed a note", () => {
        const old = project.projectNotes().notes.find((n) => n.id === id);
        if (!old) throw new Error(`No note ${id} among the project notes.`);
        project.updateProjectNote(id, { text: "" });
        project.sendMessage(PROJECT_TALK, `On the dashboard I removed note ${id}: ${quote(old.text)}. It no longer holds.`);
      });
      ctx.json(200, { deleted: id });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/projects\/([^/]+)\/notes\/([^/]+)$/,
    header: "project-notes",
    async handle(ctx) {
      const body = await ctx.body();
      if (!body) return;
      const changes = fields(body);
      if (changes.text !== undefined && !changes.text.trim()) throw new Error("Write the note first; to remove it, use Remove.");
      const project = projectOf(ctx);
      const note = await project.transactionAsync("Changed a note", () => {
        const changed = project.updateProjectNote(ctx.match[2]!, changes)!;
        project.sendMessage(PROJECT_TALK, `On the dashboard I changed note ${changed.id} [${changed.tags.join(", ")}] to: ${quote(changed.text)}.`);
        return changed;
      });
      ctx.json(200, { note });
    },
  },
];
