// Shared bits of the apps video's throwaway set-up: where it lives, the two made-up computers and their ports.
// Everything is under <main checkout>/videos/working-files/demo, kept between sessions (prepare.mjs reuses it; reset-demo.mjs restores it).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const here = fileURLToPath(new URL(".", import.meta.url));
export const repo = join(here, "..", "..", "..");
export const timeline = JSON.parse(readFileSync(join(here, "timeline.json"), "utf8"));
/**
 * The main checkout (not a worktree, which is archived and its untracked files deleted): the demo set-up and the
 * recorded media live in its gitignored videos/ folder, so they are kept and reused from one session to the next.
 */
export const MAIN = (() => {
  try {
    return dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: repo, encoding: "utf8" }).trim());
  } catch {
    return repo;
  }
})();
/** The throwaway set-up (two made-up computers). prepare.mjs makes it once and reuses it; reset-demo.mjs puts it back as it was. */
export const DEMO = process.env.PROGRESSOR_DEMO_DIR || join(MAIN, "videos", "working-files", "demo");
/** Where takes, sounds, music and renders are kept. */
export const MEDIA = process.env.PROGRESSOR_MEDIA_DIR || join(MAIN, "videos", "working-files");

/** One made-up computer: its own home folder, project list, settings and port. Never the Developer's. */
export function computer(name) {
  const c = timeline.computers[name];
  if (!c) throw new Error(`No computer "${name}" in timeline.json (desk or laptop).`);
  const dir = join(DEMO, name);
  return {
    id: name,
    name: c.name,
    port: timeline.ports[name],
    dir,
    home: join(dir, "home"),
    registryFile: join(dir, "home", ".progressor", "projects.json"),
    settingsFile: join(dir, "home", ".progressor", "settings.json"),
    projectsDir: join(dir, "code"),
    projects: c.projects,
    actDir: join(dir, "act"),
    pidFile: join(dir, "serve.pid"),
    logFile: join(dir, "serve.log"),
    /** The address the Android emulator reaches this computer on (10.0.2.2 is the host's loopback). */
    phoneOrigin: `http://10.0.2.2:${timeline.ports[name]}`,
  };
}

export const pause = (ms) => new Promise((r) => setTimeout(r, ms));
