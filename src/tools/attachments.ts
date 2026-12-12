// attachments: pictures and reports. One register function so the area can be switched on or off (feature-toggles).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { attachReport, removeReport } from "../reports.js";
import { type Task } from "../planFile.js";
import { type Goal } from "../roadmap.js";
import { heldGoal, otherProject } from "./inputs.js";
import type { ToolContext } from "./index.js";

export function registerAttachmentsTools(server: McpServer, ctx: ToolContext): void {
  const { project, dashboard, doneIn, awayOk, respondIn } = ctx;
  server.registerTool(
    "attach_picture",
    {
      title: "Attach picture",
      description:
        "Show the Developer a screenshot or short screen recording on the dashboard instead of naming a file in chat; it is copied next to the plan (local, out of git) onto the Goal, Task or manual test you name. .png .jpg .jpeg .webp .gif .webm .mp4, up to 10 MB, with a short caption. remove takes one back by ID. Text goes in attach_report.",
      inputSchema: {
        goal: heldGoal,
        path: z.string().optional().describe("Absolute, or from the project's folder."),
        caption: z.string().optional().describe("What it shows, in a few words (up to 200 characters)."),
        task: z.string().optional().describe("The Task it is about ('t3')."),
        hand_test: z.string().optional().describe("The manual test it is about ('h2')."),
        remove: z.string().optional().describe("A picture's ID ('p2') to remove instead."),
        project: otherProject,
      },
    },
    ({ goal, path, caption, task, hand_test, remove, project: wanted }) =>
      respondIn(wanted, (pr) => {
        awayOk(pr);
        if (remove) return doneIn(pr, `Removed picture ${pr.removePicture(remove, goal).id}.`);
        if (!path) throw new Error("Give the file's path and a caption, or remove with a picture ID.");
        const p = pr.attachPicture(path, caption ?? "", { task, handTest: hand_test }, goal);
        const where = p.task ? `Task ${p.task}` : p.handTest ? `manual test ${p.handTest}` : "the Goal";
        return doneIn(pr, `Attached ${p.id} to ${where}: ${p.caption}. The Developer sees it on the dashboard.`);
      }),
  );

  server.registerTool(
    "attach_report",
    {
      title: "Attach report",
      description:
        "Keep a write-up (a test run, a review, what you did) on a Task where the Developer and every chat can read it, instead of a file nobody finds. From any chat in the project; give goal if it holds none. text (markdown) or a .md or .txt path, up to 200 KB, with a short title. Read it with get_item progressor://<goal>/<id>. remove takes one back by ID. Pictures go in attach_picture.",
      inputSchema: {
        goal: z.string().optional().describe("The Goal; needed unless this chat holds exactly one."),
        task: z.string().optional().describe("The Task it is about ('t3')."),
        title: z.string().optional().describe("A short title for the report."),
        text: z.string().optional().describe("The report, in markdown."),
        path: z.string().optional().describe("Instead of text: a .md or .txt file, absolute or from the project's (or this worktree's) folder."),
        remove: z.string().optional().describe("A report's ID ('r2') to remove instead."),
        project: otherProject,
      },
    },
    ({ goal, task, title, text, path, remove, project: wanted }) =>
      respondIn(wanted, (p) => {
        awayOk(p);
        if (remove) {
          const id = goal ?? p.claimedGoals()[0]?.id;
          if (!id) throw new Error("Say which goal the report is in (goal).");
          return doneIn(p, `Removed report ${removeReport(p, id, remove).id}.`);
        }
        if (!task) throw new Error("Say which Task the report is about (task), with a title and its text or path.");
        const r = attachReport(p, { task, title: title ?? "", text, path }, goal);
        return doneIn(p, `Attached report ${r.id} to Task ${r.task}: ${r.title}. Read it with get_item progressor://${r.goal}/${r.id}; the Developer sees it on the Task.`);
      }),
  );
}
