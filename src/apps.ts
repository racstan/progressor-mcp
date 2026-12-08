// Which AI app a chat comes from, and what that app gets from Progressor. Claude Code is the only app
// with hooks (a note handed over when a chat starts, a one-line reminder with every message, the plan
// back after context is trimmed), so every other app gets the tools and the dashboard but not those.
// The app names itself when it connects (the MCP client name); the names below are what each one sends.

export type AppId = "claude-code" | "claude-desktop" | "cursor" | "vscode" | "windsurf" | "codex" | "other";

export interface AppInfo {
  id: AppId;
  /** What a person calls it. */
  label: string;
  /** Whether it can run Claude Code's hooks. */
  hooks: boolean;
}

const KNOWN: { id: AppId; label: string; match: RegExp }[] = [
  { id: "claude-code", label: "Claude Code", match: /^claude[- ]?code/i },
  { id: "claude-desktop", label: "Claude Desktop", match: /^claude[- ]?(ai|desktop)/i },
  { id: "cursor", label: "Cursor", match: /cursor/i },
  { id: "windsurf", label: "Windsurf", match: /windsurf|codeium/i },
  { id: "codex", label: "Codex", match: /codex/i },
  { id: "vscode", label: "VS Code", match: /visual studio code|vscode|vs[- ]?code|copilot/i },
];

/** The app behind an MCP client name; an unknown or missing name is "other" (named as sent, when it was). */
export function appFor(clientName: string | undefined): AppInfo {
  const name = (clientName ?? "").trim();
  const hit = KNOWN.find((k) => k.match.test(name));
  if (hit) return { id: hit.id, label: hit.label, hooks: hit.id === "claude-code" };
  return { id: "other", label: name && name.length <= 40 ? name : "your AI app", hooks: false };
}

/** What works in an app without hooks, and what does not: for the dashboard, in plain words. */
export const WORKS_WITHOUT_HOOKS = [
  "Every Progressor tool, and the dashboard.",
  "The AI is told how to use Progressor when it connects.",
  "Steps follow your git commits by themselves.",
];
export const MISSING_WITHOUT_HOOKS = [
  "The plan is not handed to the AI when a chat starts: it has to ask for it.",
  "No short reminder comes with each message you send.",
  "After a long chat is trimmed, the AI does not get the rules back by itself.",
];

/** What to do about it, in one line a person can follow. */
export const WHAT_TO_DO = "Ask the AI to call Progressor's get_status when you start a chat, and again if it seems to forget the plan. For hooks, use Claude Code.";

/** The card the dashboard shows for an app without hooks; none for Claude Code. */
export function appCard(app: AppInfo): { label: string; works: string[]; missing: string[]; todo: string } | undefined {
  if (app.hooks) return undefined;
  return { label: app.label, works: WORKS_WITHOUT_HOOKS, missing: MISSING_WITHOUT_HOOKS, todo: WHAT_TO_DO };
}

/**
 * The line the AI gets once per chat (in its first get_status) when its app has no hooks, so it does
 * what the hooks would have done for it, and tells the Developer once, briefly. Undefined for Claude Code and unknown apps.
 */
export function appNoticeLine(app: AppInfo): string | undefined {
  // An app Progressor does not know could be a script or a test, so only the dashboard names it.
  if (app.hooks || app.id === "other") return undefined;
  return (
    `This chat runs in ${app.label}, which has no Progressor hooks (only Claude Code has them), so nothing hands you the plan or reminds you. ` +
    "Do their job: call get_status at the start of every conversation and again after your context is trimmed, and keep the plan up to date as you work. " +
    `Tell the Developer once, in one short plain sentence, that ${app.label} gets the tools and the dashboard but not the automatic reminders (the dashboard shows what is different); do not repeat it.`
  );
}
