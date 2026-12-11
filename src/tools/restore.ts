// restore_code: take the project's code back to a finished goal's restore point, or forward again
// (restorePoints.ts). One short tool, owned by the Restore points feature, so switching it off leaves
// it out of the tool list.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import type { Project } from "../project.js";
import { listSaved, pointFor, previewRestore, restoreCode } from "../restorePoints.js";
import type { FeatureToolContext } from "./index.js";

/** The restore points and saved side branches, one line each. */
export function restoreList(p: Project): string {
  const points = p.roadmap().goals.filter((g) => g.restorePoint).reverse();
  const saved = listSaved(p.root);
  if (points.length === 0 && saved.length === 0) return "No restore points yet: each goal finished in git from now on keeps one.";
  return [
    ...(points.length > 0 ? ["Restore points (restore_code to: <goal ID>):", ...points.slice(0, 20).map((g) => `- ${g.id} · ${g.restorePoint!.slice(0, 7)} · ${g.title}`)] : []),
    ...(saved.length > 0 ? ["Saved before going back (to: <branch> comes forward again):", ...saved.slice(0, 10).map((s) => `- ${s.branch} · ${s.commit.slice(0, 7)}`)] : []),
  ].join("\n");
}

export function registerRestoreTools(server: McpServer, ctx: FeatureToolContext): void {
  server.registerTool(
    "restore_code",
    {
      title: "Restore code",
      description:
        "Take the project's code back to a finished Goal's restore point (its commit), or forward again to a saved branch. Everything now, unsaved changes too, is first kept on a side branch; nothing is deleted or force-pushed. Without go: true it only says what would happen; no to lists the points.",
      inputSchema: {
        to: z.string().optional().describe("A finished Goal's ID, or a progressor/before-restore-... branch."),
        go: z.boolean().optional().describe("Do it."),
      },
    },
    ({ to, go }) =>
      ctx.respondIn(undefined, (p: Project) => {
        if (!to) return restoreList(p);
        const { point, label } = pointFor(p.roadmap().goals, to);
        if (!go) return `${previewRestore(p.root, point, { label }).sentence}\nCall restore_code again with go: true to do it.`;
        const r = restoreCode(p.root, point, { label });
        return [
          r.commit ? `Done: the code is now as it was ${label} (${r.short}).` : `The code was already as it was ${label} (${r.short}); nothing changed.`,
          `What was there before is kept on the branch ${r.savedTo}. To come forward again: restore_code to: ${r.savedTo}, go: true.`,
          "Tell the Developer in one plain sentence.",
        ].join("\n");
      }),
  );
}
