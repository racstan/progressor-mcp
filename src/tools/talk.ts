// talk: talking with the Developer: questions and replies. One register function so the area can be switched on or off (feature-toggles).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { type Task } from "../planFile.js";
import { type Goal } from "../roadmap.js";
import { readSettings } from "../settings.js";
import { parseWait } from "../alternatives.js";
import { heldGoal, flag, otherProject } from "./inputs.js";
import type { ToolContext } from "./index.js";

export function registerTalkTools(server: McpServer, ctx: ToolContext): void {
  const { dashboard, settingsFile, doneIn, awayOk, respondIn } = ctx;
  server.registerTool(
    "ask_developer",
    {
      title: "Ask the Developer",
      description:
        "Ask the Developer on the dashboard instead of stopping in the chat: 2 to 4 short choices (they can also answer in their own words) for product and UX choices only they can make; carry on meanwhile. The answer comes at your next Progressor call under 'New from the Developer' and is kept as a decision; until then the Goal shows as waiting on them. With alternatives and recommended, nobody has to pick: you go ahead with yours. withdraw takes a question back. Replies to their messages are reply_to_developer.",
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
        project: otherProject,
      },
    },
    ({ goal, question, choices, alternatives, recommended, wait, task, withdraw, project: wanted }) =>
      respondIn(wanted, (project) => {
        awayOk(project);
        const withNow = (text: string) => doneIn(project, text);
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
        "Answer a dashboard message from the Developer (under 'New from the Developer', such as m2) in a sentence or two of plain words: what you did or will do. Reply to every message. One to the whole project takes whole_project: true and needs no Goal. To ask them something, use ask_developer.",
      inputSchema: {
        goal: heldGoal,
        message: z.string().describe("The message ID ('m2')."),
        reply: z.string().max(2000).describe("Your answer, in plain words for a non-programmer."),
        whole_project: flag().optional().describe("True for a whole-project message."),
        project: otherProject,
      },
    },
    ({ goal, message, reply, whole_project, project: wanted }) =>
      respondIn(wanted, (project) => {
        awayOk(project);
        const m = whole_project ? project.replyToProjectMessage(message, reply) : project.replyToDeveloper(message, reply, goal);
        return doneIn(project, `Replied to message ${m.id}. The Developer sees it on the dashboard.`);
      }),
  );
}
