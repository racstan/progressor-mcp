// resources: locks on things only one chat can use. One register function so the area can be switched on or off (feature-toggles).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { type Task } from "../planFile.js";
import { holderText } from "../resources.js";
import { resourceName, resourceLabel, flag } from "./inputs.js";
import { resourceLines } from "../statusText.js";
import type { ToolContext } from "./index.js";

export function registerResourcesTools(server: McpServer, ctx: ToolContext): void {
  const { project, respondIn } = ctx;
  server.registerTool(
    "resource",
    {
      title: "Shared resource",
      description:
        "A shared thing only one session or helper can use at a time (a single-instance dev window, plasmashell, a port). claim it before you or a helper start what needs it; if someone else holds it you are told who, since when and why: don't start it, do other work and try later. Claiming again refreshes it. It frees itself `minutes` after the last claim (default 30, at most 240), when its Session ends, or on release. Claim for a helper with label ('helper: media run'). release it as soon as the work ends, with the same label; another's only with force, when the Developer says the holder is gone. list shows who holds what.",
      inputSchema: {
        action: z.enum(["claim", "release", "list"]).describe("claim, release or list."),
        resource: resourceName.optional(),
        reason: z.string().max(300).optional().describe("To claim: why, in a few words; shown to whoever is refused."),
        label: resourceLabel,
        task: z.string().max(40).optional().describe("To claim: the Task it is for."),
        minutes: z.number().min(1).max(240).optional().describe("To claim: minutes until it frees itself (30 if omitted)."),
        force: flag().optional().describe("To release someone else's; only when the Developer asks."),
      },
    },
    ({ action, resource, reason, label, task, minutes, force }) =>
      respondIn(undefined, () => {
        if (action === "list") {
          const held = project.resources().list();
          return held.length > 0 ? resourceLines(held, project.now()).join("\n") : "Nothing is in use.";
        }
        if (!resource?.trim()) throw new Error(`Name the resource to ${action}.`);
        if (action === "release")
          return project.resources().release(resource, { label, force })
            ? `Released ${resource.trim().toLowerCase().replace(/\s+/g, "-")}.`
            : `${resource} was not held, so there is nothing to release.`;
        if (!reason?.trim()) throw new Error("Say why you need it (reason).");
        const { lock, refreshed } = project.resources().claim(resource, { reason, label, task, minutes });
        return `${refreshed ? "Refreshed" : "Claimed"} ${lock.resource} for ${holderText(lock)}; it frees itself in ${lock.minutes} m. Call resource with action release when the work that needs it ends.`;
      }),
  );
}
