// The words the dashboard shows. Its reader may not code, so every status is said in everyday words
// (task, detour, cancelled, finished) and never in the Agent's terms (Task, Detour, dropped).

import { minutesSince, roughDuration, sayDuration, timeText } from "../estimate.js";
import type { GoalSchedule, Schedule } from "../schedule.js";

export const GOAL_WORD: Record<string, string> = {
  planned: "Not started",
  active: "In progress",
  paused: "Paused",
  testing: "Waiting on your tests",
  done: "Finished",
  dropped: "Cancelled",
};

/** A task's status, and a detour's: under way, or how it ended. */
export const STEP_WORD: Record<string, string> = {
  pending: "To do",
  "in progress": "Working on it",
  "with a helper": "With a subagent",
  "waiting on you": "Waiting on you",
  "waiting on someone": "Waiting on someone",
  checked: "Checked",
  done: "Done",
  released: "Released",
  dropped: "Cancelled",
  open: "Detour under way",
  "merged back": "Detour done",
  returned: "Back to the plan",
  recalibrated: "Plan changed",
};

/** What each of the newer task states means, for the hover, the details and the legend. */
export const STEP_HINT: Record<string, string> = {
  "with a helper": "The AI handed this task to a subagent, another AI that works on it on the side.",
  "waiting on you": "The AI needs you for this task, for example to try something out by hand.",
  "waiting on someone": "The task waits on someone other than you, such as a team member or a provider, to do their part.",
  checked: "The AI looked over the subagent's work and it holds up. It is not merged or released yet.",
  released: "Done and out: merged, shipped, installed or published.",
};

/**
 * The mark in front of a task in the list. The newer states are badges drawn in CSS (`.mk`), the same
 * shapes as on the map: a half-filled ring, a filled amber "!", a ringed tick, a filled tick with an outer ring.
 */
export const STEP_MARK: Record<string, string> = {
  done: "✓",
  "in progress": "▶",
  pending: "○",
  dropped: "✕",
  "with a helper": "",
  "waiting on you": "!",
  "waiting on someone": "…",
  checked: "✓",
  released: "✓",
};

/** Whether a task's mark is one of the badges. */
export const isBadge = (status: string) => status === "with a helper" || status === "waiting on you" || status === "checked" || status === "released";

/** The class that names a status in CSS: "waiting on you" is "waiting-on-you". */
export const statusClass = (status: string) => status.replace(/ /g, "-");

/** The tasks that are under way in some way, rather than waiting to start or over. */
const UNDER_WAY = ["in progress", "with a helper", "waiting on you", "waiting on someone", "checked"];

/** What a detour's ending means, for its hover. */
export const SIDE_TRIP_HINT: Record<string, string> = {
  open: "The AI stepped off the plan to deal with something, and is still on it.",
  "merged back": "The AI dealt with something off the plan, then carried on with the plan as it was.",
  returned: "The AI went back to the plan, adding tasks for what it found.",
  recalibrated: "What the AI found changed the plan: the remaining tasks were replaced.",
};

const MIN = 60_000;

/** Roughly how long ago: "just now", "5 min ago", "2 h ago", "3 days ago". */
export function ago(at: number, now = Date.now()): string {
  const minutes = Math.floor((now - at) / MIN);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The exact local date and time of an ISO time, for a hover: "28 Oct 2026, 15:30"; "" when it is not a time. */
export function exactDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** When something happened and who did it, as the plan files keep it (see dates.ts). */
interface Dated {
  added?: { at: string; by: string };
  updated?: { at: string; by: string };
}
const byWords = (by: string) => (by === "Developer" ? "you" : "your AI");
const timeOf = (iso: string | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? undefined : t;
};

const two = (n: number) => String(n).padStart(2, "0");
const clock = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "today 09:05", "yesterday 23:40", "3 Oct 15:30", or "3 Dec 2025 15:30" in another year; "" for no time. */
export function whenWords(iso: string | undefined, now = Date.now()): string {
  const t = timeOf(iso);
  if (t === undefined) return "";
  const d = new Date(t);
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (sameDay(d, today)) return `today ${clock(d)}`;
  if (sameDay(d, yesterday)) return `yesterday ${clock(d)}`;
  const year = d.getFullYear() === today.getFullYear() ? "" : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year} ${clock(d)}`;
}

/** The time of a second moment: only the clock when it is the same day as the first. */
const thenWords = (iso: string, first: string | undefined, now: number) => {
  const a = timeOf(first);
  const b = timeOf(iso);
  return a !== undefined && b !== undefined && sameDay(new Date(a), new Date(b)) ? clock(new Date(b)) : whenWords(iso, now);
};

/**
 * "Added today 14:00 by your AI · updated 15:50": the update is left out when it is the moment of the
 * adding or is not known, and names who made it only when that is someone else. "" when nothing is known.
 */
export function datesLine({ added, updated }: Dated, now = Date.now()): string {
  const addedAt = timeOf(added?.at);
  let updatedAt = timeOf(updated?.at);
  if (addedAt !== undefined && updatedAt === addedAt) updatedAt = undefined;
  const parts: string[] = [];
  if (addedAt !== undefined) parts.push(`Added ${whenWords(added!.at, now)} by ${byWords(added!.by)}`);
  if (updatedAt !== undefined) {
    const who = addedAt === undefined || updated!.by !== added!.by ? ` by ${byWords(updated!.by)}` : "";
    parts.push(addedAt === undefined ? `Updated ${whenWords(updated!.at, now)}${who}` : `updated ${thenWords(updated!.at, added!.at, now)}${who}`);
  }
  return parts.join(" · ");
}

/** The hover over a dates line: the full date and time of each, and how long ago. */
export function datesTitle({ added, updated }: Dated, now = Date.now()): string {
  const full = (iso: string) => {
    const e = exactDate(iso);
    return e && `${e} (${ago(timeOf(iso)!, now)})`;
  };
  const a = added && full(added.at);
  const u = updated && full(updated.at);
  return [a && `Added ${a}`, u && (a ? `updated ${u}` : `Updated ${u}`)].filter(Boolean).join(" · ");
}

type StepTimes = { status: string; startedAt?: string; finishedAt?: string; updated?: { at: string } };

/** The few words at the end of a task's row; quiet for tasks to do and done, which the mark says, unless a time is known. */
const STEP_END: Record<string, string> = {
  "in progress": "Working on it",
  "with a helper": "With a subagent",
  "waiting on you": "Inbox",
  "waiting on someone": "Waiting on someone",
  checked: "Checked",
  dropped: "Cancelled",
};
const FINISH_WORD: Record<string, string> = { done: "Done", released: "Released", dropped: "Cancelled" };

/** When a task was finished; an older plan has no finish line, but a finished task last changed when it was finished. */
export const finishedAt = (t: StepTimes) => (t.status in FINISH_WORD ? (t.finishedAt ?? t.updated?.at) : undefined);

/** Only the clock for today, else the day too: "14:02", "yesterday 23:40", "3 Oct 09:00". */
const shortWhen = (iso: string, now: number) => {
  const w = whenWords(iso, now);
  return w.startsWith("today ") ? w.slice(6) : w;
};

/** The end of a task's row: "Done 14:02", "Working on it · since 13:50", "Inbox". */
export function stepWhen(t: StepTimes, now = Date.now()): string {
  const finished = finishedAt(t);
  if (finished && timeOf(finished) !== undefined) return `${FINISH_WORD[t.status]} ${shortWhen(finished, now)}`;
  const end = STEP_END[t.status] ?? "";
  if (t.status === "in progress" && timeOf(t.startedAt) !== undefined) return `${end} · since ${shortWhen(t.startedAt!, now)}`;
  return end;
}

/** A task's details: "Started today 13:50 · finished 14:02", and the exact times for the hover. */
export function stepTimes(t: StepTimes, now = Date.now()): { line: string; title: string } {
  const started = timeOf(t.startedAt) !== undefined ? t.startedAt : undefined;
  const fin = finishedAt(t);
  const finished = timeOf(fin) !== undefined ? fin : undefined;
  const word = t.status === "dropped" ? "cancelled" : "finished";
  const full = (iso: string) => `${exactDate(iso)} (${ago(timeOf(iso)!, now)})`;
  const line = [
    started && `Started ${whenWords(started, now)}`,
    finished && (started ? `${word} ${thenWords(finished, started, now)}` : `${word[0]!.toUpperCase()}${word.slice(1)} ${whenWords(finished, now)}`),
  ].filter(Boolean).join(" · ");
  const title = [started && `Started ${full(started)}`, finished && `${started ? word : word[0]!.toUpperCase() + word.slice(1)} ${full(finished)}`].filter(Boolean).join(" · ");
  return { line, title };
}

/** "sent today 15:55 · answered 15:58", under a message the person wrote. */
export function sentWords({ sentAt, repliedAt }: { sentAt?: string; repliedAt?: string }, now = Date.now()): string {
  return [
    sentAt && whenWords(sentAt, now) && `sent ${whenWords(sentAt, now)}`,
    repliedAt && whenWords(repliedAt, now) && `answered ${thenWords(repliedAt, sentAt, now)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Which task the work is on, counting only the tasks that are not cancelled. */
export function stepOf(statuses: readonly string[]): { step: number; of: number } {
  const live = statuses.filter((s) => s !== "dropped");
  const current = live.findIndex((s) => UNDER_WAY.includes(s));
  const done = live.filter((s) => s === "done" || s === "released").length;
  return { step: current >= 0 ? current + 1 : Math.min(done + 1, live.length), of: live.length };
}

export type GoalState = "you" | "working" | "waiting" | "stopped" | "paused" | "planned" | "finished" | "cancelled";

/** How long the plan can stay unchanged while the AI's chat is open before it counts as waiting. */
const QUIET = 15 * MIN;

/** What the status words need to know about a Goal. */
export type GoalStatus = {
  status: string;
  updatedAt: number | undefined;
  running: boolean | undefined;
  waitingOnYou?: boolean;
  /** How many of its tasks are with a subagent. */
  helpers?: number;
  /** The latest change an AI chat in another project made to the Goal, if any. */
  fromElsewhere?: FromElsewhere;
  /** It waits on another goal that is not finished yet (dependencies.ts). */
  blocked?: boolean;
};

/** Where and when something was changed from another project (an `updated from` line). */
export type FromElsewhere = { project: string; at?: string };

/**
 * The tag on a goal, task, decision or note an AI chat in another project changed, such as
 * "Updated from rachitkdeaichat", with its hover. Undefined when it was not changed from elsewhere.
 */
export function elsewhereTag(origin: FromElsewhere | undefined, now = Date.now()): { label: string; hint: string } | undefined {
  if (!origin) return undefined;
  const at = origin.at ? Date.parse(origin.at) : NaN;
  return {
    label: `Updated from ${origin.project}`,
    hint: `This was changed by an AI chat working in another project, ${origin.project}${Number.isNaN(at) ? "" : `, ${ago(at, now)}`}. Your AI in this project is told about it.`,
  };
}

/** Whether a Goal's latest change came from another project: no change of its own is newer. */
export function lastChangeFromElsewhere(goal: Pick<GoalStatus, "fromElsewhere" | "updatedAt">): boolean {
  const at = goal.fromElsewhere?.at ? Date.parse(goal.fromElsewhere.at) : NaN;
  if (!goal.fromElsewhere || Number.isNaN(at)) return false;
  // The file is written just after the time in it is taken.
  return goal.updatedAt === undefined || at >= goal.updatedAt - 2000;
}

/**
 * What the AI is doing about a Goal. `running` says whether the chat working on it is still open
 * (undefined when no chat holds it). While a task is with a subagent, work is going on even if the plan
 * has not changed for a long while: subagents often work for most of an hour. Otherwise an open chat
 * that has not changed the plan for a while is most likely waiting for the person. A checked task
 * does not count as work going on: it is the AI's own turn to merge and release it.
 */
export function goalState(goal: GoalStatus, now = Date.now()): { state: GoalState; label: string; hint: string } {
  switch (goal.status) {
    case "done":
      return { state: "finished", label: "Finished", hint: "The AI finished this and checked it against what the goal said it was done when." };
    case "dropped":
      return { state: "cancelled", label: "Cancelled", hint: "This was cancelled and will not be done." };
    case "planned":
      if (goal.blocked) return { state: "planned", label: WAITING_ON_GOAL, hint: WAITING_ON_GOAL_HINT };
      return { state: "planned", label: "Not started", hint: "Your AI has planned this but not started it yet." };
    case "testing":
      return {
        state: "you",
        label: "Waiting on your tests",
        hint: "Your AI has built this. Try each thing on its list and mark it; the goal finishes by itself once you've marked the last one.",
      };
  }
  // A task that needs the person comes before everything else: it is what they should look at.
  if (goal.waitingOnYou)
    return { state: "you", label: "Waiting on you", hint: "Your AI is waiting on you: a task to check or a question to answer. Open the goal to see what." };
  if (goal.running === false)
    return {
      state: "stopped",
      label: "AI stopped",
      hint: "The AI chat that was working on this has closed. Open a chat and ask your AI to carry on.",
    };
  if (goal.running === undefined || goal.status === "paused")
    return { state: "paused", label: "Paused", hint: "No AI is working on this right now. Ask your AI to carry on with it." };
  const helpers = goal.helpers ?? 0;
  if (helpers > 0)
    return {
      state: "working",
      label: "Subagents working",
      hint: `Your AI handed ${helpers === 1 ? "a task" : `${helpers} tasks`} to subagents, which work on them on the side and can take a while. The page updates by itself as each one comes back.`,
    };
  if (goal.updatedAt !== undefined && now - goal.updatedAt > QUIET)
    return {
      state: "waiting",
      label: "AI waiting",
      hint: "Your AI's chat is open, but nothing has changed for a while. It may be waiting for you: check the chat.",
    };
  return { state: "working", label: "AI working", hint: "Your AI is working on this. The page updates by itself." };
}

const steps = (n: number) => `${n} ${n === 1 ? "task" : "tasks"}`;

/**
 * One line on where a Goal stands: "AI working · task 3 of 7 · last update 2 min ago". While subagents
 * work it counts them instead: "Subagents working · 3 of 5 tasks with subagents · last update 19 min ago".
 */
export function statusLine(goal: GoalStatus, statuses: readonly string[], now = Date.now()): string {
  const helpers = statuses.filter((s) => s === "with a helper").length;
  const { state, label } = goalState({ ...goal, helpers }, now);
  const { step, of } = stepOf(statuses);
  const when = goal.updatedAt === undefined ? undefined : ago(goal.updatedAt, now);
  // "updated from rachitkdeaichat" while the latest change came from an AI chat in another project.
  const elsewhere = lastChangeFromElsewhere(goal) ? ` · updated from ${goal.fromElsewhere!.project}` : "";
  if (state === "cancelled") return `${label}${elsewhere}`;
  if (state === "planned") return `${label} · ${steps(of)}${elsewhere}`;
  if (state === "finished") return `${label}${when ? ` ${when}` : ""} · ${steps(of)}${elsewhere}`;
  const where = label === "Subagents working" ? `${helpers} of ${of} ${of === 1 ? "task" : "tasks"} with ${helpers === 1 ? "a subagent" : "subagents"}` : of ? `task ${step} of ${of}` : "no tasks yet";
  return [label, where, when && `last update ${when}`].filter(Boolean).join(" · ") + elsewhere;
}

/** The tasks in the states that need a person's eye, as "1 waiting on you · 2 with a subagent". Empty when none. */
export function countsLine(counts: Partial<Record<string, number>>): string {
  return (["waiting on you", "with a helper", "checked"] as const)
    .filter((k) => (counts[k] ?? 0) > 0)
    .map((k) => `${counts[k]} ${STEP_WORD[k]!.toLowerCase()}`)
    .join(" · ");
}

/** What a Goal's tasks are doing right now, in a few words; undefined when none is under way. */
export function underWay(steps: readonly { title: string; status: string }[]): string | undefined {
  const quoted = (list: readonly { title: string }[]) => (list.length === 1 ? `"${list[0]!.title}"` : `${list.length} tasks`);
  const waiting = steps.filter((t) => t.status === "waiting on you");
  if (waiting.length > 0) return `waiting on you for ${quoted(waiting)}`;
  const working = steps.filter((t) => t.status === "in progress");
  if (working.length > 0) return `working on ${quoted(working)}`;
  const helped = steps.filter((t) => t.status === "with a helper");
  if (helped.length > 0) return helped.length === 1 ? `${quoted(helped)} is with a subagent` : `${helped.length} tasks are with subagents`;
  const checked = steps.filter((t) => t.status === "checked");
  if (checked.length > 0) return checked.length === 1 ? `${quoted(checked)} is checked, not released yet` : `${checked.length} tasks are checked, not released yet`;
  return undefined;
}

/** Where a note was filed from, in plain words; `goals` are the Roadmap's, matched by their refs. */
export function noteOrigin(from: string | undefined, goals: readonly { ref: string; title: string }[]): string | undefined {
  if (!from) return undefined;
  const title = goals.find((g) => g.ref === from)?.title;
  return title ? `Found while working on ${title}` : "Found while working on another goal";
}

const stepCount = (n: number) => `${n} ${n === 1 ? "task" : "tasks"}`;

/** What the schedule says about one goal, as "done in about 6 h (3 tasks not estimated)"; undefined when it has nothing to say. */
export function finishWords(g: Pick<GoalSchedule, "finish" | "unknown" | "left">): string | undefined {
  const unknown = g.unknown > 0 ? `${stepCount(g.unknown)} not estimated` : "";
  // A goal whose open tasks are all unknown has no time of its own to give, even if it waits behind others.
  if (g.left === 0) return unknown || undefined;
  return `done in about ${roughDuration(g.finish)}${unknown ? ` (${unknown})` : ""}`;
}

/**
 * The schedule in one line, from the estimates, the order of the goals and the subagent limit: "Now: 2
 * subagents busy, at most 2 at once · Next: Add logout · Phase 8 done in about 6 h (3 tasks not
 * estimated)". `focus` is the goal the reader is looking at; the whole plan is added when there are
 * more goals. Undefined when the plan has no estimates and no limit.
 */
export function scheduleLine(s: Schedule, focus?: string): string | undefined {
  if (!s.estimated && s.limit === undefined) return undefined;
  const own = s.running.length - s.helpers;
  const helpers =
    s.helpers > 0
      ? `${s.helpers} ${s.helpers === 1 ? "subagent" : "subagents"} busy${s.limit !== undefined ? (s.helpers > s.limit ? `, more than the ${s.limit} allowed at once` : `, at most ${s.limit} at once`) : ""}`
      : s.limit !== undefined
        ? `no subagents busy, at most ${s.limit} at once`
        : "";
  const now = [own > 0 ? `your AI on ${stepCount(own)}` : "", helpers].filter(Boolean).join(", ");
  const parts = [`Now: ${now || "nothing running"}`];
  if (!s.estimated) return parts[0];
  if (s.next.length > 0) parts.push(`Next: ${s.next.slice(0, 2).map((t) => t.title).join(", then ")}`);
  const goal = s.goals.find((g) => g.id === focus) ?? s.goals.find((g) => g.left > 0 || g.unknown > 0);
  const goalWords = goal && finishWords(goal);
  if (goal && goalWords) parts.push(`${goal.title}${goalWords.startsWith("done") ? " " : ": "}${goalWords}`);
  if (s.goals.length > 1) {
    const all = finishWords({ finish: s.finish, unknown: s.unknown, left: s.goals.reduce((n, g) => n + g.left, 0) });
    if (all) parts.push(`all goals${all.startsWith("done") ? " " : ": "}${all}`);
  }
  return parts.join(" · ");
}

/** A task's estimate against the time it took, for its details: "Took 1 h 10 m, estimated 45 m". */
export function stepTime(t: { status: string; estimate?: number; spent?: number; timingSince?: string }, now = Date.now()): string | undefined {
  const running = !!t.timingSince && ["in progress", "with a helper", "waiting on you", "checked"].includes(t.status);
  const at = t.timingSince ? Date.parse(t.timingSince) : NaN;
  const spent = (t.spent ?? 0) + (running && !Number.isNaN(at) ? Math.max(0, (now - at) / MIN) : 0);
  const text = timeText({ estimate: t.estimate, spent, running });
  return text && text[0]!.toUpperCase() + text.slice(1);
}

/** A goal's estimate and expected finish, for its banner: "Estimated 6 h · done in about 3 h (2 tasks not estimated)". */
export function goalTime(g: GoalSchedule | undefined): string | undefined {
  if (!g) return undefined;
  const finish = finishWords(g);
  const parts = [g.estimate !== undefined ? `Estimated ${sayDuration(g.estimate)}` : undefined, finish && g.adjusted ? `${finish} (adjusted for how long tasks really take)` : finish].filter(Boolean) as string[];
  if (parts.length === 0) return undefined;
  const text = parts.join(" · ");
  return text[0]!.toUpperCase() + text.slice(1);
}

/** Where a subagent's work is, for a task's details: "Subagent: Sonnet · branch feat/a · folder /w/a". Undefined when not recorded. */
export function helperLine(h: { branch?: string; folder?: string; label?: string } | undefined): string | undefined {
  if (!h) return undefined;
  const parts = [h.label, h.branch && `branch ${h.branch}`, h.folder && `folder ${h.folder}`].filter(Boolean);
  return parts.length > 0 ? `Subagent: ${parts.join(" · ")}` : undefined;
}

/** What the AI checked before it called a task checked: "Checked: 715 passed, live send OK". */
export function evidenceLine(evidence: string | undefined): string | undefined {
  return evidence ? `Checked: ${evidence}` : undefined;
}

/** What the Developer found when they tried something by hand, in the words on the buttons and badges. */
export const HAND_WORD: Record<string, string> = {
  pending: "Not tried yet",
  works: "Works",
  "doesn't work": "Doesn't work",
  "won't test": "Won't test",
};

/** The summary line of a goal's manual tests: "2 to try · 1 works · 1 doesn't work". Empty when there are none. */
export function handTestsLine(tests: readonly { result: string }[]): string {
  const count = (r: string) => tests.filter((t) => t.result === r).length;
  const parts: [number, string][] = [
    [count("pending"), "to try"],
    [count("works"), "works"],
    [count("doesn't work"), "doesn't work"],
    [count("won't test"), "won't test"],
  ];
  return parts.filter(([n]) => n > 0).map(([n, w]) => `${n} ${w}`).join(" · ");
}

/** Whether every manual test has been marked, so the goal has nothing left waiting on the person. */
export const handTestsOpen = (tests: readonly { result: string }[]): number => tests.filter((t) => t.result === "pending").length;

/** A shared resource in use, for the dashboard: "In use: dev window, by subagent: media run, 4 m". */
export function resourceWords(l: { resource: string; label?: string | undefined; session: string; since: string }, now: Date): string {
  const by = l.label ?? "your AI";
  return `In use: ${l.resource.replace(/-/g, " ")}, by ${by}, ${sayDuration(Math.max(1, Math.round(minutesSince(l.since, now))))}`;
}

/** Where a message the person sent stands, after "You wrote ·". */
export function messageStateWords(state: string): string {
  return state === "new" ? "sent; your AI reads it at its next update" : state === "seen" ? "read by your AI" : "answered";
}

/** The fold line over what was said before: "2 messages, 1 not answered yet · 1 answer you gave". */
export function talkSummary(messages: readonly { state: string }[], answers: readonly unknown[]): string {
  const waiting = messages.filter((m) => m.state !== "replied").length;
  const parts = [
    ...(messages.length > 0 ? [`${messages.length} ${messages.length === 1 ? "message" : "messages"}${waiting > 0 ? `, ${waiting} not answered yet` : ""}`] : []),
    ...(answers.length > 0 ? [`${answers.length} ${answers.length === 1 ? "answer" : "answers"} you gave`] : []),
  ];
  return parts.join(" · ");
}

/** What the sidebar says while a project is being taken off the dashboard. */
export const removingWords = (name: string): string => `Taking ${name} off the dashboard…`;
/** When the dashboard did not answer a remove in time: what happened and what to do. */
export const REMOVE_TIMED_OUT = "The dashboard is busy and did not answer in time. Nothing was lost: try again in a moment.";

/**
 * How many of all the finished tasks were done within their estimate. How long tasks take against
 * their estimates is said once, by estimateQuality (the recent tasks, which the schedule also uses):
 * a total over every task would be pulled far off by a few long ones and disagree with it.
 */
export function estimateWords(c: { steps: number; estimated: number; spent: number; withinEstimate: number }): string {
  if (c.steps === 0 || c.estimated <= 0) return "No finished task has both an estimate and a time yet.";
  const within = c.withinEstimate === 1 ? "was" : "were";
  const its = c.withinEstimate === 1 ? "its" : "their";
  return `${c.steps === 1 ? "Of the 1 finished task" : `Of all ${c.steps} finished tasks`} with an estimate and a recorded time, ${c.withinEstimate} ${within} done within ${its} estimate.`;
}

/**
 * How good the estimates have been, for the card on the Dashboard page, in plain words: how far off
 * they run, and whether Progressor allows for it. `factor` is undefined until enough tasks are finished.
 */
export function estimateQuality(e: { learn: boolean; window: number; factor: number | undefined; samples: number } | undefined): string[] {
  // a dashboard still running an older version sends statistics without this part
  if (!e) return ["Not known yet: restart your AI's app so the dashboard runs the new version."];
  if (e.factor === undefined) return [`Too early to say: ${e.samples} of the 5 finished tasks needed have both an estimate and a time.`];
  const f = e.factor;
  const how =
    Math.abs(f - 1) <= 0.2
      ? "Estimates have been about right."
      : f > 1
        ? `Tasks have taken about ${f.toFixed(1)}× as long as estimated.`
        : `Tasks have taken about ${f.toFixed(1)}× the time estimated: estimates have been too big.`;
  const basis = `This looks at the last ${e.samples} finished ${e.samples === 1 ? "task" : "tasks"}.`;
  const allow = e.learn
    ? f === 1
      ? "Goal times are taken as estimated."
      : "Goal times are adjusted for it, and your AI is told when estimates are well off."
    : "Learning from this is switched off in Settings, so goal times are taken as estimated.";
  return [how, `${basis} ${allow}`];
}

/** How often work stepped off the plan, for the Dashboard page. */
export function driftWords(d: { sideTrips: number; goalsWithSideTrips: number; goals: number }): string {
  if (d.sideTrips === 0) return "No detours: the work kept to the plan.";
  return `${d.sideTrips} ${d.sideTrips === 1 ? "detour" : "detours"}, in ${d.goalsWithSideTrips} of ${d.goals} ${d.goals === 1 ? "goal" : "goals"}.`;
}

// --- settings ---
// The Settings panel (Settings.tsx) and the notice at the bottom of Settings and Help (FreeNotice.tsx).

/** The Developer's own words, shown at the bottom of Settings and Help. */
export const FREE_NOTICE =
  "Progressor is free for personal and noncommercial use. Companies, and anyone selling, hosting or building a product on it, need a commercial licence from us. A Pro version is coming; only we will sell it, through Progressor's website and GitHub, so anyone else selling Progressor is not us. Beware of impostors.";
/** The first line of the top bar's support popover and of Settings' Support Progressor. */
export const SUPPORT_LINE = "Progressor is free for personal and noncommercial use. If it keeps you on track, a coffee or a GitHub sponsorship keeps it going.";

/** Which settings are kept where, under the Settings panel. */
export const SETTINGS_WHERE =
  "How the page looks (theme, pop-ups, finished goals and Advanced) is kept in this browser. Settings for how Progressor works are kept on this computer, for all your projects.";

export const RESET_SECTION = "Reset this section";
export const RESET_ALL = "Reset all settings to defaults";
export const RESET_ALL_CONFIRM =
  "Put every setting back to how it was when Progressor was installed? This changes how the page looks in this browser and how Progressor works on this computer. Your goals and plans are not touched.";
export const RESET_ALL_DONE = "Every setting is back to its default.";

// Each feature below keeps its words in its own block, so features can be added side by side.

// --- history ---
// Plan history and undo: the History page (HistoryPage.tsx) and its Settings section (settings/History.tsx).

/** What each tool's change is called on the History page; a tool not listed is named from its own name. */
const HISTORY_TOOLS: Record<string, string> = {
  add_goal: "Planned a goal",
  claim_goal: "Took a goal to work on",
  update_goal: "Changed a goal",
  complete_goal: "Finished a goal",
  release_goal: "Let go of a goal",
  drop_goal: "Cancelled a goal",
  move_goal: "Moved a goal",
  add_tasks: "Added tasks",
  start_task: "Started a task",
  complete_task: "Finished a task",
  update_task: "Changed a task",
  update_tasks: "Changed tasks",
  drop_task: "Cancelled a task",
  move_task: "Moved a task",
  set_task_state: "Changed who has a task",
  start_detour: "Started a detour",
  end_detour: "Ended a detour",
  add_decision: "Wrote down a decision",
  update_decision: "Changed a decision",
  add_note: "Added a note",
  update_note: "Changed a note",
  add_hand_test: "Added a manual test",
  update_hand_test: "Changed a manual test",
  add_hotfix: "Added a hotfix",
  add_standing_instruction: "Added a rule",
  update_standing_instruction: "Changed a rule",
  save_decision: "Wrote down a decision",
  save_note: "Wrote a note",
  find_notes: "Searched the notes",
  save_risk: "Changed the risks list",
  save_milestone: "Changed the milestones",
  save_hand_test: "Changed what you can try",
  save_standing_instruction: "Changed a rule",
  // older tools, still named in history from before they were merged
  update_context: "Changed the Project context",
  ask_developer: "Asked you a question",
  reply_to_developer: "Replied to you",
  attach_picture: "Showed you a picture",
  sync: "Synced from another computer",
  sync_use: "Used the other version of a clash",
  get_status: "Tidied the plan",
  plan_history: "Went back in the history",
};

/** A change's label in words: the AI's tool names become what was done; the Developer's are words already. */
export function historyLabel(label: string): string {
  const back = /^Went back to before: (.*)$/s.exec(label);
  if (back) return `Went back to before "${historyLabel(back[1]!)}"`;
  if (HISTORY_TOOLS[label]) return HISTORY_TOOLS[label];
  if (!/^[a-z]+(?:_[a-z]+)+$/.test(label)) return label;
  const words = label.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Who made a change. */
export const historyWho = (actor: string) => (actor === "Developer" ? "You" : "Your AI");

/** A plan file in words; `goalTitle` names a goal from its ID. */
export function historyFile(file: string, goalTitle: (id: string) => string | undefined): string {
  if (file === "roadmap.md") return "Goals and rules";
  if (file === "context.md") return "Project context";
  if (file === "wishlist.md") return "Ideas";
  if (file === "notes.md") return "Notes";
  const goal = /^goals\/(.+)\.md$/.exec(file);
  if (goal) return `Tasks of "${goalTitle(goal[1]!) ?? goal[1]}"`;
  if (file.startsWith("handoffs/")) return "A handoff";
  return file;
}

export const HISTORY_INTRO =
  "Every change to this project's plan, newest first: who made it and when. You can go back to before any change. Going back is a change too, so it can be undone the same way. Messages between you and your AI are never taken back.";
export const HISTORY_OFF = "History is turned off in Settings, so new changes are not kept.";
export const HISTORY_EMPTY = "No changes kept yet. Each change your AI or you make to the plan shows up here.";
export const HISTORY_GO_BACK = "Go back to before this";

/** The question before going back. */
export function historyConfirm(label: string, later: number): string {
  return `Go back to before "${historyLabel(label)}"?\n\nThis undoes it${later > 0 ? ` and the ${later} ${later === 1 ? "change" : "changes"} after it` : ""}. Your AI is told and carries on from there. You can undo this afterwards.`;
}

/** What the toast says once the plan has gone back. */
export function historyDone(files: number): string {
  return files === 0
    ? "The plan was already like that."
    : "Done: the plan is back as it was. Your AI is told at its next task. To undo this, go back to before the newest change.";
}

// --- evidence ---
// Tasks linked to commits and test runs.
/** Where a finished task's work was saved in git: "2 commits on main", "on main", or undefined when git said nothing. */
export function commitsLabel(t: { commits?: string[]; branch?: string }): string | undefined {
  const n = t.commits?.length ?? 0;
  if (n === 0 && !t.branch) return undefined;
  return [n > 0 ? `${n} ${n === 1 ? "commit" : "commits"}` : "", t.branch ? `on ${t.branch}` : ""].filter(Boolean).join(" ");
}
export const testsLabel = (tests: string | undefined) => (tests?.trim() ? `Tests: ${tests.trim()}` : undefined);
export const NOT_SAVED = "Not saved in git yet";
export const NOT_SAVED_HINT = "When this task was finished, some of its files still had changes that were not saved (committed) in git.";

// --- pull requests and CI checks (ci.ts) ---
export type ChecksState = "passed" | "failed" | "running";
export const CHECKS_WORDS: Record<ChecksState, string> = { passed: "Checks passed", failed: "Checks failed", running: "Checks running" };
export const CHECKS_HINT: Record<ChecksState, string> = {
  passed: "The automatic checks (the tests and builds your git host runs on this work) all passed.",
  failed: "At least one of the automatic checks (the tests and builds your git host runs on this work) failed. Your AI can look into it.",
  running: "The automatic checks (the tests and builds your git host runs on this work) are still running. This updates by itself.",
};
/** "Pull request #12", with ", merged" or ", closed" once it is no longer open. */
export function pullRequestLabel(pr: { number: number; state: string }): string {
  return `Pull request #${pr.number}${pr.state === "merged" ? ", merged" : pr.state === "closed" ? ", closed" : ""}`;
}
/** What a pull request link says when pointed at: its title and where it opens. */
export function pullRequestHint(pr: { title: string; state: string }): string {
  const state = pr.state === "merged" ? "Merged" : pr.state === "closed" ? "Closed without merging" : "Open";
  return `${pr.title ? `${pr.title}\n` : ""}${state}. Opens the pull request on your git host's website.`;
}

// --- dependencies ---
// Goals that wait on other goals.
export const WAITING_ON_GOAL = "Waiting on another goal";
export const WAITING_ON_GOAL_HINT = "This goal waits on another goal that isn't finished yet. Your AI starts it once that one is done.";
/** The chip on a goal that waits: "Waits on Login" for open waits; undefined when nothing holds it up. */
export function waitsChip(waiting: { raw: string; title?: string; state: string }[] | undefined): string | undefined {
  const open = (waiting ?? []).filter((w) => w.state === "open");
  return open.length > 0 ? `Waits on ${open.map((w) => w.title ?? w.raw).join(", ")}` : undefined;
}

// --- releases ---
// Changelog from finished goals (facts.ts).
export const RELEASE_HINT = "A release goal: your AI writes the changelog entry and the new version from the finished goals it bundles.";
/** The chip on a release goal: "Release 1.4.0", or "Next release" before a version is known. */
export function releaseChip(version: string): string {
  return version && version !== "next" ? `Release ${version}` : "Next release";
}

// --- handoffs ---
// Handoffs (handoff.ts): write-ups your AI saves for whoever picks the work up next.
export const HANDOFFS_INTRO =
  "Write-ups of the work, for whoever picks it up next: another AI chat, a teammate, or you after a break. Your AI writes one after each release, and whenever you ask.";
export const HANDOFFS_EMPTY = "No handoffs yet. Your AI writes one after each release, or ask for one above.";
export const HANDOFFS_ASKED = "Asked your AI for a handoff. It writes it at its next task and it shows up here.";
/** The line above a handoff: what it covers and when it was written. */
export function handoffMeta(h: { range?: string; commits?: number; written?: string }): string {
  return [
    h.range ? `Covers ${h.range}` : undefined,
    h.commits !== undefined ? `${h.commits} ${h.commits === 1 ? "commit" : "commits"}` : undefined,
    h.written ? `written by your AI ${exactDate(h.written)}` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

// --- estimates ---
// Estimates that learn.
//
//
//

// --- checkup ---
// The health check.
/** What each kind of health check finding is called on the dashboard. */
export const CHECKUP_KIND: Record<string, string> = {
  "line endings": "Line endings",
  "leftover file": "Leftover file",
  "stale claim": "Goal freed",
  "no evidence": "No commits or tests",
  "already landed": "Work may be done",
  "missing goal": "Missing goal",
  "missing picture": "Missing picture",
  damaged: "Can't be read",
};
/** One line on the last health check: when, what was fixed and what is left. */
export function checkupSummary(last: { at: string; findings: { fixed: boolean }[] } | undefined): string {
  if (!last) return "Not checked yet. Your AI checks the plan at the start of each chat.";
  const fixed = last.findings.filter((f) => f.fixed).length;
  const left = last.findings.length - fixed;
  const when = `Last checked ${whenWords(last.at)}`;
  if (last.findings.length === 0) return `${when}: nothing wrong.`;
  return `${when}: ${[fixed > 0 ? `${fixed} fixed` : "", left > 0 ? `${left} to look at` : ""].filter(Boolean).join(", ")}.`;
}

// --- release ---
// The changelog from finished goals.
//
//
//

// --- routines ---
// Recurring goals: goals your AI brings back on a set pace, by itself.
export const ROUTINES_TITLE = "Goals that come back";
export const ROUTINES_LEAD = "Your AI adds a fresh goal from each of these when it is due, once the last one is finished. You can pause or stop one here.";
export const ROUTINES_EMPTY = "None yet. When something should happen regularly, such as a weekly check, tell your AI and it sets it up here.";
export const ROUTINE_HINT = "Your AI adds a fresh goal like this one each time it comes back, once the last one is finished.";
/** The chip on a goal a routine made: "Comes back every week". */
export const routineChip = (words: string) => `Comes back ${words}`;
/** When a routine's next goal comes, or that it is paused. */
export function routineWhen(r: { next?: string; paused: boolean }): string {
  if (r.paused) return "Paused: no new goals until you let it carry on.";
  return r.next ? `Next one: ${exactDate(r.next)}` : "";
}

// --- ntfy ---
// Phone notifications.
export const PHONE_EVENTS: [key: string, label: string, hint: string][] = [
  ["question", "When the AI asks me a question", "It is waiting for your answer."],
  ["handTest", "When a manual test is ready", "A manual test is waiting."],
  ["goalFinished", "When a goal is finished", "One of your goals is done."],
  ["hotfix", "When a hotfix arrives", "A bug report to fix before other work."],
  ["alternatives", "When there are choices to look at", "The AI offered ways to go and wants your pick."],
];
export const PHONE_HOW = "On your phone, install the ntfy app (free), tap +, and subscribe to this topic. Pick the same server if it is not ntfy.sh.";
export const PHONE_WARNING =
  "Anyone who knows the topic name can read these messages. Keep it to yourself. For more privacy, use your own ntfy server, or set a token so only people with it can read.";
export const PHONE_TITLES_HINT = "Off: messages only say that something needs you, never which goal or project.";
export const PHONE_OFF_NOTE = "Off. Nothing is sent from this computer.";
export const phoneAddress = (server: string, topic: string) => `${server.replace(/\/+$/, "")}/${topic}`;

// --- alternatives ---
// Alternatives to choose from: ways to go your AI offers; it goes ahead with its own pick if you don't choose.
export const ALT_KIND = "Your AI offers ways to go";
export const ALT_RECOMMENDED = "Recommended";
export const ALT_PICK = "Pick this";
export const ALT_MORE = "Show me other options";
export const ALT_ASKED_MORE = "You asked for other options; your AI will offer new ones.";
export const ALT_WAITS: [value: string, label: string][] = [["0m", "Go ahead straight away"], ["10m", "After 10 minutes"], ["1h", "After 1 hour"], ["1d", "After 1 day"]];
export const ALT_OFFERS: [value: string, label: string][] = [["off", "Never"], ["big choices", "For big choices"], ["always", "Always"]];

// --- handoffs ---
// Handoffs.
//
//
//

/** The write-ups attached to a task (Reports.tsx). */
export const REPORTS_HEADING = "Reports";
export const REPORT_HINT = "Opens or closes this report";
export const REPORT_UNREADABLE = "This report could not be read.";

/** What the waiting lines mean (GoalPage.tsx, Steps.tsx). */
export const WAITED_HINT = "How long tasks waited on the Developer or on someone else, such as a CI run. It is only a record; time spent is counted as before.";
