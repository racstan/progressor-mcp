// goals: goals: adding, changing, claiming, releasing and finishing them. One register function so the area can be switched on or off (feature-toggles).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { registerProject } from "../dashboard/registry.js";
import { currentLaunch } from "../init.js";
import { applySetup, changeLines, planSetup } from "../setupFolder.js";
import { waitsText } from "../dependencies.js";
import { sayDuration } from "../estimate.js";
import { type Note, type Task } from "../planFile.js";
import { HANDED_BY_ID, HANDED_TO_NEXT } from "../project.js";
import { type Goal } from "../roadmap.js";
import { readinessText } from "../readiness.js";
import { readSettings } from "../settings.js";
import { featureOn } from "../features.js";
import { headCommit, inGit } from "../restorePoints.js";
import { everyWords, parseEvery } from "../routines.js";
import { estimateText, readEstimate, newTasks, newTaskInput, filled, goalId, otherProject, heldGoal, outcome, waitsOnInput, flag, checkInput, checkLines, handTestsInput, handTestSpec } from "./inputs.js";
import { goalLine, taskLine, elsewhere, formatItem } from "../statusText.js";
import type { ToolContext } from "./index.js";

export function registerGoalsTools(server: McpServer, ctx: ToolContext): void {
  const { project, options, dashboard, registryFile, settingsFile, status, withNow, doneIn, respondIn, requireAnyFolder, awayOk, estimatesOf, releaseFor, calibrationLine, goalLookup, unknownWaits, chatsHere, finishedGoalMilestone, finishedGoalRisks, finishedGoalUpkeep } = ctx;
  server.registerTool(
    "add_goal",
    {
      title: "Add Goal",
      description:
        "Add a Goal at the end of the Roadmap, with a Done when and Tasks (each a short title, files, a one-line summary and an estimate); tell the Developer the plan in a few plain lines first. claim: true claims it. A title another Goal has is refused unless allow_duplicate. For finished work, set done on the Goal and every Task. A bug to fix before anything else is add_hotfix.",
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
        allow_duplicate: flag().optional().describe("Add it even if another Goal has the same title."),
        done: flag().optional().describe("Record a finished Goal; every Task then needs done: true."),
        hand_tests: handTestsInput.describe("With done: manual tests; it then waits on them."),
        check: checkInput.describe("With done: where to look to see the change."),
        claim: flag().optional().describe("Claim it now to start work. With project, only while Settings' 'Work on other projects from any folder' is on."),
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
    ({ title, id, outcome, estimate, tasks, allow_duplicate, done, hand_tests, check, claim, waits_on, release, bundles, repeat, project: wanted }) =>
      respondIn(wanted, (p) => {
        if (p !== project && claim && !done) requireAnyFolder();
        if (repeat !== undefined && !parseEvery(repeat)) throw new Error(`Say how often it comes back: 1d, 1w, 2w, 1mo or a weekday such as monday (not "${repeat}").`);
        const goal = p.addGoal(title, newTasks(tasks), {
          id,
          outcome,
          estimate: readEstimate(estimate) ?? undefined,
          allowDuplicate: allow_duplicate,
          done,
          ...(done ? { handTests: filled(hand_tests, "hand test").map(handTestSpec), check: checkLines(check) } : {}),
        });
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
        return `Added Goal ${goal.id} "${goal.title}" (${goal.ref}): ${n} ${n === 1 ? "Task" : "Tasks"}${total ? `, estimate ${sayDuration(total)}` : ""}. Claim it with claim_goal to work on it.${learned ? `\n${learned}` : ""}${facts}`;
      }),
  );

  server.registerTool(
    "add_hotfix",
    {
      title: "Add hotfix",
      description:
        "Add a hotfix: a bug the Developer wants fixed before any other work, often from a customer; pass the report word for word. It goes to the top of the Roadmap with two Tasks (a test that shows the bug, then the fix), and every Session is told until one claims it. claim: true claims it now; otherwise finish your current Task first. Ordinary work is add_goal.",
      inputSchema: {
        report: z.string().min(1).describe("The bug report as written: what goes wrong and how to make it happen."),
        title: z.string().optional().describe("A few words; the report's first line when left out."),
        claim: flag().optional().describe("Claim it now. With project, only while Settings' 'Work on other projects from any folder' is on."),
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
        return withNow(`Added hotfix ${goal.id} (${goal.ref}) at the top of the Roadmap. Finish the Task you are on, then claim it with claim_goal.`);
      }),
  );

  server.registerTool(
    "update_goal",
    {
      title: "Update Goal",
      description:
        "Rename a Goal or set its Done when, estimate, waits_on or for_launch; needs no claim, and its ID, refs and Plan File stay. Does not change its Tasks (claim it, then add_tasks, update_task or update_tasks) or its place (move_goal).",
      inputSchema: {
        goal: goalId,
        title: z.string().trim().min(1).optional().describe("The new title."),
        outcome: outcome.optional().describe("The new Done when; empty removes it."),
        estimate: estimateText
          .optional()
          .describe("The whole Goal's estimate, such as '6h', covering open Tasks without one; empty removes it."),
        waits_on: waitsOnInput.describe("Goals it waits on, replacing any (empty: none): IDs here, or <project>/<goal-id>."),
        for_launch: z
          .boolean()
          .optional()
          .describe("true: needed for the launch (Release checklist and launch_readiness count it); false: no longer. Mark them as soon as you know, unasked."),
        check: checkInput.describe("Replaces its What to check (empty: none)."),
        project: otherProject,
      },
    },
    ({ goal, title, outcome, estimate, waits_on, for_launch, check, project: wanted }) =>
      respondIn(wanted, (p) => {
        const checks = check && checkLines(check);
        const g = p.updateGoal(goal, { title, outcome, estimate: readEstimate(estimate) });
        if (waits_on) p.setWaitsOn(goal, waits_on);
        if (for_launch !== undefined) p.setForLaunch([goal], for_launch);
        if (checks) p.setCheck(goal, checks);
        const item = [formatItem(p.getItem(g.ref), p.schedule(estimatesOf(p))), ...(waits_on?.length ? unknownWaits(p, goal) : [])].join("\n");
        return p === project ? item : doneIn(p, item);
      }),
  );

  server.registerTool(
    "launch_readiness",
    {
      title: "Launch readiness",
      description:
        "Answer 'are we ready to launch?': what still stands before the launch or next release, by who it waits on, with serious risks nothing is reducing, as on the dashboard. It counts the next open release goal's bundle, else goals marked for_launch, else every open goal. Read-only.",
      inputSchema: { project: otherProject },
    },
    ({ project: wanted }) => respondIn(wanted, (p) => readinessText(p.readiness())),
  );

  server.registerTool(
    "move_goal",
    {
      title: "Move Goal",
      description:
        "Move a Goal right before or after another Goal (exactly one of before and after). The dashboard lists the Goals that need the Developer in this order too, so put the one they should check first in front. Changes nothing else about it.",
      inputSchema: {
        goal: goalId,
        before: z.string().optional().describe("The Goal to move it in front of."),
        after: z.string().optional().describe("The Goal to move it behind."),
        project: otherProject,
      },
    },
    ({ goal, before, after, project: wanted }) =>
      respondIn(wanted, (p) => {
        const all = p.moveGoal(goal, { before, after });
        const at = all.findIndex((g) => g.id === goal || g.ref === goal);
        const near = at < 0 ? all : all.slice(Math.max(0, at - 1), at + 2);
        const order = ["Goals in order:", ...near.map((g) => goalLine(g))].join("\n");
        return p === project ? order : doneIn(p, order);
      }),
  );

  server.registerTool(
    "drop_goal",
    {
      title: "Drop Goal",
      description:
        "Drop a Goal that will not be done, with the reason; its Plan File stays as a record and this Session's claim is released. Not for a done Goal or one another running Session holds; for one Task, use update_tasks (action drop).",
      inputSchema: {
        goal: goalId,
        reason: z.string().min(1).describe("Why the Goal will not be done."),
        stop_repeating: flag().optional().describe("For a routine's goal: also stop the routine."),
        project: otherProject,
      },
    },
    ({ goal, reason, stop_repeating, project: wanted }) =>
      respondIn(wanted, (p) => {
        awayOk(p);
        const g = p.dropGoal(goal, reason, { stopRepeating: stop_repeating });
        const routine = g.fromRoutine ? p.roadmap().routine(g.fromRoutine) : undefined;
        const said =
          stop_repeating && g.fromRoutine
            ? `Dropped Goal ${g.id}: ${g.reason} It won't come back.`
            : routine
              ? `Dropped Goal ${g.id}: ${g.reason} Routine ${routine.id} still brings it back ${everyWords(routine.every)} (stop_repeating stops it).`
              : `Dropped Goal ${g.id}: ${g.reason}`;
        return p === project ? said : doneIn(p, said);
      }),
  );

  server.registerTool(
    "claim_goal",
    {
      title: "Claim Goal",
      description:
        "Claim a Goal so only this Session works on it; Goals it already holds stay held (then pass goal to the tools that change one). Fails if another running Session holds it. Claiming a done Goal reopens it: its finished Tasks stay done and add_tasks adds to the same list.",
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
        "Set a folder up for Progressor (the same as init: app connection, hooks, note to the Agent, private plan), from a chat opened elsewhere, to then work on it with project. A folder with a plan gets only what it lacks. The reply lists what changed. Does not create the folder. Only while Settings' 'Work on other projects from any folder' is on.",
      inputSchema: { folder: z.string().min(1).describe("The folder's full path, such as /home/me/shop.") },
    },
    ({ folder }) =>
      respondIn(undefined, () => {
        requireAnyFolder();
        const plan = planSetup(project, folder.trim(), currentLaunch(), { home: options.claudeHome, registryFile });
        const failed = applySetup(project, plan);
        const entry = registerProject(plan.root, registryFile);
        const lines = changeLines(plan);
        const done = plan.starting ? "Started a Progressor plan" : lines.length > 0 ? "Repaired the Progressor setup" : "Progressor is already set up";
        return [
          `${done} in ${entry.root} (project ${entry.name}). Add Goals to it from here with project: "${entry.name}".`,
          ...(lines.length > 0 ? ["Changed:", ...lines.map((l) => `- ${l}`)] : []),
          ...failed,
        ].join("\n");
      }),
  );

  server.registerTool(
    "release_goal",
    {
      title: "Release Goal",
      description:
        "Release this Session's claim on a Goal, leaving it paused. With to, hand it over: prefer a running chat's Session ID (get_status lists them; the start of it is enough); 'new' reserves it for a chat you start, which claims it by ID; 'next' is the fallback. Does not finish or drop it (complete_goal, drop_goal).",
      inputSchema: {
        goal: heldGoal,
        to: z.string().max(40).optional().describe("A running Session's ID (or its start), 'new' or 'next'. Not with project."),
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
          return handed.claim?.session === HANDED_BY_ID
            ? `Reserved Goal ${handed.id} for the chat you start for it: it takes it with claim_goal; get_status of other chats leaves it alone. If nobody takes it within a day, it is paused.`
            : handed.claim?.session === HANDED_TO_NEXT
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
        "Mark the claimed Goal done and release it, once its Done when is true and its Tasks are done, released or dropped. While manual tests are unmarked it is released as built and finishes when the last is marked (a failure reopens it with a new Task); unmarked_hand_tests_ok finishes it now, only when the Developer says to. claim_goal reopens it later.",
      inputSchema: {
        goal: heldGoal,
        hand_tests: handTestsInput.describe("Manual tests to try and mark; saved first."),
        next: z.string().optional().describe("The Goal to claim right after; the completion stands even if that fails."),
        check: checkInput.describe("Where to look to see the change (pages, commands); not tests."),
        unmarked_hand_tests_ok: z
          .boolean()
          .optional()
          .describe("Finish despite unmarked manual tests; only when the Developer says to."),
        project: otherProject,
      },
    },
    ({ goal: id, hand_tests, next, check, unmarked_hand_tests_ok, project: wanted }) =>
      respondIn(wanted, (p) => {
        const tests = filled(hand_tests, "hand test");
        const checks = checkLines(check);
        if (next && p !== project) throw new Error("A Goal on another project's plan cannot be claimed from here; leave out next.");
        for (const item of tests) {
          const { text, rank } = handTestSpec(item);
          p.addHandTest(text, id, undefined, rank);
        }
        const options = { unmarkedHandTests: unmarked_hand_tests_ok, check: checks };
        const settings = readSettings(settingsFile, p.root);
        const ev = settings.evidence;
        const unsaved = ev.record && ev.warnUncommitted && p.goalUncommitted(id) === true;
        // The commit the code is at now: a restore point to go back to later (restorePoints.ts).
        const restoreOn = featureOn(settings.features, "restorePoints");
        const restorePoint = restoreOn ? headCommit(p.root) : undefined;
        const goal = p.completeGoal(id, { ...options, restorePoint });
        const noRestorePoint = !restoreOn || restorePoint
          ? ""
          : inGit(p.root)
            ? " No restore point was kept: this project has no commits yet."
            : " No restore point was kept: this project is not in git. Tell the Developer in plain words that they can click Start keeping history on the dashboard, so each finished goal can be gone back to.";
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
        // What to check is never required (s8); when it is missing, ask for it once, gently.
        const noCheck = options.check.length > 0 ? "" : ` No What to check was given: if there is something the Developer could look at or click to see this change, add 2 or 3 plain lines with update_goal with check.`;
        const unsavedLine =
          noCheck + (unsaved ? ` Warning: some files this goal's Tasks touched still have changes not saved in git.` : "") + noRestorePoint + finishedGoalRisks(p, goal.id) + finishedGoalMilestone(p, goal.id) + finishedGoalUpkeep(p);
        if (goal.status === "testing") {
          const left = p.plan(goal.id).handTests.filter((h) => h.result === "pending").length;
          const said =
            `Goal ${goal.id} is built and waiting on the Developer's manual tests (${left} not marked yet); it is released. ` +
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
}
