// handTests: manual tests. One register function so the area can be switched on or off (feature-toggles).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { type Task } from "../planFile.js";
import { type Goal } from "../roadmap.js";
import { goalId, otherProject, heldGoal, flag } from "./inputs.js";
import { rankWords } from "../handRank.js";
import { goalNow } from "../statusText.js";
import type { ToolContext } from "./index.js";

export function registerHandTestsTools(server: McpServer, ctx: ToolContext): void {
  const { project, dashboard, withNow, respondIn } = ctx;
  server.registerTool(
    "save_hand_test",
    {
      title: "Save manual test",
      description:
        "Add a manual test to any Goal (no claim), then TRY IT YOURSELF (browser pane, tools, CLI) and mark it with id, result, note. Only what truly needs the Developer (real accounts, another computer) waits: needs_developer marks it. A failure adds a Task. With id and no result: reword it, change its Task, or remove it with an empty text (its mark stays). With id and result: mark it (any Goal, or with project). With id and priority or try_now: rank it. In hand_tests lists, [high], [low] or [now] before a text ranks it. picture: a screenshot as proof.",
      inputSchema: {
        goal: heldGoal,
        project: otherProject,
        id: z.string().optional().describe("A manual test's ID ('h2') to change or mark; leave out to add one."),
        text: z.string().optional().describe("What to try and look for, in one or two plain sentences; with id, empty removes it."),
        task: z.string().optional().describe("The Task it is about; with id, empty removes the link."),
        result: z.enum(["works", "doesn't work", "won't test"]).optional().describe("With id: your mark after trying it."),
        note: z.string().optional().describe("With result: what you did and saw, in a line or two."),
        picture: z.string().optional().describe("With result: a screenshot path (.png .jpg .jpeg .webp .gif) as proof."),
        needs_developer: flag().optional().describe("true: only the Developer can try it (their accounts, another computer, a phone)."),
        priority: z.enum(["high", "normal", "low"]).optional(),
        try_now: flag().optional(),
      },
    },
    ({ goal, project: wanted, id, text, task, result, note, picture, needs_developer, priority, try_now }) =>
      respondIn(wanted, (p) => {
        const rank = { priority, tryNow: try_now };
        const ranking = priority !== undefined || try_now !== undefined;
        // Only the rank (and maybe needs_developer): like a mark, it needs no claim and works on any Goal.
        if (id && !result && ranking && text === undefined && task === undefined) {
          const goalId = goal ?? p.goalIdFor(undefined);
          let h = p.setHandTestRank(goalId, id, rank);
          if (needs_developer !== undefined) h = p.setHandTestNeedsDeveloper(goalId, id, needs_developer);
          return withNow(`Manual test ${h.id} is ${rankWords(h) || "normal priority"}.`);
        }
        if (id && !result && needs_developer !== undefined && text === undefined && task === undefined) {
          const goalId = goal ?? p.goalIdFor(undefined);
          const h = p.setHandTestNeedsDeveloper(goalId, id, needs_developer);
          return withNow(
            needs_developer
              ? `Manual test ${h.id} needs the Developer: it waits for them and is not listed for you to try.`
              : `Manual test ${h.id} no longer needs the Developer: try it yourself and mark it.`,
          );
        }
        if (id && result) {
          const goalId = goal ?? p.goalIdFor(undefined);
          const h = p.markHandTest(goalId, id, result, note, "AI");
          const lines = [`Marked manual test ${h.id}: ${result}.`];
          if (picture) {
            const pic = p.attachPicture(picture, `Manual test ${id}: ${result}`, { handTest: id }, goalId, true);
            lines.push(`Attached picture ${pic.id} as proof.`);
          }
          if (h.taskAdded) lines.push(`Task ${h.taskAdded} was added to fix it.`);
          const goalNow = p.roadmap().goal(goalId);
          if (goalNow?.status === "done") lines.push(`Goal ${goalId} is finished: every manual test is marked.`);
          else if (h.taskAdded && goalNow?.status === "active") lines.push(`Goal ${goalId} is open again for that Task.`);
          return withNow(lines.join(" "));
        }
        if (id) {
          let h = p.updateHandTest(id, { text, task }, goal);
          if (h && ranking) h = p.setHandTestRank(goal ?? p.goalIdFor(undefined), id, rank);
          if (h && needs_developer !== undefined) h = p.setHandTestNeedsDeveloper(goal ?? p.goalIdFor(undefined), id, needs_developer);
          return withNow(h ? `Changed manual test ${h.id}: ${h.text}${h?.needsDeveloper ? " (needs the Developer)" : ""}` : `Removed manual test ${id}.`);
        }
        if (!text?.trim()) throw new Error("Say what to try first.");
        const before = p.roadmap().goal(goal ?? p.goalIdFor(undefined))?.status;
        let h = p.addHandTest(text, goal, task || undefined, rank);
        const back = before === "done" ? `\nThe Goal was finished, so it is waiting on manual tests again.` : "";
        if (needs_developer) {
          h = p.setHandTestNeedsDeveloper(goal ?? p.goalIdFor(undefined), h.id!, true);
          return withNow(`Saved manual test ${h.id}: ${h.text}
It needs the Developer, so it waits for them on the dashboard.${back}`);
        }
        return withNow(`Saved manual test ${h.id}: ${h.text}
Try it yourself and mark it with id and result; whatever only the Developer can try waits on the dashboard.${back}`);
      }),
  );
}
