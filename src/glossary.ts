// The Glossary: a line or two of plain English for everything Progressor shows or offers, so someone who
// doesn't code can look a word up. It is built from what already exists wherever it can be: page names
// come from route.ts, the Settings pages and Features from their own lists (and their own sentences),
// the goal/task/manual-test words from words.ts. Only the sentences that exist nowhere else live here, and
// each is keyed by something real, so TypeScript or test/glossary.test.ts fails when something new has no entry:
//   - PAGE_TEXT is a Record over every page (a new page does not compile without a line),
//   - tools, slash commands, command-line commands and Settings sections are compared with the real
//     lists by the test, in both directions.

import { FEATURES } from "./features.js";
import { PAGE_ICON, PAGE_TITLE } from "./ui/route.js";
import type { Page } from "./ui/route.js";
import { SETTINGS_ABOUT, SETTINGS_GROUPS } from "./ui/settings/groups.js";
import { GOAL_WORD, HAND_WORD, SIDE_TRIP_HINT, STEP_HINT, STEP_WORD } from "./ui/words.js";
import type { IconName } from "./ui/Icon.js";

export type GlossaryKind = "term" | "button" | "page" | "settings" | "setting" | "feature" | "word" | "tool" | "slash" | "command";

export interface GlossaryEntry {
  id: string;
  kind: GlossaryKind;
  name: string;
  text: string;
  /** A picture: one of the dashboard's own icons, drawn the way the button draws it. */
  icon?: IconName;
}

/** What the groups of entries are called on the page, in order. */
export const KIND_TITLE: Record<GlossaryKind, string> = {
  term: "Words Progressor uses",
  button: "Buttons at the top of the page",
  page: "Pages",
  settings: "Settings pages",
  setting: "Settings, one by one",
  feature: "Features you can switch off",
  word: "What a status means",
  slash: "Commands you type to your AI",
  command: "Commands for the terminal",
  tool: "What your AI can do in Progressor",
};

/** Words that run through the whole dashboard. */
export const TERMS: GlossaryEntry[] = [
  { id: "term:goal", kind: "term", name: "Goal", text: "One piece of work you want done, with a one-line result to aim for. Your goals are what the dashboard lists." },
  { id: "term:outcome", kind: "term", name: "Done when", text: "The one-line result a goal is meant to reach. A goal is finished when its Done when line is true. Formerly Outcome (the tools still say outcome)." },
  { id: "term:step", kind: "term", name: "Task", text: "One small piece of a goal that your AI does and ticks off. A goal is a list of tasks. Formerly called a step." },
  { id: "term:side-trip", kind: "term", name: "Detour", text: "When your AI steps off the plan to deal with something else, such as a bug it found, and then comes back. Formerly called a side trip." },
  { id: "term:hand-test", kind: "term", name: "Manual test", text: "Something only a person can check, such as looking at a page on a phone. Your AI tries what it can itself and leaves the rest for you. Formerly called a hand test or thing to try (the tools still say hand_test)." },
  { id: "term:rule", kind: "term", name: "Project rule", text: "A lasting instruction your AI follows in one project, such as 'always ask before spending money'. A hard rule is one it must never break. Rules for all your projects are Global rules (formerly Rules for everything). Formerly called a Standing Instruction (the tools still say standing_instruction)." },
  { id: "term:important-context", kind: "term", name: "Project context", text: "Background about the project that your AI reads at the start of every chat: what it is, how to run it, what to avoid. Formerly Important context or Project notes." },
  { id: "term:decision", kind: "term", name: "Decision", text: "A choice your AI wrote down because a later chat would not guess it, so it is not made twice. One made during a task shows on that task." },
  { id: "term:what-to-check", kind: "term", name: "What to check", text: "Two or three things your AI suggests you look at or click to see what a finished goal changed. A reading guide, not a test: nothing to mark. Manual tests are things to try, which your AI tries itself." },
  { id: "term:note", kind: "term", name: "Note", text: "Something your AI noticed that belongs to a goal but isn't being fixed right now." },
  { id: "term:handoff", kind: "term", name: "Handoff", text: "A short write-up of what was done and what is left, for whoever picks the work up next, a person or another AI chat." },
  { id: "term:helper", kind: "term", name: "Subagent", text: "Another AI chat your AI hands a task to, so it works on the side while the main chat carries on. Formerly called a helper (the tools still say helper). The subagent limit is how many may run at once." },
  { id: "term:claimed", kind: "term", name: "Held by a chat", text: "A goal one AI chat is working on. Other chats leave it alone until it is let go or that chat closes." },
  { id: "term:hand-over", kind: "term", name: "Waiting on you", text: "A task that stops until you do something: answer a question, try something out, or approve a choice." },
  { id: "term:wish", kind: "term", name: "Idea", text: "Something you want from the project, written on the Ideas page. Your AI turns ideas into goals. Formerly a wish on the Wishlist." },
  { id: "term:inbox", kind: "term", name: "Inbox", text: "On Home, the goals and risks waiting for you: a question, a manual test, an approval, a failed check. Formerly Needs you." },
  { id: "term:active-sessions", kind: "term", name: "Active sessions", text: "The AI chats working on a project right now, shown on Home and under a project's links. Formerly Working now." },
  { id: "term:tag", kind: "term", name: "Tag", text: "A short word a note is filed under, such as buttons. A note can have several, and your AI reads only the list of tags at the start of a chat." },
  { id: "term:risk", kind: "term", name: "Risk", text: "Something that could go wrong, how likely it is, how bad it would be and what would make it less likely." },
  { id: "term:milestone", kind: "term", name: "Milestone", text: "A date by which a group of goals should be done, shown beside when they really finish." },
  { id: "term:hotfix", kind: "term", name: "Hotfix", text: "An urgent bug in your own project, fixed before anything else." },
  { id: "term:plan", kind: "term", name: "The plan", text: "Everything Progressor keeps about a project: goals, tasks, notes and rules. It lives in a hidden folder called .progressor inside the project." },
  { id: "term:dashboard", kind: "term", name: "The dashboard", text: "This page. It shows the plan live as your AI works, for every project at once, and you can talk back to your AI from it." },
  { id: "term:mcp", kind: "term", name: "MCP", text: "The way an AI app talks to a tool like Progressor. You never have to do anything with it; it just lets your AI use Progressor." },
  { id: "term:live", kind: "term", name: "Live dot", text: "The small dot at the top: green while this page is up to date, red when it has lost touch with Progressor (it comes back by itself)." },
];

/** The buttons in the top bar, each with the same icon it shows there. */
export const BUTTONS: GlossaryEntry[] = [
  { id: "button:menu", kind: "button", name: "Menu", icon: "menu", text: "On a narrow screen, opens the sidebar with your projects and pages." },
  { id: "button:search", kind: "button", name: "Search", icon: "search", text: "Finds a goal, task or project by any word in it." },
  { id: "button:help", kind: "button", name: "Help", icon: "help", text: "Opens Help: what is new, the walkthrough, what the marks on a task mean, this Glossary, and where to report a problem. A dot on it means a new version has news." },
  { id: "button:settings", kind: "button", name: "Settings", icon: "settings", text: "Opens a menu of Settings pages: how the page looks, notifications, webhooks, phone and network, features, usage insights, goals, estimates and cost, checks, GitHub, manual tests, sync, sharing, history, memory and advanced options." },
  { id: "button:refresh", kind: "button", name: "Refresh", icon: "refresh", text: "Loads the newest version of this page. It appears when Progressor has been updated while the page was open." },
  { id: "button:home", kind: "button", name: "Home", icon: "home", text: "Back to the list of every project, with what each is working on." },
  { id: "button:coffee", kind: "button", name: "Coffee", icon: "coffee", text: "Ways to support Progressor if it helps you. Nothing is locked behind it." },
  { id: "button:copy", kind: "button", name: "Copy", icon: "copy", text: "Copies the text beside it, such as a command or a link, so you can paste it elsewhere." },
  { id: "button:close", kind: "button", name: "Close", icon: "close", text: "Closes the panel or window in front, without changing anything." },
  { id: "button:expand", kind: "button", name: "Show or hide", icon: "chevronRight", text: "An arrow that opens or folds a list, such as Finished goals. It points down when the list is open." },
  { id: "button:lock", kind: "button", name: "Lock", icon: "lock", text: "Marks a shared thing, such as a test window, that one AI chat is using so no other chat uses it at the same time." },
  { id: "button:warning", kind: "button", name: "Warning", icon: "warning", text: "Something needs a look: a risk, something stuck, or a check that failed." },
];

/** What each page is for. A Record over every page, so a new page does not compile without a line. */
export const PAGE_TEXT: Record<Exclude<Page, "goal"> | "glossary", string> = {
  board: "A project's first page: its goals in four columns, Planned, Under way, Inbox and Done. Each card shows the tasks done, the task under way and what waits; click one to open the goal.",
  context: "The Project context: what your AI knows about this project, and the Project rules it follows here. You can edit both; your AI reads your changes at its next check.",
  talk: "Write to your AI, answer its questions and see its replies, without going back to the chat.",
  dashboard: "One project's Statistics: what happened lately, how long tasks took, how good the estimates were, and what was finished each day. Formerly the project's Dashboard.",
  wishlist: "The Ideas page: what you want from the project as a whole. Your AI turns ideas into goals. Formerly the Wishlist.",
  notes: "Important points about the project, under tags, which your AI keeps and finds again. You can read, search, add, reword or remove them. Shown while Tagged notes is switched on.",
  risks: "What could go wrong in this project, how likely and how bad, and what would reduce it.",
  milestones: "Where the project was meant to be by which date, beside where it really is.",
  readiness: "A checklist of what still stands before a launch or the next release. Formerly Ready to launch?",
  backlog: "Every manual test waiting for you, across every project. Mark each one as working or not, one by one. Formerly Things to try.",
  hotfix: "Urgent bugs in your own project, fixed before other work.",
  history: "Every change to the plan, kept so you can look back and undo one.",
  handoffs: "Write-ups of the work done and what is left, for whoever picks it up next.",
  calendar: "What was done and what comes next, by month, week or day.",
  settings: "How this page looks and how Progressor behaves. It is split into pages, opened from the cog at the top.",
  rules: "Global rules: rules your AI follows in every project, and anywhere it uses Progressor on this computer. Formerly Rules for everything.",
  computer: "Facts about your setup that your AI should know in every project, such as your system and tools.",
  me: "How you like to work, so your AI knows it in every project.",
  statistics: "Numbers across all your projects: what was finished, how long tasks took and how good the estimates were.",
  stuck: "Everything waiting on someone, in every project, oldest first: your tasks, questions, manual tests, other people, blocked goals and failed checks.",
  usage: "How much AI you use, by day, project and model, read from your AI app's own logs on this computer. Can warn you near a monthly limit.",
  glossary: "This page: what every button, page, setting, command and word in Progressor means. Type in the search box to find one.",
};


/** What each Settings section does, by section id (src/ui/settings/index.ts). */
export const SETTING_TEXT: Record<string, string> = {
  theme: "Light (colourful), Dark (black, white and greys) or System (Light or Dark, following your computer). Kept in this browser.",
  motion: "How much the page moves: full, less, or none.",
  "pop-ups": "Whether small notices appear in the corner when something happens.",
  "home-page": "What the Home page shows and in which order.",
  finished: "Whether finished goals and tasks stay in view or fold away.",
  tour: "Whether the short walkthrough opens each time, and a button to play it again.",
  features: "Switch whole features on or off, or pick Lite, Standard or Full. A feature that is off hides its pages and its AI tools; nothing is deleted.",
  "ai-apps": "Each AI app Progressor can set up (Claude Code, Claude Desktop, VS Code, Cursor, Windsurf, Codex), shown as connected, an older setup or not connected for this project. Connect makes the same change progressor-mcp init makes; Upgrade switches an older setup, which starts a Progressor process for every chat, to Progressor's address.",
  insights: "Off unless you turn it on: an anonymous weekly count of which features you use, shown in full before anything is sent; never project names, paths or text.",
  phone: "Get a message on your phone when your AI needs you or finishes something.",
  webhooks: "Web addresses that get a signed message when a goal finishes, a Task starts, a question or manual test waits, or CI checks fail, for Slack, n8n, Zapier or your own script. Nothing is sent until you add one.",
  updates: "Whether Progressor tells you when a newer version is out.",
  network: "Open this dashboard on your phone, tablet or another computer on your network or over Tailscale, with a pairing code.",
  install: "How to install this dashboard from your browser as its own app window, on a computer or a phone.",
  estimates: "How your AI guesses how long tasks take and learns from how long they really took.",
  evidence: "Whether your AI attaches commits and test results to a task as proof it is done.",
  dependencies: "Goals that must wait until another goal is finished.",
  checkup: "Whether Progressor runs a Health check on the plan from time to time for things that look wrong, and how often. Formerly Plan check-up.",
  history: "Whether every change to the plan is kept so you can undo it, and for how long.",
  release: "Turning finished goals into a numbered release with a list of what changed.",
  handoffs: "Whether your AI writes a handoff when it finishes a goal or a chat ends.",
  routines: "Goals that come back on a schedule, such as a weekly check.",
  alternatives: "Whether your AI lays out two to four choices for a big decision and goes ahead with its pick.",
  claims: "Goals still held by a chat that has closed, and a button to let them go.",
  "hand-tests": "Whether your AI tries manual tests itself once they have waited a number of days. Manual tests only you can do always wait for you.",
  archive: "Tidying finished goals away from the main list. They are kept, under Hidden.",
  cost: "Whether Progressor works out what each goal cost in AI use, from your AI app's logs.",
  ci: "Whether the dashboard shows the state of pull requests and automatic checks beside a task.",
  "any-folder": "Whether the dashboard also shows plans from folders your AI used without setting up Progressor there.",
  "folder-setup": "The projects whose optional Set up hint you chose to ignore, each with Show again. Set up adds the hooks and a short note to a project's folder so your AI gets the plan and your messages a little sooner.",
  github: "Shows whether the GitHub tool (gh) is installed and signed in on this computer and whether the project is on GitHub, with the steps to connect it. Optional.",
  sync: "Keep your plans the same on every computer you use, through a shared folder such as Dropbox.",
  sharing: "Keep a project's plan on this computer, or put it in git so your team shares it; each person's messages, pictures, cost and history stay their own.",
  port: "The port in the dashboard's address. You can change it at any time; AI apps set up with the old one keep working, and one button moves them to the new one.",
  "where-dashboard": "Whether the dashboard runs in the background all the time, and where to find it.",
  advanced: "Which code editor file names open in.",
  memory: "How much memory Progressor uses on this computer, against its 50 MB budget. The connectors that apps such as Claude Desktop start are listed separately.",
  servers: "The Progressor processes and AI chats running on this computer, each with its project and memory, and a Stop button.",
};

/** What each AI tool does, in plain words. Compared with the server's real tool list by the test. */
export const TOOL_TEXT: Record<string, string> = {
  get_status: "Your AI reads where the work stands: goals, current tasks, rules and what is waiting for you.",
  get_item: "Your AI looks up one goal, task, decision or rule by its address.",
  add_goal: "Your AI adds a new goal with its Done when line and tasks.",
  add_hotfix: "Your AI adds an urgent bug fix and puts it ahead of other work.",
  update_goal: "Your AI changes a goal's title, Done when line or details.",
  launch_readiness: "Your AI keeps the Release checklist for what stands before a launch.",
  move_goal: "Your AI moves a goal earlier or later in the list.",
  drop_goal: "Your AI cancels a goal that is no longer needed, with the reason.",
  claim_goal: "Your AI says it is working on a goal, so other chats leave it alone.",
  start_project: "Your AI starts keeping a plan for a folder that had none.",
  share_plan: "Your AI puts the plan in git for your team, or keeps it on this computer only.",
  release_goal: "Your AI lets go of a goal without finishing it, so another chat can take it.",
  complete_goal: "Your AI marks a goal finished once its Done when line is true.",
  resource: "Your AI takes or gives back a one-at-a-time thing, such as a test window, so two chats don't clash.",
  add_tasks: "Your AI adds tasks to a goal, each with an estimate.",
  add_small_fix: "Your AI records a quick fix that belongs to no goal.",
  set_task_state: "Your AI marks a task as with a subagent, waiting on you, waiting on someone, checked or released.",
  update_tasks: "Your AI starts, finishes, drops or re-estimates several tasks at once.",
  move_task: "Your AI moves a task to another goal.",
  update_task: "Your AI corrects a task's summary or estimate.",
  save_risk: "Your AI records something that could go wrong, with how likely and how bad.",
  save_milestone: "Your AI records a date the project should reach and the goals it needs.",
  start_detour: "Your AI says it is leaving the plan for a Detour, and why.",
  end_detour: "Your AI ends a Detour: it merges back, returns to the plan or changes the plan.",
  save_decision: "Your AI writes down a choice a later chat would not guess.",
  save_note: "Your AI saves something it noticed for a goal, to deal with later, or (with Tagged notes on) an important point under tags.",
  find_notes: "Your AI looks through its tagged notes, and searches notes, decisions and rules of every goal.",
  ask_developer: "Your AI asks you a question on the dashboard, with short choices to click.",
  reply_to_developer: "Your AI answers something you wrote on the dashboard.",
  save_hand_test: "Your AI adds a manual test, or records how trying it went.",
  attach_picture: "Your AI attaches a screenshot to a task or a manual test.",
  attach_report: "Your AI attaches a written report, such as test results, to a task.",
  save_standing_instruction: "Your AI saves a lasting Project rule, or a Global rule for all projects.",
  update_context: "Your AI updates the Project context it reads at the start of each chat.",
  plan_history: "Your AI looks back at earlier versions of the plan, and can undo a change.",
  restore_code: "Your AI takes your code back to how it was when a goal was finished, or forward again, keeping what you have on a side branch first.",
  import_plan: "Your AI brings in goals and tasks you planned in Spec Kit, Taskmaster or a tasks.md checklist, showing you what it would add first.",
  handoff: "Your AI writes up what was done and what is left for whoever picks the work up.",
};

/** The slash commands your AI app lists (typed as /progressor:<name> in Claude Code). */
export const SLASH_TEXT: Record<string, string> = {
  status: "Asks your AI where the work stands: goals, current tasks, any Detour, what comes next, what waits for you, and the link to this project's dashboard.",
  plan: "Asks your AI to turn a piece of work into a goal with tasks, agreed with you before anything is added.",
  review: "Asks your AI to go through a goal's tasks against its Done when line and add tasks for anything missing.",
  setup: "Asks your AI to set this folder up for Progressor: hooks, notes in CLAUDE.md and AGENTS.md, and a roadmap.",
  next: "Asks your AI to pick the work up where the plan left off.",
  dashboard: "Asks your AI for the link to this dashboard, and opens it in the AI app's browser if it has one.",
};

/** The `progressor-mcp` commands for the terminal. Compared with the ones named in cli.ts by the test. */
export const COMMAND_TEXT: Record<string, string> = {
  hook: "Run by your AI app, not by you: gives your AI the state of the plan when a chat starts or you send a message.",
  init: "Sets a folder up for Progressor and your AI app: the hooks, the notes and the shared process. Run it once per project.",
  uninstall: "Takes out everything Progressor added on this computer.",
  dashboard: "Opens the dashboard for a folder when no AI chat is running.",
  start: "Starts Progressor, the one process that serves the dashboard and every AI app: in this terminal, or with --background or --at-login (every login, and now).",
  status: "Says whether Progressor runs, its address, version, memory and how many AI chats are connected.",
  stop: "Stops Progressor; with --at-login it also stops starting it at login.",
  daemon: "The older name for start --background, stop, status, start --at-login (install) and stop --at-login (uninstall).",
  port: "Shows the port Progressor answers on, or changes it; --move puts the new address in your AI apps' settings.",
  sync: "Keeps your plans the same on every computer, through a shared folder or a private GitHub repo: folder, connect, off, status, link or unlink.",
  serve: "Runs Progressor's own server inside this one terminal instead of sharing one background process.",
};

const text = (s: string) => s.trim();

/** Every entry, in the order the page shows its groups. */
export function glossaryEntries(): GlossaryEntry[] {
  const pages: GlossaryEntry[] = (Object.keys(PAGE_TEXT) as (keyof typeof PAGE_TEXT)[]).map((p) => {
    const icon = PAGE_ICON[p];
    return { id: `page:${p}`, kind: "page", name: p === "glossary" ? "Glossary" : PAGE_TITLE[p], text: PAGE_TEXT[p], ...(icon ? { icon } : {}) };
  });
  const settings: GlossaryEntry[] = [...SETTINGS_GROUPS, SETTINGS_ABOUT].map((g) => ({ id: `settings:${g.id}`, kind: "settings", name: g.title, text: g.blurb }));
  return [
    ...TERMS,
    ...BUTTONS,
    ...pages,
    ...settings,
    ...Object.entries(SETTING_TEXT).map(([id, t]): GlossaryEntry => ({ id: `setting:${id}`, kind: "setting", name: SETTING_NAMES[id] ?? id, text: text(t) })),
    ...FEATURES.map((f): GlossaryEntry => ({ id: `feature:${f.id}`, kind: "feature", name: f.name, text: f.blurb })),
    ...wordEntries(),
    ...Object.entries(SLASH_TEXT).map(([n, t]): GlossaryEntry => ({ id: `slash:${n}`, kind: "slash", name: `/progressor:${n}`, text: t })),
    ...Object.entries(COMMAND_TEXT).map(([n, t]): GlossaryEntry => ({ id: `command:${n}`, kind: "command", name: `progressor-mcp ${n}`, text: t })),
    ...Object.entries(TOOL_TEXT).map(([n, t]): GlossaryEntry => ({ id: `tool:${n}`, kind: "tool", name: n, text: t })),
  ];
}

/** Settings section names, as the Settings pages show them (the test compares the ids with the real sections). */
const SETTING_NAMES: Record<string, string> = {
  theme: "Theme", motion: "Motion", "pop-ups": "Pop-ups", "home-page": "Home page", finished: "Finished goals and tasks", tour: "The walkthrough", features: "Features", "ai-apps": "Connected apps", insights: "Usage insights",
  phone: "Phone notifications", webhooks: "Webhooks", updates: "New versions", network: "Phone, tablet and other computers", install: "Install as an app", estimates: "Estimates", evidence: "Commits and tests",
  dependencies: "Goals that wait", checkup: "Health check", history: "History", release: "Releases", handoffs: "Handoffs", routines: "Goals that come back",
  alternatives: "Alternatives", claims: "Goals held by a closed chat", "hand-tests": "Manual tests", archive: "Finished goals", cost: "What goals cost", ci: "Pull requests and checks", github: "GitHub",
  "any-folder": "Other projects", "folder-setup": "Folder setup", sync: "Sync", sharing: "Share with your team", port: "Port", "where-dashboard": "Where the dashboard runs", advanced: "Code editor", memory: "Memory in use", servers: "Running servers",
};

const GOAL_TEXT: Record<string, string> = {
  planned: "The goal is in the plan but nobody has started it yet.",
  active: "Your AI is working on this goal now.",
  paused: "Work stopped part way and can be picked up again by any chat.",
  testing: "Everything is built; it waits for you to do the manual tests listed for it.",
  done: "The goal's Done when line is true and its tasks are done.",
  dropped: "The goal was cancelled and is kept only as a record.",
};

const HAND_TEXT: Record<string, string> = {
  pending: "Nobody has tried this yet.",
  works: "Tried by hand and it behaves as it should.",
  "doesn't work": "Tried and it failed. The goal reopens with a new task to fix it.",
  "won't test": "You chose not to try this one, so it no longer holds the goal back.",
};

function wordEntries(): GlossaryEntry[] {
  const step = (k: string): string => STEP_HINT[k] ?? SIDE_TRIP_HINT[k] ?? STEP_TEXT[k] ?? "";
  return [
    ...Object.entries(GOAL_WORD).map(([k, name]): GlossaryEntry => ({ id: `goal:${k}`, kind: "word", name: `Goal: ${name}`, text: GOAL_TEXT[k] ?? "" })),
    ...Object.entries(STEP_WORD).map(([k, name]): GlossaryEntry => ({ id: `step:${k}`, kind: "word", name: `Task: ${name}`, text: step(k) })),
    ...Object.entries(HAND_WORD).map(([k, name]): GlossaryEntry => ({ id: `hand:${k}`, kind: "word", name: `Manual test: ${name}`, text: HAND_TEXT[k] ?? "" })),
  ];
}

const STEP_TEXT: Record<string, string> = {
  pending: "The task has not been started.",
  "in progress": "Your AI is working on this task now.",
  done: "The task is finished.",
  dropped: "The task was cancelled because it was no longer needed.",
};

/** The same entries as the page shows them, grouped, for the tests and the page. */
export const GLOSSARY: GlossaryEntry[] = glossaryEntries();

/** Entries with every word of `query` somewhere in the name or description, ignoring case. An empty search returns everything. */
export function searchGlossary(query: string, entries: GlossaryEntry[] = GLOSSARY): GlossaryEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return entries;
  return entries.filter((e) => {
    const hay = `${e.name} ${e.text} ${e.id}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
