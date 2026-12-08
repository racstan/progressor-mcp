// steps: steps (Tasks): adding, starting, finishing and moving them. One register function so the area can be switched on or off (feature-toggles).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { sayDuration } from "../estimate.js";
import { type Detour, type Task } from "../planFile.js";
import { type TaskOperation } from "../project.js";
import { type Goal } from "../roadmap.js";
import { estimateText, readEstimate, newTasks, taskInput, handTestsInput, decisionsInput, filled, addTaskInput, goalId, otherProject, heldGoal, helperBranch, helperFolder, helperLabel, evidence, taskId, states, personInput, needInput, commitsInput, testsInput } from "./inputs.js";
import { taskLine, helperWarning, tookLine, formatItem, helperOf } from "../statusText.js";
import type { ToolContext } from "./index.js";

export function registerStepsTools(server: McpServer, ctx: ToolContext): void {
  const { project, status, withNow, doneIn, respondIn, calibrationLine, recordEvidence, helperContext } = ctx;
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
}
