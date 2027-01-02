// rules: project rules and the Project context. One register function so the area can be switched on or off (feature-toggles).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { MAX_CONTEXT_LENGTH } from "../project.js";
import { type Goal } from "../roadmap.js";
import { PART_TITLE, addGlobalRule, readGlobal, setGlobalContext, updateGlobalRule } from "../globalRules.js";
import { helpersAtOnce, hardFlag, globalFlag, otherProject, tagsInput } from "./inputs.js";
import { featuresOn, switched } from "./switched.js";
import { closeTagLines } from "../notes.js";
import { limitText } from "../statusText.js";
import type { ToolContext } from "./index.js";

export function registerRulesTools(server: McpServer, ctx: ToolContext): void {
  const { project, globalFile, withNow, doneIn, awayOk, respondIn } = ctx;
  const topics = featuresOn(project, ctx.settingsFile, "taggedNotes", "rulesByTopic");
  const ruleShape = {
    id: z.string().optional().describe("A rule's ID ('s2', or 'g1' for everything) to change; leave out to add one."),
    text: z.string().optional().describe("The rule, in the Developer's words; with id, empty removes it, left out keeps it."),
    hard: hardFlag,
    helpers_at_once: helpersAtOnce,
    global: globalFlag,
    project: otherProject,
  };
  const ruleTool = server.registerTool(
    "save_standing_instruction",
    {
      title: "Save Project rule",
      description:
        "Save a lasting rule from the Developer about how you work in this project, such as 'ask me before changing the plan'; get_status lists it. Not for a one-off request (just do it) or background facts (update_context). For all their projects ('in all my projects...'), global: true. With id (s1..., or g1... for global): reword it, set hard, set its subagent limit, or remove it with an empty text; what you leave out stays.",
      inputSchema: ruleShape,
    },
    (args) => {
      const { id, text, hard, helpers_at_once, global, project: wanted } = args;
      const { tags } = args as { tags?: string[] };
      return respondIn(wanted, (p) => {
        const before = tags?.length ? [...p.tagsInUse(), ...readGlobal(globalFile).rules.flatMap((r) => r.tags ?? [])] : [];
        const hints = () => closeTagLines(tags ?? [], before).map((l) => `\n${l}`).join("");
        if (!global && !/^g\d+$/i.test((id ?? "").trim())) awayOk(p);
        if (id) {
          if (global || /^g\d+$/i.test(id.trim())) {
            const g = updateGlobalRule(globalFile, id, { text, hard, helpersAtOnce: helpers_at_once, tags });
            return g ? `Changed ${g.hard ? "global HARD RULE" : "Global rule"} ${g.id}: ${g.text}${hints()}` : `Removed Global rule ${id}.`;
          }
          const s = p.updateStandingInstruction(id, { text, hard, helpersAtOnce: helpers_at_once, tags });
          const said = s ? `Changed ${s.hard ? "HARD RULE" : "Project rule"} ${s.id}: ${s.text}${limitText(s)}${hints()}` : `Removed Project rule ${id}.`;
          return p === project ? said : doneIn(p, said);
        }
        if (!text?.trim()) throw new Error("Write the rule first.");
        if (global) {
          const g = addGlobalRule(globalFile, text, hard ?? false, helpers_at_once || undefined, tags);
          return withNow(`Saved ${g.hard ? "global HARD RULE" : "Global rule"} ${g.id}: ${g.text}${hints()}`);
        }
        const s = p.addStandingInstruction(text, hard, helpers_at_once || undefined, tags);
        return doneIn(p, `Saved ${s.hard ? "HARD RULE" : "Project rule"} ${s.id}: ${s.text}${limitText(s)}${hints()}`);
      });
    },
  );
  switched(ruleTool, topics, () => z.strictObject({ ...ruleShape, tags: tagsInput }));

  server.registerTool(
    "update_context",
    {
      title: "Update Project context",
      description:
        "Replace the project's Project context: lasting background needed in every conversation, such as what the project is, key facts, where things live and project-wide choices. " +
        "Not for rules (save_standing_instruction) or one Goal's details. Send the whole new text (get_status shows the current one), or an empty text to clear it. " +
        `At most ${MAX_CONTEXT_LENGTH} characters.`,
      inputSchema: {
        text: z.string().describe("The whole Project context, in plain words."),
        global: z
          .boolean()
          .optional()
          .describe(
            "true to replace a part of the context for everything (every project) instead; only when the Developer asks. Give part too.",
          ),
        part: z
          .enum(["computer", "me"])
          .optional()
          .describe("With global: \"computer\" for About this computer (OS, tools, CI, hardware), \"me\" for About me and how I work."),
        project: otherProject,
      },
    },
    ({ text, global, part, project: wanted }) =>
      respondIn(wanted, (p) => {
        if (global || part) {
          if (!part) throw new Error('Say which part of the context for everything: part: "computer" (About this computer) or "me" (About me and how I work).');
          const saved = setGlobalContext(globalFile, part, text);
          return saved ? `Saved "${PART_TITLE[part]}" for everything (${saved.length} of ${MAX_CONTEXT_LENGTH} characters).` : `Cleared "${PART_TITLE[part]}" for everything.`;
        }
        awayOk(p);
        const context = p.setContext(text);
        const said = context ? `Saved the Project context (${context.length} of ${MAX_CONTEXT_LENGTH} characters).` : "Cleared the Project context.";
        return p === project ? said : doneIn(p, said);
      }),
  );
}
