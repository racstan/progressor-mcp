// handTests: hand tests. One register function so the area can be switched on or off (feature-toggles).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { type Task } from "../planFile.js";
import { type Goal } from "../roadmap.js";
import { goalId, otherProject, heldGoal, flag } from "./inputs.js";
import { goalNow } from "../statusText.js";
import type { ToolContext } from "./index.js";

export function registerHandTestsTools(server: McpServer, ctx: ToolContext): void {
  const { project, dashboard, withNow, respondIn } = ctx;
  server.registerTool(
    "save_hand_test",
    {
      title: "Save hand test",
      description:
        "Add a hand test to a claimed Goal (such as 'Allow OpenCode to read the attached file and check the reply'), then TRY IT YOURSELF (the dashboard in the browser pane, the tools, the CLI) and mark it with id, result and note. Only what truly needs the Developer (their real accounts, another computer) waits for them; they see the list with 'Tried by the AI' on yours and can mark again. A failure adds a Task (reopening a finished Goal); a Goal waiting on its tests finishes when the last is marked. With id and no result: reword it, change its Task, or remove it with an empty text (its mark stays). With id and result: mark it on any Goal (claimed or not, or with project); give goal unless it is the only one held. picture is a screenshot as proof. needs_developer marks one only the Developer can try (any Goal); never listed for you.",
      inputSchema: {
        goal: heldGoal,
        project: otherProject,
        id: z.string().optional().describe("A hand test's ID ('h2') to change or mark; leave out to add one."),
        text: z.string().optional().describe("What to try and look for, in one or two plain sentences; with id, empty removes it."),
        task: z.string().optional().describe("The Task it is about; with id, empty removes the link."),
        result: z.enum(["works", "doesn't work", "won't test"]).optional().describe("With id: your mark after trying it."),
        note: z.string().optional().describe("With result: what you did and saw, in a line or two."),
        picture: z.string().optional().describe("With result: a screenshot path (.png .jpg .jpeg .webp .gif) as proof."),
        needs_developer: flag().optional().describe("true: only the Developer can try it (their accounts, another computer, a phone)."),
      },
    },
    ({ goal, project: wanted, id, text, task, result, note, picture, needs_developer }) =>
      respondIn(wanted, (p) => {
        if (id && !result && needs_developer !== undefined && text === undefined && task === undefined) {
          const goalId = goal ?? p.goalIdFor(undefined);
          const h = p.setHandTestNeedsDeveloper(goalId, id, needs_developer);
          return withNow(
            needs_developer
              ? `Hand test ${h.id} needs the Developer: it waits for them and is not listed for you to try.`
              : `Hand test ${h.id} no longer needs the Developer: try it yourself and mark it.`,
          );
        }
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
          let h = p.updateHandTest(id, { text, task }, goal);
          if (h && needs_developer !== undefined) h = p.setHandTestNeedsDeveloper(goal ?? p.goalIdFor(undefined), id, needs_developer);
          return withNow(h ? `Changed hand test ${h.id}: ${h.text}${h?.needsDeveloper ? " (needs the Developer)" : ""}` : `Removed hand test ${id}.`);
        }
        if (!text?.trim()) throw new Error("Say what to try first.");
        let h = p.addHandTest(text, goal, task || undefined);
        if (needs_developer) {
          h = p.setHandTestNeedsDeveloper(goal ?? p.goalIdFor(undefined), h.id!, true);
          return withNow(`Saved hand test ${h.id}: ${h.text}
It needs the Developer, so it waits for them on the dashboard.`);
        }
        return withNow(`Saved hand test ${h.id}: ${h.text}
Try it yourself and mark it with id and result; whatever only the Developer can try waits on the dashboard.`);
      }),
  );
}
