// The input fields many tools share, as zod schemas, and the small readers for them.
import * as z from "zod";
import { parseDuration } from "../estimate.js";
import { type NewTask, type Task, type TaskStatus } from "../planFile.js";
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
  .describe("Who it is held for when not this Session, such as 'helper: media run'; claim and release with the same label.");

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
export const newTaskInput = taskInput.extend({
  done: flag().optional().describe("Add it already done, for finished work."),
});

export const handTestsInput = z.array(z.string()).optional().describe("Things to try by hand, saved as hand tests on this Task.");
export const decisionsInput = z.array(z.string()).optional().describe("Choices a later session would not expect, saved as decisions.");
/** The non-empty texts of a list, or an error naming what is empty: checked before anything is changed. */
export function filled(texts: string[] | undefined, what: string): string[] {
  const list = texts ?? [];
  if (list.some((t) => !t.trim())) throw new Error(`Say what each ${what} is; one was empty.`);
  return list;
}

/** A Task added to a claimed Goal, which can bring the hand test for it along. */
export const addTaskInput = newTaskInput.extend({
  hand_tests: handTestsInput,
  hand_test: z
    .string()
    .optional()
    .describe("One thing only the Developer can try by hand for this Task, saved as a hand test."),
});

export const goalId = z.string().describe("The Goal ID, such as 'ship-oauth-login'.");
/** Another project's plan to act on instead of this one's. */
export const otherProject = z
  .string()
  .optional()
  .describe(
    "Another project's dashboard name, ID or folder path, to use its plan instead of this one's.",
  );
/** The claimed Goal a tool acts on; only needed while the Session holds several. */
export const heldGoal = z
  .string()
  .optional()
  .describe("The claimed Goal's ID, if this Session holds several.");
export const helperBranch = z.string().max(200).optional().describe("With 'with a helper': its git branch, unless named with the step's ID (t3-export).");
export const helperFolder = z.string().max(500).optional().describe("With 'with a helper': its worktree path.");
export const helperLabel = z.string().max(100).optional().describe("With 'with a helper': a label, such as its model ('Sonnet').");
export const evidence = z
  .string()
  .max(300)
  .optional()
  .describe("With 'checked': one line on what you checked ('715 passed'), shown on the step.");
export const taskId = z.string().describe("The Task ID, such as 't3'.");
export const states = ["pending", "in progress", "with a helper", "waiting on you", "waiting on someone", "checked", "done", "released"] as const satisfies readonly TaskStatus[];
/** Who a step waits on, and what they need to do, with the state 'waiting on someone'. */
export const personInput = z.string().optional().describe("With 'waiting on someone': who, by name or ID ('Priya', 'CI'); someone new is added to the people.");
export const needInput = z.string().optional().describe("With 'waiting on someone': what they need to do, in one line.");
export const helpersAtOnce = z
  .number()
  .int()
  .min(0)
  .optional()
  .describe(
    "Makes this rule the helper limit (in every project, with global): the most helper chats at once, such as 1 for 'one helper at a time'. 0 removes it.",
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
export const commitsInput = z.array(z.string()).optional().describe("Its commits' short hashes; found from git when left out.");
export const testsInput = z.string().optional().describe("The test run behind it, in a few words ('715 passed').");
