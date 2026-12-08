import { rulesFingerprint, startTold, startToldFile } from "./startTold.js";
import { backlogNudge } from "./backlog.js";
import { upkeepAtFinish } from "./planUpkeep.js";
import { collapseWaiting } from "./statusList.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { homedir } from "node:os";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
// No compiled parser for every schema in every chat: the shared process serves them all (memory rule s11),
// and tool calls are few, so parsing without them costs nothing that shows.
z.config({ jitless: true });
import type { Dashboard } from "./dashboard/http.js";
import { defaultRegistryFile, projectEntry, registerProject } from "./dashboard/registry.js";
import { type CiDeps, ciCacheFile, realCiDeps } from "./ci.js";
import { attachReport, removeReport } from "./reports.js";
import { stepWaitLine, stepWaits, waitLine, waitTotals } from "./waits.js";
import { resolveProject, sameFolder, seenFile, takeElsewhereLine } from "./elsewhere.js";
import { type GoalLookup, waitsText } from "./dependencies.js";
import { checkUp, checkupLine } from "./checkup.js";
import { appFor, appNoticeLine } from "./apps.js";
import { hooksAdvice, hubPort, installedProgram, launchFor, sharedWanted, startedViaNpx, startedViaUvx } from "./init.js";
import { parseDuration, roughDuration, sayDuration, timeText } from "./estimate.js";
import { type Decision, type Detour, type HelperInfo, type NewTask, type Note, type Task, type TaskStatus, TIMED, timeSpent } from "./planFile.js";
import { type DetourEnding, type FoundItem, HANDED_TO_NEXT, MAX_CONTEXT_LENGTH, PROJECT_TALK, Project, type SessionStatus, type Status, type TaskOperation } from "./project.js";
import { dashboardPrompt, nextPrompt, planPrompt, reviewPrompt, setupPrompt, statusPrompt } from "./prompts.js";
import { handTestLines, handTestWord } from "./handTestText.js";
import { elsewhereNewsLine, newsLines, projectTalkLine, talkLines } from "./talkText.js";
import { type ResourceLock, holderText, resourceLine } from "./resources.js";
import { oncePerDay, reminderLine, summarizeUntried } from "./untried.js";
import { type Goal, type StandingInstruction, hardFirst, helperLimit, hotfixLine, ruleText } from "./roadmap.js";
import { readinessText } from "./readiness.js";
import { LEVELS, RISK_STATUSES, type Risk, unreducedSeriousRisks } from "./risks.js";
import { type ActualMilestone, MILESTONE_STATUSES, type Milestone, currentMilestone } from "./milestones.js";
import type { GoalSchedule, Schedule } from "./schedule.js";
import type { Wish } from "./wishlist.js";
import { readSettings, settingsFileFor, settingsProblem } from "./settings.js";
import { howInstalled, refreshUpdate, takeUpdateLine, updateFileFor } from "./updateCheck.js";
import { syncToldFileFor, takeSyncLine } from "./sync/notice.js";
import { syncStateFileFor } from "./sync/run.js";
import { everyWords, parseEvery } from "./routines.js";
import { releaseFacts } from "./facts.js";
import { offerHint, parseWait } from "./alternatives.js";
import { registerFeatureTools } from "./tools/index.js";
import { formatRules } from "./helperRules.js";
export { formatRules };
import { type ServerRecord, defaultServersDir, listServers } from "./servers.js";
import { liveSessions } from "./liveSessions.js";
import { takeGlobalNotice } from "./globalNotice.js";
import { type GlobalNotes, PART_TITLE, addGlobalRule, contextLines, globalFileFor, globalInstructions, globalStatusLines, notEverywhere, readGlobal, setGlobalContext, updateGlobalRule } from "./globalRules.js";

import { VERSION } from "./paths.js";
const BUILD_SEAL = "368785021a7bdfc977b37e328e88f7750027fa2b92ecb8f73cfeeb2b2e433fa0";
const BUILD = { version: VERSION, seal: BUILD_SEAL } as const;

export const INSTRUCTIONS = `Progressor keeps the plan for this project in .progressor/ and shows it to the Developer on a live dashboard. Change the plan only with these tools, never by editing those files. The Developer may not be a programmer: you run the plan, they watch.

1. At the start of every conversation and after context compression, call get_status and follow its Standing Instructions (brief if the chat began with them). If one Goal is paused, claim it (claim_goal) and carry on. If tools are deferred, load them once: ToolSearch "select:mcp__progressor__get_status,mcp__progressor__claim_goal,mcp__progressor__add_goal,mcp__progressor__add_tasks,mcp__progressor__update_tasks,mcp__progressor__save_hand_test,mcp__progressor__save_decision,mcp__progressor__complete_goal".
2. When the Developer asks for work no Goal covers, plan it as a Goal: a short title, an Outcome (one sentence) and Tasks, each with the files it touches, a one-line summary and an estimate ("45m", "2h"). Tell the Developer the plan in a few plain lines, then add_goal with claim: true. A quick question needs no Goal.
3. Before code for a Task longer than a few minutes, start it with update_tasks. One step is one update_tasks call: complete it (files touched, new summary if it differs, hand_tests, decisions) and start the next in the same call; drop what is not needed. Record a small finished change in one call: add_tasks with done: true (and hand_test). Keep summaries and estimates true with update_task. set_task_state records Tasks in other hands (with a helper, waiting on you, checked, released); keep to any helper limit get_status shows.
4. To change several Tasks at once, give update_tasks several operations (applied in order, all or nothing). move_task moves a Task to another Goal. To hold several Goals, claim each one and pass goal (its ID) to the tools that change a Goal.
5. About to change code for something that is not the current Task? Call start_detour with the reason first; afterwards end_detour ("merge back", "return" or "recalibrate").
6. When every Task is done, released or dropped and the Outcome is true, call complete_goal once (with hand_tests, and next to claim the next Goal) and tell the Developer in one sentence.
7. Talk to the Developer in everyday words: say "step" for Task and "side trip" for Detour, and leave out tool names, IDs and the files in .progressor/. Give them the dashboard link from get_status at the start and when a Goal is finished.
8. A lasting rule ("always...", "never...") is saved with save_standing_instruction (with its id: change or remove); one that must never be broken ("never", "hard rule") with hard: true; one for all their projects ("in all my projects") with global: true. update_context keeps the project's Important context page; save_decision records a choice only if it would surprise a later session (small technical choices go in the commit message); save_note records something that belongs to a Goal instead of fixing it now.
9. Anything only the Developer can try by hand goes in a hand test (hand_tests on update_tasks or complete_goal, or save_hand_test), not in your chat summary. Show a screenshot with attach_picture.
10. The Developer can write to you on the dashboard: their messages and answers arrive at the end of your next Progressor reply under "New from the Developer". Act on each one and answer with reply_to_developer (whole_project: true for the whole project). For a product or UX choice, use ask_developer with 2 to 4 short choices instead of stopping in the chat.
11. When you brief a helper agent, paste in get_status with for_helper: true (worktree helpers get it by themselves). Before using something only one can use at a time (a dev window, a port), claim it with resource; release it there.
12. Work that belongs to another project using Progressor goes in that project's plan: pass project (its name on the dashboard) to get_status, add_goal and the other tools that take it.
13. A * line in .progressor/.gitignore keeps the plan out of git; delete it to keep it in git.`;

const resourceName = z.string().max(80).describe("The shared thing's name, such as 'dev-window'; case and spaces don't matter.");
const resourceLabel = z
  .string()
  .max(100)
  .optional()
  .describe("Who it is held for when not this Session, such as 'helper: media run'; claim and release with the same label.");

const estimateText = z
  .string()
  .describe("Such as '45m', '2h' or '1h 30m'; empty removes it.");

/** Minutes in an estimate given to a tool; null for an empty one (which removes it), undefined when left out. */
function readEstimate(text: string | undefined): number | null | undefined {
  if (text === undefined) return undefined;
  if (!text.trim()) return null;
  const minutes = parseDuration(text);
  if (minutes === undefined || minutes <= 0) throw new Error(`"${text}" is not an estimate; write it like "45m", "2h" or "1h 30m".`);
  return minutes;
}

/** Tasks given to a tool, with their estimates read. */
function newTasks(tasks: { title: string; summary?: string; code?: string[]; done?: boolean; estimate?: string }[] | undefined): NewTask[] {
  return (tasks ?? []).map(({ estimate, ...t }) => {
    const minutes = readEstimate(estimate);
    return minutes ? { ...t, estimate: minutes } : t;
  });
}

const taskInput = z.object({
  title: z.string().trim().min(1).describe("A few words, such as 'Fix callback redirect loop'."),
  summary: z
    .string()
    .optional()
    .describe("One or two sentences on the change the Task makes."),
  code: z.array(z.string()).optional().describe("Files it touches, optionally with :line."),
  estimate: z.string().optional().describe("Such as '45m' or '2h'. Give one for every Task; the schedule is built from them."),
});

/** A Task being added, which may already be done when past work is recorded. */
const newTaskInput = taskInput.extend({
  done: z.boolean().optional().describe("Add it already done, for finished work."),
});

const handTestsInput = z.array(z.string()).optional().describe("Things to try by hand, saved as hand tests on this Task.");
const decisionsInput = z.array(z.string()).optional().describe("Choices a later session would not expect, saved as decisions.");
/** The non-empty texts of a list, or an error naming what is empty: checked before anything is changed. */
function filled(texts: string[] | undefined, what: string): string[] {
  const list = texts ?? [];
  if (list.some((t) => !t.trim())) throw new Error(`Say what each ${what} is; one was empty.`);
  return list;
}

/** A Task added to a claimed Goal, which can bring the hand test for it along. */
const addTaskInput = newTaskInput.extend({
  hand_tests: handTestsInput,
  hand_test: z
    .string()
    .optional()
    .describe("One thing only the Developer can try by hand for this Task, saved as a hand test."),
});

const goalId = z.string().describe("The Goal ID, such as 'ship-oauth-login'.");
/** Another project's plan to act on instead of this one's. */
const otherProject = z
  .string()
  .optional()
  .describe(
    "Another project's dashboard name, ID or folder path, to use its plan instead of this one's.",
  );
/** The claimed Goal a tool acts on; only needed while the Session holds several. */
const heldGoal = z
  .string()
  .optional()
  .describe("The claimed Goal's ID, if this Session holds several.");
const helperBranch = z.string().max(200).optional().describe("With 'with a helper': its git branch, unless named with the step's ID (t3-export).");
const helperFolder = z.string().max(500).optional().describe("With 'with a helper': its worktree path.");
const helperLabel = z.string().max(100).optional().describe("With 'with a helper': a label, such as its model ('Sonnet').");
const evidence = z
  .string()
  .max(300)
  .optional()
  .describe("With 'checked': one line on what you checked ('715 passed'), shown on the step.");
const taskId = z.string().describe("The Task ID, such as 't3'.");
const states = ["pending", "in progress", "with a helper", "waiting on you", "waiting on someone", "checked", "done", "released"] as const satisfies readonly TaskStatus[];
/** Who a step waits on, and what they need to do, with the state 'waiting on someone'. */
const personInput = z.string().optional().describe("With 'waiting on someone': who, by name or ID ('Priya', 'CI'); someone new is added to the people.");
const needInput = z.string().optional().describe("With 'waiting on someone': what they need to do, in one line.");
const helpersAtOnce = z
  .number()
  .int()
  .min(0)
  .optional()
  .describe(
    "Makes this rule the helper limit (in every project, with global): the most helper chats at once, such as 1 for 'one helper at a time'. 0 removes it.",
  );
const hardFlag = z
  .boolean()
  .optional()
  .describe("true for a rule that must never be broken; listed first as HARD RULE.");
const globalFlag = z
  .boolean()
  .optional()
  .describe("true for a rule for all the Developer's projects ('in all my projects...'); saved once for this computer.");
const outcome = z
  .string()
  .describe("What done looks like, in one sentence.");

/** The locks held now, for get_status; nothing when none is. */
export function resourceLines(locks: ResourceLock[], now: Date): string[] {
  return locks.length > 0
    ? ["In use now (claim with resource before using one, release after):", ...locks.map((l) => `- ${resourceLine(l, now)}`)]
    : [];
}

/** A Goal's status as the Agent reads it in a list. */
const statusText = (g: Goal) => (g.status === "testing" ? "built, waiting on the Developer's hand tests" : g.status);

function goalLine(g: Goal, waits?: string): string {
  return `- ${g.id}: ${g.hotfix ? "HOTFIX " : ""}${g.title} (${statusText(g)}${waits ? `; ${waits}` : ""})`;
}

/** A held hotfix's bug report, quoted, so the Agent fixes what was reported. */
const reportLines = (s: Status) => (s.goal?.hotfix && s.report ? ["Bug report:", ...s.report.split("\n").map((l) => `> ${l}`)] : []);

/** The hotfix line first, while one waits and this Session is not already fixing a hotfix. */
function hotfixFirst(session: SessionStatus): string[] {
  if (session.held.some((s) => s.goal?.hotfix)) return [];
  const line = hotfixLine(session.goals);
  return line ? [line] : [];
}

function taskLine(t: Task): string {
  return `${t.id} ${t.title}`;
}

const summaryLine = (t: Task | undefined) => (t?.summary ? [`  Summary: ${t.summary}`] : []);
const noteText = (n: Note) => `${n.id} ${n.text}${n.from ? ` (from ${n.from})` : ""}`;
const decisionText = (d: Decision) => `${d.id} ${d.text}`;

/** A Task's helper info, as "Sonnet, branch feat/x, folder /w/x"; empty when there is none. */
function helperText(t: Task): string {
  const h = t.helper;
  return h ? [h.label, h.branch && `branch ${h.branch}`, h.folder && `folder ${h.folder}`].filter(Boolean).join(", ") : "";
}

/** A Task in a list with what it carries: "t1 Route (Sonnet, branch feat/x)" or, once checked, with its evidence. */
function carryingLine(t: Task): string {
  const extra = [t.status === "checked" && t.evidence ? `evidence: ${t.evidence}` : "", helperText(t)].filter(Boolean).join("; ");
  return extra ? `${taskLine(t)} (${extra})` : taskLine(t);
}

/** The Tasks in other hands than the Agent's: a helper's, or the Developer's. */
function elsewhereLines(s: Status): string[] {
  const line = (label: string, tasks: Task[]) => (tasks.length > 0 ? [`${label}: ${tasks.map(carryingLine).join("; ")}`] : []);
  return [
    ...line("With a helper", s.withHelper),
    ...line("Waiting on the Developer", s.waitingOnYou),
    ...line("Checked, not yet released", s.checked),
    ...(s.waited ? [s.waited] : []),
  ];
}

const elsewhere = (s: Status) => [
  ...s.withHelper.map((t) => [t, "with a helper"] as const),
  ...s.waitingOnYou.map((t) => [t, "waiting on you"] as const),
  ...s.checked.map((t) => [t, "checked"] as const),
];

const nextLine = (s: Status) =>
  s.nextTask
    ? `Next Task: ${taskLine(s.nextTask)}`
    : elsewhere(s).length > 0
      ? "Next Task: none pending"
      : "Next Task: none; every Task is done or dropped";

/** One line on where the work stands, for the end of results that don't show the whole status. */
export function nowLine(session: SessionStatus): string {
  const [hotfix] = hotfixFirst(session);
  const now = plainNowLine(session);
  return hotfix ? `${hotfix}\n${now}` : now;
}

function plainNowLine(session: SessionStatus): string {
  const { held } = session;
  if (held.length === 0) return "Now: no Goal claimed; call get_status.";
  if (held.length > 1) return `Now: ${held.map((s) => `${s.goal!.id}: ${goalNow(s)}`).join(" · ")}`;
  const s = held[0]!;
  const next = s.currentTask ?? s.nextTask;
  if (s.openDetour) return `Now: side trip "${s.openDetour.title}" (end it with end_detour) · then ${next ? taskLine(next) : "complete_goal"}`;
  // Steps in other hands (a helper, the Developer, someone else) are named, never taken for done.
  const waiting = [...elsewhere(s), ...s.waitingOnOthers.map((t) => [t, `waiting on ${t.waitingFor ?? "someone"}`] as const)];
  const waitingWords = `Waiting: ${waiting.map(([t, state]) => `${taskLine(t)} (${state})`).join(", ")}`;
  if (s.currentTask) return `Now: ${taskLine(s.currentTask)} · ${s.nextTask ? `Next: ${taskLine(s.nextTask)}` : waiting.length > 0 ? waitingWords : "Next: complete_goal"}`;
  if (s.nextTask)
    return `Now: no Task in progress · Next: ${taskLine(s.nextTask)} (start it with update_tasks, or complete it there if it is already built)`;
  return waiting.length > 0 ? `Now: no Task in progress · ${waitingWords}` : "Now: every Task is done or dropped · Next: complete_goal";
}

/** A few words on where one of several Goals stands. */
function goalNow(s: Status): string {
  if (s.openDetour) return `side trip "${s.openDetour.title}"`;
  if (s.currentTask) return taskLine(s.currentTask);
  if (s.nextTask) return `next ${taskLine(s.nextTask)}`;
  const waiting = elsewhere(s);
  return waiting.length > 0 ? `waiting (${waiting.map(([t, state]) => `${t.id} ${state}`).join(", ")})` : "complete_goal";
}

/** One of several Goals, in a few lines: what get_status shows for one Goal, minus the summaries. */
function heldGoalLines(s: Status): string[] {
  const g = s.goal!;
  const d = s.openDetour;
  return [
    `${g.hotfix ? "HOTFIX" : "Goal"} ${g.id}: ${g.title} (${g.ref}), ${s.done} of ${s.total} Tasks done${s.waitingOnYou.length > 0 ? ", waiting on the Developer" : ""}`,
    ...[
      ...(g.outcome ? [`Outcome: ${g.outcome}`] : []),
      ...reportLines(s),
      s.currentTask ? `Current Task: ${taskLine(s.currentTask)} (${s.planFile}:${s.currentTask.line})` : "Current Task: none",
      ...(d ? [`Open Detour: ${d.id} ${d.title}. Reason: ${d.reason ?? "none given"}`] : []),
      ...elsewhereLines(s),
      nextLine(s),
      ...(s.decisions.length > 0 ? [`Decisions: ${s.decisions.map(decisionText).join("; ")}`] : []),
      ...(s.notes.length > 0 ? [`Notes: ${s.notes.map(noteText).join("; ")}`] : []),
      ...handTestLines(s.handTests),
      ...talkLines(s),
    ].map((line) => `  ${line}`),
  ];
}

/** A Goal's expected finish, for the Agent: "login done in about 3 h (2 Tasks not estimated)". */
function finishText(g: GoalSchedule, name: string): string {
  const unknown = g.unknown > 0 ? `${g.unknown} ${g.unknown === 1 ? "Task" : "Tasks"} not estimated` : "";
  if (g.left === 0) return unknown ? `${name}: ${unknown}` : `${name}: no work left`;
  return `${name} done in about ${roughDuration(g.finish)}${unknown ? ` (${unknown})` : ""}`;
}

/**
 * The helper limit and the schedule in two short lines for get_status, about the Goals this Session
 * holds; nothing when the project has no limit and no estimates.
 */
export function scheduleLines(schedule: Schedule, held: string[]): string[] {
  const lines: string[] = [];
  if (schedule.limit !== undefined)
    lines.push(
      `Helper limit: at most ${schedule.limit} Tasks with a helper at once; ${schedule.helpers} now${schedule.helpers > schedule.limit ? ", over the limit: hand out no more until some come back" : ""}.`,
    );
  if (!schedule.estimated) return lines;
  const next = schedule.next[0];
  const goals = schedule.goals.filter((g) => held.includes(g.id));
  const all = { ...schedule, id: "", title: "", left: schedule.goals.reduce((n, g) => n + g.left, 0), estimate: undefined, estimateSet: false, adjusted: false };
  const parts = [
    ...(next ? [`next ${next.goal}${next.id ? `/${next.id} ${next.title}` : ""}`] : []),
    ...goals.map((g) => finishText(g, g.id)),
    ...(schedule.goals.length > goals.length || goals.length > 1 ? [finishText(all, "Roadmap")] : []),
  ];
  if (parts.length > 0) lines.push(`Schedule: ${parts.join(" · ")}.`);
  return lines;
}

/** What stands in for the waiting goals a long list leaves out. */
const hiddenWaitingLine = (n: number) =>
  `- and ${n} more built, waiting on the Developer's hand tests (not listed: the oldest are above; get_item progressor://<goal> looks one up, and the dashboard's Try them one by one lists them all)`;

const isClosed = (g: Goal) => g.status === "done" || g.status === "dropped";

/** How many Goals are finished and cancelled, counted instead of listed. */
function closedGoalLines(goals: Goal[]): string[] {
  const finished = goals.filter((g) => g.status === "done").length;
  const cancelled = goals.filter((g) => g.status === "dropped").length;
  const noun = (n: number) => (n === 1 ? "goal" : "goals");
  return [
    ...(finished > 0 ? [`Finished: ${finished} ${noun(finished)} (not listed; get_item progressor://<goal> to look one up).`] : []),
    ...(cancelled > 0 ? [`Cancelled: ${cancelled} ${noun(cancelled)} (not listed).`] : []),
  ];
}

/** The Goals to pick from, with the finished and cancelled ones only counted. */
function goalListLines(goals: Goal[], waits?: Map<string, string>): string[] {
  if (goals.length === 0) return ["The Roadmap has no Goals yet."];
  const { shown: open, hidden } = collapseWaiting(goals.filter((g) => !isClosed(g)));
  return [
    ...(open.length > 0 ? ["Goals:", ...open.map((g) => goalLine(g, waits?.get(g.id)))] : []),
    ...(hidden > 0 ? [hiddenWaitingLine(hidden)] : []),
    ...closedGoalLines(goals),
  ];
}

/** The Developer's wishlist: the open wishes, with the granted ones only counted. */
function wishlistLines(wishes: Wish[]): string[] {
  if (wishes.length === 0) return [];
  const open = wishes.filter((w) => !w.granted);
  const granted = wishes.length - open.length;
  return [
    "The Developer's wishlist (theirs to change: suggest goals from it when one fits, never edit it):",
    ...open.flatMap((w) => [
      `- ${w.id} ${w.text}`,
      ...(w.attachments?.length ? [`  Files (open one by its path only if you need it): ${w.attachments.map((a) => a.path).join(", ")}`] : []),
    ]),
    ...(granted > 0 ? [`Granted: ${granted} ${granted === 1 ? "wish" : "wishes"} (not listed).`] : []),
  ];
}

/** One short line when estimates have run more than 20% off, for the AI to allow for; undefined otherwise. */
export function estimateLine(c: { factor: number | undefined; samples: number } | undefined): string | undefined {
  if (!c || c.factor === undefined || Math.abs(c.factor - 1) <= 0.2) return undefined;
  // The factor is time spent over estimate: below 1, steps take less time than estimated.
  const f = c.factor;
  if (f > 1) return `Steps here have taken about ${Number(f.toFixed(1))}× as long as estimated (last ${c.samples} steps); estimate longer.`;
  const how = f <= 0.55 ? "half" : `${f.toFixed(1)}×`;
  return `Steps here have taken about ${how} as long as estimated (last ${c.samples} steps); estimate shorter.`;
}

/** The rules, Important context and wishlist a status ends with: those for everything first, then this project's own. */
export function instructionLines(session: SessionStatus, global?: GlobalNotes): string[] {
  const rules = notEverywhere(hardFirst(session.standingInstructions), global);
  const instructions = [
    ...globalStatusLines(global),
    ...(rules.length > 0
      ? [rules.some((r) => r.hard) ? "Standing Instructions (a HARD RULE must never be broken):" : "Standing Instructions:", ...rules.map((r) => `- ${ruleText(r)}`)]
      : []),
  ];
  if (session.context) instructions.push("Important context:", session.context);
  instructions.push(...wishlistLines(session.wishes));
  return instructions;
}

/** Said instead of the rules and context when the session-start hook just gave this chat the same ones (startTold.ts). */
export const INSTRUCTIONS_AT_START =
  "Standing Instructions and Important context: given at the start of this chat and unchanged (get_status with full: true shows them again).";

/** How long before this server started the session-start hook may have run for the same chat. */
const HOOK_SLACK_MS = 2 * 60_000;

/** Said instead of the rules, context and wishlist when this chat was already sent them unchanged. */
export const INSTRUCTIONS_UNCHANGED =
  "Standing Instructions, Important context and wishlist: unchanged since this chat last saw them (get_status shows them in full).";

export function formatStatus(
  session: SessionStatus,
  schedule?: Schedule,
  warnings: string[] = [],
  waits?: Map<string, string>,
  global?: GlobalNotes,
  shownInstructions?: string[],
): string {
  const instructions = shownInstructions ?? instructionLines(session, global);
  const timing = [...(schedule ? scheduleLines(schedule, session.held.map((s) => s.goal!.id)) : []), ...warnings];
  const hotfix = hotfixFirst(session);
  if (session.held.length > 1)
    return [
      ...hotfix,
      `This Session holds ${session.held.length} Goals; pass goal (the Goal ID) to the tools that change one.`,
      ...session.held.flatMap(heldGoalLines),
      ...timing,
      ...instructions,
    ].join("\n");
  const s = session.held[0];
  if (!s?.goal) {
    const paused = session.goals.filter((g) => g.status === "paused");
    return [
      ...hotfix,
      paused.length === 1
        ? `No Goal is claimed by this Session. Goal ${paused[0]!.id} ("${paused[0]!.title}") is paused: claim it with claim_goal and carry on.`
        : "No Goal is claimed by this Session. Claim one with claim_goal, or plan one and add it with add_goal (claim: true).",
      ...goalListLines(session.goals, waits),
      ...timing,
      ...instructions,
    ].join("\n");
  }
  const d = s.openDetour;
  return [
    ...hotfix,
    `${s.goal.hotfix ? "HOTFIX" : "Goal"}: ${s.goal.title} (${s.goal.ref}), claimed by this Session`,
    ...reportLines(s),
    ...(s.goal.outcome ? [`Outcome: ${s.goal.outcome}`] : []),
    `Plan File: ${s.planFile}`,
    `Progress: ${s.done} of ${s.total} Tasks done`,
    s.currentTask
      ? `Current Task: ${taskLine(s.currentTask)} (${s.planFile}:${s.currentTask.line})`
      : "Current Task: none (start one with update_tasks)",
    ...summaryLine(s.currentTask),
    ...(d
      ? [`Open Detour: ${d.id} ${d.title}${d.branchedFrom ? `, branched from ${d.branchedFrom}` : ""}. Reason: ${d.reason ?? "none given"}`]
      : []),
    ...elsewhereLines(s),
    nextLine(s),
    ...summaryLine(s.nextTask),
    ...(s.decisions.length > 0 ? ["Decisions:", ...s.decisions.map((x) => `- ${decisionText(x)}`)] : []),
    ...(s.notes.length > 0 ? ["Notes:", ...s.notes.map((n) => `- ${noteText(n)}`)] : []),
    ...handTestLines(s.handTests),
    ...talkLines(s),
    ...timing,
    ...instructions,
  ].join("\n");
}


/** A Goal's estimate and expected finish: "Estimate: 4 h from its open Tasks (2 not estimated); done in about 3 h". */
function goalTime(g: Goal, s: GoalSchedule | undefined): string[] {
  if (!s) return g.estimate !== undefined ? [`Estimate: ${sayDuration(g.estimate)} (set on the Goal)`] : [];
  if (s.estimate === undefined && s.unknown === 0) return [];
  const estimate = s.estimate === undefined ? "none" : `${sayDuration(s.estimate)} ${s.estimateSet ? "(set on the Goal)" : "from its open Tasks"}`;
  return [
    `Estimate: ${estimate}${s.unknown > 0 ? `; ${s.unknown} open ${s.unknown === 1 ? "Task has" : "Tasks have"} none` : ""}`,
    ...(s.left > 0
      ? [`Expected done in about ${roughDuration(s.finish)}${s.unknown > 0 ? ", not counting the Tasks without an estimate" : ""}`]
      : []),
  ];
}

const limitText = (s: StandingInstruction) => (s.helpersAtOnce ? ` (the helper limit: at most ${s.helpersAtOnce} Tasks with a helper at once)` : "");

/**
 * The warning after a Task was handed to a helper while the project's helper limit is passed. The
 * change is made all the same: the Agent may have a reason.
 */
export function helperWarning(p: Pick<Project, "helperLoad">, options: Parameters<Project["helperLoad"]>[0] = {}): string[] {
  const { busy, limit, rule, chats } = p.helperLoad(options);
  if (limit === undefined || busy <= limit) return [];
  return [
    `Warning: ${busy} helpers are at work${chats ? ` (${chats} chats in this project)` : ""}, over the helper limit of ${limit} at once (${rule!.id}: "${rule!.text}"). ` +
      "The change is made. Unless you have a good reason, wait for a helper to come back before handing out another, and say why if you keep going.",
  ];
}

function formatDetour(d: Detour): string {
  return `Detour ${d.id}: ${d.title} (${d.status})${d.branchedFrom ? `, branched from ${d.branchedFrom}` : ""}. Reason: ${d.reason ?? "none given"}`;
}

/** A Task's estimate against its time spent, for calibrating: "Time: took 1 h 10 m, estimated 45 m". */
function timeLine(t: Task, now: Date): string[] {
  const text = timeText({ estimate: t.estimate, spent: timeSpent(t, now), running: TIMED.includes(t.status) && !!t.timingSince });
  return text ? [`Time: ${text}`] : [];
}

/** The time of Tasks just completed, for calibrating the next estimates; empty when none has any. */
function tookLine(tasks: Task[], now: Date): string[] {
  const timed = tasks.filter((t) => t.spent > 0 && (t.status === "done" || t.status === "released"));
  return timed.length > 0 ? [`Time: ${timed.map((t) => `${t.id} ${timeText({ estimate: t.estimate, spent: t.spent, running: false })}`).join("; ")}.`] : [];
}

export function formatItem(found: FoundItem, schedule?: Schedule, now = new Date()): string {
  const where = `${found.file}:${found.line}`;
  switch (found.kind) {
    case "goal": {
      const g = found.item;
      return [
        `Goal ${g.id}: ${g.title} (${statusText(g)})`,
        ...(g.outcome ? [`Outcome: ${g.outcome}`] : []),
        ...(g.reason ? [`Reason: ${g.reason}`] : []),
        `Ref: ${g.ref}`,
        `Roadmap line: ${where}`,
        `Plan File: ${found.planFile}`,
        ...(g.claim ? [`Claimed by: Session ${g.claim.session}${g.claim.since ? ` since ${g.claim.since}` : ""}`] : []),
        ...goalTime(g, schedule?.goals.find((x) => x.id === g.id)),
        ...[waitLine(waitTotals(found.tasks, now))].filter((l): l is string => !!l),
        ...goalTaskLines(found.tasks),
      ].join("\n");
    }
    case "task": {
      const t = found.item;
      return [
        `Task ${t.id}: ${t.title} (${t.status})`,
        `Ref: ${found.ref}`,
        `Plan File: ${where}`,
        ...(t.summary ? [`Summary: ${t.summary}`] : []),
        ...(t.code.length > 0 ? [`Code: ${t.code.join(", ")}`] : []),
        ...(t.movedFrom ? [`Moved from: ${t.movedFrom}`] : []),
        ...(t.addedBy ? [`Added by Detour ${t.addedBy}`] : []),
        ...(t.droppedBy ? [`Dropped by Detour ${t.droppedBy}`] : []),
        ...(t.reason ? [`Reason: ${t.reason}`] : []),
        ...(t.helper ? [`Helper: ${helperText(t)}`] : []),
        ...(t.evidence ? [`Evidence: ${t.evidence}`] : []),
        ...(stepWaits(t, now).length > 0 ? ["Waits:", ...stepWaits(t, now).map((w) => `- ${stepWaitLine(w)} (since ${w.at})`)] : []),
        ...(found.reports.length > 0 ? ["Reports:", ...found.reports.map((r) => `- ${r.id} ${r.title} (${r.written}, ${sayBytes(r.bytes)}): progressor://${r.goal}/${r.id}`)] : []),
        ...timeLine(t, now),
      ].join("\n");
    }
    case "report": {
      const r = found.item;
      return [`Report ${r.id}: ${r.title} (step ${r.task}, written ${r.written}${r.session ? ` by ${r.session}` : ""})`, `Ref: ${found.ref}`, `File: ${found.file}`, "", found.text.trim()].join("\n");
    }
    case "detour":
      return [formatDetour(found.item), `Ref: ${found.ref}`, `Plan File: ${where}`].join("\n");
    case "decision":
      return [`Decision ${found.item.id}: ${found.item.text}`, `Ref: ${found.ref}`, `Plan File: ${where}`].join("\n");
    case "note": {
      const n = found.item;
      return [
        `Note ${n.id}: ${n.text} (${n.resolved ? "resolved" : "open"})`,
        `Ref: ${found.ref}`,
        `Plan File: ${where}`,
        ...(n.from ? [`Spotted while working on: ${n.from}`] : []),
      ].join("\n");
    }
    case "hand test": {
      const h = found.item;
      return [
        `Hand test ${h.id}: ${h.text} (${handTestWord[h.result]})`,
        `Ref: ${found.ref}`,
        `Plan File: ${where}`,
        ...(h.task ? [`About Task: ${h.task}`] : []),
        ...(h.note ? [`Developer's note: ${h.note}`] : []),
        ...(h.taskAdded ? [`Failure added Task: ${h.taskAdded}`] : []),
      ].join("\n");
    }
    case "idea": {
      const i = found.item;
      return [
        `Idea ${i.id}: ${i.title}`,
        `Ref: ${found.ref}`,
        `Roadmap line: ${where}`,
        ...i.notes.map((n) => `Note: ${n}`),
        ...(i.promotedTo ? [`Promoted to: ${i.promotedTo}`] : []),
      ].join("\n");
    }
    case "standing instruction":
      return [`${found.item.hard ? "HARD RULE" : "Standing Instruction"} ${found.item.id}: ${found.item.text}`, `Ref: ${found.ref}`, `Roadmap line: ${where}`].join(
        "\n",
      );
  }
}

/** "812 B" or "14 KB". */
const sayBytes = (n: number) => (n < 1024 ? `${n} B` : `${Math.ceil(n / 1024)} KB`);

/** A Goal's Tasks for get_item: the open ones with their summaries, then the finished and dropped ones by name. */
function goalTaskLines(tasks: Task[]): string[] {
  const done = tasks.filter((t) => t.status === "done");
  const dropped = tasks.filter((t) => t.status === "dropped");
  const open = tasks.filter((t) => t.status !== "done" && t.status !== "dropped");
  if (tasks.length === 0) return ["Tasks: none yet."];
  return [
    `Tasks (${done.length} of ${done.length + open.length} done):`,
    ...open.map((t) => `- ${taskLine(t)} (${t.status})${t.summary ? `: ${t.summary}` : ""}`),
    ...(done.length > 0 ? [`Done: ${done.map(taskLine).join("; ")}`] : []),
    ...(dropped.length > 0 ? [`Dropped: ${dropped.map(taskLine).join("; ")}`] : []),
  ];
}

/** The helper info a state change was given, or nothing when none was. */
function helperOf(branch?: string, folder?: string, label?: string): HelperInfo | undefined {
  const h: HelperInfo = { ...(branch?.trim() ? { branch } : {}), ...(folder?.trim() ? { folder } : {}), ...(label?.trim() ? { label } : {}) };
  return Object.keys(h).length > 0 ? h : undefined;
}

/** One correct call per tool, added to the SDK's answer when a call has the wrong shape, so the next try is right. */
export const TOOL_EXAMPLES: Record<string, string> = {
  get_status: "get_status({})",
  get_item: 'get_item({ ref: "progressor://login/t2" })',
  add_hotfix: 'add_hotfix({ report: "Checkout fails with a 500 when the cart has a coupon" })',
  add_goal: 'add_goal({ title: "Ship login", outcome: "Users can sign in", tasks: [{ title: "Add form", estimate: "45m" }], claim: true })',
  update_goal: 'update_goal({ goal: "login", outcome: "Users can sign in with Google" })',
  move_goal: 'move_goal({ goal: "login", before: "billing" })',
  drop_goal: 'drop_goal({ goal: "login", reason: "Not needed any more" })',
  claim_goal: 'claim_goal({ goal: "login" }), or in another project: claim_goal({ goal: "login", project: "shop" })',
  start_project: 'start_project({ folder: "C:/Code/shop" })',
  resource: 'resource({ action: "claim", resource: "dev-window", reason: "running the UI test" })',
  release_goal: "release_goal({})",
  complete_goal: "complete_goal({})",
  add_tasks: 'add_tasks({ tasks: [{ title: "Fix typo", done: true, code: ["src/a.ts"], hand_test: "Check the button text" }] })',
  launch_readiness: "launch_readiness()",
  save_risk: 'save_risk({ title: "Windows paths break setup", likelihood: "medium", impact: "high", mitigation: "Test setup on Windows in CI", goals: ["tests-ci-deps"] })',
  save_milestone: 'save_milestone({ title: "First public release", why: "People can install it", target: "2026-12-15", goals: ["login", "docs"] })',
  add_small_fix: 'add_small_fix({ title: "Faster dev server start", summary: "Skip the type check on start.", code: ["vite.config.ts"] })',
  set_task_state: 'set_task_state({ task: "t2", state: "checked", evidence: "715 passed" })',
  update_tasks: 'update_tasks({ operations: [{ action: "complete", task: "t2" }, { action: "start", task: "t3" }] })',
  move_task: 'move_task({ task: "t2", to_goal: "billing" })',
  update_task: 'update_task({ task: "t2", estimate: "2h" })',
  start_detour: 'start_detour({ title: "Fix flaky test", reason: "It blocks the build" })',
  end_detour: 'end_detour({ ending: "merge back" })',
  save_decision: 'save_decision({ text: "Keep the old API for a release" })',
  save_note: 'save_note({ goal: "login", text: "The logout link is broken" })',
  ask_developer: 'ask_developer({ question: "Dark mode by default?", choices: ["Yes", "Follow the computer"] })',
  reply_to_developer: 'reply_to_developer({ message: "m2", reply: "Done: the button is bigger now." })',
  save_hand_test: 'save_hand_test({ text: "Open the login page and sign in", task: "t2" })',
  attach_picture: 'attach_picture({ path: "shot.png", caption: "The new login page" })',
  attach_report: 'attach_report({ goal: "login", task: "t2", title: "Test run", text: "715 passed" })',
  save_standing_instruction: 'save_standing_instruction({ text: "Ask me before changing the plan" })',
  update_context: 'update_context({ text: "What the project is, in a few lines" })',
  plan_history: 'plan_history({ restore: "20261107T101500123Z-1" })',
  handoff: 'handoff({ since: "2026-11-01", title: "Week of 2 November", text: "# Week of 2 November ..." })',
};

/**
 * Adds the fields a tool takes and its example to the SDK's answer to arguments of the wrong shape,
 * which otherwise names only the field that failed. The SDK builds every such answer in its createToolError.
 */
function withExamples(server: McpServer): void {
  const sdk = server as unknown as {
    createToolError?: (message: string) => { content: { type: "text"; text: string }[]; isError: true };
    _registeredTools?: Record<string, { inputSchema?: { shape?: Record<string, { isOptional?: () => boolean }> } }>;
  };
  const original = sdk.createToolError?.bind(server);
  if (!original) return;
  sdk.createToolError = (message) => {
    const name = /Invalid arguments for tool (\w+)/.exec(message)?.[1] ?? "";
    const shape = sdk._registeredTools?.[name]?.inputSchema?.shape ?? {};
    const required = Object.keys(shape).filter((f) => !shape[f]!.isOptional?.());
    const optional = Object.keys(shape).filter((f) => shape[f]!.isOptional?.());
    const fields = [...required.map((f) => `${f} (required)`), ...optional];
    const example = TOOL_EXAMPLES[name];
    const thisPlanOnly =
      /unrecognized key/i.test(message) && /"project"/.test(message) && !("project" in shape)
        ? [`${name} only works on this project's plan, so nothing was changed. To change another project's plan, use a tool that takes project.`]
        : [];
    return original(
      [message, ...thisPlanOnly, ...(fields.length > 0 ? [`${name} takes: ${fields.join(", ")}.`] : []), ...(example ? [`A correct call: ${example}`] : [])].join("\n"),
    );
  };
}

/**
 * Leaves the JSON Schema version line ("$schema") out of every tool's input schema in the tool list:
 * it tells the AI nothing and costs every app tokens on each tool. The SDK sets the tool-list handler
 * through setRequestHandler the first time a tool is registered, so call this before any is.
 */
function withoutSchemaVersion(server: McpServer): void {
  const inner = server.server;
  const set = inner.setRequestHandler.bind(inner) as (schema: unknown, handler: (...args: unknown[]) => unknown) => void;
  (inner as { setRequestHandler: unknown }).setRequestHandler = (schema: unknown, handler: (...args: unknown[]) => unknown) => {
    if (schema !== ListToolsRequestSchema) return set(schema, handler);
    return set(schema, async (...args: unknown[]) => {
      const result = (await handler(...args)) as { tools: { inputSchema?: Record<string, unknown> }[] };
      for (const tool of result.tools) delete tool.inputSchema?.$schema;
      return result;
    });
  };
}

/**
 * A tool's fields as a strict object: a field it doesn't take (a typo such as goall, or project on a
 * tool that only works on this plan) is refused instead of quietly dropped while the change goes ahead.
 */
function strictInput(config: unknown): unknown {
  const c = config as { inputSchema?: unknown };
  if (!c?.inputSchema || c.inputSchema instanceof z.ZodType) return config;
  return { ...c, inputSchema: z.strictObject(c.inputSchema as z.ZodRawShape) };
}

/** Runs a tool body, turning thrown domain errors into MCP tool errors the Agent can read. */
function respond(body: () => string) {
  try {
    return { content: [{ type: "text" as const, text: body() }] };
  } catch (e) {
    return { content: [{ type: "text" as const, text: (e as Error).message }], isError: true };
  }
}

export interface ServerOptions {
  /** The dashboard, so get_status can say where the Developer can open it; its url may come later. */
  dashboard?: { readonly url: string | undefined; readonly notice?: string | undefined; refresh(): Promise<void> };
  /** The project registry, for finding other projects; `~/.progressor/projects.json` unless set. */
  registryFile?: string;
  /** The settings for how Progressor works (settings.ts); `settings.json` next to the registry unless set. */
  settingsFile?: string;
  /** Where Claude Code keeps the user's settings (`.claude/settings.json` in it), for the hooks check; the home folder unless set. */
  claudeHome?: string;
  /** Where the answer to "is a newer Progressor out?" is kept (updateCheck.ts); beside the registry unless set, and not used under the tests unless set. */
  updateFile?: string;
  /** The running Progressor processes (servers.ts), for the chats in this project; read from `servers/` beside the registry unless set. */
  servers?: () => ServerRecord[];
  /** How pull requests are asked for (ci.ts), so steps follow them; the real commands and network unless set, and not used under the tests unless set. */
  ci?: CiDeps;
}

/** Whether the app is Claude Code, the one app with hooks; it names itself "claude-code". */
const isClaudeCode = (server: McpServer) => appFor(server.server.getClientVersion()?.name).id === "claude-code";

/** Another project's plan, as get_status shows it when given project: read-only, for changing it from here. */
export function formatOtherProject(other: Project, name: string): string {
  const roadmap = other.roadmap();
  const { shown, hidden } = collapseWaiting(roadmap.goals.filter((g) => !isClosed(g)));
  const lines = shown.map((g) => {
    if (other.heldElsewhere(g)) return `- ${g.id}: ${g.title} (${g.status}; an AI chat in that project is working on it, so only save_note can change it)`;
    if (g.status === "testing") return goalLine(g);
    let tasks: Task[] = [];
    try {
      tasks = other.plan(g.id).tasks.filter((t) => t.status !== "dropped");
    } catch {
      // a Goal whose Plan File cannot be read still shows
    }
    return [goalLine(g), ...(tasks.length > 0 ? [`  Tasks: ${tasks.map((t) => `${taskLine(t)} (${t.status})`).join("; ")}`] : [])].join("\n");
  });
  const rules = hardFirst(roadmap.standingInstructions);
  return [
    `Project ${name} (${other.root}): another project's plan, seen from ${other.from}. Changes you make to it are marked as made from ${other.from}.`,
    ...(roadmap.goals.length === 0 ? ["Its Roadmap has no Goals yet."] : []),
    ...(lines.length > 0 ? ["Goals:", ...lines] : []),
    ...(hidden > 0 ? [hiddenWaitingLine(hidden)] : []),
    ...closedGoalLines(roadmap.goals),
    ...(rules.length > 0 ? ["Its Standing Instructions (they apply to work on it):", ...rules.map((r) => `- ${ruleText(r)}`)] : []),
  ].join("\n");
}

/**
 * The folders the app has open, as MCP root URIs, or undefined when it does not report any (or
 * takes longer than `timeoutMs`). Call it once the app has connected.
 */
export async function appRoots(server: McpServer, timeoutMs: number): Promise<string[] | undefined> {
  if (!server.server.getClientCapabilities()?.roots) return undefined;
  try {
    const { roots } = await server.server.listRoots(undefined, { timeout: timeoutMs });
    return roots.map((r) => r.uri);
  } catch {
    return undefined;
  }
}

/**
 * The instructions an app gets when it connects: INSTRUCTIONS, then the rules and context for
 * everything (globalRules.ts), so they hold wherever Progressor runs, even in a folder with no plan.
 */
export function serverInstructions(global: GlobalNotes): string {
  const extra = globalInstructions(global);
  return extra ? `${INSTRUCTIONS}\n\n${extra}` : INSTRUCTIONS;
}

/** Days late or early, for the AI. */
const driftSaid = (days: number): string => (days === 0 ? "on time" : `${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ${days > 0 ? "late" : "early"}`);
const plainMilestone = (m: Milestone): string => `${m.id} ${m.title}${m.target ? `, target ${m.target}` : ""}${m.goals.length ? `, goals ${m.goals.join(", ")}` : ""}`;
/** A milestone and how it stands against its first plan, in one line for the AI. */
const milestoneSaid = (m: ActualMilestone): string =>
  [
    `${m.id} ${m.title}`,
    m.planned.target ? `planned for ${m.planned.target}` : "no target date",
    m.status === "dropped" ? "cancelled" : m.reached ? `reached ${m.reachedAt?.slice(0, 10) ?? ""}`.trim() : `${m.finished} of ${m.total} goals built`,
    ...(m.expected ? [`expected ${m.expected.slice(0, 10)}`] : []),
    ...(m.driftDays !== undefined ? [driftSaid(m.driftDays)] : []),
  ].join(", ");

export function createServer(project: Project, options: ServerOptions = {}): McpServer {
  // The rules and context for everything (globalRules.ts), beside the project list.
  const globalFile = globalFileFor(options.registryFile ?? defaultRegistryFile());
  const server = new McpServer({ name: "progressor", version: BUILD.version }, { instructions: serverInstructions(readGlobal(globalFile)) });
  withExamples(server);
  withoutSchemaVersion(server);
  // Steps follow pull requests (stepSync.ts): the kept answers beside the project list, as the dashboard keeps them.
  const ciDeps = options.ci ?? (process.env.VITEST ? undefined : realCiDeps());
  if (ciDeps) {
    const registry = options.registryFile ?? defaultRegistryFile();
    const settings = options.settingsFile ?? settingsFileFor(registry);
    project.followPullRequests({
      cacheFile: () => ciCacheFile(registry, project.root),
      deps: ciDeps,
      on: () => {
        try {
          return readSettings(settings, project.root).ci.enabled;
        } catch {
          return true;
        }
      },
    });
  }
  const servers = options.servers ?? (() => listServers(defaultServersDir(options.registryFile ?? defaultRegistryFile())));
  /** What the helper limit is counted against: the chats here (this project only) and the rules for everything. */
  const helperContext = (p: Project) => ({ ...(p === project ? { chats: chatsHere() } : {}), global: readGlobal(globalFile).rules });
  /** The chats running in this project now, this one included. */
  const chatsHere = () => {
    try {
      return liveSessions(project, servers());
    } catch {
      return [];
    }
  };
  // Each tool call is one change in the plan's history, named after the tool (history.ts).
  const toolName = new AsyncLocalStorage<string>();
  const register = server.registerTool.bind(server) as (name: string, config: unknown, cb: (...args: unknown[]) => unknown) => unknown;
  (server as { registerTool: unknown }).registerTool = (name: string, config: unknown, cb: (...args: unknown[]) => unknown) =>
    register(name, strictInput(config), (...args: unknown[]) => toolName.run(name, () => cb(...args)));
  // What the Developer wrote on the dashboard to the whole project (shown to whichever Session calls
  // first, with or without a Goal) and to the Goals this Session holds, now marked as shown.
  const takeNews = () =>
    newsLines(
      [PROJECT_TALK, ...project.claimedGoals().map((g) => g.id)]
        .filter((id) => project.hasNewFromDeveloper(id))
        .map((id) => ({ goal: id, from: project.takeNewFromDeveloper(id) })),
    );
  // The rules, context and wishlist this chat was last sent; tools that end with a status leave them
  // out while they are unchanged. get_status leaves them out too, but only in Claude Code with the hooks set up.
  let sentInstructions: string | undefined;
  const started = Date.now();
  const status = (brief = false, afterHook = false) => {
    const news = takeNews();
    const session = project.sessionStatus();
    const global = readGlobal(globalFile);
    const instructions = instructionLines(session, global);
    const said = instructions.join("\n");
    // The first status in a Claude Code chat whose session-start hook just gave the same rules and context in full.
    const fromHook =
      afterHook &&
      sentInstructions === undefined &&
      instructions.length > 0 &&
      startTold(startToldFile(options.registryFile), project.root, rulesFingerprint(session.standingInstructions, session.context, global), new Date(started - HOOK_SLACK_MS));
    const shown = fromHook
      ? [INSTRUCTIONS_AT_START, ...wishlistLines(session.wishes)]
      : brief && instructions.length > 0 && said === sentInstructions
        ? [INSTRUCTIONS_UNCHANGED]
        : instructions;
    sentInstructions = said;
    const held = new Set(session.held.map((s) => s.goal!.id));
    // Goals nobody is working on: said, but left unseen for the Session that claims them.
    const unheld = project
      .roadmap()
      .goals.filter((g) => !held.has(g.id) && g.status !== "dropped" && !project.heldElsewhere(g))
      .map((g) => {
        try {
          if (!project.hasNewFromDeveloper(g.id)) return { goal: g.id, messages: 0, answers: 0 };
          const talk = project.talk(g.id);
          return { goal: g.id, messages: talk.messages.filter((m) => m.state === "new").length, answers: talk.questions.filter((q) => q.state === "answered" && !q.seen).length };
        } catch {
          return { goal: g.id, messages: 0, answers: 0 };
        }
      });
    const elsewhereNews = elsewhereNewsLine(unheld);
    const toProject = projectTalkLine(project.projectMessages());
    const text = [
      ...news,
      ...(elsewhereNews ? [elsewhereNews] : []),
      ...(toProject ? [toProject] : []),
      formatStatus(
        session,
        project.schedule(estimatesOf(project)),
        [
          ...[project.formatNote(), settingsProblem(settingsFile)?.message, calibrationLine(project), session.held.length > 0 ? offerHint(readSettings(settingsFile, project.root).alternatives.offer) : undefined].filter((l): l is string => !!l),
          ...project.helperWarnings(),
          ...resourceLines(project.resources().list(), project.now()),
        ],
        goalWaits(session.goals),
        global,
        shown,
      ),
      ...session.held.filter((h) => h.goal!.release !== undefined && h.goal!.status !== "done").map((h) => `\n${releaseFor(project, h.goal!).text}`),
    ].join("\n");
    // The Developer's new hand-test marks are now shown, so the next status calls only later ones new.
    for (const s of session.held) if (s.handTests.some((h) => h.result !== "pending" && !h.seen)) project.acknowledgeHandTests(s.goal!.id);
    return text;
  };
  // Apps without Claude Code's hooks never hand the Agent the plan between calls, so results that
  // don't show the whole status end with where the work stands.
  const settingsFile = options.settingsFile ?? settingsFileFor(options.registryFile ?? defaultRegistryFile());
  const estimatesOf = (p: Project) => readSettings(settingsFile, p.root).estimates;
  const updateFile = options.updateFile ?? (process.env.VITEST ? undefined : updateFileFor(options.registryFile ?? defaultRegistryFile()));
  /** Once per newer version: the line telling the AI it is out; asks npm in the background when the answer is a day old. */
  const updateLine = (): string | undefined => {
    if (!updateFile) return undefined;
    const enabled = readSettings(settingsFile).updates.check;
    void refreshUpdate(updateFile, { enabled }).catch(() => undefined);
    return takeUpdateLine(updateFile, VERSION, howInstalled(), enabled);
  };
  /** Once per problem or new clash: what plan sync wants the AI to know (sync/notice.ts). */
  const syncLine = (): string | undefined => {
    if (!updateFile) return undefined;
    try {
      return takeSyncLine(syncStateFileFor(settingsFile), syncToldFileFor(settingsFile), readSettings(settingsFile).sync.enabled);
    } catch {
      return undefined;
    }
  };
  // Release goals (facts.ts): the facts the AI writes the changelog entry and version bump from.
  const releaseFor = (p: Project, g: Goal, bundles?: string[]) => {
    const r = readSettings(settingsFile, p.root).release;
    return releaseFacts(p, {
      goalId: g.id,
      bundles: bundles ?? (g.release !== undefined ? (g.bundles ?? []) : undefined),
      version: g.release !== undefined && g.release !== "next" ? g.release : undefined,
      files: r.files,
      changelog: r.changelog,
    });
  };
  const calibrationLine = (p: Project) => estimateLine(p.calibration(estimatesOf(p)));
  // Steps linked to their commits and tests (gitFacts.ts): recorded as they finish, with one warning
  // line for a step whose files still have changes not saved in git.
  const recordEvidence = (p: Project, finished: { task: Task; goal?: string; commits?: string[]; tests?: string }[]): string[] => {
    const s = readSettings(settingsFile, p.root).evidence;
    if (!s.record) return [];
    return finished.flatMap(({ task, goal, commits, tests }) => {
      if (task.status !== "done" && task.status !== "released") return [];
      // Said once per goal: later steps of a goal that is committed at the end stay quiet (complete_goal says it again).
      const warned = s.warnUncommitted && p.uncommittedWarned(task.id!, goal);
      const t = p.recordEvidence(task.id!, goal, { commits, tests });
      return s.warnUncommitted && t.uncommitted && !warned ? [`Warning: ${t.id} is done but its files have changes not saved in git. This is said once for each goal; the files still need saving before the goal is finished.`] : [];
    });
  };
  // Goals that wait on other goals (dependencies.ts): another project's goals are read, never changed.
  const goalLookup: GoalLookup = (wantedProject, goalId) => {
    try {
      const target = resolveProject(wantedProject, { registryFile });
      const other = new Project({ root: target.root, session: { id: "lookup", pid: process.pid }, clearStaleClaims: false });
      const g = other.roadmap().goal(goalId);
      return g ? { title: g.title, status: g.status } : undefined;
    } catch {
      return undefined;
    }
  };
  const unknownWaits = (p: Project, goalId: string) =>
    p
      .waitingOn(goalId, goalLookup)
      .filter((w) => w.state === "unknown")
      .map((w) => `Note: found no goal ${w.ref.raw}; it won't hold ${goalId} up.`);
  /** "waits on X (not finished)" for each open goal that still waits on another. */
  const goalWaits = (goals: Goal[]) =>
    new Map(
      goals
        .filter((g) => g.waitsOn?.length && g.status !== "done" && g.status !== "dropped")
        .flatMap((g) => {
          const text = waitsText(project.waitingOn(g.id, goalLookup));
          return text ? [[g.id, text] as const] : [];
        }),
    );
  // Recurring goals (routines.ts): due ones are added by get_status without asking, one line each.
  const routineLines = (p: Project): string[] => {
    try {
      if (!readSettings(settingsFile, p.root).routines.enabled) return [];
      return p.runRoutines().map((g) => `Routine ${g.fromRoutine} added goal ${g.id} "${g.title}" (${everyWords(p.roadmap().routine(g.fromRoutine!)?.every ?? "")}).`);
    } catch {
      return []; // a routine never fails the status
    }
  };
  const waitsOnInput = z.array(z.string()).optional().describe("Goals it waits on: IDs here, or <project>/<goal-id>.");
  const commitsInput = z.array(z.string()).optional().describe("Its commits' short hashes; found from git when left out.");
  const testsInput = z.string().optional().describe("The test run behind it, in a few words ('715 passed').");
  const withNow = (text: string) => `${text}\n${nowLine(project.sessionStatus())}`;
  const { dashboard, registryFile } = options;
  project.history = (root) => readSettings(settingsFile, root).history;
  project.claims = (root) => readSettings(settingsFile, root).claims;
  // Archiving by itself pauses while the plan is synced between computers: the archive is not synced.
  project.archive = (root) => {
    const s = readSettings(settingsFile, root);
    return { ...s.archive, enabled: s.archive.enabled && !s.sync.enabled };
  };
  // Told once per Session: each get_status after that would only repeat it.
  let hooksChecked = false;
  let appNoticed = false;
  let hooksMissing = false;
  // The plan check-up runs by itself once per Session (see get_status).
  let checkedUp = false;
  let archivedOnce = false;
  // The reminder about untried things to try: at most one line a day (untried.ts), by the project's clock.
  const remindOnce = oncePerDay(() => project.now());
  const untriedReminder = (): string | undefined => {
    try {
      const untried = project
        .roadmap()
        .goals.filter((g) => g.status !== "dropped")
        .flatMap((g) => project.plan(g.id).handTests.filter((h) => h.result === "pending").map((h) => ({ goal: g.id, at: h.added?.at })));
      const line = reminderLine(summarizeUntried(untried), project.now());
      const grown = backlogNudge(untried, project.now()) !== undefined;
      return remindOnce(
        line && grown
          ? `${line} The pile has grown: try them yourself now (save_hand_test with an id and a result), and tell the Developer the dashboard's Things to try page can close the old ones in one go.`
          : line,
      );
    } catch {
      return undefined; // a reminder never fails the status
    }
  };
  // The risks list (risks.ts) is the AI's to keep: a project without one is nudged once per chat, and
  // serious risks nothing is reducing are named in get_status until a goal is linked or they change.
  let riskNudged = false;
  const riskReminder = (): string | undefined => {
    try {
      const risks = project.risks();
      if (risks.length === 0) {
        if (riskNudged) return undefined;
        riskNudged = true;
        return "This project has no risks list yet: add the risks you notice as you work (what could go wrong, how likely, how bad, what would reduce it) with save_risk. Nobody has to ask.";
      }
      const goals = new Map(project.roadmap().goals.map((g) => [g.id, g.status]));
      const serious = unreducedSeriousRisks(risks, (id) => goals.get(id));
      return serious.length > 0
        ? `Serious risks nothing is reducing: ${serious.map((r) => `${r.id} ${r.title}`).join("; ")}. Link a goal that reduces each (save_risk with goals), plan one, or update the risk if it has changed.`
        : undefined;
    } catch {
      return undefined; // a reminder never fails the status
    }
  };
  // Milestones (milestones.ts) are the AI's to plan and keep: a project without any is nudged once per
  // chat, and get_status names the milestone being worked towards and how it stands against its plan.
  let milestoneNudged = false;
  const milestoneReminder = (): string | undefined => {
    try {
      if (project.milestones().length === 0) {
        if (milestoneNudged) return undefined;
        milestoneNudged = true;
        return "This project has no milestones yet: once its direction is clear, plan 2 to 5 milestones above its goals (save_milestone with a title, why it matters, a target date and the goals under it). The plan as first made is kept and set beside what really happens, so plan them with care. Nobody has to ask.";
      }
      const now = currentMilestone(project.actualMilestones());
      return now ? `Milestone now: ${milestoneSaid(now)}.` : undefined;
    } catch {
      return undefined; // a reminder never fails the status
    }
  };
  /** After a goal is finished: the milestone it reached, if it was the last goal left under one. */
  const finishedGoalMilestone = (p: Project, goalId: string): string => {
    try {
      const m = p.actualMilestones().find((x) => x.status === "open" && x.reached && x.goals.some((g) => g.id === goalId));
      return m ? ` Milestone ${m.id} ${m.title} is reached with this goal${m.driftDays !== undefined ? ` (${driftSaid(m.driftDays)} against its first plan)` : ""}.` : "";
    } catch {
      return "";
    }
  };
  /** After a goal is finished: the open risks linked to it, for the AI to mark reduced or closed. */
  const finishedGoalRisks = (p: Project, goalId: string): string => {
    try {
      return p
        .risks()
        .filter((r) => r.status === "open" && r.goals.includes(goalId))
        .map((r) => ` Risk ${r.id} ${r.title} is linked to this goal: now that it is finished, mark it reduced or closed with save_risk, or say why it is still open.`)
        .join("");
    } catch {
      return "";
    }
  };
  /** After a goal is finished: ask the AI to draft milestones and risks when the project has none in use. */
  const finishedGoalUpkeep = (p: Project): string => {
    try {
      const milestones = p.actualMilestones();
      const risks = p.risks();
      return upkeepAtFinish({
        milestones: milestones.length,
        milestonesAhead: milestones.filter((m) => m.status === "open" && !m.reached).length,
        risks: risks.length,
        risksOpen: risks.filter((r) => r.status !== "closed").length,
      });
    } catch {
      return ""; // a nudge never fails the completion
    }
  };
  const hooksLine = (): string | undefined => {
    if (hooksChecked || !isClaudeCode(server)) return undefined;
    hooksChecked = true;
    const advice = hooksAdvice(project.root, options.claudeHome ?? homedir(), launchFor({ viaNpx: startedViaNpx(), viaUvx: startedViaUvx(), platform: process.platform, installed: installedProgram(process.env, process.platform), shared: sharedWanted(process.env), ...hubPort(process.env) }));
    if (advice) hooksMissing = true;
    return advice;
  };
  // The plan a tool acts on: this project's, or with `project` another one's, changed from here.
  const planOf = (wanted: string | undefined): Project => {
    if (!wanted?.trim()) return project;
    const target = resolveProject(wanted, { registryFile });
    return sameFolder(target.root, project.root) ? project : project.elsewhere(target.root, projectEntry(project.root).name);
  };
  // Every tool holds the plan it acts on while it reads and rewrites it (lock.ts), as one change in its history.
  // Every reply on this project's plan ends with anything new from the Developer (get_status puts it first).
  const respondIn = (wanted: string | undefined, body: (p: Project) => string) =>
    respond(() => {
      const p = planOf(wanted);
      return p.transaction(toolName.getStore() ?? "tool", () => {
        // Steps follow local git by themselves (stepSync.ts); a failure here never fails the tool.
        let synced: string | undefined;
        if (p === project) {
          try {
            synced = project.syncWithGit(chatsHere());
          } catch {
            synced = undefined;
          }
        }
        const text = body(p);
        if (p !== project) return text;
        const news = takeNews();
        return [text, ...(synced ? [synced] : []), ...news].join("\n");
      });
    });
  const nameOf = (p: Project) => projectEntry(p.root).name;
  // Working on another project from here (settings.ts anyFolder): claiming its goals and starting a plan in a folder.
  const NEEDS_ANY_FOLDER = "Working on another project from here is turned off in Settings (Work on other projects from any folder), so nothing was changed. Turn it on there, or do this from that project's own folder.";
  const requireAnyFolder = () => {
    if (!readSettings(settingsFile, project.root).anyFolder.enabled) throw new Error(NEEDS_ANY_FOLDER);
  };
  // What a change to another project's plan answers with, instead of where this project's work stands.
  const doneIn = (p: Project, text: string) =>
    p === project ? withNow(text) : `${text}\nThat was in project ${nameOf(p)}; it is marked there as updated from ${p.from}.`;

  server.registerTool(
    "get_status",
    {
      title: "Get status",
      description:
        "Summary of the Goals this Session holds (current, waiting and next Tasks, open Detour, decisions, open notes) and the Standing Instructions. Call it at the start of every conversation and after context compression. With project: another project's Goals and Tasks, to change them from here. With for_helper: only the rules, for a helper agent's brief.",
      inputSchema: {
        project: otherProject,
        check: z.boolean().optional().describe("Also run the plan check-up and list everything it found."),
        for_helper: z.boolean().optional().describe("Only the rules (for everything, then this project's, hard rules first), as a block for a helper's brief."),
        full: z.boolean().optional().describe("Print the Standing Instructions, Important context and wishlist in full even if unchanged."),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ project: wanted, check, for_helper, full }) => {
      if (for_helper) return respondIn(undefined, () => formatRules(project.roadmap().standingInstructions, readGlobal(globalFile)));
      // The Session serving the dashboard may have ended; if so, this one takes over.
      await dashboard?.refresh().catch(() => undefined);
      const routined = wanted?.trim() ? [] : routineLines(project);
      return respondIn(wanted, (p) => {
        if (p !== project) return formatOtherProject(p, nameOf(p));
        // A Goal another chat handed to the next one is taken by the first get_status of a chat that holds none.
        const handed = project.takeHandedGoals().map((g) => `Goal ${g.id} was handed to this chat; it is claimed for you.`);
        // The plan check-up (checkup.ts): once per Session by itself, or every finding when asked.
        const settings = readSettings(settingsFile, project.root).checkup;
        let checked: string[] = [];
        if (check) {
          const r = checkUp(project, { repair: settings.autoRepair });
          checked = r.findings.length === 0 ? ["Plan check-up: nothing wrong."] : ["Plan check-up:", ...r.findings.map((f) => `- ${f.fixed ? "Fixed: " : ""}${f.text}`)];
        } else if (settings.onStatus && !checkedUp) {
          checkedUp = true;
          const line = checkupLine(checkUp(project, { repair: settings.autoRepair }));
          if (line) checked = [line];
        }
        // Finished goals move into the archive by themselves, once per Session, and are never mentioned.
        if (!archivedOnce) {
          archivedOnce = true;
          try {
            if (project.archive(project.root).enabled) project.archiveFinished();
          } catch {
            // a tidy-up never fails the status
          }
        }
        const hooks = hooksLine();
        // An app without hooks is told once per chat what to do in their place (apps.ts); only when it has named itself.
        let appNotice: string | undefined;
        if (!appNoticed && server.server.getClientVersion()?.name) {
          appNoticed = true;
          appNotice = appNoticeLine(appFor(server.server.getClientVersion()?.name));
        }
        let now: string;
        try {
          // The rules are repeated in full only the first time, when they changed, or when asked. Only Claude Code
          // with the hooks set up gets them back after context compression; every other app always gets them in full.
          const quiet = !full && !hooksMissing && isClaudeCode(server);
          now = status(quiet, quiet);
        } catch (e) {
          // A plan that can't be read still gets what the check-up found, which says why.
          throw checked.length > 0 ? new Error(`${(e as Error).message}\n${checked.join("\n")}`) : e;
        }
        const elsewhere = takeElsewhereLine(project, seenFile(registryFile));
        // A rule or context for everything changed while this project had a chat running (globalNotice.ts).
        const ruleNotice = takeGlobalNotice(globalFile, project.root);
        const reminder = untriedReminder();
        const risky = riskReminder();
        const milestone = milestoneReminder();
        const update = updateLine();
        const synced = syncLine();
        const others = chatsHere().filter((c) => c.session !== project.session.id);
        const overLimit = helperWarning(project, { chats: chatsHere(), global: readGlobal(globalFile).rules });
        const chats = others.length > 0 ? `Other chats in this project: ${others.map((c) => `${c.session} (${c.goals.length > 0 ? `holds ${c.goals.map((g) => g.id).join(", ")}` : "no Goal"})`).join(", ")}` : undefined;
        return [
          ...handed,
          now,
          ...routined,
          ...checked,
          ...(reminder ? [reminder] : []),
          ...(risky ? [risky] : []),
          ...(milestone ? [milestone] : []),
          ...(ruleNotice ? [ruleNotice] : []),
          ...(elsewhere ? [elsewhere] : []),
          ...(hooks ? [hooks] : []),
          ...(appNotice ? [appNotice] : []),
          ...(update ? [update] : []),
          ...(synced ? [synced] : []),
          ...(chats ? [chats] : []),
          ...overLimit,
          `Project folder: ${project.root}`,
          ...(dashboard?.url ? [`Dashboard: ${dashboard.url}`] : []),
          ...(dashboard?.url && dashboard.notice ? [`Dashboard note: ${dashboard.notice}`] : []),
        ].join("\n");
      });
    },
  );

  server.registerTool(
    "get_item",
    {
      title: "Get item",
      description:
        "Look up one Goal, Task, Detour, decision, note or Standing Instruction by its ref (progressor://<goal>/<item> or progressor://roadmap/<instruction>), with its file and line. For where the work stands overall, use get_status.",
      inputSchema: {
        ref: z.string().optional().describe("A ref such as progressor://login/t2 or progressor://roadmap/i1."),
        refs: z.array(z.string()).max(10).optional().describe("Up to 10 refs instead of ref; a bad one reports its own error."),
        project: otherProject,
      },
      annotations: { readOnlyHint: true },
    },
    ({ ref, refs, project: wanted }) =>
      respondIn(wanted, (p) => {
        if (!refs?.length) {
          if (!ref) throw new Error("Give a ref, or refs for several.");
          return formatItem(p.getItem(ref), p.schedule(estimatesOf(p)), p.now());
        }
        const schedule = p.schedule(estimatesOf(p));
        return [...(ref ? [ref] : []), ...refs]
          .map((r) => {
            try {
              return formatItem(p.getItem(r), schedule, p.now());
            } catch (e) {
              return `${r}: ${(e as Error).message}`;
            }
          })
          .join("\n\n");
      }),
  );

  server.registerTool(
    "add_goal",
    {
      title: "Add Goal",
      description:
        "Add a Goal to the end of the Roadmap, with an Outcome and Tasks that each have a short title, files, a one-line summary and an estimate; tell the Developer the plan in a few plain lines first. claim: true also claims it. A title another Goal has is refused unless allow_duplicate. For finished work, set done on the Goal and every Task.",
      inputSchema: {
        title: z.string().trim().min(1).describe("A few words, such as 'Ship OAuth login'."),
        id: z
          .string()
          .optional()
          .describe("A short ID for refs, such as 'web-ui' (lowercase, digits, dashes); made from the title when left out."),
        outcome: outcome.optional(),
        estimate: z
          .string()
          .optional()
          .describe("The whole Goal's estimate, such as '6h', while its Tasks have none; else the sum of its Tasks'."),
        tasks: z.array(newTaskInput).optional(),
        allow_duplicate: z.boolean().optional().describe("Add it even if another Goal has the same title."),
        done: z.boolean().optional().describe("Record a finished Goal; every Task then needs done: true."),
        claim: z.boolean().optional().describe("Claim it now to start work. With project, only while Settings' 'Work on other projects from any folder' is on."),
        waits_on: waitsOnInput,
        release: z
          .boolean()
          .optional()
          .describe("A release goal: it bundles the finished goals no earlier release took; the reply gives the facts for the changelog and version bump."),
        bundles: z.array(z.string()).optional().describe("For a release goal: the goals it bundles, instead of all unreleased ones."),
        repeat: z
          .string()
          .optional()
          .describe("Make it recur: 1d, 1w, 2w, 1mo or a weekday (monday); the next is added when due, once the last is finished or dropped."),
        project: otherProject,
      },
    },
    ({ title, id, outcome, estimate, tasks, allow_duplicate, done, claim, waits_on, release, bundles, repeat, project: wanted }) =>
      respondIn(wanted, (p) => {
        if (p !== project && claim && !done) requireAnyFolder();
        if (repeat !== undefined && !parseEvery(repeat)) throw new Error(`Say how often it comes back: 1d, 1w, 2w, 1mo or a weekday such as monday (not "${repeat}").`);
        const goal = p.addGoal(title, newTasks(tasks), { id, outcome, estimate: readEstimate(estimate) ?? undefined, allowDuplicate: allow_duplicate, done });
        if (waits_on?.length) p.setWaitsOn(goal.id, waits_on);
        let facts = "";
        if (release || bundles?.length) {
          const f = releaseFor(p, goal, bundles);
          p.setRelease(goal.id, f.version ?? "next", f.bundles);
          // Held release goals show their facts in the status; otherwise the reply carries them.
          if (!claim || p !== project) facts = `\n${f.text}`;
        }
        if (repeat !== undefined) {
          const r = p.repeatGoal(goal.id, repeat);
          facts = `\nComes back ${everyWords(r.every)} (routine ${r.id}).${facts}`;
        }
        const unknown = waits_on?.length ? unknownWaits(p, goal.id) : [];
        const n = tasks?.length ?? 0;
        if (unknown.length > 0) return [`Added Goal ${goal.id} (${goal.ref}) with ${n} Tasks.`, ...unknown].join("\n") + facts;
        if (p !== project) {
          const held = claim && !done ? (p.claimGoal(goal.id), ", claimed by this Session") : "";
          return doneIn(p, (done ? `Recorded finished Goal ${goal.id} (${goal.ref}) with ${n} done Tasks.` : `Added Goal ${goal.id} (${goal.ref}) with ${n} Tasks${held}.`) + facts);
        }
        if (done) return `Recorded finished Goal ${goal.id} (${goal.ref}) with ${n} done Tasks.${facts}`;
        const learned = calibrationLine(p);
        if (claim) {
          project.claimGoal(goal.id);
          return `Added Goal ${goal.id} (${goal.ref}) with ${n} Tasks, claimed by this Session.${facts}${learned ? `\n${learned}` : ""}\n\n${status(true)}`;
        }
        const total = goal.estimate ?? (tasks ?? []).reduce((sum, t) => sum + (readEstimate(t.estimate) || 0), 0);
        return `Added Goal ${goal.id} "${goal.title}" (${goal.ref}): ${n} ${n === 1 ? "step" : "steps"}${total ? `, estimate ${sayDuration(total)}` : ""}. Claim it with claim_goal to work on it.${learned ? `\n${learned}` : ""}${facts}`;
      }),
  );

  server.registerTool(
    "add_hotfix",
    {
      title: "Add hotfix",
      description:
        "Add a hotfix: a bug the Developer wants fixed before any other work, often from a customer. Pass the report word for word. It goes to the top of the Roadmap with two Tasks (a test that shows the bug, then the fix), and every Session is told until one claims it. claim: true claims it now; otherwise finish your current step first, then claim it.",
      inputSchema: {
        report: z.string().min(1).describe("The bug report as written: what goes wrong and how to make it happen."),
        title: z.string().optional().describe("A few words; the report's first line when left out."),
        claim: z.boolean().optional().describe("Claim it now. With project, only while Settings' 'Work on other projects from any folder' is on."),
        project: otherProject,
      },
    },
    ({ report, title, claim, project: wanted }) =>
      respondIn(wanted, (p) => {
        if (p !== project && claim) requireAnyFolder();
        const goal = p.addHotfix(report, { title });
        if (p !== project) {
          if (claim) p.claimGoal(goal.id);
          return doneIn(p, `Added hotfix ${goal.id} (${goal.ref}) at the top of the Roadmap${claim ? ", claimed by this Session" : ""}.`);
        }
        if (claim) {
          project.claimGoal(goal.id);
          return `Added hotfix ${goal.id} (${goal.ref}), claimed by this Session. Start with t1: a test that shows the bug.\n\n${status(true)}`;
        }
        return withNow(`Added hotfix ${goal.id} (${goal.ref}) at the top of the Roadmap. Finish the step you are on, then claim it with claim_goal.`);
      }),
  );

  server.registerTool(
    "update_goal",
    {
      title: "Update Goal",
      description:
        "Rename a Goal or set its Outcome, estimate, waits_on or for_launch. It needs no Claim; its ID, refs and Plan File stay. To change its Tasks, claim it and use add_tasks, update_task or update_tasks.",
      inputSchema: {
        goal: goalId,
        title: z.string().trim().min(1).optional().describe("The new title."),
        outcome: outcome.optional().describe("The new Outcome; empty removes it."),
        estimate: estimateText
          .optional()
          .describe("The whole Goal's estimate, such as '6h', covering open Tasks without one; empty removes it."),
        waits_on: waitsOnInput.describe("Goals it waits on, replacing any (empty: none): IDs here, or <project>/<goal-id>."),
        for_launch: z
          .boolean()
          .optional()
          .describe("true: needed for the launch (Ready to launch? and launch_readiness count it); false: no longer. Mark them as soon as you know, unasked."),
        project: otherProject,
      },
    },
    ({ goal, title, outcome, estimate, waits_on, for_launch, project: wanted }) =>
      respondIn(wanted, (p) => {
        const g = p.updateGoal(goal, { title, outcome, estimate: readEstimate(estimate) });
        if (waits_on) p.setWaitsOn(goal, waits_on);
        if (for_launch !== undefined) p.setForLaunch([goal], for_launch);
        const item = [formatItem(p.getItem(g.ref), p.schedule(estimatesOf(p))), ...(waits_on?.length ? unknownWaits(p, goal) : [])].join("\n");
        return p === project ? item : doneIn(p, item);
      }),
  );

  server.registerTool(
    "launch_readiness",
    {
      title: "Launch readiness",
      description:
        "Answer 'are we ready to launch?': what still stands before the launch or next release, by who it waits on, with serious risks nothing is reducing; the same as the dashboard's Ready to launch? page. It counts the next open release goal's bundle, else goals marked for_launch, else every open goal.",
      inputSchema: { project: otherProject },
    },
    ({ project: wanted }) => respondIn(wanted, (p) => readinessText(p.readiness())),
  );

  server.registerTool(
    "move_goal",
    {
      title: "Move Goal",
      description:
        "Move a Goal right before or after another Goal (give exactly one of before and after). The dashboard lists the Goals that need the Developer in this order too, so put the one they should check first in front.",
      inputSchema: {
        goal: goalId,
        before: z.string().optional().describe("The Goal to move it in front of."),
        after: z.string().optional().describe("The Goal to move it behind."),
        project: otherProject,
      },
    },
    ({ goal, before, after, project: wanted }) =>
      respondIn(wanted, (p) => {
        const order = ["Goals in order:", ...p.moveGoal(goal, { before, after }).map((g) => goalLine(g))].join("\n");
        return p === project ? order : doneIn(p, order);
      }),
  );

  server.registerTool(
    "drop_goal",
    {
      title: "Drop Goal",
      description:
        "Drop a Goal that will not be done, with the reason; its Plan File stays as a record and this Session's Claim is released. Not for a done Goal or one another running Session holds. To drop one Task, use update_tasks (action drop).",
      inputSchema: {
        goal: goalId,
        reason: z.string().min(1).describe("Why the Goal will not be done."),
        stop_repeating: z.boolean().optional().describe("For a routine's goal: also stop the routine."),
      },
    },
    ({ goal, reason, stop_repeating }) =>
      respondIn(undefined, () => {
        const g = project.dropGoal(goal, reason, { stopRepeating: stop_repeating });
        const routine = g.fromRoutine ? project.roadmap().routine(g.fromRoutine) : undefined;
        if (stop_repeating && g.fromRoutine) return `Dropped Goal ${g.id}: ${g.reason} It won't come back.`;
        if (routine) return `Dropped Goal ${g.id}: ${g.reason} Routine ${routine.id} still brings it back ${everyWords(routine.every)} (stop_repeating stops it).`;
        return `Dropped Goal ${g.id}: ${g.reason}`;
      }),
  );

  server.registerTool(
    "claim_goal",
    {
      title: "Claim Goal",
      description:
        "Claim a Goal so only this Session works on it; other Goals it holds stay held (then pass goal to the tools that change one). Fails if another running Session holds it. Claiming a done Goal reopens it: its finished Tasks stay done and add_tasks adds to the same list.",
      inputSchema: {
        goal: goalId,
        takeover: z
          .boolean()
          .optional()
          .describe("Take it from another running Session; only when the Developer asks. Not with project."),
        project: otherProject,
      },
    },
    ({ goal, takeover, project: wanted }) =>
      respondIn(wanted, (p) => {
        if (p !== project) {
          requireAnyFolder();
          if (takeover) throw new Error("A Goal in another project cannot be taken over from here; it stays with the chat in that project that holds it.");
          p.claimGoal(goal);
          const tasks = p.plan(goal).tasks.filter((t) => t.status !== "dropped");
          return doneIn(p, [`Claimed Goal ${goal} in that project for this Session.`, ...(tasks.length > 0 ? [`Tasks: ${tasks.map((t) => `${taskLine(t)} (${t.status})`).join("; ")}`] : [])].join("\n"));
        }
        project.claimGoal(goal, { takeover });
        // Waiting never stops the work (nothing waits for the Developer); the AI is only told.
        const waits = readSettings(settingsFile, project.root).dependencies.warnOnClaim ? waitsText(project.waitingOn(goal, goalLookup)) : undefined;
        return waits ? `Note: Goal ${goal} ${waits}; carry on only where that work isn't needed first.\n\n${status(true)}` : status(true);
      }),
  );

  server.registerTool(
    "start_project",
    {
      title: "Start a project's plan",
      description:
        "Start a Progressor plan (like init) in a folder that has none, from a chat opened elsewhere, to then work on it with project. The folder must already exist; the reply confirms its full path. Only while Settings' 'Work on other projects from any folder' is on.",
      inputSchema: { folder: z.string().min(1).describe("The folder's full path, such as /home/me/shop.") },
    },
    ({ folder }) =>
      respondIn(undefined, () => {
        requireAnyFolder();
        project.startPlanIn(folder.trim());
        const entry = registerProject(folder.trim(), registryFile);
        return `Started a Progressor plan in ${entry.root} (project ${entry.name}). Add Goals to it from here with project: "${entry.name}".`;
      }),
  );

  server.registerTool(
    "resource",
    {
      title: "Shared resource",
      description:
        "A shared thing only one session or helper can use at a time (a single-instance dev window, plasmashell, a port). claim it before you or a helper start what needs it; if someone else holds it you are told who, since when and why: don't start it, do other work and try later. Claiming again refreshes it. It frees itself `minutes` after the last claim (default 30, at most 240), when its Session ends, or on release. Claim for a helper with label ('helper: media run'). release it as soon as the work ends, with the same label; another's only with force, when the Developer says the holder is gone. list shows who holds what.",
      inputSchema: {
        action: z.enum(["claim", "release", "list"]).describe("claim, release or list."),
        resource: resourceName.optional(),
        reason: z.string().max(300).optional().describe("To claim: why, in a few words; shown to whoever is refused."),
        label: resourceLabel,
        task: z.string().max(40).optional().describe("To claim: the Task it is for."),
        minutes: z.number().min(1).max(240).optional().describe("To claim: minutes until it frees itself (30 if omitted)."),
        force: z.boolean().optional().describe("To release someone else's; only when the Developer asks."),
      },
    },
    ({ action, resource, reason, label, task, minutes, force }) =>
      respondIn(undefined, () => {
        if (action === "list") {
          const held = project.resources().list();
          return held.length > 0 ? resourceLines(held, project.now()).join("\n") : "Nothing is in use.";
        }
        if (!resource?.trim()) throw new Error(`Name the resource to ${action}.`);
        if (action === "release")
          return project.resources().release(resource, { label, force })
            ? `Released ${resource.trim().toLowerCase().replace(/\s+/g, "-")}.`
            : `${resource} was not held, so there is nothing to release.`;
        if (!reason?.trim()) throw new Error("Say why you need it (reason).");
        const { lock, refreshed } = project.resources().claim(resource, { reason, label, task, minutes });
        return `${refreshed ? "Refreshed" : "Claimed"} ${lock.resource} for ${holderText(lock)}; it frees itself in ${lock.minutes} m. Call resource with action release when the work that needs it ends.`;
      }),
  );

  server.registerTool(
    "release_goal",
    {
      title: "Release Goal",
      description:
        "Release this Session's Claim on a Goal, leaving it paused for a later Session. With to, hand it over instead: another chat's Session ID (get_status lists them), which then holds it, or 'next' for the next chat whose get_status takes it.",
      inputSchema: {
        goal: heldGoal,
        to: z.string().max(40).optional().describe("A running Session's ID such as 's-1a2b3c', or 'next'. Not with project."),
        project: otherProject,
      },
    },
    ({ goal: id, to, project: wanted }) =>
      respondIn(wanted, (p) => {
        if (p !== project) {
          if (to?.trim()) throw new Error("A Goal in another project can't be handed to a chat from here; release it without to.");
          const released = p.releaseGoal(id);
          return doneIn(p, released ? `Released Goal ${released.id} in that project; it is now paused.` : "Nothing to release.");
        }
        if (to?.trim()) {
          const handed = project.handGoal(id, to, chatsHere().map((c) => ({ session: c.session, pid: c.pid })));
          return handed.claim?.session === HANDED_TO_NEXT
            ? `Handed Goal ${handed.id} to the next chat in this project: its get_status takes it. If nobody takes it within a day, it is paused.`
            : `Handed Goal ${handed.id} to Session ${handed.claim?.session}; it holds it now.`;
        }
        const goal = project.releaseGoal(id);
        return goal ? `Released Goal ${goal.id}; it is now paused.` : "This Session had no Goal to release.";
      }),
  );

  server.registerTool(
    "complete_goal",
    {
      title: "Complete Goal",
      description:
        "Mark the claimed Goal done and release it, once its Outcome is true and its Tasks are done, released or dropped. While hand tests are unmarked it is released as built and finishes when the last is marked (a failure reopens it with a new Task); unmarked_hand_tests_ok finishes it now, only when the Developer says to. claim_goal reopens it later.",
      inputSchema: {
        goal: heldGoal,
        hand_tests: z.array(z.string()).optional().describe("Things only the Developer can try by hand, saved as hand tests first."),
        next: z.string().optional().describe("The Goal to claim right after; the completion stands even if that fails."),
        unmarked_hand_tests_ok: z
          .boolean()
          .optional()
          .describe("Finish despite unmarked hand tests; only when the Developer says to."),
        project: otherProject,
      },
    },
    ({ goal: id, hand_tests, next, unmarked_hand_tests_ok, project: wanted }) =>
      respondIn(wanted, (p) => {
        const tests = filled(hand_tests, "hand test");
        if (next && p !== project) throw new Error("A Goal on another project's plan cannot be claimed from here; leave out next.");
        for (const text of tests) p.addHandTest(text, id);
        const options = { unmarkedHandTests: unmarked_hand_tests_ok };
        const ev = readSettings(settingsFile, p.root).evidence;
        const unsaved = ev.record && ev.warnUncommitted && p.goalUncommitted(id) === true;
        const goal = p.completeGoal(id, options);
        // The next Goal is claimed after the completion; if that fails, the completion stands.
        const claimNext = (): string => {
          if (!next) return "";
          try {
            project.claimGoal(next);
            return `

${status(true)}`;
          } catch (e) {
            return `
Could not claim ${next}: ${(e as Error).message}`;
          }
        };
        const unsavedLine =
          (unsaved ? ` Warning: some files this goal's steps touched still have changes not saved in git.` : "") + finishedGoalRisks(p, goal.id) + finishedGoalMilestone(p, goal.id) + finishedGoalUpkeep(p);
        if (goal.status === "testing") {
          const left = p.plan(goal.id).handTests.filter((h) => h.result === "pending").length;
          const said =
            `Goal ${goal.id} is built and waiting on the Developer's hand tests (${left} not marked yet); it is released. ` +
            "It finishes by itself when they mark the last one, and a failure reopens it with a new Task." + unsavedLine;
          return p === project
            ? `${said} Tell the Developer in one plain sentence that "${goal.title}" is built and ${left === 1 ? "one thing is" : `${left} things are`} waiting for them to try${dashboard?.url ? ` at ${dashboard.url}` : " on the dashboard"}.${claimNext()}`
            : doneIn(p, said);
        }
        // A finished release gets its handoff, written by the AI from the facts (handoff.ts).
        const handoff = goal.release !== undefined && readSettings(settingsFile, p.root).handoffs.afterRelease ? " Then write a handoff for this release with the handoff tool." : "";
        if (p !== project) return doneIn(p, `Goal ${goal.id} is done.${unsavedLine}${handoff}`);
        return `Goal ${goal.id} is done.${unsavedLine} Tell the Developer in one plain sentence that "${goal.title}" is finished${dashboard?.url ? `, and that they can see it at ${dashboard.url}` : ""}.${handoff}${claimNext()}`;
      }),
  );

  server.registerTool(
    "add_tasks",
    {
      title: "Add Tasks",
      description:
        "Append Tasks to the claimed Goal, each with an estimate. Set done on a finished Task to record a small change in this one call, with hand_test for what to try. Work outside the plan is a Detour; a quick fix that belongs to no Goal goes in add_small_fix.",
      inputSchema: { goal: heldGoal, tasks: z.array(addTaskInput).min(1), decisions: decisionsInput, project: otherProject },
    },
    ({ goal, tasks, decisions, project: wanted }) =>
      respondIn(wanted, (p) => {
        for (const t of tasks) filled(t.hand_tests, "hand test");
        const said = filled(decisions, "decision");
        const added = p.addTasks(newTasks(tasks.map(({ hand_test, hand_tests, ...t }) => t)), goal);
        const tests = tasks.flatMap((t, i) => [t.hand_test, ...(t.hand_tests ?? [])].flatMap((text) => (text?.trim() ? [p.addHandTest(text, goal, added[i]!.id)] : [])));
        for (const text of said) p.addDecision(text, goal);
        const warnings = recordEvidence(p, added.map((task) => ({ task, goal })));
        return doneIn(p, [`Added: ${added.map(taskLine).join("; ")}`, ...[calibrationLine(p)].filter((l): l is string => !!l), ...tests.map((h) => `Saved hand test ${h.id} about ${h.task}: ${h.text}`), ...warnings].join("\n"));
      }),
  );

  server.registerTool(
    "add_small_fix",
    {
      title: "Add small fix",
      description:
        "Record a small finished fix that belongs to no Goal (a typo, a dev-server speed-up, formatting) as a done step of the project's standing Small fixes goal. Nothing is claimed and held Goals are untouched. For a Goal's work use add_tasks with done: true.",
      inputSchema: {
        title: taskInput.shape.title,
        summary: taskInput.shape.summary,
        code: taskInput.shape.code,
        hand_test: addTaskInput.shape.hand_test,
        project: otherProject,
      },
    },
    ({ title, summary, code, hand_test, project: wanted }) =>
      respondIn(wanted, (p) => {
        const { goal, task, handTest } = p.addSmallFix({ title, summary, code, handTest: hand_test });
        return doneIn(
          p,
          [`Recorded ${goal.id}/${taskLine(task)} as done under ${goal.title}.`, ...(handTest ? [`Saved hand test ${handTest.id} about ${handTest.task}: ${handTest.text}`] : [])].join("\n"),
        );
      }),
  );

  const riskFields = {
    likelihood: z.enum(LEVELS).describe("How likely: low, medium or high."),
    impact: z.enum(LEVELS).describe("How bad: low, medium or high."),
    mitigation: z.string().optional().describe("What would reduce it; empty removes it."),
    owner: z.string().optional().describe("Who looks after it, such as 'your AI'; empty removes it."),
    goals: z.array(z.string()).optional().describe("Goals whose work reduces it; replaces the ones it has."),
    status: z.enum(RISK_STATUSES).optional().describe("open, reduced or closed."),
  };
  const riskSaid = (r: Risk) => `risk ${r.id} ${r.title}: ${r.status}, ${r.likelihood} likelihood, ${r.impact} impact${r.goals.length ? `, reduced by ${r.goals.join(", ")}` : ""}`;

  server.registerTool(
    "save_risk",
    {
      title: "Save risk",
      description:
        "Add a risk to the project's risks list (on the dashboard): what could go wrong, how likely, how bad, what would reduce it, its owner and the goals that reduce it. Add the ones you notice, unasked. With risk (its ID): change any field or its status (reduced once the work that lowers it is done, closed when it can no longer happen); keep the list true as goals finish.",
      inputSchema: {
        risk: z.string().optional().describe("A risk's ID ('r2') to change; leave out to add one (with title, likelihood and impact)."),
        title: taskInput.shape.title.optional().describe("What could go wrong, in a few words."),
        likelihood: riskFields.likelihood.optional(),
        impact: riskFields.impact.optional(),
        mitigation: riskFields.mitigation,
        owner: riskFields.owner,
        goals: riskFields.goals,
        status: riskFields.status,
        project: otherProject,
      },
    },
    ({ risk, title, likelihood, impact, project: wanted, ...rest }) =>
      respondIn(wanted, (p) => {
        if (risk) {
          const r = p.updateRisk(risk, { title, likelihood, impact, ...rest });
          return doneIn(p, `Updated ${riskSaid(r)}.`);
        }
        if (!title || !likelihood || !impact) throw new Error("A new risk needs a title, a likelihood and an impact.");
        const r = p.addRisk({ title, likelihood, impact, ...rest });
        return doneIn(p, `Added risk ${r.id} ${r.title} (${r.likelihood} likelihood, ${r.impact} impact)${r.goals.length ? `, reduced by ${r.goals.join(", ")}` : ""}.`);
      }),
  );

  server.registerTool(
    "save_milestone",
    {
      title: "Save milestone",
      description:
        "Add a milestone above the goals: a title, why it matters, a target date and its goals (a goal is in one milestone at most). Plan them yourself once the direction is clear; the dashboard sets the first plan beside what happened. With milestone (its ID): change any field, or cancel it (status dropped). After the day it was added, a change to its target, goals or status needs reason.",
      inputSchema: {
        milestone: z.string().optional().describe("A milestone's ID ('m2') to change; leave out to add one (with title)."),
        title: taskInput.shape.title.optional().describe("What reaching it means, in a few words."),
        why: z.string().optional().describe("Why it matters; empty removes it."),
        target: z.string().optional().describe("Target day, YYYY-MM-DD; empty removes it."),
        goals: z.array(z.string()).optional().describe("Goals under it; replaces the ones it has."),
        status: z.enum(MILESTONE_STATUSES).optional().describe("open (the usual) or dropped (cancelled)."),
        reason: z.string().optional().describe("Why its target, goals or status changed; needed after the day it was added."),
        project: otherProject,
      },
    },
    ({ milestone, title, project: wanted, ...rest }) =>
      respondIn(wanted, (p) => {
        const m = milestone ? p.updateMilestone(milestone, { title, ...rest }) : title ? p.addMilestone({ title, ...rest }) : undefined;
        if (!m) throw new Error("A new milestone needs a title.");
        const actual = p.actualMilestones().find((x) => x.id === m.id);
        return doneIn(p, `${milestone ? "Updated" : "Added"} milestone ${actual ? milestoneSaid(actual) : plainMilestone(m)}.`);
      }),
  );

  server.registerTool(
    "set_task_state",
    {
      title: "Set Task state",
      description:
        "Set a Task's state as soon as it changes. 'with a helper': a helper agent works on it (several can); give helper_branch, helper_folder and helper_label (get_status warns when a finished Task's helper branch has unmerged work). 'waiting on you': waiting on the Developer; tell them what you need. 'waiting on someone': on another person; give person and need. 'checked': you checked a helper's work, not merged yet; give evidence. 'released': merged and out (shipped, installed, published); counts as done. Also pending, in progress (one per Goal) and done. Keep within the helper limit get_status shows (one more is set, with a warning). To drop a Task, use update_tasks.",
      inputSchema: {
        goal: heldGoal,
        task: taskId,
        state: z.enum(states),
        helper_branch: helperBranch,
        helper_folder: helperFolder,
        helper_label: helperLabel,
        evidence,
        person: personInput,
        need: needInput,
        role: z.string().optional().describe("With person: their role, such as 'payments lawyer', kept on the project's people (empty removes it)."),
        project: otherProject,
      },
    },
    ({ goal, task, state, helper_branch, helper_folder, helper_label, evidence: proof, person, need, role, project: wanted }) =>
      respondIn(wanted, (p) => {
        if (role !== undefined && !person) throw new Error("role goes with person: say whose role it is.");
        const t = p.setTaskState(task, state, goal, { helper: helperOf(helper_branch, helper_folder, helper_label), evidence: proof, person, need });
        const waits = t.status === "waiting on someone" ? `, waiting on ${t.waitingFor}${t.need ? `: ${t.need}` : ""}` : "";
        const who = role !== undefined && person ? p.addPerson(person, role) : undefined;
        const said = [`Task ${taskLine(t)} is now ${t.status}${waits}.`, ...(who ? [who.role ? `${who.name} (${who.id}) is now: ${who.role}.` : `${who.name} (${who.id}) has no role now.`] : []), ...tookLine([t], new Date()), ...(state === "with a helper" ? helperWarning(p, helperContext(p)) : []), ...recordEvidence(p, [{ task: t, goal }])];
        return doneIn(p, said.join("\n"));
      }),
  );

  const operation = z.object({
    helper_branch: helperBranch,
    helper_folder: helperFolder,
    helper_label: helperLabel,
    evidence,
    person: personInput,
    need: needInput,
    action: z
      .enum(["start", "complete", "state", "drop", "estimate"])
      .describe("start, complete, state (to state), drop (with reason) or estimate."),
    task: taskId,
    goal: heldGoal,
    state: z.enum(states).optional().describe("For 'state': the new state."),
    reason: z.string().optional().describe("For 'drop': why it is no longer needed."),
    code: z.array(z.string()).optional().describe("For 'complete': files it touched, optionally with :line."),
    commits: commitsInput,
    tests: testsInput,
    hand_tests: handTestsInput,
    decisions: decisionsInput,
    summary: taskInput.shape.summary,
    estimate: estimateText.optional().describe("New estimate, such as '45m' (any action; needed for 'estimate'); empty removes it."),
  }).strict();
  server.registerTool(
    "update_tasks",
    {
      title: "Update Tasks",
      description:
        "Start, complete, drop or re-estimate Tasks, or set their state, several in one call. Start one before you change code for it (one in progress per Goal); complete it with the files it touched (code), and the new summary when what you built differs from it; drop one with the reason. Operations apply in order, all or nothing. 'state' takes set_task_state's fields. An operation can name its own goal.",
      inputSchema: { goal: heldGoal, operations: z.array(operation).min(1).max(25), project: otherProject },
    },
    ({ goal, operations, project: wanted }) =>
      respondIn(wanted, (p) => {
        const held = p !== project || project.claimedGoals().length > 1;
        // A Task completed again changes only its files and summary, and says so.
        for (const op of operations) {
          filled(op.hand_tests, "hand test");
          filled(op.decisions, "decision");
        }
        const was = operations.map((op) => {
          if (op.action !== "complete") return undefined;
          try {
            const status = p.taskStatus(op.task, op.goal ?? goal);
            return status === "done" || status === "released" ? status : undefined;
          } catch {
            return undefined;
          }
        });
        const ops: TaskOperation[] = operations.map(({ estimate, helper_branch, helper_folder, helper_label, commits: _commits, tests: _tests, hand_tests: _h, decisions: _d, ...op }) => {
          const helper = helperOf(helper_branch, helper_folder, helper_label);
          return { ...op, ...(helper ? { helper } : {}), estimate: readEstimate(estimate) };
        });
        const changed = p.updateTasks(ops, goal);
        const finished = changed.flatMap((c, i) => {
          const op = operations[i]!;
          const finishing = op.action === "complete" || (op.action === "state" && (op.state === "done" || op.state === "released"));
          return finishing && !was[i] ? [{ task: c.task, goal: c.goal, commits: op.commits, tests: op.tests }] : [];
        });
        const warnings = recordEvidence(p, finished);
        let handTests = 0;
        let decisions = 0;
        changed.forEach((c, i) => {
          const op = operations[i]!;
          if (op.action !== "complete") return;
          for (const text of op.hand_tests ?? []) {
            p.addHandTest(text, c.goal, c.task.id);
            handTests++;
          }
          for (const text of op.decisions ?? []) {
            p.addDecision(text, c.goal);
            decisions++;
          }
        });
        const now = new Date();
        // An estimate set in this call is said back; the others are left out, to keep the answer short.
        const est = (t: Task, i: number) => (operations[i]!.estimate !== undefined ? `, estimated ${t.estimate !== undefined ? sayDuration(t.estimate) : "none"}` : "");
        const name = (c: (typeof changed)[number]) => `${held ? `${c.goal}/` : ""}${taskLine(c.task)}`;
        // One Task: a short line in words ("Started", "Done", "Dropped"); several: one list.
        const one = (c: (typeof changed)[number], i: number) => {
          const op = operations[i]!;
          if (was[i]) return `Task ${name(c)} was already ${was[i]}; nothing else changed.${op.code?.length || op.summary?.trim() ? " Its files and summary were updated." : ""}`;
          if (op.action === "start") return `Started ${name(c)}${est(c.task, i)}.`;
          if (op.action === "complete") return `Done: ${name(c)}${est(c.task, i)}.`;
          if (op.action === "drop") return `Dropped ${name(c)}: ${op.reason ?? ""}`.trimEnd();
          return `${name(c)} is ${c.task.status}${est(c.task, i)}.`;
        };
        return doneIn(
          p,
          [
            // A step changed twice in one call (started, then finished) is said once, as it ends up.
            ...(() => {
              const last = changed.map((c, i) => ({ c, i })).filter(({ c }, j, all) => !all.slice(j + 1).some((o) => o.c.goal === c.goal && o.c.task.id === c.task.id));
              return [last.length === 1 ? one(last[0]!.c, last[0]!.i) : `Updated: ${last.map(({ c, i }) => `${name(c)} is ${c.task.status}${est(c.task, i)}`).join("; ")}.`];
            })(),
            ...tookLine(
              changed.filter((c, i) => operations[i]!.action === "complete" && !was[i]).map((c) => c.task),
              now,
            ),
            ...(operations.some((o) => o.state === "with a helper") ? helperWarning(p, helperContext(p)) : []),
            ...(handTests + decisions > 0
              ? [`Saved ${[handTests ? `${handTests} hand test${handTests === 1 ? "" : "s"}` : "", decisions ? `${decisions} decision${decisions === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")}.`]
              : []),
            ...warnings,
          ].join("\n"),
        );
      }),
  );

  server.registerTool(
    "move_task",
    {
      title: "Move Task",
      description:
        "Move a Task of a claimed Goal to another Goal, keeping its title, summary, files and state; it gets a new ID there (at the end, or before or after the Task given) and stays in the old Goal as dropped, saying where it went. The other Goal must not be dropped, done or held by another running Session; a Task in progress moves only if the other Goal has none in progress.",
      inputSchema: {
        goal: heldGoal.describe("The claimed Goal the Task is in, if this Session holds several."),
        task: taskId,
        to_goal: goalId.describe("The Goal to move it to."),
        before: z.string().optional().describe("A Task there to put it in front of."),
        after: z.string().optional().describe("A Task there to put it behind."),
      },
    },
    ({ goal, task, to_goal, before, after }) =>
      respondIn(undefined, () => {
        const from = goal ?? project.claimedGoal()?.id;
        const moved = project.moveTask(task, to_goal, { before, after }, goal);
        return withNow(
          `Moved ${task} ${moved.title} from ${from} to ${to_goal} as ${moved.ref}. The old ${task} stays in ${from}, dropped with the reason it moved.`,
        );
      }),
  );

  server.registerTool(
    "update_task",
    {
      title: "Update Task",
      description:
        "Change a Task's title, summary, files or estimate, for instance when the fix turns out different from the plan or you learn it takes longer. Leaves its status alone.",
      inputSchema: {
        goal: heldGoal,
        task: taskId,
        title: taskInput.shape.title.optional(),
        summary: taskInput.shape.summary,
        code: z.array(z.string()).optional().describe("Its files, optionally with :line; replaces them."),
        estimate: estimateText.optional().describe("New estimate, such as '45m'; empty removes it."),
        project: otherProject,
      },
    },
    ({ goal, task, title, summary, code, estimate, project: wanted }) =>
      respondIn(wanted, (p) => {
        const t = p.updateTask(task, { title, summary, code, estimate: readEstimate(estimate) }, goal);
        const item = formatItem(p.getItem(t.ref!));
        return p === project ? item : doneIn(p, item);
      }),
  );

  server.registerTool(
    "start_detour",
    {
      title: "Start Detour",
      description:
        "Declare that the work is splitting off from the planned Tasks, before doing it. Branches from the current Task. Only one Detour can be open.",
      inputSchema: {
        goal: heldGoal,
        title: z.string().trim().min(1).describe("What the Detour does, such as 'Fix flaky token refresh'."),
        reason: z.string().min(1).describe("Why the work has to split off from the plan now."),
      },
    },
    ({ goal, title, reason }) =>
      respondIn(undefined, () => {
        const d = project.startDetour(title, reason, goal);
        return withNow(`Started ${formatDetour(d)}. End it with end_detour when done.`);
      }),
  );

  const endings = ["merge back", "return", "recalibrate"] as const satisfies readonly DetourEnding[];
  server.registerTool(
    "end_detour",
    {
      title: "End Detour",
      description:
        "End the open Detour. 'merge back': it was small and is done; the plan is unchanged. 'return': go back to the plan, appending `tasks` for the Detour's intended work if any. 'recalibrate': drop every remaining Task and replace them with `tasks`.",
      inputSchema: {
        goal: heldGoal,
        ending: z.enum(endings),
        tasks: z.array(taskInput).optional().describe("Tasks to append (return) or the new Task list (recalibrate)."),
      },
    },
    ({ goal, ending, tasks }) =>
      respondIn(undefined, () => {
        const { detour, added, dropped } = project.endDetour(ending, newTasks(tasks), goal);
        return [
          `Ended ${formatDetour(detour)}`,
          ...(dropped.length > 0 ? [`Dropped: ${dropped.map((t) => t.id).join(", ")}`] : []),
          ...(added.length > 0 ? [`Added: ${added.map(taskLine).join("; ")}`] : []),
          nowLine(project.sessionStatus()),
        ].join("\n");
      }),
  );

  server.registerTool(
    "save_decision",
    {
      title: "Save decision",
      description:
        "Record a choice made for a claimed Goal, such as 'old models get thinking on/off only', so it survives context compression (get_status shows it as c1, c2...). With id: reword it, or remove it with an empty text. Not for lasting rules (save_standing_instruction) or project background (update_context).",
      inputSchema: {
        goal: heldGoal,
        id: z.string().optional().describe("A decision's ID ('c2') to change; leave out to add one."),
        text: z.string().describe("The decision, in one line; with id, empty removes it."),
        project: otherProject,
      },
    },
    ({ goal, id, text, project: wanted }) =>
      respondIn(wanted, (p) => {
        if (id) {
          const d = p.updateDecision(id, text, goal);
          const said = d ? `Changed decision ${d.id}: ${d.text}` : `Removed decision ${id}.`;
          return p === project ? said : doneIn(p, said);
        }
        if (!text.trim()) throw new Error("Write the decision first.");
        const d = p.addDecision(text, goal);
        return doneIn(p, `Saved decision ${d.id} in Goal ${goal ?? p.claimedGoal()?.id}: ${d.text}`);
      }),
  );

  server.registerTool(
    "save_note",
    {
      title: "Save note",
      description:
        "Note something that belongs to a Goal (any not dropped, claimed or not) instead of dealing with it now, such as a bug found during cleanup. get_status shows the open notes of held Goals. With id: resolve it (resolved: true), reopen it (false), reword it, or remove it with an empty text.",
      inputSchema: {
        goal: goalId.describe("The Goal it belongs to."),
        id: z.string().optional().describe("A note's ID ('n2') to change; leave out to add one."),
        text: z.string().optional().describe("What you spotted, in one line; with id, new wording (empty removes it)."),
        resolved: z.boolean().optional().describe("With id: true once dealt with, false to reopen."),
        project: otherProject,
      },
    },
    ({ goal, id, text, resolved, project: wanted }) =>
      respondIn(wanted, (p) => {
        if (id) {
          const n = p.updateNote(goal, id, { text, resolved });
          const said = n ? `${resolved === true ? "Resolved" : resolved === false ? "Reopened" : "Changed"} note ${n.id}: ${n.text}` : `Removed note ${id}.`;
          return p === project ? said : doneIn(p, said);
        }
        if (!text?.trim()) throw new Error("Write the note first.");
        if (resolved !== undefined) throw new Error("A new note is open; resolve it later with its id.");
        const n = p.addNote(goal, text);
        return doneIn(p, `Saved note ${n.id} in Goal ${goal}: ${n.text}`);
      }),
  );

  server.registerTool(
    "ask_developer",
    {
      title: "Ask the Developer",
      description:
        "Ask the Developer on the dashboard instead of stopping in the chat, with 2 to 4 short choices (they can also answer in their own words), for product and UX choices only they can make; carry on meanwhile. The answer arrives at your next Progressor call under 'New from the Developer' and is kept as a decision; until then the Goal shows as waiting on them. Or give alternatives and recommended: nobody has to pick, you go ahead with yours. withdraw takes a question back.",
      inputSchema: {
        goal: heldGoal,
        question: z.string().max(500).optional().describe("One plain sentence a non-programmer understands."),
        choices: z.array(z.string().max(200)).max(4).optional().describe("2 to 4 short answers, such as ['On by default', 'Follow the computer']."),
        alternatives: z
          .array(z.object({ title: z.string().max(200), about: z.string().max(300).optional(), picture: z.string().optional() }))
          .max(4)
          .optional()
          .describe("2 to 4 ways to go instead of choices: title, a line about it, a picture ID from attach_picture."),
        recommended: z.number().int().optional().describe("Your pick among alternatives (1-based; default 1)."),
        wait: z.string().optional().describe('How long to wait for a pick before going ahead, such as "10m"; default from settings ("0m": at once).'),
        task: z.string().optional().describe("The Task it is about ('t3')."),
        withdraw: z.string().optional().describe("An open question's ID ('q2') to withdraw instead."),
      },
    },
    ({ goal, question, choices, alternatives, recommended, wait, task, withdraw }) =>
      respondIn(undefined, () => {
        if (withdraw) return withNow(`Withdrew question ${project.withdrawQuestion(withdraw, goal).id}.`);
        if (!question) throw new Error("Give the question and its choices, or withdraw with a question ID.");
        if (alternatives) {
          const waitText = wait ?? readSettings(settingsFile, project.root).alternatives.wait;
          const waitMinutes = parseWait(waitText);
          if (waitMinutes === undefined) throw new Error(`wait must be a time such as "0m", "10m", "1h" or "1d", not "${waitText}".`);
          const q = project.askAlternatives(question, alternatives, { recommended, waitMinutes, goal, task });
          const n = q.recommended ?? 1;
          const pick = `${n} "${q.alternatives[n - 1]!.title}"`;
          const where = `on the dashboard${dashboard?.url ? ` (${dashboard.url})` : ""}`;
          return withNow(
            [
              `Offered ${q.id}: ${q.text} (${q.alternatives.map((a, i) => `${i + 1} ${a.title}`).join(" / ")}, recommended ${n})`,
              q.state === "answered"
                ? `Go ahead now with ${pick} (kept as decision ${q.decision}). The Developer may pick another ${where}; a later pick comes as news under 'New from the Developer', and then you change course.`
                : `Carry on with other work. If nobody picks by ${q.proceeds}, go ahead with ${pick}: your next Progressor call after that says so. The Developer picks ${where}; a later pick comes as news.`,
            ].join("\n"),
          );
        }
        const q = project.askDeveloper(question, choices ?? [], { goal, task });
        return withNow(
          `Asked ${q.id}: ${q.text} (${q.choices.join(" / ")})\nThe Developer answers on the dashboard${dashboard?.url ? ` (${dashboard.url})` : ""}; tell them in one plain sentence that a question is waiting there. Carry on with other work meanwhile.`,
        );
      }),
  );

  server.registerTool(
    "reply_to_developer",
    {
      title: "Reply to the Developer",
      description:
        "Answer a dashboard message from the Developer (under 'New from the Developer', such as m2) in a sentence or two of plain words: what you did or will do. Reply to every message. One to the whole project takes whole_project: true and needs no Goal.",
      inputSchema: {
        goal: heldGoal,
        message: z.string().describe("The message ID ('m2')."),
        reply: z.string().max(2000).describe("Your answer, in plain words for a non-programmer."),
        whole_project: z.boolean().optional().describe("True for a whole-project message."),
      },
    },
    ({ goal, message, reply, whole_project }) =>
      respondIn(undefined, () => {
        const m = whole_project ? project.replyToProjectMessage(message, reply) : project.replyToDeveloper(message, reply, goal);
        return withNow(`Replied to message ${m.id}. The Developer sees it on the dashboard.`);
      }),
  );

  server.registerTool(
    "save_hand_test",
    {
      title: "Save hand test",
      description:
        "Add a hand test to a claimed Goal (such as 'Allow OpenCode to read the attached file and check the reply'), then TRY IT YOURSELF (the dashboard in the browser pane, the tools, the CLI) and mark it with id, result and note. Only what truly needs the Developer (their real accounts, another computer) waits for them; they see the list with 'Tried by the AI' on yours and can mark again. A failure adds a Task (reopening a finished Goal); a Goal waiting on its tests finishes when the last is marked. With id and no result: reword it, change its Task, or remove it with an empty text (its mark stays). With id and result: mark it on any Goal (claimed or not, or with project); give goal unless it is the only one held. picture is a screenshot as proof.",
      inputSchema: {
        goal: heldGoal,
        project: otherProject,
        id: z.string().optional().describe("A hand test's ID ('h2') to change or mark; leave out to add one."),
        text: z.string().optional().describe("What to try and look for, in one or two plain sentences; with id, empty removes it."),
        task: z.string().optional().describe("The Task it is about; with id, empty removes the link."),
        result: z.enum(["works", "doesn't work", "won't test"]).optional().describe("With id: your mark after trying it."),
        note: z.string().optional().describe("With result: what you did and saw, in a line or two."),
        picture: z.string().optional().describe("With result: a screenshot path (.png .jpg .jpeg .webp .gif) as proof."),
      },
    },
    ({ goal, project: wanted, id, text, task, result, note, picture }) =>
      respondIn(wanted, (p) => {
        if (id && result) {
          const goalId = goal ?? p.goalIdFor(undefined);
          const h = p.markHandTest(goalId, id, result, note, "AI");
          const lines = [`Marked hand test ${h.id}: ${result}.`];
          if (picture) {
            const pic = p.attachPicture(picture, `Hand test ${id}: ${result}`, { handTest: id }, goalId, true);
            lines.push(`Attached picture ${pic.id} as proof.`);
          }
          if (h.taskAdded) lines.push(`Step ${h.taskAdded} was added to fix it.`);
          const goalNow = p.roadmap().goal(goalId);
          if (goalNow?.status === "done") lines.push(`Goal ${goalId} is finished: every hand test is marked.`);
          else if (h.taskAdded && goalNow?.status === "active") lines.push(`Goal ${goalId} is open again for that step.`);
          return withNow(lines.join(" "));
        }
        if (id) {
          const h = p.updateHandTest(id, { text, task }, goal);
          return withNow(h ? `Changed hand test ${h.id}: ${h.text}` : `Removed hand test ${id}.`);
        }
        if (!text?.trim()) throw new Error("Say what to try first.");
        const h = p.addHandTest(text, goal, task || undefined);
        return withNow(`Saved hand test ${h.id}: ${h.text}
Try it yourself and mark it with id and result; whatever only the Developer can try waits on the dashboard.`);
      }),
  );

  server.registerTool(
    "attach_picture",
    {
      title: "Attach picture",
      description:
        "Show the Developer a screenshot or short screen recording on the dashboard instead of naming a file in chat; it is copied next to the plan (local, out of git) onto the Goal, step or hand test you name. .png .jpg .jpeg .webp .gif .webm .mp4, up to 10 MB, with a short caption. remove takes one back by ID.",
      inputSchema: {
        goal: heldGoal,
        path: z.string().optional().describe("Absolute, or from the project's folder."),
        caption: z.string().optional().describe("What it shows, in a few words (up to 200 characters)."),
        task: z.string().optional().describe("The Task it is about ('t3')."),
        hand_test: z.string().optional().describe("The hand test it is about ('h2')."),
        remove: z.string().optional().describe("A picture's ID ('p2') to remove instead."),
      },
    },
    ({ goal, path, caption, task, hand_test, remove }) =>
      respondIn(undefined, () => {
        if (remove) return withNow(`Removed picture ${project.removePicture(remove, goal).id}.`);
        if (!path) throw new Error("Give the file's path and a caption, or remove with a picture ID.");
        const p = project.attachPicture(path, caption ?? "", { task, handTest: hand_test }, goal);
        const where = p.task ? `step ${p.task}` : p.handTest ? `hand test ${p.handTest}` : "the Goal";
        return withNow(`Attached ${p.id} to ${where}: ${p.caption}. The Developer sees it on the dashboard.`);
      }),
  );

  server.registerTool(
    "attach_report",
    {
      title: "Attach report",
      description:
        "Keep a write-up (a test run, a review, what you did) on a step where the Developer and every chat can read it, instead of a file nobody finds. From any chat in the project; give goal if it holds none. text (markdown) or the path of a .md or .txt file, up to 200 KB, with a short title. Read it with get_item progressor://<goal>/<id>. remove takes one back by ID.",
      inputSchema: {
        goal: z.string().optional().describe("The Goal; needed unless this chat holds exactly one."),
        task: z.string().optional().describe("The step it is about ('t3')."),
        title: z.string().optional().describe("A short title for the report."),
        text: z.string().optional().describe("The report, in markdown."),
        path: z.string().optional().describe("Instead of text: a .md or .txt file, absolute or from the project's (or this worktree's) folder."),
        remove: z.string().optional().describe("A report's ID ('r2') to remove instead."),
      },
    },
    ({ goal, task, title, text, path, remove }) =>
      respondIn(undefined, () => {
        if (remove) {
          const id = goal ?? project.claimedGoals()[0]?.id;
          if (!id) throw new Error("Say which goal the report is in (goal).");
          return withNow(`Removed report ${removeReport(project, id, remove).id}.`);
        }
        if (!task) throw new Error("Say which step the report is about (task), with a title and its text or path.");
        const r = attachReport(project, { task, title: title ?? "", text, path }, goal);
        return withNow(`Attached report ${r.id} to step ${r.task}: ${r.title}. Read it with get_item progressor://${r.goal}/${r.id}; the Developer sees it on the step.`);
      }),
  );

  server.registerTool(
    "save_standing_instruction",
    {
      title: "Save Standing Instruction",
      description:
        "Save a lasting rule from the Developer about how you work in this project, such as 'ask me before changing the plan'; get_status lists it. A one-off request is just done. A rule for all their projects ('in all my projects...') takes global: true. With id (s1..., or g1... for global): reword it, set hard, set its helper limit, or remove it with an empty text; what you leave out stays.",
      inputSchema: {
        id: z.string().optional().describe("A rule's ID ('s2', or 'g1' for everything) to change; leave out to add one."),
        text: z.string().optional().describe("The rule, in the Developer's words; with id, empty removes it, left out keeps it."),
        hard: hardFlag,
        helpers_at_once: helpersAtOnce,
        global: globalFlag,
      },
    },
    ({ id, text, hard, helpers_at_once, global }) =>
      respondIn(undefined, () => {
        if (id) {
          if (global || /^g\d+$/i.test(id.trim())) {
            const g = updateGlobalRule(globalFile, id, { text, hard, helpersAtOnce: helpers_at_once });
            return g ? `Changed ${g.hard ? "HARD RULE" : "rule"} ${g.id} for everything: ${g.text}` : `Removed rule ${id} for everything.`;
          }
          const s = project.updateStandingInstruction(id, { text, hard, helpersAtOnce: helpers_at_once });
          return s ? `Changed ${s.hard ? "HARD RULE" : "Standing Instruction"} ${s.id}: ${s.text}${limitText(s)}` : `Removed Standing Instruction ${id}.`;
        }
        if (!text?.trim()) throw new Error("Write the rule first.");
        if (global) {
          const g = addGlobalRule(globalFile, text, hard ?? false, helpers_at_once || undefined);
          return withNow(`Saved ${g.hard ? "HARD RULE" : "rule"} ${g.id} for everything: ${g.text}`);
        }
        const s = project.addStandingInstruction(text, hard, helpers_at_once || undefined);
        return withNow(`Saved ${s.hard ? "HARD RULE" : "Standing Instruction"} ${s.id}: ${s.text}${limitText(s)}`);
      }),
  );

  server.registerTool(
    "update_context",
    {
      title: "Update Important context",
      description:
        "Replace the project's Important context: lasting background needed in every conversation, such as what the project is, key facts, where things live and project-wide choices. " +
        "Not for rules (save_standing_instruction) or one Goal's details. Send the whole new text (get_status shows the current one), or an empty text to clear it. " +
        `At most ${MAX_CONTEXT_LENGTH} characters.`,
      inputSchema: {
        text: z.string().describe("The whole Important context, in plain words."),
        global: z
          .boolean()
          .optional()
          .describe(
            "true to replace a part of the context for everything (every project) instead; only when the Developer asks. Give part too.",
          ),
        part: z
          .enum(["computer", "me"])
          .optional()
          .describe("With global: \"computer\" for About this computer (OS, tools, CI, hardware), \"me\" for About me and how I work."),
      },
    },
    ({ text, global, part }) =>
      respondIn(undefined, () => {
        if (global || part) {
          if (!part) throw new Error('Say which part of the context for everything: part: "computer" (About this computer) or "me" (About me and how I work).');
          const saved = setGlobalContext(globalFile, part, text);
          return saved ? `Saved "${PART_TITLE[part]}" for everything (${saved.length} of ${MAX_CONTEXT_LENGTH} characters).` : `Cleared "${PART_TITLE[part]}" for everything.`;
        }
        const context = project.setContext(text);
        return context
          ? `Saved the Important context (${context.length} of ${MAX_CONTEXT_LENGTH} characters).`
          : "Cleared the Important context.";
      }),
  );

  // Slash commands: Claude Code lists them in its / menu as /<server name>:status (MCP) and so on.
  registerFeatureTools(server, {
    project,
    registryFile,
    settingsFile,
    respondIn,
    withNow,
    doneIn,
  });

  const message = (text: string) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text } }] });

  server.registerPrompt(
    "status",
    { title: "Progressor status", description: "Where the work stands: the Goals, their Outcomes, the current Tasks, any open Detour and what comes next." },
    () => message(statusPrompt(project.transaction("status", status))),
  );

  server.registerPrompt(
    "plan",
    {
      title: "Plan a Goal",
      description: "Turn a piece of work into a Goal with an Outcome and Tasks, agreed with you before anything is added.",
      argsSchema: {
        goal: z.string().optional().describe("What you want done, in plain words. Leave it empty to describe it in the chat, with links or code."),
      },
    },
    ({ goal }) => message(planPrompt(goal?.trim() || undefined)),
  );

  server.registerPrompt(
    "review",
    {
      title: "Review a Goal",
      description: "Go through a Goal's Tasks against its Outcome, find what is missing, and reopen it with new Tasks if needed.",
      argsSchema: { goal: z.string().optional().describe("The Goal ID; the claimed Goal when left out.") },
    },
    ({ goal }) => message(reviewPrompt(project, goal?.trim() || undefined)),
  );

  server.registerPrompt(
    "setup",
    { title: "Set up this project", description: "Add Progressor's hooks, its notes in CLAUDE.md and AGENTS.md and a Roadmap to this folder." },
    () => message(setupPrompt(project.root, launchFor({ viaNpx: startedViaNpx(), viaUvx: startedViaUvx(), platform: process.platform, installed: installedProgram(process.env, process.platform), shared: sharedWanted(process.env), ...hubPort(process.env) }))),
  );

  server.registerPrompt(
    "next",
    { title: "Pick up the work", description: "Carry on where the plan left off: the open Detour, the Task in progress, or the next Task, claiming a Goal if needed." },
    () => message(project.transaction("next", () => nextPrompt(project.sessionStatus(), status()))),
  );

  server.registerPrompt(
    "dashboard",
    { title: "Open the dashboard", description: "The link to this project's dashboard, opened in a browser pane where the app has one." },
    async () => {
      await dashboard?.refresh().catch(() => undefined);
      return message(dashboardPrompt(dashboard?.url));
    },
  );

  return server;
}
