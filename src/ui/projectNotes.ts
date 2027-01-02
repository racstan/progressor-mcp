// The words and the sorting of the Notes page, apart from the page itself so they can be tested.
import { type ProjectNote, type TaggedItem, currentNotes } from "../notes.js";

export const NOTES_INTRO = "Important points about this project, under tags. Your AI keeps them and finds them again in later chats.";
export const NOTES_EMPTY = "No notes yet. Your AI adds one when something is worth keeping, and you can add one too.";
export const NOTES_NONE_MATCH = "No note matches that.";

/** What was typed in the Tags box, as a list. */
export const typedTags = (text: string): string[] => text.split(",").map((t) => t.trim()).filter(Boolean);

/**
 * The notes to list, newest first: those under any chosen tag (all of them when none is chosen) that
 * hold every word searched for, in the note, the Developer's words, its tags or its Goal's name. Notes
 * that a newer one replaced are left out unless asked for.
 */
export function shownNotes(notes: ProjectNote[], tags: string[], query: string, goalTitle: (id: string) => string | undefined, replaced = false): ProjectNote[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (replaced ? notes : currentNotes(notes))
    .filter((n) => tags.length === 0 || n.tags.some((t) => tags.includes(t)))
    .filter((n) => {
      const text = [n.text, n.words ?? "", n.tags.join(" "), n.goal ? (goalTitle(n.goal) ?? n.goal) : ""].join(" ").toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .reverse();
}

/** The Tasks and decisions under any chosen tag that hold every word searched for; none while no tag is chosen. */
export function shownTagged(items: TaggedItem[], tags: string[], query: string): TaggedItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((i) => i.tags.some((t) => tags.includes(t)) && words.every((w) => `${i.text} ${i.tags.join(" ")} ${i.goalTitle}`.toLowerCase().includes(w)));
}

/** Whether the tag list is open: as last left, else open on a wide window and closed on a phone. */
export const tagsOpen = (stored: string | undefined, phone: boolean): boolean => (stored === undefined ? !phone : stored === "open");
