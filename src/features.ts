// The features that can be switched off in Settings ("Features"). Each has an id, a name and one plain
// sentence, the AI tools it owns and the dashboard pages it owns. A feature that is off leaves its tools
// out of the tool list (so the AI reads less) and hides its pages and menu entries; its data stays, and
// switching it on again brings everything back. Every feature is on by default, so nobody has to open
// Settings. The core (status, goals, steps, notes, hand tests, rules) can't be switched off: CORE_TOOLS.
// A new feature adds one entry here, one line in settings.ts and, where it has tools, nothing else.

export interface Feature {
  id: string;
  name: string;
  /** What it gives you, in one plain sentence. */
  blurb: string;
  /** The AI tools that only this feature needs. */
  tools: string[];
  /** The dashboard pages it owns (the page names in route.ts). */
  pages: string[];
}

export const FEATURES = [
  { id: "history", name: "History", blurb: "Every change to the plan is kept, so you can look back and undo.", tools: ["plan_history"], pages: ["history"] },
  { id: "handoffs", name: "Handoffs", blurb: "Write-ups of the work done, for whoever picks it up next.", tools: ["handoff"], pages: ["handoffs"] },
  { id: "milestones", name: "Milestones", blurb: "Where the project was meant to go beside where it went.", tools: ["save_milestone"], pages: ["milestones"] },
  { id: "risks", name: "Risks", blurb: "What could go wrong, how likely, how bad, and what reduces it.", tools: ["save_risk"], pages: ["risks"] },
  { id: "readiness", name: "Ready to launch?", blurb: "What still stands before the launch or next release.", tools: ["launch_readiness"], pages: ["readiness"] },
  { id: "calendar", name: "Calendar", blurb: "What was done and what comes next, by month, week or day.", tools: [], pages: ["calendar"] },
  { id: "wishlist", name: "Wishlist", blurb: "What you want from the project as a whole.", tools: [], pages: ["wishlist"] },
  { id: "hotfixes", name: "Hotfixes", blurb: "Urgent bugs fixed before anything else.", tools: ["add_hotfix"], pages: ["hotfix"] },
  { id: "talk", name: "Talking with your AI", blurb: "Messages, questions and answers between you and your AI on the dashboard.", tools: ["ask_developer", "reply_to_developer"], pages: ["talk"] },
  { id: "pictures", name: "Pictures and reports", blurb: "Screenshots and written reports attached to steps and hand tests.", tools: ["attach_picture", "attach_report"], pages: [] },
  { id: "usage", name: "AI usage", blurb: "How much AI you use, by day, project and model, read from your AI app's logs on this computer.", tools: [], pages: ["usage"] },
  { id: "resources", name: "Shared things", blurb: "Locks so two chats don't use a one-at-a-time thing together.", tools: ["resource"], pages: [] },
] as const satisfies readonly Feature[];

export type FeatureId = (typeof FEATURES)[number]["id"];
export type FeatureSwitches = Record<FeatureId, boolean>;
export const FEATURE_IDS = FEATURES.map((f) => f.id) as FeatureId[];

/** Tools that always stay: they are the plan itself. A feature may never claim one. */
export const CORE_TOOLS = [
  "get_status", "get_item", "claim_goal", "release_goal", "complete_goal", "add_goal", "update_goal", "move_goal", "drop_goal",
  "start_project", "add_tasks", "add_small_fix", "update_tasks", "update_task", "set_task_state", "move_task",
  "start_detour", "end_detour", "save_decision", "save_note", "save_hand_test", "save_standing_instruction", "update_context",
] as const;

const isOn = (switches: Partial<FeatureSwitches>, id: string) => switches[id as FeatureId] !== false;

/** The tools to leave out of the tool list. */
export function offTools(switches: Partial<FeatureSwitches>): Set<string> {
  return new Set(FEATURES.filter((f) => !isOn(switches, f.id)).flatMap((f) => f.tools as readonly string[]));
}

/** The dashboard pages to hide. */
export function pagesOff(switches: Partial<FeatureSwitches>): string[] {
  return FEATURES.filter((f) => !isOn(switches, f.id)).flatMap((f) => f.pages as readonly string[]);
}

/** Whether a dashboard page may be shown. Pages that belong to no feature always may. */
export function pageShown(switches: Partial<FeatureSwitches> | undefined, page: string): boolean {
  return !switches || !pagesOff(switches).includes(page);
}

/** One-click presets for the switches. Full is everything on (today's default); Lite keeps only the core tools. */
export const PRESETS = [
  { id: "lite", name: "Lite", blurb: "Just the plan itself: goals, steps, notes, hand tests and rules. Every optional feature is off, so your AI reads the least.", off: FEATURES.map((f) => f.id) as FeatureId[] },
  { id: "standard", name: "Standard", blurb: "Everything for a normal project. Risks, Ready to launch? and Shared things are off; they matter mostly for teams and releases.", off: ["risks", "readiness", "resources"] as FeatureId[] },
  { id: "full", name: "Full", blurb: "Every feature on.", off: [] as FeatureId[] },
] as const;
export type PresetId = (typeof PRESETS)[number]["id"];

/** The switches a preset sets, every feature named. */
export function presetSwitches(id: PresetId): FeatureSwitches {
  const preset = PRESETS.find((p) => p.id === id)!;
  return Object.fromEntries(FEATURE_IDS.map((f) => [f, !(preset.off as readonly string[]).includes(f)])) as FeatureSwitches;
}

/** Which preset the switches match exactly, or "custom" when a single switch differs. */
export function currentPreset(switches: Partial<FeatureSwitches>): PresetId | "custom" {
  for (const p of PRESETS) {
    const want = presetSwitches(p.id);
    if (FEATURE_IDS.every((f) => isOn(switches, f) === want[f])) return p.id;
  }
  return "custom";
}
