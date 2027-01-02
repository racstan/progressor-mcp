// The input fields many tools share, as zod schemas, and the small readers for them.
import * as z from "zod";
import { parseDuration } from "../estimate.js";
import { type HandPriority, type HandRank, type NewTask, type Task, type TaskStatus } from "../planFile.js";
import { type Goal } from "../roadmap.js";

/**
 * A yes/no input that also takes the words "true" and "false": some apps and smaller models send
 * them as text. Its schema still says boolean, so it costs no more words in the tool list.
 */
export const flag = () => z.preprocess((v) => (v === "true" ? true : v === "false" ? false : v), z.boolean());

export const resourceName = z.string().max(80).describe("The shared thing's name, such as 'dev-window'; case and spaces don't matter.");
export const resourceLabel = z
  .string()
  .max(100)
  .optional()
  .describe("Who it is held for when not this Session, such as 'subagent: media run'; claim and release with the same label.");

export const estimateText = z
  .string()
  .describe("Such as '45m', '2h' or '1h 30m'; empty removes it.");

/** Minutes in an estimate given to a tool; null for an empty one (which removes it), undefined when left out. */
export function readEstimate(text: string | undefined): number | null | undefined {
  if (text === undefined) return undefined;
  if (!text.trim()) return null;
  const minutes = parseDuration(text);
  if (minutes === undefined || minutes <= 0) throw new Error(`"${text}" is not an estimate; write it like "45m", "2h" or "1h 30m".`);
  return minutes;
}

/** Tasks given to a tool, with their estimates read. */
export function newTasks(tasks: { title: string; summary?: string; code?: string[]; done?: boolean; estimate?: string }[] | undefined): NewTask[] {
  return (tasks ?? []).map(({ estimate, ...t }) => {
    const minutes = readEstimate(estimate);
    return minutes ? { ...t, estimate: minutes } : t;
  });
}

export const taskInput = z.object({
  title: z.string().trim().min(1).describe("A few words, such as 'Fix callback redirect loop'."),
  summary: z
    .string()
    .optional()
    .describe("One or two sentences on the change the Task makes."),
  code: z.array(z.string()).optional().describe("Files it touches, optionally with :line."),
  estimate: z.string().optional().describe("Such as '45m' or '2h'. Give one for every Task; the schedule is built from them."),
});

/** A Task being added, which may already be done when past work is recorded. */
/** The extra input of a tool while Tagged notes is on (switched.ts). */
export const tagsInput = z.array(z.string()).optional();

export const newTaskInput = taskInput.extend({
  done: flag().optional().describe("Add it already done, for finished work."),
});

export const handTestsInput = z.array(z.string()).optional().describe("Manual tests to try.");
/** A manual test given to a tool: its text, and the rank its leading [high] / [low] / [now] tags give (any order). */
export function handTestSpec(item: string): { text: string; rank: HandRank } {
  const rank: HandRank = {};
  let text = item.trim();
  for (let m = /^\[(high|low|normal|now)\]\s*/i.exec(text); m; m = /^\[(high|low|normal|now)\]\s*/i.exec(text)) {
    const tag = m[1]!.toLowerCase();
    if (tag === "now") rank.tryNow = true;
    else rank.priority = tag as HandPriority;
    text = text.slice(m[0].length);
  }
  return { text, rank };
}
export const decisionsInput = z.array(z.string()).optional().describe("Unexpected choices, saved as decisions.");
/** The non-empty texts of a list, or an error naming what is empty: checked before anything is changed. */
export function filled(texts: string[] | undefined, what: string): string[] {
  const list = texts ?? [];
  if (list.some((t) => !handTestSpec(t).text.trim())) throw new Error(`Say what each ${what} is; one was empty.`);
  return list;
}

/** A Task added to a claimed Goal, which can bring the manual test for it along. */
export const addTaskInput = newTaskInput.extend({
  hand_tests: handTestsInput,
  hand_test: z
    .string()
    .optional()
    .describe("Same as one item of hand_tests."),
});

export const goalId = z.string().describe("The Goal ID, such as 'ship-oauth-login'.");
/** Another project's plan to act on instead of this one's. */
export const otherProject = z
  .string()
  .optional()
  .describe(
    "Another project's name, ID or folder, to act on its plan.",
  );
/** The claimed Goal a tool acts on; only needed while the Session holds several. */
export const heldGoal = z
  .string()
  .optional()
  .describe("The Goal's ID, if this Session holds several or none.");
export const helperBranch = z.string().max(200).optional().describe("With 'with a helper': its git branch, unless named with the Task's ID (t3-export).");
export const helperFolder = z.string().max(500).optional().describe("With 'with a helper': its worktree path.");
export const helperLabel = z.string().max(100).optional().describe("With 'with a helper': a label, such as its model ('Sonnet').");
export const evidence = z
  .string()
  .max(300)
  .optional()
  .describe("With 'checked': one line on what you checked ('715 passed'), shown on the Task.");
export const taskId = z.string().describe("The Task ID, such as 't3'.");
export const states = ["pending", "in progress", "with a helper", "waiting on you", "waiting on someone", "checked", "done", "released"] as const satisfies readonly TaskStatus[];
/** Who a Task waits on, and what they need to do, with the state 'waiting on someone'. */
export const personInput = z.string().optional().describe("With 'waiting on someone': who, by name or ID ('Priya', 'CI'); someone new is added to the people.");
export const needInput = z.string().optional().describe("With 'waiting on someone': what they need to do, in one line.");
export const helpersAtOnce = z
  .number()
  .int()
  .min(0)
  .optional()
  .describe(
    "Makes this rule the subagent limit (in every project, with global): the most subagent chats at once, such as 1 for 'one subagent at a time'. 0 removes it.",
  );
export const hardFlag = z
  .boolean()
  .optional()
  .describe("true for a rule that must never be broken; listed first as HARD RULE.");
export const globalFlag = z
  .boolean()
  .optional()
  .describe("true for a rule for all the Developer's projects ('in all my projects...'); saved once for this computer.");
export const outcome = z
  .string()
  .describe("What done looks like, in one sentence.");

export const waitsOnInput = z.array(z.string()).optional().describe("Goals it waits on: IDs here, or <project>/<goal-id>.");
/** What to check: a short reading guide for the person on a finished goal (roadmap.ts GOAL_CHECK); never required. */
export const checkInput = z.array(z.string()).optional();
/** The lines actually given, blank ones left out; checked here rather than in the schema, which every AI app reads. */
export function checkLines(check: string[] | undefined): string[] {
  const lines = (check ?? []).map((c) => c.trim()).filter((c) => c.length > 0);
  if (lines.length > 5) throw new Error("What to check takes 2 or 3 things, 5 at most.");
  if (lines.some((c) => c.length > 300)) throw new Error("Keep each What to check line short: 300 characters at most.");
  return lines;
}
export const commitsInput = z.array(z.string()).optional().describe("Its commits' short hashes; found from git when left out.");
export const testsInput = z.string().optional().describe("The test run behind it, in a few words ('715 passed').");
