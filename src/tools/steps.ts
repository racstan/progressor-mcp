// steps: Tasks: adding, starting, finishing and moving them. One register function so the area can be switched on or off (feature-toggles).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { sayDuration } from "../estimate.js";
import { type Detour, type Task } from "../planFile.js";
import { type TaskOperation } from "../project.js";
import { type Goal } from "../roadmap.js";
import { estimateText, readEstimate, newTasks, taskInput, handTestsInput, handTestSpec, decisionsInput, filled, addTaskInput, goalId, otherProject, heldGoal, helperBranch, helperFolder, helperLabel, evidence, taskId, states, personInput, needInput, commitsInput, testsInput, tagsInput } from "./inputs.js";
import { featuresOn, switched } from "./switched.js";
import type { Project } from "../project.js";
import { closeTagLines } from "../notes.js";
import { taskLine, helperWarning, tookLine, formatItem, helperOf } from "../statusText.js";
import type { ToolContext } from "./index.js";

export function registerStepsTools(server: McpServer, ctx: ToolContext): void {
  const { project, status, withNow, doneIn, awayOk, respondIn, calibrationLine, recordEvidence, helperContext, settingsFile } = ctx;
  const tagsOn = featuresOn(project, settingsFile, "taggedNotes");
  /** Lines naming existing tags that new ones are close to; `before` was read ahead of the change. */
  const tagHints = (p: Project, given: (string[] | undefined)[]) => {
    const wanted = given.flatMap((t) => t ?? []);
    const before = wanted.length ? p.tagsInUse() : [];
    return () => closeTagLines(wanted, before);
  };
  const addTasksTool = server.registerTool(
    "add_tasks",
    {
      title: "Add Tasks",
      description:
        "Append Tasks, each with an estimate, to a claimed Goal. done: true records finished work in this one call, with hand_test for what to try. Not for work outside the plan (start_detour) or a fix that belongs to no Goal (add_small_fix).",
      inputSchema: { goal: heldGoal, tasks: z.array(addTaskInput).min(1), decisions: decisionsInput, project: otherProject },
    },
    ({ goal, tasks, decisions, project: wanted }) =>
      respondIn(wanted, (p) => {
        for (const t of tasks) filled(t.hand_tests, "hand test");
        const said = filled(decisions, "decision");
        const hints = tagHints(p, tasks.map((t) => (t as { tags?: string[] }).tags));
        const added = p.addTasks(newTasks(tasks.map(({ hand_test, hand_tests, ...t }) => t)), goal);
        const tests = tasks.flatMap((t, i) => [t.hand_test, ...(t.hand_tests ?? [])].flatMap((item) => {
          const spec = item === undefined ? undefined : handTestSpec(item);
          return spec?.text.trim() ? [p.addHandTest(spec.text, goal, added[i]!.id, spec.rank)] : [];
        }));
        // Decisions given with one Task belong to it; with several, to the Task in progress.
        for (const text of said) p.addDecision(text, goal, added.length === 1 ? added[0]!.id : undefined);
        const warnings = recordEvidence(p, added.map((task) => ({ task, goal })));
        const text = doneIn(p, [`Added: ${added.map(taskLine).join("; ")}`, ...[calibrationLine(p)].filter((l): l is string => !!l), ...tests.map((h) => `Saved manual test ${h.id} about ${h.task}: ${h.text}`), ...warnings, ...hints()].join("\n"));
        return text;
      }),
  );

  switched(addTasksTool, tagsOn, () =>
    z.strictObject({ goal: heldGoal, tasks: z.array(addTaskInput.extend({ tags: tagsInput })).min(1), decisions: decisionsInput, project: otherProject }),
  );

  const smallFixShape = {
    title: taskInput.shape.title,
    summary: taskInput.shape.summary,
    code: taskInput.shape.code,
    hand_test: addTaskInput.shape.hand_test,
    hand_tests: handTestsInput,
    project: otherProject,
  };
  const smallFixTool = server.registerTool(
    "add_small_fix",
    {
      title: "Add small fix",
      description:
        "Record a small finished fix that belongs to no Goal (a typo, formatting) as a done Task of the project's Small fixes goal. Claims nothing and leaves held Goals alone. Not for a Goal's work: use add_tasks with done: true.",
      inputSchema: smallFixShape,
    },
    (args) => {
      const { title, summary, code, hand_test, hand_tests, project: wanted } = args;
      const { tags } = args as { tags?: string[] };
      return respondIn(wanted, (p) => {
        const items = [hand_test, ...(hand_tests ?? [])].filter((t): t is string => !!t?.trim());
        const hints = tagHints(p, [tags]);
        const { goal, task, handTest } = p.addSmallFix({ title, summary, code, handTest: items[0], ...(tags ? { tags } : {}) });
        for (const more of items.slice(1)) p.addHandTest(more, goal.id, task.id);
        const text = doneIn(
          p,
          [`Recorded ${goal.id}/${taskLine(task)} as done under ${goal.title}.`, ...(handTest ? [`Saved manual test ${handTest.id} about ${handTest.task}: ${handTest.text}`] : []), ...hints()].join("\n"),
        );
        return text;
      });
    },
  );
  switched(smallFixTool, tagsOn, () => z.strictObject({ ...smallFixShape, tags: tagsInput }));

  server.registerTool(
    "set_task_state",
    {
      title: "Set Task state",
      description:
        "Set one Task's state as it changes. 'with a helper': give helper_branch, helper_folder and helper_label. 'waiting on you': on the Developer; tell them what you need. 'waiting on someone': give person and need. 'checked': a subagent's work checked, not merged; give evidence. 'released': merged and out; counts as done. Also pending, in progress (one per Goal) and done. Keep within the subagent limit get_status shows. Does not drop a Task (update_tasks) or change its text (update_task).",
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

  const updateTasksTool = server.registerTool(
    "update_tasks",
    {
      title: "Update Tasks",
      description:
        "Start, complete, drop or re-estimate Tasks, or set their state, several in one call (in order, all or nothing). Start one before you change code for it (one in progress per Goal); complete it with the files it touched (code), and the new summary when what you built differs from it; drop one with the reason. 'state' takes set_task_state's fields; an operation can name its own goal. Does not add or rename Tasks (add_tasks, update_task).",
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
        const hints = tagHints(p, ops.map((op) => (op as { tags?: string[] }).tags));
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
          for (const item of op.hand_tests ?? []) {
            const { text, rank } = handTestSpec(item);
            p.addHandTest(text, c.goal, c.task.id, rank);
            handTests++;
          }
          for (const text of op.decisions ?? []) {
            p.addDecision(text, c.goal, c.task.id);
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
        // Each Task once, as it ends up.
        const last = changed.filter((c, j) => !changed.slice(j + 1).some((o) => o.goal === c.goal && o.task.id === c.task.id));
        const text = doneIn(
          p,
          [
            // A Task changed twice in one call (started, then finished) is said once, as it ends up.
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
              ? [`Saved ${[handTests ? `${handTests} manual test${handTests === 1 ? "" : "s"}` : "", decisions ? `${decisions} decision${decisions === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")}.`]
              : []),
            ...warnings,
            ...hints(),
          ].join("\n"),
        );
        return text;
      }),
  );
  switched(updateTasksTool, tagsOn, () =>
    z.strictObject({ goal: heldGoal, operations: z.array(operation.extend({ tags: tagsInput })).min(1).max(25), project: otherProject }),
  );

  server.registerTool(
    "move_task",
    {
      title: "Move Task",
      description:
        "Move a claimed Goal's Task to another Goal (at the end, or before or after a Task there), keeping its title, summary, files and state under a new ID; the old one stays as dropped, saying where it went. Refused if the other Goal is dropped, done or held by another running Session, or if both would then have a Task in progress.",
      inputSchema: {
        goal: heldGoal.describe("The claimed Goal the Task is in, if this Session holds several."),
        task: taskId,
        to_goal: goalId.describe("The Goal to move it to."),
        before: z.string().optional().describe("A Task there to put it in front of."),
        after: z.string().optional().describe("A Task there to put it behind."),
        project: otherProject,
      },
    },
    ({ goal, task, to_goal, before, after, project: wanted }) =>
      respondIn(wanted, (p) => {
        awayOk(p);
        const from = goal ?? p.claimedGoal()?.id;
        const moved = p.moveTask(task, to_goal, { before, after }, goal);
        const text = doneIn(p, 
          `Moved ${task} ${moved.title} from ${from} to ${to_goal} as ${moved.ref}. The old ${task} stays in ${from}, dropped with the reason it moved.`,
        );
        return text;
      }),
  );

  const updateShape = {
    goal: heldGoal,
    task: taskId,
    title: taskInput.shape.title.optional(),
    summary: taskInput.shape.summary,
    code: z.array(z.string()).optional().describe("Its files, optionally with :line; replaces them."),
    estimate: estimateText.optional().describe("New estimate, such as '45m'; empty removes it."),
    project: otherProject,
  };
  const updateTaskTool = server.registerTool(
    "update_task",
    {
      title: "Update Task",
      description:
        "Change a Task's title, summary, files or estimate, such as when the fix differs from the plan or takes longer. Does not change its state (update_tasks or set_task_state).",
      inputSchema: updateShape,
    },
    (args) => {
      const { goal, task, title, summary, code, estimate, project: wanted } = args;
      const { tags } = args as { tags?: string[] };
      return respondIn(wanted, (p) => {
        const hints = tagHints(p, [tags]);
        const t = p.updateTask(task, { title, summary, code, estimate: readEstimate(estimate), ...(tags ? { tags } : {}) }, goal);
        const item = [formatItem(p.getItem(t.ref!)), ...hints()].join("\n");
        return p === project ? item : doneIn(p, item);
      });
    },
  );
  switched(updateTaskTool, tagsOn, () => z.strictObject({ ...updateShape, tags: tagsInput }));
}
