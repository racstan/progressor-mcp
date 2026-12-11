// decisions: decisions and notes. One register function so the area can be switched on or off (feature-toggles).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { type Note } from "../planFile.js";
import { type Goal } from "../roadmap.js";
import { goalId, otherProject, heldGoal, flag } from "./inputs.js";
import type { ToolContext } from "./index.js";

export function registerDecisionsTools(server: McpServer, ctx: ToolContext): void {
  const { project, doneIn, respondIn } = ctx;
  server.registerTool(
    "save_decision",
    {
      title: "Save decision",
      description:
        "Record a choice made for a claimed Goal, such as 'old models get thinking on/off only', so it survives context compression (get_status shows it as c1, c2...). With id: reword it, or remove it with an empty text. Not for lasting rules (save_standing_instruction) or project background (update_context).",
      inputSchema: {
        goal: heldGoal,
        id: z.string().optional().describe("A decision's ID ('c2') to change; leave out to add one."),
        text: z.string().describe("The decision, in one line; with id, empty removes it."),
        project: otherProject,
      },
    },
    ({ goal, id, text, project: wanted }) =>
      respondIn(wanted, (p) => {
        if (id) {
          const d = p.updateDecision(id, text, goal);
          const said = d ? `Changed decision ${d.id}: ${d.text}` : `Removed decision ${id}.`;
          return p === project ? said : doneIn(p, said);
        }
        if (!text.trim()) throw new Error("Write the decision first.");
        const d = p.addDecision(text, goal);
        return doneIn(p, `Saved decision ${d.id} in Goal ${goal ?? p.claimedGoal()?.id}: ${d.text}`);
      }),
  );

  server.registerTool(
    "save_note",
    {
      title: "Save note",
      description:
        "Note something that belongs to a Goal (any not dropped, claimed or not) to deal with later, such as a bug found during cleanup; get_status shows held Goals' open notes. With id: resolve it (resolved: true), reopen it (false), reword it, or remove it with an empty text. Not for a choice made (save_decision).",
      inputSchema: {
        goal: goalId.describe("The Goal it belongs to."),
        id: z.string().optional().describe("A note's ID ('n2') to change; leave out to add one."),
        text: z.string().optional().describe("What you spotted, in one line; with id, new wording (empty removes it)."),
        resolved: flag().optional().describe("With id: true once dealt with, false to reopen."),
        project: otherProject,
      },
    },
    ({ goal, id, text, resolved, project: wanted }) =>
      respondIn(wanted, (p) => {
        if (id) {
          const n = p.updateNote(goal, id, { text, resolved });
          const said = n ? `${resolved === true ? "Resolved" : resolved === false ? "Reopened" : "Changed"} note ${n.id}: ${n.text}` : `Removed note ${id}.`;
          return p === project ? said : doneIn(p, said);
        }
        if (!text?.trim()) throw new Error("Write the note first.");
        if (resolved !== undefined) throw new Error("A new note is open; resolve it later with its id.");
        const n = p.addNote(goal, text);
        return doneIn(p, `Saved note ${n.id} in Goal ${goal}: ${n.text}`);
      }),
  );
}
