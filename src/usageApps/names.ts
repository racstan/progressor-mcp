// The AI apps the usage page counts, in the order it lists them. No Node imports, so the dashboard's page uses it too.
export const APP_IDS = ["claude", "codex", "opencode", "gemini", "copilot", "amp", "droid", "cline", "kilo", "qwen", "pi"] as const;
export type AppId = (typeof APP_IDS)[number];

/** The apps' names as their makers write them. */
export const APP_NAMES: Record<AppId, string> = {
  claude: "Claude Code",
  codex: "Codex",
  opencode: "OpenCode",
  gemini: "Gemini CLI",
  copilot: "GitHub Copilot CLI",
  amp: "Amp",
  droid: "Droid",
  cline: "Cline",
  kilo: "Kilo",
  qwen: "Qwen",
  pi: "pi-agent",
};

export const appName = (id: string): string => (APP_NAMES as Record<string, string>)[id] ?? id;
