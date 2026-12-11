// share_plan: keep the plan on this computer (private, the default) or share it with the team through
// git, each person's own folders still left out (sharing.ts). The dashboard has the same switch.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { sharingDone } from "../sharing.js";
import { otherProject } from "./inputs.js";
import type { FeatureToolContext } from "./index.js";

export function registerSharingTools(server: McpServer, ctx: FeatureToolContext): void {
  server.registerTool(
    "share_plan",
    {
      title: "Share plan",
      description:
        "Put the plan in git for the team (true) or keep it on this computer only (false, the default). Each person's talk, pictures, cost and history stay out.",
      inputSchema: { shared: z.boolean(), project: otherProject },
    },
    ({ shared, project: wanted }) => ctx.respondIn(wanted, (p) => ctx.doneIn(p, sharingDone(p.setSharing(shared ? "shared" : "private")))),
  );
}
