// Claude Code hooks: text Claude Code adds to the Agent's context, so the plan stays in front of it
// without the Agent having to remember get_status. The hook runs as its own short-lived process and
// reads .progressor/ straight from disk; it has no Session, so it describes every Goal in progress.
import type { Task } from "./planFile.js";
import { PROGRESSOR_DIR, Project, type ProjectOverview, type SessionOf, type Status } from "./project.js";
import { launcherWarning, onPath } from "./init.js";
import { promptToldFile, seenFile, takeElsewhereLine, toldChanged } from "./elsewhere.js";
import { hardFirst, hotfixLine, ruleText } from "./roadmap.js";
import { CONTEXT_PARTS, PART_TITLE, type GlobalNotes, defaultGlobalFile, globalFileFor, globalRuleText, notEverywhere, readGlobal } from "./globalRules.js";
import { takeGlobalNotice } from "./globalNotice.js";
import { handTestLines } from "./handTestText.js";
import { promptNewsLine, talkLines } from "./talkText.js";
import { existsSync } from "node:fs";
import { noPlanText, setUpForProgressor } from "./sharing.js";
import { formatRules } from "./helperRules.js";
import { inFull, topicLine, topicsOn } from "./ruleTopics.js";
import { linkedBranch } from "./stepSync.js";
import { planRootFor } from "./worktree.js";
import { canBeProject } from "./root.js";
import { liveSessions } from "./liveSessions.js";
import { defaultServersDir, listServers } from "./servers.js";
import { join } from "node:path";
import { clearStartTold, markStartTold, rulesFingerprint, startToldFile } from "./startTold.js";
import { type Part, fitParts, fixed, linesPart, listPart, textPart } from "./sessionParts.js";
import { offTools } from "./features.js";
import { tagLine } from "./notes.js";
import { defaultSettingsFile, readSettings, settingsFileFor } from "./settings.js";
import { overdueLine } from "./untried.js";

const PREFIX = "[Progressor]";
const task = (t: Task) => `${t.id} ${t.title}`;

const ids = (tasks: Task[]) => tasks.map((t) => t.id).join(", ");

/** The Tasks in a subagent's hands or the Developer's, briefly. */
function elsewhere(s: Status): string[] {
  return [
    ...(s.withHelper.length > 0 ? [`with a helper: ${ids(s.withHelper)}`] : []),
    ...(s.waitingOnYou.length > 0 ? [`waiting on the Developer: ${ids(s.waitingOnYou)}`] : []),
  ];
}

/** How many open Tasks are with a subagent, the Developer or someone else, or checked: none is done. */
const openElsewhere = (s: Status) => s.withHelper.length + s.waitingOnYou.length + s.checked.length + s.waitingOnOthers.length;

function goalLine(s: Status): string {
  const now = s.currentTask ? task(s.currentTask) : "no Task started";
  return `- ${s.goal?.title}: ${[now, ...(s.nextTask ? [`next ${task(s.nextTask)}`] : []), ...elsewhere(s)].join("; ")}`;
}

/** Limits of their own for the parts that can grow without end, in characters. */
export const CAPS = { decisions: 1500, notes: 1200, goals: 1500, paused: 1000 };

/**
 * The rules and context: hard rules are never shortened (rank 0 inside the rules lines), the other
 * rules are shortened before the Project context, which is shortened last.
 */
function instructions(o: ProjectOverview, global?: GlobalNotes, topics = false): Part[] {
  const everywhere = global ? inFull(hardFirst(global.rules), topics) : [];
  const all = notEverywhere(hardFirst(o.standingInstructions), global);
  const own = inFull(all, topics);
  const byTopic = topicLine([...(global?.rules ?? []), ...all], topics);
  const rules = (label: string, list: { hard: boolean }[], text: string[]): Part =>
    listPart(label, text, 2, Number.POSITIVE_INFINITY, list.filter((r) => r.hard).length);
  return [
    // The rules and context for everything (globalRules.ts) come before the project's own.
    rules("Global rules", everywhere, everywhere.map(globalRuleText)),
    ...(global ? CONTEXT_PARTS.filter((part) => global[part]).map((part) => textPart(`${PART_TITLE[part]} (for everything):`, global[part], 1)) : []),
    rules("Project rules", own, own.map(ruleText)),
    ...(byTopic ? [fixed([byTopic])] : []),
    ...(o.context ? [textPart("Project context:", o.context, 1)] : []),
  ];
}

function fullStatus(s: Status): Part[] {
  const d = s.openDetour;
  return [
    fixed([
      `Goal: ${s.goal?.title} (${s.goal?.ref}), ${s.done} of ${s.total} Tasks done`,
      ...(s.goal?.outcome ? [`Done when: ${s.goal.outcome}`] : []),
      s.currentTask ? `Current Task: ${task(s.currentTask)} (${s.planFile}:${s.currentTask.line})` : "Current Task: none started",
      ...(s.currentTask?.summary ? [`  Summary: ${s.currentTask.summary}`] : []),
      ...(d ? [`Open Detour: ${d.id} ${d.title}${d.branchedFrom ? `, branched from ${d.branchedFrom}` : ""}. Reason: ${d.reason ?? "none given"}`] : []),
      ...(s.withHelper.length > 0 ? [`With a helper: ${s.withHelper.map(task).join("; ")}`] : []),
      ...(s.waitingOnYou.length > 0 ? [`Waiting on the Developer: ${s.waitingOnYou.map(task).join("; ")}`] : []),
      ...(s.checked.length > 0 ? [`Checked, not yet released: ${s.checked.map(task).join("; ")}`] : []),
      s.nextTask
        ? `Next Task: ${task(s.nextTask)}`
        : openElsewhere(s) > 0
          ? "Next Task: none pending"
          : s.currentTask
            ? "Next Task: none; nothing comes after the current Task"
            : "Next Task: none; every Task is done or dropped",
    ]),
    listPart("Decisions", s.decisions.map((d) => `${d.id} ${d.text}`), 5, CAPS.decisions),
    listPart("Notes", s.notes.map((n) => `${n.id} ${n.text}${n.from ? ` (from ${n.from})` : ""}`), 5, CAPS.notes),
    linesPart(handTestLines(s.handTests), 4),
    linesPart([...talkLines(s), ...[promptNewsLine(s.messages.filter((m) => m.state === "new"), s.answers)].filter((l): l is string => l !== undefined)], 3),
  ];
}

/** The session-start text, and whether it gave every rule and the whole Project context. */
export interface SessionStart {
  text: string;
  rulesInFull: boolean;
}

/**
 * The status added at session start and after context compaction, in at most `budget` characters
 * whenever the hard rules fit. Undefined for a project that has no Goals, so projects that don't use
 * Progressor get nothing.
 */
export function sessionStart(o: ProjectOverview, global?: GlobalNotes, budget = MAX_CONTEXT, topics = false): SessionStart | undefined {
  const everywhere = !!global && (global.rules.length > 0 || !!global.computer || !!global.me);
  if (o.active.length === 0 && o.paused.length === 0 && o.planned.length === 0 && !o.context && !everywhere) return undefined;
  const hotfix = hotfixOf(o);
  const head = hotfix ? `${PREFIX} ${hotfix}` : undefined;
  const rules = instructions(o, global, topics);
  const { first, status, last } = sessionText(o);
  const text = fitParts([fixed([...(head ? [head] : []), first]), ...rules, ...status, fixed([last])], budget);
  return { text, rulesInFull: !rules.some((p) => p.shortened) };
}

export function sessionStatus(o: ProjectOverview, global?: GlobalNotes, budget = MAX_CONTEXT): string | undefined {
  return sessionStart(o, global, budget)?.text;
}

/** The hotfix line, while one is not started or was let go (see hotfixLine). */
function hotfixOf(o: ProjectOverview): string | undefined {
  return hotfixLine([...o.planned, ...o.paused.flatMap((s) => (s.goal ? [s.goal] : []))]);
}

/** The opening line, the status parts and the closing line; the rules and context go between the first two. */
function sessionText(o: ProjectOverview): { first: string; status: Part[]; last: string } {
  const [only] = o.active;
  if (only && o.active.length === 1)
    return {
      first: `${PREFIX} The plan for this project, kept in .progressor/ by the progressor MCP server:`,
      status: fullStatus(only),
      last: "Call get_status before you start. Declare a Detour (start_detour) before doing anything that isn't the current Task.",
    };
  // One Session holding them all is most likely this conversation, picking up after compaction.
  if (o.active.length > 1 && new Set(o.active.map((s) => s.goal?.claim?.session)).size === 1)
    return {
      first: `${PREFIX} One Session is working on ${o.active.length} Goals in this project:`,
      status: o.active.flatMap(fullStatus),
      last: "Call get_status before you start, and pass goal (the Goal ID) to the tools that change one. Declare a Detour (start_detour) before doing anything that isn't the current Task.",
    };
  if (o.active.length > 1)
    return {
      first: `${PREFIX} ${o.active.length} Goals are being worked on in this project:`,
      status: [linesPart(o.active.map(goalLine), 4)],
      last: "Call get_status to see which Goal is yours before you start. Declare a Detour (start_detour) before doing anything that isn't the current Task.",
    };
  const at = (s: Status) => (s.currentTask ? `at ${task(s.currentTask)}` : s.nextTask ? `next ${task(s.nextTask)}` : openElsewhere(s) > 0 ? "waiting" : "no Tasks left");
  return {
    first: `${PREFIX} No Goal is being worked on in this project right now.`,
    status: [
      listPart("Paused", o.paused.map((s) => `${s.goal?.title} (${at(s)})`), 6, CAPS.paused),
      listPart("Planned", o.planned.map((g) => g.title), 6, CAPS.goals),
      fixed(
        o.paused.some((s) => s.currentTask)
          ? ["A Goal paused with a Task under way was most likely left by this chat before a restart or by one that ended: claim it (claim_goal) and carry on."]
          : [],
      ),
    ],
    last: "Before starting work, call get_status, then claim the Goal the Developer wants to work on (claim_goal) or add one (add_goal).",
  };
}

/**
 * The one-line reminder for a prompt; silent when no Goal is being worked on. The hook prints it only
 * when it changed since the chat's last prompt (promptToldFile), so an unchanged plan costs nothing.
 */
export function promptReminder(o: ProjectOverview, _now = new Date(), overdue?: string): string | undefined {
  // A waiting hotfix is said in every Session, even one with no Goal in progress, until one claims it.
  const hotfix = hotfixOf(o);
  const plan = planReminder(o);
  // Manual tests waiting too long for the AI to try (untried.ts overdueLine), said whether or not a Goal is in progress.
  const reminder = [...(hotfix ? [`${PREFIX} ${hotfix}`] : []), ...(plan ? [plan] : []), ...(overdue ? [`${PREFIX} ${overdue}`] : [])].join("\n") || undefined;
  // What the Developer wrote on the dashboard for the Goals in progress; get_status marks it seen.
  // Messages to the whole project show even when no Goal is in progress: they can say what to start.
  const news = promptNewsLine(
    o.active.flatMap((s) => s.messages.filter((m) => m.state === "new")),
    o.active.flatMap((s) => s.answers),
    o.projectMessages.filter((m) => m.state === "new"),
  );
  if (!news) return reminder;
  return reminder ? `${reminder}\n${PREFIX} ${news}` : `${PREFIX} ${news}`;
}

function planReminder(o: ProjectOverview): string | undefined {
  const [only] = o.active;
  if (!only) return undefined;
  if (o.active.length > 1) {
    const each = o.active.map((s) => {
      const here = s.currentTask ? task(s.currentTask) : "no Task started";
      return `${s.goal?.title} (${here}${s.waitingOnYou.length > 0 ? "; waiting on the Developer" : ""})`;
    });
    return `${PREFIX} Goals in progress: ${each.join(", ")}. Call get_status if unsure which is yours.`;
  }
  const d = only.openDetour;
  const where = d
    ? `On Detour ${d.id} ${d.title}${d.branchedFrom ? ` (from ${d.branchedFrom})` : ""}`
    : `Task: ${only.currentTask ? task(only.currentTask) : "none started"}`;
  return [
    `${PREFIX} Goal: ${only.goal?.title}`,
    where,
    ...(only.nextTask ? [`Next: ${task(only.nextTask)}`] : []),
    ...(only.withHelper.length > 0 ? [`With a helper: ${ids(only.withHelper)}`] : []),
    ...(only.waitingOnYou.length > 0 ? [`Waiting on the Developer: ${ids(only.waitingOnYou)}`] : []),
  ].join(" · ");
}

/** The one open Task a branch is for (stepSync.ts linkedBranch), across the goals in progress; undefined when none or several. */
export function stepForBranch(project: Project, branch: string): { goal: string; task: string } | undefined {
  const found: { goal: string; task: string }[] = [];
  for (const g of project.roadmap().goals.filter((x) => x.status === "active" || x.status === "paused")) {
    try {
      for (const t of project.plan(g.id).tasks)
        if (t.id && !["done", "released", "dropped"].includes(t.status) && linkedBranch({ id: t.id, helper: t.helper }, [branch]) === branch) found.push({ goal: g.id, task: t.id });
    } catch {
      // a plan file that can't be read names no Task
    }
  }
  return found.length === 1 ? found[0] : undefined;
}

/** The tools switched off for a project (features.ts), for a hook's words; none when the settings can't be read. */
function rulesByTopicOn(env: NodeJS.ProcessEnv, root: string): boolean {
  try {
    const settingsFile = env.PROGRESSOR_REGISTRY ? settingsFileFor(env.PROGRESSOR_REGISTRY) : defaultSettingsFile();
    return topicsOn(readSettings(settingsFile, root).features);
  } catch {
    return false;
  }
}

function toolsOff(env: NodeJS.ProcessEnv, root: string): Set<string> {
  try {
    const settingsFile = env.PROGRESSOR_REGISTRY ? settingsFileFor(env.PROGRESSOR_REGISTRY) : defaultSettingsFile();
    return offTools(readSettings(settingsFile, root).features);
  } catch {
    return new Set();
  }
}

/**
 * What a subagent chat started in a git worktree of the project is told at session start (and after
 * compaction): that it is a subagent, the Task its branch is for when one is (stepSync.ts), and the
 * rules, so nobody has to paste them into its brief.
 */
export function helperStart(project: Project, folder: string, branch: string | undefined, global: GlobalNotes, off: ReadonlySet<string> = new Set()): string {
  let step: string | undefined;
  let where = "goal <id>, task <id>";
  if (branch) {
    const found: { text: string; where: string }[] = [];
    for (const g of project.roadmap().goals.filter((x) => x.status === "active" || x.status === "paused")) {
      try {
        for (const t of project.plan(g.id).tasks) {
          if (!t.id || t.status === "done" || t.status === "released" || t.status === "dropped") continue;
          if (linkedBranch({ id: t.id, helper: t.helper }, [branch]) === branch)
            found.push({ text: `Your Task: ${t.id} ${t.title} (goal ${g.title})${t.summary ? `: ${t.summary}` : ""}`, where: `goal ${g.id}, task ${t.id}` });
        }
      } catch {
        // a plan file that can't be read names no Task
      }
    }
    if (found.length === 1) {
      step = found[0]!.text;
      where = found[0]!.where;
    }
  }
  return [
    `${PREFIX} This chat is a subagent working in a git worktree of ${project.root}${branch ? ` (folder ${folder}, branch ${branch})` : ` (folder ${folder})`}. The main chat keeps the plan; follow your brief and these rules.`,
    ...(step ? [step] : []),
    ...(off.has("attach_report") ? [] : [`When your work is done, attach your report to your Task with attach_report (${where}) instead of writing it to a file.`]),
    formatRules(project.roadmap().standingInstructions, global),
  ].join("\n");
}

/** Claude Code caps hook text added to context at 10,000 characters; stay under it. */
export const MAX_CONTEXT = 9_500;
const CUT = "\n[Progressor: cut short; call get_status for the rest]";

const EVENTS: Record<string, "session-start" | "prompt" | "stop"> = {
  "session-start": "session-start",
  SessionStart: "session-start",
  prompt: "prompt",
  UserPromptSubmit: "prompt",
  stop: "stop",
  Stop: "stop",
  // a chat ending counts like the end of a reply: what it used since the last message is read (cost.ts)
  "session-end": "stop",
  SessionEnd: "stop",
};

export interface HookRun {
  /** The event named on the command line (`hook session-start` or `hook prompt`); else taken from the input. */
  event: string | undefined;
  /** The JSON Claude Code sends on stdin. */
  input: string;
  env: Record<string, string | undefined>;
  isAlive?: (pid: number) => boolean;
  /**
   * Run inside the shared process (http hooks, memory rule s11): the Sessions each process runs, from
   * the process records, and no pid of its own, since the chats there share this process's pid.
   */
  sessionOf?: SessionOf;
  shared?: boolean;
  /** Whether this computer has a command; looked up on PATH unless given. */
  canRun?: (command: string) => boolean;
  /** The time the reminder's ages count from. */
  now?: () => Date;
}

/**
 * What `progressor-mcp hook <event>` prints. Claude Code adds a SessionStart or UserPromptSubmit
 * hook's plain stdout to the Agent's context. It never throws: a hook must not get in the way of
 * the session, so anything unexpected prints nothing.
 */
export function runHook({ event, input, env, isAlive, sessionOf, shared, canRun = (c) => onPath(c, env, process.platform), now = () => new Date() }: HookRun): string {
  const session = { id: "hook", pid: shared ? 0 : process.pid };
  try {
    const data = JSON.parse(input) as { cwd?: unknown; hook_event_name?: unknown; transcript_path?: unknown; session_id?: unknown };
    const kind = EVENTS[event ?? String(data.hook_event_name)];
    // The chat's own folder; PROGRESSOR_ROOT only when it has none, as for the tools (root.ts).
    const open = [env.CLAUDE_PROJECT_DIR, typeof data.cwd === "string" ? data.cwd : undefined].filter((f): f is string => !!f);
    const folder = open.find(canBeProject) ?? env.PROGRESSOR_ROOT ?? open[0];
    if (!kind || !folder) return "";
    // A subagent chat in a git worktree of the project reads the main folder's plan (worktree.ts).
    const placed = folder === env.PROGRESSOR_ROOT ? { root: folder } : planRootFor(folder);
    const root = placed.root;
    if (!existsSync(join(root, PROGRESSOR_DIR))) {
      // A teammate who got the project's setup (its hooks or .mcp.json) without the plan hears how to start, once per chat.
      const none = kind === "session-start" && setUpForProgressor(root) ? noPlanText(root, toolsOff(env, root)) : undefined;
      return none ? `${PREFIX} ${none}` : "";
    }
    if (placed.worktree) {
      // A subagent chat claims nothing: its tokens go to the Task its branch is for.
      if (typeof data.transcript_path === "string" && data.transcript_path) {
        const reader = new Project({ root, session, isAlive, sessionOf, now, clearStaleClaims: false });
        reader.collectCost(data.transcript_path, placed.branch ? stepForBranch(reader, placed.branch) : undefined);
      }
      if (kind !== "session-start") return "";
      const global = readGlobal(env.PROGRESSOR_REGISTRY ? globalFileFor(env.PROGRESSOR_REGISTRY) : defaultGlobalFile());
      const helper = new Project({ root, session, isAlive, sessionOf, now, clearStaleClaims: false });
      const text = helperStart(helper, placed.worktree, placed.branch, global, toolsOff(env, root));
      return text.length <= MAX_CONTEXT ? text : text.slice(0, MAX_CONTEXT - CUT.length) + CUT;
    }
    // The hook only reads: tidying claims of chats that look closed is the server's job, under its lock.
    const project = new Project({ root, session, isAlive, sessionOf, now, clearStaleClaims: false });
    // Token use since the last message, added to the goal and Task the chat was on (cost.ts).
    if (typeof data.transcript_path === "string" && data.transcript_path) project.collectCost(data.transcript_path);
    // The end of a reply only counts: Claude Code shows nothing a Stop hook prints.
    if (kind === "stop") return "";
    let overview: ReturnType<Project["overview"]>;
    try {
      overview = project.overview();
    } catch {
      return `${PREFIX} Progressor can't read this project's plan right now, so this message has no status. Call get_status: it says what is wrong.`;
    }
    const warning = kind === "session-start" ? launcherWarning(root, canRun) : undefined;
    const globalFile = env.PROGRESSOR_REGISTRY ? globalFileFor(env.PROGRESSOR_REGISTRY) : defaultGlobalFile();
    const global = readGlobal(globalFile);
    // A rule or context for everything changed while a chat here was running (globalNotice.ts): said
    // once, at the next message. A chat just starting reads them in full, so it leaves the notice.
    const ruleNotice = kind === "prompt" ? takeGlobalNotice(globalFile, root) : undefined;
    // Changes an AI chat in another project made to this plan, told once (elsewhere.ts).
    const elsewhere = takeElsewhereLine(project, env.PROGRESSOR_REGISTRY ? seenFile(env.PROGRESSOR_REGISTRY) : seenFile());
    let status: string | undefined;
    let overdue: string | undefined;
    let overdueIds = "";
    // The tags of the project's notes, one line, while tagged notes are on.
    let tags: string | undefined;
    if (kind === "session-start") {
      try {
        tags = toolsOff(env, root).has("find_notes") ? undefined : tagLine(project.projectNotes(), project.taggedItems());
      } catch {
        // a notes file that can't be read never fails the hook
      }
      // The status gets what the other lines leave of the budget, so it is fitted, not cut (sessionParts.ts).
      const others = [warning, elsewhere, tags].reduce((n, l) => n + (l ? PREFIX.length + l.length + 2 : 0), 0);
      const topics = rulesByTopicOn(env, root);
      const start = sessionStart(overview, global, MAX_CONTEXT - others, topics);
      status = start?.text;
      // So this chat's first get_status needn't send the same rules and context again (startTold.ts).
      const told = startToldFile(env.PROGRESSOR_REGISTRY);
      if (start?.rulesInFull) markStartTold(told, root, rulesFingerprint(overview.standingInstructions, overview.context, global, topics), now());
      else clearStartTold(told, root);
    } else {
      // The overdue manual tests, while that setting is on (settings.ts "handTests"). Said apart from the
      // status below: the status changes with every Task, and the reminder must not come back with it.
      try {
        const settingsFile = env.PROGRESSOR_REGISTRY ? settingsFileFor(env.PROGRESSOR_REGISTRY) : defaultSettingsFile();
        const { autoTry, afterDays } = readSettings(settingsFile, root).handTests;
        if (autoTry) {
          const list = project.overdueHandTests(afterDays);
          overdue = overdueLine(list, afterDays, now());
          overdueIds = list.map((t) => `${t.goal}/${t.id}`).join(",");
        }
      } catch {
        // the reminder never fails the message
      }
      status = promptReminder(overview, now());
    }
    // More subagents at work than the project allows: said on every message until one comes back.
    let overLimit: string | undefined;
    if (kind === "prompt") {
      try {
        const registry = env.PROGRESSOR_REGISTRY;
        const records = listServers(registry ? defaultServersDir(registry) : defaultServersDir(), { ...(isAlive ? { isAlive } : {}), now });
        const { busy, which, limit, rule } = project.helperLoad({ chats: liveSessions(project, records), global: global.rules });
        if (limit !== undefined && busy > limit)
          overLimit = `${busy} subagents are at work (${which.join("; ")}), over the subagent limit of ${limit} (${rule!.id}): hand out no more until one comes back.`;
      } catch {
        // the reminder never fails the message
      }
    }
    // A prompt gets the status only when it changed since this chat's last one; the one-time line from
    // elsewhere and the over-limit warning are said whenever they are there, and never make the status count as changed.
    let shownStatus = status;
    if (kind === "prompt" && status && typeof data.session_id === "string" && data.session_id) {
      if (!toldChanged(promptToldFile(env.PROGRESSOR_REGISTRY), data.session_id, status, now())) shownStatus = undefined;
    }
    // The untried manual tests: once per chat, and again only when the list of them changes (their ages passing doesn't count).
    let shownOverdue = overdue ? `${PREFIX} ${overdue}` : undefined;
    if (shownOverdue && typeof data.session_id === "string" && data.session_id) {
      if (!toldChanged(promptToldFile(env.PROGRESSOR_REGISTRY), `${data.session_id}#untried`, overdueIds, now())) shownOverdue = undefined;
    }
    const text = [
      ...(warning ? [`${PREFIX} ${warning}`] : []),
      ...(shownStatus ? [shownStatus] : []),
      ...(tags ? [`${PREFIX} ${tags}`] : []),
      ...(shownOverdue ? [shownOverdue] : []),
      ...(ruleNotice ? [`${PREFIX} ${ruleNotice}`] : []),
      ...(overLimit ? [`${PREFIX} ${overLimit}`] : []),
      ...(elsewhere ? [`${PREFIX} ${elsewhere}`] : []),
    ].join("\n");
    return text.length <= MAX_CONTEXT ? text : text.slice(0, MAX_CONTEXT - CUT.length) + CUT;
  } catch {
    return "";
  }
}
