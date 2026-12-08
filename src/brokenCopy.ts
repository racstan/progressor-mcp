// Keeping a file that can't be read, instead of writing over it: its text is copied to `<file>.broken`
// (or `.broken-2`, `.broken-3`... when an earlier copy holds different text), so nothing a user had is
// ever lost to a damaged save. Used for the settings file (settings.ts) and the cost file (cost.ts).
import { existsSync, readFileSync, writeFileSync } from "node:fs";

/** Copies `text` (the damaged file's) beside `file`, reusing a copy that already holds the same text. Gives the copy's path. */
export function keepBrokenCopy(file: string, text: string): string {
  for (let n = 1; ; n++) {
    const backup = n === 1 ? `${file}.broken` : `${file}.broken-${n}`;
    if (!existsSync(backup)) {
      writeFileSync(backup, text);
      return backup;
    }
    if (readFileSync(backup, "utf8") === text) return backup;
  }
}
