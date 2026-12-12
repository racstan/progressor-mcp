// import_plan: add goals and Tasks from a plan made in Spec Kit, Taskmaster or a plain tasks.md
// (importPlan.ts). One short tool, owned by the Import a plan feature, so switching it off leaves it out
// of the tool list. Without go it only shows what would be added.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { importPlan, previewText, readPlan } from "../importPlan.js";
import { otherProject } from "./inputs.js";
import type { Project } from "../project.js";
import type { FeatureToolContext } from "./index.js";

export function registerImportTools(server: McpServer, ctx: FeatureToolContext): void {
  server.registerTool(
    "import_plan",
    {
      title: "Import a plan",
      description:
        "Add Goals and Tasks from Spec Kit (specs/), Taskmaster (tasks.json) or a tasks.md checklist. Without go: true it only shows what would be added; Goals already in the plan are skipped.",
      inputSchema: {
        from: z.string().optional().describe("A file or folder in the project; found by itself when left out."),
        go: z.boolean().optional().describe("Add them."),
        project: otherProject,
      },
    },
    ({ from, go, project: wanted }) =>
      ctx.respondIn(wanted, (p: Project) => {
        ctx.awayOk(p);
        const preview = readPlan(p.root, from);
        if (!go) return `${previewText(preview)}\nCall import_plan again with go: true (and the same from) to add them.`;
        const { added, skipped } = importPlan(p, preview);
        const left = skipped.length ? ` Left out: ${skipped.map((s) => `${s.title} (${s.reason})`).join("; ")}.` : "";
        return `Added ${added.length} goal${added.length === 1 ? "" : "s"} from ${preview.from}: ${added.map((g) => `${g.id} (${g.title})`).join(", ") || "none"}.${left}\nGive each Task an estimate and each Goal a Done when where missing, then tell the Developer in one plain sentence.`;
      }),
  );
}
