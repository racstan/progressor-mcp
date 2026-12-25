// Finished goals kept out of the way: a goal that has been finished for a while has its plan file moved
// from `.progressor/goals/<id>.md` into one file per year, `.progressor/archive/<year>.md`. The Roadmap
// keeps its line for the goal, so history, stats and "waits on" still work; only the long plan file
// (Tasks, manual tests, Detours) moves. Reading a goal finds it in the archive (Project.plan), and any
// change to an archived goal brings it back into goals/ by itself.
//
// An archive file is plain text: a heading, then for each goal a marker line followed by the plan
// file's text exactly as it was, so nothing is lost and it can be read or moved back by hand.
//
//   <!-- archived goal: <id> | <when it was archived> -->
//   <the plan file>

import { ownText } from "./ownText.js";

export const ARCHIVE_DIR = "archive";

const MARKER = /^<!-- archived goal: ([^|\s]+) \| ([^>]*?) -->\r?$/;

export interface ArchivedGoal {
  id: string;
  /** When it was moved into the archive (ISO time). */
  archivedAt: string;
  /** The plan file's text as it was. */
  text: string;
}

export const archiveFileName = (year: number): string => `${year}.md`;
export const isArchiveFile = (name: string): boolean => /^\d{4}\.md$/.test(name);

/** Where a goal is in an archive file's text. */
export interface ArchivedPlace {
  id: string;
  archivedAt: string;
  /** Its plan file is the text from here... */
  start: number;
  /** ...up to here. */
  end: number;
}

/** Where each goal is in an archive file's text, in file order: small enough to keep, unlike the texts. */
export function indexArchive(text: string): ArchivedPlace[] {
  const found: ArchivedPlace[] = [];
  // the blank line written between goals is not part of the plan file
  const close = (end: number) => {
    const last = found.at(-1);
    if (last) last.end = Math.max(last.start, end);
  };
  for (let at = 0; at <= text.length; ) {
    const newline = text.indexOf("\n", at);
    const lineEnd = newline < 0 ? text.length : newline;
    const m = text.startsWith("<!-- archived goal: ", at) ? MARKER.exec(text.slice(at, lineEnd)) : null;
    if (m) {
      close(at - 1);
      const start = Math.min(lineEnd + 1, text.length);
      found.push({ id: ownText(m[1]!), archivedAt: ownText(m[2]!), start, end: start });
    }
    at = lineEnd + 1;
  }
  close(text.endsWith("\n\n") ? text.length - 1 : text.length);
  return found;
}

/** The goals in one archive file's text, in file order. */
export const parseArchive = (text: string): ArchivedGoal[] => indexArchive(text).map((p) => archivedAtPlace(text, p));

/** The goal at one place of an archive file's text. */
export const archivedAtPlace = (text: string, place: ArchivedPlace): ArchivedGoal => ({ id: place.id, archivedAt: place.archivedAt, text: text.slice(place.start, place.end) });

/** An archive file's text for these goals. */
export function formatArchive(year: number, goals: ArchivedGoal[]): string {
  const head = `# Archived goals ${year}\n\nFinished goals' plan files, moved here to keep the live plan small. Progressor reads them from here and moves one back when it changes.\n\n`;
  return head + goals.map((g) => `<!-- archived goal: ${g.id} | ${g.archivedAt} -->\n${g.text.endsWith("\n") ? g.text : `${g.text}\n`}\n`).join("");
}

/** The archive's goals with `goal` added (replacing an older copy of the same goal). */
export const withGoal = (goals: ArchivedGoal[], goal: ArchivedGoal): ArchivedGoal[] => [...goals.filter((g) => g.id !== goal.id), goal];
