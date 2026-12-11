// detours: side trips (Detours). One register function so the area can be switched on or off (feature-toggles).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { type Detour, type Task } from "../planFile.js";
import { type DetourEnding } from "../project.js";
import { newTasks, taskInput, heldGoal } from "./inputs.js";
import { taskLine, nowLine, formatDetour } from "../statusText.js";
import type { ToolContext } from "./index.js";

export function registerDetoursTools(server: McpServer, ctx: ToolContext): void {
  const { project, withNow, respondIn } = ctx;
  server.registerTool(
    "start_detour",
    {
      title: "Start Detour",
      description:
        "Declare, before doing it, that the work is splitting off from the planned Tasks; it branches from the current Task. Only one Detour can be open. Not for planned work (update_tasks) or a fix outside any Goal (add_small_fix).",
      inputSchema: {
        goal: heldGoal,
        title: z.string().trim().min(1).describe("What the Detour does, such as 'Fix flaky token refresh'."),
        reason: z.string().min(1).describe("Why the work has to split off from the plan now."),
      },
    },
    ({ goal, title, reason }) =>
      respondIn(undefined, () => {
        const d = project.startDetour(title, reason, goal);
        return withNow(`Started ${formatDetour(d)}. End it with end_detour when done.`);
      }),
  );

  const endings = ["merge back", "return", "recalibrate"] as const satisfies readonly DetourEnding[];

  server.registerTool(
    "end_detour",
    {
      title: "End Detour",
      description:
        "End the open Detour. 'merge back': it was small and is done; the plan is unchanged. 'return': go back to the plan, appending `tasks` for the Detour's intended work if any. 'recalibrate': drop every remaining Task and replace them with `tasks`.",
      inputSchema: {
        goal: heldGoal,
        ending: z.enum(endings),
        tasks: z.array(taskInput).optional().describe("Tasks to append (return) or the new Task list (recalibrate)."),
      },
    },
    ({ goal, ending, tasks }) =>
      respondIn(undefined, () => {
        const { detour, added, dropped } = project.endDetour(ending, newTasks(tasks), goal);
        return [
          `Ended ${formatDetour(detour)}`,
          ...(dropped.length > 0 ? [`Dropped: ${dropped.map((t) => t.id).join(", ")}`] : []),
          ...(added.length > 0 ? [`Added: ${added.map(taskLine).join("; ")}`] : []),
          nowLine(project.sessionStatus()),
        ].join("\n");
      }),
  );
}
