// The features that can be switched off in Settings ("Features"). Each has an id, a name and one plain
// sentence, the AI tools it owns, the dashboard pages it owns and the settings its background work and
// reminders follow. A feature that is off leaves its tools out of the tool list (so the AI reads less),
// hides its pages and menu entries, and its `off` settings read as off (settings.ts readSettings), which
// stops its background work and reminders; what is stored stays, and switching it on again brings
// everything back. Features are on by default, so nobody has to open Settings; one may be
// marked to start off (`startsOff`), as tagged notes do, or to start off for new users only (`startsOffWhenNew`). The core (status,
// goals, Tasks, notes, manual tests, rules) can't be switched off: CORE_TOOLS, CORE_PAGES, CORE_SETTINGS.
// A new feature adds one entry here; test/featureSwitches.test.ts fails while a tool, page or settings
// section belongs to no feature and is not core.

export interface Feature {
  id: string;
  name: string;
  /** What it gives you, in one plain sentence. */
  blurb: string;
  /** The AI tools that only this feature needs. */
  tools: string[];
  /** The dashboard pages it owns (the page names in route.ts). */
  pages: string[];
  /** Settings ("section.key") and the value each reads as while the feature is off: what its background work and reminders follow. */
  off?: Record<string, boolean | number | string>;
  /** Starts switched off, because few people use it; switched on in Settings › Features. */
  startsOff?: true;
  /** Starts switched off on a computer new to Progressor (newComputer.ts); one that had Progressor before keeps it on. */
  startsOffWhenNew?: true;
}

export const FEATURES = [
  { id: "board", name: "Board", blurb: "Each project opens on a board of its goals: Planned, Under way, Inbox and Done.", tools: [], pages: ["board"] },
  { id: "restorePoints", name: "Restore points", blurb: "Each finished goal keeps the commit your code was at, so you or your AI can go back to it, and forward again, without losing anything.", tools: ["restore_code"], pages: [] },
  { id: "importPlans", name: "Import a plan", blurb: "Bring in goals and tasks you already planned in Spec Kit, Taskmaster or a tasks.md checklist, after a preview.", tools: ["import_plan"], pages: [] },
  { id: "history", name: "History", blurb: "Every change to the plan is kept, so you can look back and undo.", tools: ["plan_history"], pages: ["history"], off: { "history.enabled": false } },
  { id: "handoffs", name: "Handoffs", blurb: "Write-ups of the work done, for whoever picks it up next.", tools: ["handoff"], pages: ["handoffs"], off: { "handoffs.afterRelease": false } },
  { id: "milestones", name: "Milestones", blurb: "Where the project was meant to go beside where it went.", tools: ["save_milestone"], pages: ["milestones"] },
  { id: "risks", name: "Risks", blurb: "What could go wrong, how likely, how bad, and what reduces it.", tools: ["save_risk"], pages: ["risks"] },
  { id: "readiness", name: "Release checklist", blurb: "What still stands before the launch or next release.", tools: ["launch_readiness"], pages: ["readiness"], startsOffWhenNew: true },
  { id: "calendar", name: "Calendar", blurb: "What was done and what comes next, by month, week or day.", tools: [], pages: ["calendar"] },
  { id: "wishlist", name: "Ideas", blurb: "What you want from the project as a whole.", tools: [], pages: ["wishlist"], startsOffWhenNew: true },
  { id: "hotfixes", name: "Hotfixes", blurb: "Urgent bugs fixed before anything else.", tools: ["add_hotfix"], pages: ["hotfix"], startsOffWhenNew: true },
  { id: "talk", name: "Talking with your AI", blurb: "Messages, questions and answers between you and your AI on the dashboard.", tools: ["ask_developer", "reply_to_developer"], pages: ["talk"], off: { "alternatives.offer": "off" } },
  { id: "pictures", name: "Pictures and reports", blurb: "Screenshots and written reports attached to Tasks and manual tests.", tools: ["attach_picture", "attach_report"], pages: [] },
  { id: "usage", name: "AI usage", blurb: "How much AI you use, by day, project and model, read from your AI app's logs on this computer.", tools: [], pages: ["usage"] },
  { id: "setupHint", name: "Set up hint", blurb: "A quiet line on a project's page offering to add the hooks and a short note to its folder, so your AI gets the plan and your messages a little sooner. Optional either way.", tools: [], pages: [] },
  { id: "taggedNotes", name: "Tagged notes", blurb: "Your AI saves important points under tags, with no Goal needed, and can search everything it noted; you can read them on the Notes page.", tools: ["find_notes"], pages: ["notes"], startsOff: true },
  { id: "rulesByTopic", name: "Rules by topic", blurb: "Rules your AI tags are named by topic at the start of a chat and opened when needed; hard rules are always shown in full. Needs Tagged notes.", tools: [], pages: [], startsOff: true },
  { id: "resources", name: "Shared things", blurb: "Locks so two chats don't use a one-at-a-time thing together.", tools: ["resource"], pages: [] },
  { id: "statistics", name: "Statistics", blurb: "Numbers on what was finished, how long the work took and how good the estimates were: the Statistics page for every project and each project's own.", tools: [], pages: ["statistics", "dashboard"] },
  { id: "checkup", name: "Health check", blurb: "Your AI checks the plan for problems once per chat and fixes what it safely can.", tools: [], pages: [], off: { "checkup.onStatus": false, "checkup.autoRepair": false } },
  { id: "alternatives", name: "Alternatives", blurb: "For a big choice your AI offers you a few ways to go, then goes ahead with its pick.", tools: [], pages: [], off: { "alternatives.offer": "off" } },
  { id: "autoTry", name: "Your AI tries Manual tests", blurb: "Manual tests nobody has tried for a few days are handed to your AI to try itself.", tools: [], pages: [], off: { "handTests.autoTry": false } },
  { id: "dependencies", name: "Dependencies", blurb: "A warning when a Goal is started before the Goals it waits on are finished.", tools: [], pages: [], off: { "dependencies.warnOnClaim": false } },
  { id: "routines", name: "Recurring goals", blurb: "Goals that come back by themselves, every week or month.", tools: [], pages: [], off: { "routines.enabled": false } },
  { id: "archive", name: "Archive", blurb: "Finished Goals move out of the way into the archive after a while.", tools: [], pages: [], off: { "archive.enabled": false } },
  { id: "ci", name: "Pull requests and CI checks", blurb: "Goals show their pull requests and whether the checks passed, looked up with git and gh.", tools: [], pages: [], off: { "ci.enabled": false } },
  { id: "cost", name: "Cost", blurb: "What Goals and your AI usage cost in money, and a monthly limit, from the prices you set.", tools: [], pages: [], off: { "cost.inputPrice": 0, "cost.outputPrice": 0, "cost.monthlyLimit": 0 } },
  { id: "updates", name: "Update check", blurb: "Progressor asks npm once a day whether a newer version is out, and tells you.", tools: [], pages: [], off: { "updates.check": false } },
  { id: "notifications", name: "Phone notifications", blurb: "Notifications on your phone through ntfy when your AI asks something or a Goal is finished, once set up.", tools: [], pages: [], off: { "ntfy.enabled": false } },
  { id: "webhooks", name: "Webhooks", blurb: "A signed message to Slack, n8n, Zapier or your own script when a goal finishes, a Task starts or something waits for you, once you add an address.", tools: [], pages: [], off: { "webhooks.enabled": false } },
  { id: "sync", name: "Plan sync", blurb: "Every project's plan the same on all your computers, through a folder you share (such as Dropbox) or a private GitHub repo, once set up.", tools: [], pages: [], off: { "sync.enabled": false } },
  { id: "sharing", name: "Share with your team", blurb: "Keep the plan in git for your team, or on this computer only (the default); each person's messages, pictures, cost and history always stay their own.", tools: ["share_plan"], pages: [] },
  { id: "insights", name: "Usage insights", blurb: "Once you turn it on, an anonymous weekly count of which features you use goes to Progressor's maker; never project names, paths or text.", tools: [], pages: [], off: { "insights.send": false } },
  { id: "network", name: "Dashboard on your network", blurb: "Open this dashboard on a phone, tablet or other computer at home, once switched on.", tools: [], pages: [], off: { "network.enabled": false } },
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

/** Dashboard pages that always stay: the plan itself, Settings and help. A feature may never claim one. */
export const CORE_PAGES = ["goal", "context", "backlog", "settings", "rules", "computer", "me", "stuck", "glossary"] as const;

/** Settings sections no feature switches off: they shape how the plan itself works. */
export const CORE_SETTINGS = ["evidence", "estimates", "release", "claims", "anyFolder", "features"] as const;

/** The features that start switched off. */
export const DEFAULT_OFF = FEATURES.filter((f) => "startsOff" in f).map((f) => f.id) as FeatureId[];

/** The features that also start switched off on a computer new to Progressor. */
export const STARTS_OFF_WHEN_NEW = FEATURES.filter((f) => "startsOffWhenNew" in f).map((f) => f.id) as FeatureId[];

/** A switch that is missing counts as the feature's default: on, unless the feature starts off. */
const isOn = (switches: Partial<FeatureSwitches>, id: string) => switches[id as FeatureId] ?? !(DEFAULT_OFF as string[]).includes(id);

/** Whether a feature is switched on; unknown switches (an older dashboard server) count as on. */
export const featureOn = (switches: Partial<FeatureSwitches> | undefined, id: FeatureId): boolean => !switches || isOn(switches, id);

/** The tools to leave out of the tool list. */
export function offTools(switches: Partial<FeatureSwitches>): Set<string> {
  return new Set(FEATURES.filter((f) => !isOn(switches, f.id)).flatMap((f) => f.tools as readonly string[]));
}

/**
 * Whether a text names a tool to the AI. A tool with a two-word name is named by that word; one that is
 * also an everyday word (resource, handoff) only where the text says to use it.
 */
export function namesTool(text: string, tool: string): boolean {
  const pattern = tool.includes("_")
    ? `\\b${tool}\\b`
    : `\\b(?:with(?: the)?|call|use)\\s+${tool}\\b|\\b${tool}(?:\\(| tool\\b| since\\b| action\\b)`;
  return new RegExp(pattern).test(text);
}

/**
 * A description or instruction without the sentences that name a switched-off tool, so write such a
 * mention as a sentence of its own. A list item left with only its number goes too.
 */
export function withoutTools(text: string, off: ReadonlySet<string>): string {
  const tools = [...off];
  const named = (s: string) => tools.some((t) => namesTool(s, t));
  if (!named(text)) return text;
  return text
    .split("\n")
    .flatMap((line) => {
      if (!named(line)) return [line];
      const kept = line.split(/(?<=[.!?])\s+/).filter((s) => !named(s)).join(" ");
      return /^\s*(?:\d+\.)?\s*$/.test(kept) ? [] : [kept];
    })
    .join("\n");
}

/** The dashboard pages to hide. */
export function pagesOff(switches: Partial<FeatureSwitches>): string[] {
  return FEATURES.filter((f) => !isOn(switches, f.id)).flatMap((f) => f.pages as readonly string[]);
}

/** Whether a dashboard page may be shown. Pages that belong to no feature always may. */
export function pageShown(switches: Partial<FeatureSwitches> | undefined, page: string): boolean {
  return !switches || !pagesOff(switches).includes(page);
}

/** One-click presets for the switches. Standard is how a new computer starts; Lite keeps only the core tools. */
export const PRESETS = [
  { id: "lite", name: "Lite", blurb: "Just the plan itself: goals, Tasks, notes, manual tests and rules. Every optional feature is off, so your AI reads the least.", off: FEATURES.map((f) => f.id) as FeatureId[] },
  { id: "standard", name: "Standard", blurb: "What most people use: everything in Full but Ideas, Hotfixes and the Release checklist. This is how Progressor starts for new users.", off: [...DEFAULT_OFF, ...STARTS_OFF_WHEN_NEW] as FeatureId[] },
  { id: "full", name: "Full", blurb: "Every feature on, except Tagged notes and Rules by topic, which you switch on yourself.", off: DEFAULT_OFF },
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
