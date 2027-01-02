// Whether this computer is new to Progressor. A few features start off for new users only: anyone who
// had Progressor before keeps everything they had. A new computer looks like an old one as soon as it
// has a project, so it is noted in a small file (~/.progressor/new-computer) before the first of
// Progressor's own files is written. Loads only node's own small modules: the relay and hooks use it.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const NOTE = "new-computer";
/** What any Progressor that has run leaves in its folder. */
const TRACES = ["projects.json", "settings.json", "daemon.json", "port"];

const untouched = (dir: string): boolean => !TRACES.some((f) => existsSync(join(dir, f)));

/** Whether Progressor first came to this computer with a version that starts some features off. */
export const isNewComputer = (dir: string): boolean => existsSync(join(dir, NOTE)) || untouched(dir);

/** Called before writing one of TRACES: notes a computer that has none of them yet. */
export function noteNewComputer(dir: string): void {
  if (!untouched(dir)) return;
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, NOTE), "Progressor was first used on this computer with the Standard features.\n", { flag: "wx" });
  } catch {
    // noted already, or a folder that can't be written: every feature then starts on
  }
}
