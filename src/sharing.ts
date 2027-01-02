// Sharing the plan with a team through git, or keeping it on this computer (the default). The choice
// is the plan's own .progressor/.gitignore, so it travels with the repo: a * line keeps the whole plan
// out of git (private); without it the plan is in git (shared), while each person's own folders stay
// out: what they say with their AI, their pictures, cost, history and what is only about this computer.
// Plan sync (sync/) is something else: one private repo of the Developer's own, for their computers.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// project.ts uses this file, so the folder names are written out here; test/sharing.test.ts checks
// they match the names the code that writes each folder uses.
const PROGRESSOR_DIR = ".progressor";

export type Sharing = "private" | "shared";

/** The folders in .progressor/ that belong to one person on one computer, never shared. */
export const PERSONAL_FOLDERS: readonly { dir: string; why: string }[] = [
  { dir: "talk", why: "What you and your AI say on the dashboard stays on this computer" },
  { dir: "pictures", why: "Screenshots and recordings your AI shows you stay on this computer" },
  { dir: "attachments", why: "Files you attach to ideas stay on this computer" },
  { dir: "cost", why: "How many tokens each goal used, counted on this computer" },
  { dir: "history", why: "The plan's history, for undoing changes, stays on this computer" },
  { dir: "checkup", why: "The last health check stays on this computer" },
  { dir: "backups", why: "Copies of the plan from before a Progressor update changed it stay on this computer" },
];

const PRIVATE_HEAD = [
  "# Progressor keeps this plan on this computer: git ignores everything in .progressor/.",
  "# To share it through git (with your team or other computers), ask your AI, or delete the * line.",
];
const SHARED_HEAD = [
  "# Progressor's plan is shared through git with your team. Each person's own folders below stay out of it.",
  "# To keep the plan on this computer only, ask your AI to make it private, or add a line with just *.",
];
const TMP_LINES = ["# Files being saved right now", "*.tmp"];

/** Whether a .gitignore's text keeps the plan private; no file at all means git sees the whole plan. */
export function sharingOf(gitignore: string | undefined): Sharing {
  return gitignore !== undefined && gitignore.split(/\r?\n/).some((l) => l.trim() === "*") ? "private" : "shared";
}

/** The plan's sharing now. */
export function planSharing(root: string): Sharing {
  const file = join(root, PROGRESSOR_DIR, ".gitignore");
  return sharingOf(existsSync(file) ? readFileSync(file, "utf8") : undefined);
}

/** Lines Progressor writes itself, which are rebuilt rather than kept. */
function ours(line: string): boolean {
  const l = line.trim();
  if (l === "" || l === "*" || l === "*.tmp") return true;
  if (PRIVATE_HEAD.includes(l) || SHARED_HEAD.includes(l) || TMP_LINES.includes(l)) return true;
  if (PERSONAL_FOLDERS.some((f) => l === `${f.dir}/` || l === `/${f.dir}/` || l === f.dir || l === `# ${f.why}`)) return true;
  // a folder Progressor kept out by itself (Project.ignoreLocal) with its comment
  return /^# .*(stays? on this computer|counted on this computer)\.?$/.test(l);
}

/**
 * The .gitignore for a plan that is private or shared, from what is there now: Progressor's own lines
 * are rebuilt (every personal folder listed either way, so sharing later keeps them out), and lines the
 * team added of its own are kept at the end.
 */
export function gitignoreFor(want: Sharing, now: string | undefined): string {
  const kept = (now ?? "").split(/\r?\n/).filter((l) => !ours(l));
  const folders = PERSONAL_FOLDERS.flatMap((f) => ["", `# ${f.why}`, `${f.dir}/`]);
  const head = want === "private" ? [...PRIVATE_HEAD, "*"] : SHARED_HEAD;
  const own = kept.length > 0 ? ["", ...kept] : [];
  return [...head, ...folders, "", ...TMP_LINES, ...own, ""].join("\n");
}

/** What the AI is told after switching, for git. */
export function sharingDone(want: Sharing): string {
  return want === "shared"
    ? "The plan is now shared: git sees .progressor/ except each person's own folders (talk, pictures, attachments, cost, history, health check, backups). " +
        "Commit it on its own: git add .progressor && git commit -m \"Share the Progressor plan\". Teammates get it with git pull."
    : "The plan is now private: git ignores .progressor/. If git already tracks plan files, stop tracking them (the files stay): " +
        "git rm -r --cached .progressor, then commit that on its own.";
}

/** Whether a folder's own setup starts Progressor: its .mcp.json or Claude Code's hooks name it. */
export function setUpForProgressor(root: string): boolean {
  for (const file of [".mcp.json", join(".claude", "settings.json")]) {
    try {
      const text = readFileSync(join(root, file), "utf8");
      if (/progressor-mcp|https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/(?:hook\/|mcp\b)/.test(text)) return true;
    } catch {
      // no such file
    }
  }
  return false;
}

/**
 * What a chat in a folder with no plan is told, so a teammate who got the setup without the plan hears
 * how to start instead of nothing; undefined once there is a plan.
 */
export function noPlanText(root: string, off: ReadonlySet<string> = new Set()): string | undefined {
  if (existsSync(join(root, PROGRESSOR_DIR))) return undefined;
  return (
    "There is no plan in this project on this computer yet. That's normal for a teammate: whoever set Progressor up keeps their plan " +
    "private unless they share it through git. Nothing is broken. To start your own, plan the first Goal with add_goal (claim: true). " +
    `If the team wants one shared plan, whoever has it shares it (${off.has("share_plan") ? "" : "share_plan, or "}Settings › Connections › Share with your team on the dashboard) ` +
    "and you git pull."
  );
}
