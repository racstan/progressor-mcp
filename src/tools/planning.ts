// planning: milestones and risks. One register function so the area can be switched on or off (feature-toggles).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { LEVELS, RISK_STATUSES, type Risk } from "../risks.js";
import { MILESTONE_STATUSES } from "../milestones.js";
import { taskInput, otherProject } from "./inputs.js";
import { plainMilestone, milestoneSaid } from "../statusText.js";
import type { ToolContext } from "./index.js";

export function registerPlanningTools(server: McpServer, ctx: ToolContext): void {
  const { project, dashboard, status, doneIn, respondIn } = ctx;
  const riskFields = {
    likelihood: z.enum(LEVELS).describe("How likely: low, medium or high."),
    impact: z.enum(LEVELS).describe("How bad: low, medium or high."),
    mitigation: z.string().optional().describe("What would reduce it; empty removes it."),
    owner: z.string().optional().describe("Who looks after it, such as 'your AI'; empty removes it."),
    goals: z.array(z.string()).optional().describe("Goals whose work reduces it; replaces the ones it has."),
    status: z.enum(RISK_STATUSES).optional().describe("open, reduced or closed."),
  };
  const riskSaid = (r: Risk) => `risk ${r.id} ${r.title}: ${r.status}, ${r.likelihood} likelihood, ${r.impact} impact${r.goals.length ? `, reduced by ${r.goals.join(", ")}` : ""}`;

  server.registerTool(
    "save_risk",
    {
      title: "Save risk",
      description:
        "Add a risk to the project's risks list (on the dashboard): what could go wrong, how likely, how bad, what would reduce it, its owner and the goals that reduce it. Add the ones you notice, unasked. With risk (its ID): change any field or its status (reduced once the work that lowers it is done, closed when it can no longer happen); keep the list true as goals finish.",
      inputSchema: {
        risk: z.string().optional().describe("A risk's ID ('r2') to change; leave out to add one (with title, likelihood and impact)."),
        title: taskInput.shape.title.optional().describe("What could go wrong, in a few words."),
        likelihood: riskFields.likelihood.optional(),
        impact: riskFields.impact.optional(),
        mitigation: riskFields.mitigation,
        owner: riskFields.owner,
        goals: riskFields.goals,
        status: riskFields.status,
        project: otherProject,
      },
    },
    ({ risk, title, likelihood, impact, project: wanted, ...rest }) =>
      respondIn(wanted, (p) => {
        if (risk) {
          const r = p.updateRisk(risk, { title, likelihood, impact, ...rest });
          return doneIn(p, `Updated ${riskSaid(r)}.`);
        }
        if (!title || !likelihood || !impact) throw new Error("A new risk needs a title, a likelihood and an impact.");
        const r = p.addRisk({ title, likelihood, impact, ...rest });
        return doneIn(p, `Added risk ${r.id} ${r.title} (${r.likelihood} likelihood, ${r.impact} impact)${r.goals.length ? `, reduced by ${r.goals.join(", ")}` : ""}.`);
      }),
  );

  server.registerTool(
    "save_milestone",
    {
      title: "Save milestone",
      description:
        "Add a milestone above the goals: a title, why it matters, a target date and its goals (a goal is in one milestone at most). Plan them yourself once the direction is clear; the dashboard sets the first plan beside what happened. With milestone (its ID): change any field, or cancel it (status dropped). After the day it was added, a change to its target, goals or status needs reason.",
      inputSchema: {
        milestone: z.string().optional().describe("A milestone's ID ('m2') to change; leave out to add one (with title)."),
        title: taskInput.shape.title.optional().describe("What reaching it means, in a few words."),
        why: z.string().optional().describe("Why it matters; empty removes it."),
        target: z.string().optional().describe("Target day, YYYY-MM-DD; empty removes it."),
        goals: z.array(z.string()).optional().describe("Goals under it; replaces the ones it has."),
        status: z.enum(MILESTONE_STATUSES).optional().describe("open (the usual) or dropped (cancelled)."),
        reason: z.string().optional().describe("Why its target, goals or status changed; needed after the day it was added."),
        project: otherProject,
      },
    },
    ({ milestone, title, project: wanted, ...rest }) =>
      respondIn(wanted, (p) => {
        const m = milestone ? p.updateMilestone(milestone, { title, ...rest }) : title ? p.addMilestone({ title, ...rest }) : undefined;
        if (!m) throw new Error("A new milestone needs a title.");
        const actual = p.actualMilestones().find((x) => x.id === m.id);
        return doneIn(p, `${milestone ? "Updated" : "Added"} milestone ${actual ? milestoneSaid(actual) : plainMilestone(m)}.`);
      }),
  );
}
