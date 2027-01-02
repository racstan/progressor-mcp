// The words the AI reads: the status, an item, another project's plan, schedules and milestones.
import { inFull, topicLine } from "./ruleTopics.js";
import { startTold } from "./startTold.js";
import { collapseWaiting } from "./statusList.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { stepWaitLine, stepWaits, waitLine, waitTotals } from "./waits.js";
import { appFor } from "./apps.js";
import { roughDuration, sayDuration, timeText } from "./estimate.js";
import { type Decision, type Detour, type HelperInfo, type Note, type Task, TIMED, timeSpent } from "./planFile.js";
import { type FoundItem, type OpenGoal, Project, type SessionStatus, type Status } from "./project.js";
import { handTestLines, handTestWord } from "./handTestText.js";
import { talkLines } from "./talkText.js";
import { type ResourceLock, resourceLine } from "./resources.js";
import { type Goal, type StandingInstruction, hardFirst, hotfixLine, ruleText } from "./roadmap.js";
import { type ActualMilestone, type Milestone } from "./milestones.js";
import type { GoalSchedule, Schedule } from "./schedule.js";
import type { Wish } from "./wishlist.js";
import { type GlobalNotes, globalStatusLines, notEverywhere } from "./globalRules.js";
import { evidence } from "./tools/inputs.js";

/** The locks held now, for get_status; nothing when none is. */
export function resourceLines(locks: ResourceLock[], now: Date): string[] {
  return locks.length > 0
    ? ["In use now (claim with resource before using one, release after):", ...locks.map((l) => `- ${resourceLine(l, now)}`)]
    : [];
}

/** A Goal's status as the Agent reads it in a list. */
export const statusText = (g: Goal) => (g.status === "testing" ? "built, waiting on the Developer's manual tests" : g.status);

export function goalLine(g: Goal, waits?: string): string {
  return `- ${g.id}: ${g.hotfix ? "HOTFIX " : ""}${g.title} (${statusText(g)}${waits ? `; ${waits}` : ""})`;
}

/** A held hotfix's bug report, quoted, so the Agent fixes what was reported. */
export const reportLines = (s: Status) => (s.goal?.hotfix && s.report ? ["Bug report:", ...s.report.split("\n").map((l) => `> ${l}`)] : []);

/** The hotfix line first, while one waits and this Session is not already fixing a hotfix. */
export function hotfixFirst(session: SessionStatus): string[] {
  if (session.held.some((s) => s.goal?.hotfix)) return [];
  const line = hotfixLine(session.goals);
  return line ? [line] : [];
}

export function taskLine(t: Task): string {
  return `${t.id} ${t.title}`;
}

export const summaryLine = (t: Task | undefined) => (t?.summary ? [`  Summary: ${t.summary}`] : []);
export const noteText = (n: Note) => `${n.id} ${n.text}${n.from ? ` (from ${n.from})` : ""}`;
export const decisionText = (d: Decision) => `${d.id} ${d.text}`;

/** A Task's subagent info, as "Sonnet, branch feat/x, folder /w/x"; empty when there is none. */
export function helperText(t: Task): string {
  const h = t.helper;
  return h ? [h.label, h.branch && `branch ${h.branch}`, h.folder && `folder ${h.folder}`].filter(Boolean).join(", ") : "";
}

/** A Task in a list with what it carries: "t1 Route (Sonnet, branch feat/x)" or, once checked, with its evidence. */
export function carryingLine(t: Task): string {
  const extra = [t.status === "checked" && t.evidence ? `evidence: ${t.evidence}` : "", helperText(t)].filter(Boolean).join("; ");
  return extra ? `${taskLine(t)} (${extra})` : taskLine(t);
}

/** The Tasks in other hands than the Agent's: a subagent's, or the Developer's. */
export function elsewhereLines(s: Status): string[] {
  const line = (label: string, tasks: Task[]) => (tasks.length > 0 ? [`${label}: ${tasks.map(carryingLine).join("; ")}`] : []);
  return [
    ...line("With a helper", s.withHelper),
    ...line("Waiting on the Developer", s.waitingOnYou),
    ...line("Checked, not yet released", s.checked),
    ...(s.waited ? [s.waited] : []),
  ];
}

export const elsewhere = (s: Status) => [
  ...s.withHelper.map((t) => [t, "with a helper"] as const),
  ...s.waitingOnYou.map((t) => [t, "waiting on you"] as const),
  ...s.checked.map((t) => [t, "checked"] as const),
];

/** The open Tasks that are not the Agent's to work on now: none of them is done. */
const waitingTasks = (s: Status) => [
  ...elsewhere(s),
  ...s.waitingOnOthers.map((t) => [t, `waiting on ${t.waitingFor ?? "someone"}`] as const),
];

export const nextLine = (s: Status) =>
  s.nextTask
    ? `Next Task: ${taskLine(s.nextTask)}`
    : waitingTasks(s).length > 0
      ? "Next Task: none pending"
      : s.currentTask
        ? "Next Task: none; nothing comes after the current Task"
        : `Next Task: none; every Task is done or dropped. Next: ${COMPLETE_WITH_CHECK}`;

/** The next step once every Task is finished: what to check is asked for, never required (s8). */
export const COMPLETE_WITH_CHECK = "complete_goal with check (2 or 3 plain things for the Developer to look at or click)";

/** One line on where the work stands, for the end of results that don't show the whole status. */
export function nowLine(session: SessionStatus): string {
  const [hotfix] = hotfixFirst(session);
  const now = plainNowLine(session);
  return hotfix ? `${hotfix}\n${now}` : now;
}

export function plainNowLine(session: SessionStatus): string {
  const { held } = session;
  if (held.length === 0) return "Now: no Goal claimed; call get_status.";
  if (held.length > 1) return `Now: ${held.map((s) => `${s.goal!.id}: ${goalNow(s)}`).join(" · ")}`;
  const s = held[0]!;
  const next = s.currentTask ?? s.nextTask;
  // Tasks in other hands (a subagent, the Developer, someone else) are named, never taken for done.
  const waiting = waitingTasks(s);
  const waitingWords = `Waiting: ${waiting.map(([t, state]) => `${taskLine(t)} (${state})`).join(", ")}`;
  if (s.openDetour)
    return `Now: Detour "${s.openDetour.title}" (end it with end_detour) · then ${next ? taskLine(next) : waiting.length > 0 ? waitingWords : "complete_goal"}`;
  if (s.currentTask) return `Now: ${taskLine(s.currentTask)} · ${s.nextTask ? `Next: ${taskLine(s.nextTask)}` : waiting.length > 0 ? waitingWords : "nothing comes after it"}`;
  if (s.nextTask)
    return `Now: no Task in progress · Next: ${taskLine(s.nextTask)} (start it with update_tasks, or complete it there if it is already built)`;
  return waiting.length > 0 ? `Now: no Task in progress · ${waitingWords}` : `Now: every Task is done or dropped · Next: ${COMPLETE_WITH_CHECK}`;
}

/** A few words on where one of several Goals stands. */
export function goalNow(s: Status): string {
  if (s.openDetour) return `Detour "${s.openDetour.title}"`;
  if (s.currentTask) return taskLine(s.currentTask);
  if (s.nextTask) return `next ${taskLine(s.nextTask)}`;
  const waiting = waitingTasks(s);
  return waiting.length > 0 ? `waiting (${waiting.map(([t, state]) => `${t.id} ${state}`).join(", ")})` : "complete_goal";
}

/** One of several Goals, in a few lines: what get_status shows for one Goal, minus the summaries. */
export function heldGoalLines(s: Status): string[] {
  const g = s.goal!;
  const d = s.openDetour;
  return [
    `${g.hotfix ? "HOTFIX" : "Goal"} ${g.id}: ${g.title} (${g.ref}), ${s.done} of ${s.total} Tasks done${s.waitingOnYou.length > 0 ? ", waiting on the Developer" : ""}`,
    ...[
      ...(g.outcome ? [`Done when: ${g.outcome}`] : []),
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
export function finishText(g: GoalSchedule, name: string): string {
  const unknown = g.unknown > 0 ? `${g.unknown} ${g.unknown === 1 ? "Task" : "Tasks"} not estimated` : "";
  // No minutes left is not no work: an open Task may be past its estimate, or waiting on someone.
  if (g.left === 0) return unknown ? `${name}: ${unknown}` : g.open > 0 ? `${name}: ${g.open} open ${g.open === 1 ? "Task" : "Tasks"}, none of its estimated time left` : `${name}: no work left`;
  return `${name} done in about ${roughDuration(g.finish)}${unknown ? ` (${unknown})` : ""}`;
}

/**
 * The subagent limit and the schedule in two short lines for get_status, about the Goals this Session
 * holds; nothing when the project has no limit and no estimates.
 */
export function scheduleLines(schedule: Schedule, held: string[]): string[] {
  const lines: string[] = [];
  if (schedule.limit !== undefined)
    lines.push(
      `Subagent limit: at most ${schedule.limit} Tasks with a subagent at once; ${schedule.helpers} now${schedule.helpers > schedule.limit ? ", over the limit: hand out no more until some come back" : ""}.`,
    );
  if (!schedule.estimated) return lines;
  const next = schedule.next[0];
  const goals = schedule.goals.filter((g) => held.includes(g.id));
  const all = { ...schedule, id: "", title: "", left: schedule.goals.reduce((n, g) => n + g.left, 0), open: schedule.goals.reduce((n, g) => n + g.open, 0), estimate: undefined, estimateSet: false, adjusted: false };
  const parts = [
    ...(next ? [`next ${next.goal}${next.id ? `/${next.id} ${next.title}` : ""}`] : []),
    ...goals.map((g) => finishText(g, g.id)),
    ...(schedule.goals.length > goals.length || goals.length > 1 ? [finishText(all, "Roadmap")] : []),
  ];
  if (parts.length > 0) lines.push(`Schedule: ${parts.join(" · ")}.`);
  return lines;
}

/** What stands in for the waiting goals a long list leaves out. */
export const hiddenWaitingLine = (n: number) =>
  `- and ${n} more built, waiting on the Developer's manual tests (not listed: the oldest are above; get_item progressor://<goal> looks one up, and the dashboard's Try them one by one lists them all)`;

export const isClosed = (g: Goal) => g.status === "done" || g.status === "dropped";

/** How many Goals are finished and cancelled, counted instead of listed. */
export function closedGoalLines(goals: Goal[]): string[] {
  const finished = goals.filter((g) => g.status === "done").length;
  const cancelled = goals.filter((g) => g.status === "dropped").length;
  const noun = (n: number) => (n === 1 ? "goal" : "goals");
  return [
    ...(finished > 0 ? [`Finished: ${finished} ${noun(finished)} (not listed; get_item progressor://<goal> to look one up).`] : []),
    ...(cancelled > 0 ? [`Cancelled: ${cancelled} ${noun(cancelled)} (not listed).`] : []),
  ];
}

/** Where an open Goal stands, after its line: the Task it is at, or the one coming next. */
function openTask(g: OpenGoal | undefined): string {
  if (!g) return "";
  const t = g.state === "paused" ? (g.current ? `paused at ${taskLine(g.current)}` : g.next ? `next ${taskLine(g.next)}` : "") : g.current ? `at ${taskLine(g.current)}` : g.next ? `next ${taskLine(g.next)}` : "";
  return t ? `; ${t}` : "";
}

/** The Goals to pick from, with the finished and cancelled ones only counted. */
export function goalListLines(goals: Goal[], waits?: Map<string, string>, details?: OpenGoal[]): string[] {
  if (goals.length === 0) return ["The Roadmap has no Goals yet."];
  const { shown: open, hidden } = collapseWaiting(goals.filter((g) => !isClosed(g)));
  const by = new Map((details ?? []).map((d) => [d.id, d]));
  return [
    ...(open.length > 0 ? ["Goals:", ...open.map((g) => goalLine(g, waits?.get(g.id)) + openTask(by.get(g.id)))] : []),
    ...(hidden > 0 ? [hiddenWaitingLine(hidden)] : []),
    ...closedGoalLines(goals),
  ];
}

/** The Developer's ideas: the open ideas, with the granted ones only counted. */
export function wishlistLines(wishes: Wish[]): string[] {
  if (wishes.length === 0) return [];
  const open = wishes.filter((w) => !w.granted);
  const granted = wishes.length - open.length;
  return [
    "The Developer's Ideas (theirs to change: suggest goals from it when one fits, never edit it):",
    ...open.flatMap((w) => [
      `- ${w.id} ${w.text.replace(/\n(?=.)/g, "\n    ")}`,
      ...(w.attachments?.length ? [`  Files (open one by its path only if you need it): ${w.attachments.map((a) => a.path).join(", ")}`] : []),
    ]),
    ...(granted > 0 ? [`Granted: ${granted} ${granted === 1 ? "idea" : "ideas"} (not listed).`] : []),
  ];
}

/** One short line when estimates have run more than 20% off, for the AI to allow for; undefined otherwise. */
export function estimateLine(c: { factor: number | undefined; samples: number } | undefined): string | undefined {
  if (!c || c.factor === undefined || Math.abs(c.factor - 1) <= 0.2) return undefined;
  // The factor is time spent over estimate: below 1, Tasks take less time than estimated.
  const f = c.factor;
  if (f > 1) return `Tasks here have taken about ${Number(f.toFixed(1))}× as long as estimated (last ${c.samples} Tasks); estimate longer.`;
  const how = f <= 0.55 ? "half" : `${f.toFixed(1)}×`;
  return `Tasks here have taken about ${how} as long as estimated (last ${c.samples} Tasks); estimate shorter.`;
}

/** The rules, Project context and ideas a status ends with: those for everything first, then this project's own. */
export function instructionLines(session: SessionStatus, global?: GlobalNotes, topics = false): string[] {
  const own = notEverywhere(hardFirst(session.standingInstructions), global);
  const rules = inFull(own, topics);
  const byTopic = topicLine([...(global?.rules ?? []), ...own], topics);
  const instructions = [
    ...globalStatusLines(global, topics),
    ...(rules.length > 0
      ? [rules.some((r) => r.hard) ? "Project rules (a HARD RULE must never be broken):" : "Project rules:", ...rules.map((r) => `- ${ruleText(r)}`)]
      : []),
    ...(byTopic ? [byTopic] : []),
  ];
  if (session.context) instructions.push("Project context:", session.context);
  instructions.push(...wishlistLines(session.wishes));
  return instructions;
}

/** Said instead of the rules and context when the session-start hook just gave this chat the same ones (startTold.ts). */
export const INSTRUCTIONS_AT_START =
  "Project rules and Project context: given at the start of this chat and unchanged (get_status with full: true shows them again).";

/** How long before this server started the session-start hook may have run for the same chat. */
export const HOOK_SLACK_MS = 2 * 60_000;

/**
 * How long ago the hook may have run however late this server started: a connection ended as idle is made
 * again at the chat's next call, minutes after its resume or compaction hook gave the rules.
 */
export const HOOK_FRESH_MS = 30 * 60_000;

/** Said instead of the rules, context and ideas when this chat was already sent them unchanged. */
export const INSTRUCTIONS_UNCHANGED =
  "Project rules, Project context and Ideas: unchanged since this chat last saw them (get_status shows them in full).";

export function formatStatus(
  session: SessionStatus,
  schedule?: Schedule,
  warnings: string[] = [],
  waits?: Map<string, string>,
  global?: GlobalNotes,
  shownInstructions?: string[],
  open?: OpenGoal[],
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
      ...goalListLines(session.goals, waits, open),
      ...timing,
      ...instructions,
    ].join("\n");
  }
  const d = s.openDetour;
  return [
    ...hotfix,
    `${s.goal.hotfix ? "HOTFIX" : "Goal"}: ${s.goal.title} (${s.goal.ref}), claimed by this Session`,
    ...reportLines(s),
    ...(s.goal.outcome ? [`Done when: ${s.goal.outcome}`] : []),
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
export function goalTime(g: Goal, s: GoalSchedule | undefined): string[] {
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

export const limitText = (s: StandingInstruction) => (s.helpersAtOnce ? ` (the subagent limit: at most ${s.helpersAtOnce} Tasks with a subagent at once)` : "");

/**
 * The warning after a Task was handed to a subagent while the project's subagent limit is passed. The
 * change is made all the same: the Agent may have a reason.
 */
export function helperWarning(p: Pick<Project, "helperLoad">, options: Parameters<Project["helperLoad"]>[0] = {}): string[] {
  const { busy, which, limit, rule } = p.helperLoad(options);
  if (limit === undefined || busy <= limit) return [];
  return [
    `Warning: ${busy} subagents are at work (${which.join("; ")}), over the subagent limit of ${limit} at once (${rule!.id}: "${rule!.text}"). ` +
      "The change is made. Unless you have a good reason, wait for a subagent to come back before handing out another, and say why if you keep going.",
  ];
}

export function formatDetour(d: Detour): string {
  return `Detour ${d.id}: ${d.title} (${d.status})${d.branchedFrom ? `, branched from ${d.branchedFrom}` : ""}. Reason: ${d.reason ?? "none given"}`;
}

/** A Task's estimate against its time spent, for calibrating: "Time: took 1 h 10 m, estimated 45 m". */
export function timeLine(t: Task, now: Date): string[] {
  const text = timeText({ estimate: t.estimate, spent: timeSpent(t, now), running: TIMED.includes(t.status) && !!t.timingSince });
  return text ? [`Time: ${text}`] : [];
}

/** The time of Tasks just completed, for calibrating the next estimates; empty when none has any. */
export function tookLine(tasks: Task[], now: Date): string[] {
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
        ...(g.outcome ? [`Done when: ${g.outcome}`] : []),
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
        ...(t.helper ? [`Subagent: ${helperText(t)}`] : []),
        ...(t.evidence ? [`Evidence: ${t.evidence}`] : []),
        ...(stepWaits(t, now).length > 0 ? ["Waits:", ...stepWaits(t, now).map((w) => `- ${stepWaitLine(w)} (since ${w.at})`)] : []),
        ...(found.reports.length > 0 ? ["Reports:", ...found.reports.map((r) => `- ${r.id} ${r.title} (${r.written}, ${sayBytes(r.bytes)}): progressor://${r.goal}/${r.id}`)] : []),
        ...timeLine(t, now),
      ].join("\n");
    }
    case "report": {
      const r = found.item;
      return [`Report ${r.id}: ${r.title} (Task ${r.task}, written ${r.written}${r.session ? ` by ${r.session}` : ""})`, `Ref: ${found.ref}`, `File: ${found.file}`, "", found.text.trim()].join("\n");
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
        `Manual test ${h.id}: ${h.text} (${handTestWord[h.result]})`,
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
      return [`${found.item.hard ? "HARD RULE" : "Project rule"} ${found.item.id}: ${found.item.text}`, `Ref: ${found.ref}`, `Roadmap line: ${where}`].join(
        "\n",
      );
  }
}

/** "812 B" or "14 KB". */
export const sayBytes = (n: number) => (n < 1024 ? `${n} B` : `${Math.ceil(n / 1024)} KB`);

/** A Goal's Tasks for get_item: the open ones with their summaries, then the finished and dropped ones by name. */
export function goalTaskLines(tasks: Task[]): string[] {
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

/** The subagent info a state change was given, or nothing when none was. */
export function helperOf(branch?: string, folder?: string, label?: string): HelperInfo | undefined {
  const h: HelperInfo = { ...(branch?.trim() ? { branch } : {}), ...(folder?.trim() ? { folder } : {}), ...(label?.trim() ? { label } : {}) };
  return Object.keys(h).length > 0 ? h : undefined;
}

/** Whether the app is Claude Code, the one app with hooks; it names itself "claude-code". */
export const isClaudeCode = (server: McpServer) => appFor(server.server.getClientVersion()?.name).id === "claude-code";

/** Another project's plan, as get_status shows it when given project: read-only, for changing it from here. */
export function formatOtherProject(other: Project, name: string, topics = false): string {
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
  const rules = inFull(hardFirst(roadmap.standingInstructions), topics);
  const byTopic = topicLine(roadmap.standingInstructions, topics);
  return [
    other.from
      ? `Project ${name} (${other.root}): another project's plan, seen from ${other.from}. Changes you make to it are marked as made from ${other.from}.`
      : `Project ${name} (${other.root}). Pass project: "${other.root}" to every Progressor tool in this chat.`,
    ...(roadmap.goals.length === 0 ? ["Its Roadmap has no Goals yet."] : []),
    ...(lines.length > 0 ? ["Goals:", ...lines] : []),
    ...(hidden > 0 ? [hiddenWaitingLine(hidden)] : []),
    ...closedGoalLines(roadmap.goals),
    ...(rules.length > 0 ? ["Its Project rules (they apply to work on it):", ...rules.map((r) => `- ${ruleText(r)}`)] : []),
    ...(byTopic ? [byTopic] : []),
  ].join("\n");
}


/** Days late or early, for the AI. */
export const driftSaid = (days: number): string => (days === 0 ? "on time" : `${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ${days > 0 ? "late" : "early"}`);
export const plainMilestone = (m: Milestone): string => `${m.id} ${m.title}${m.target ? `, target ${m.target}` : ""}${m.goals.length ? `, goals ${m.goals.join(", ")}` : ""}`;
/** A milestone and how it stands against its first plan, in one line for the AI. */
export const milestoneSaid = (m: ActualMilestone): string =>
  [
    `${m.id} ${m.title}`,
    m.planned.target ? `planned for ${m.planned.target}` : "no target date",
    m.status === "dropped" ? "cancelled" : m.reached ? `reached ${m.reachedAt?.slice(0, 10) ?? ""}`.trim() : `${m.finished} of ${m.total} goals built`,
    ...(m.expected ? [`expected ${m.expected.slice(0, 10)}`] : []),
    ...(m.driftDays !== undefined ? [driftSaid(m.driftDays)] : []),
  ].join(", ");
