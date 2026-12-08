// Finished goals kept out of the way: a goal that has been finished for a while has its plan file moved
// from `.progressor/goals/<id>.md` into one file per year, `.progressor/archive/<year>.md`. The Roadmap
// keeps its line for the goal, so history, stats and "waits on" still work; only the long plan file
// (steps, hand tests, side trips) moves. Reading a goal finds it in the archive (Project.plan), and any
// change to an archived goal brings it back into goals/ by itself.
//
// An archive file is plain text: a heading, then for each goal a marker line followed by the plan
// file's text exactly as it was, so nothing is lost and it can be read or moved back by hand.
//
//   <!-- archived goal: <id> | <when it was archived> -->
//   <the plan file>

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

/** The goals in one archive file's text, in file order. */
export function parseArchive(text: string): ArchivedGoal[] {
  const found: ArchivedGoal[] = [];
  let current: { id: string; archivedAt: string; lines: string[] } | undefined;
  const close = () => {
    if (!current) return;
    // the blank line written between goals is not part of the plan file
    const body = current.lines.join("\n").replace(/\n\n$/, "\n");
    found.push({ id: current.id, archivedAt: current.archivedAt, text: body });
  };
  for (const line of text.split("\n")) {
    const m = MARKER.exec(line);
    if (m) {
      close();
      current = { id: m[1]!, archivedAt: m[2]!, lines: [] };
    } else current?.lines.push(line);
  }
  close();
  return found;
}

/** An archive file's text for these goals. */
export function formatArchive(year: number, goals: ArchivedGoal[]): string {
  const head = `# Archived goals ${year}\n\nFinished goals' plan files, moved here to keep the live plan small. Progressor reads them from here and moves one back when it changes.\n\n`;
  return head + goals.map((g) => `<!-- archived goal: ${g.id} | ${g.archivedAt} -->\n${g.text.endsWith("\n") ? g.text : `${g.text}\n`}\n`).join("");
}

/** The archive's goals with `goal` added (replacing an older copy of the same goal). */
export const withGoal = (goals: ArchivedGoal[], goal: ArchivedGoal): ArchivedGoal[] => [...goals.filter((g) => g.id !== goal.id), goal];
