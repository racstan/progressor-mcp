// status: the status and looking up one item. One register function so the area can be switched on or off (feature-toggles).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { homedir } from "node:os";
import * as z from "zod";
import type { Dashboard } from "../dashboard/http.js";
import { seenFile, takeElsewhereLine } from "../elsewhere.js";
import { checkUp, checkupLine } from "../checkup.js";
import { appFor, appNoticeLine } from "../apps.js";
import { hooksAdvice, hubPort, installedProgram, launchFor, sharedWanted, startedViaNpx, startedViaUvx } from "../init.js";
import { type Detour, type Task } from "../planFile.js";
import { Project } from "../project.js";
import { type Goal } from "../roadmap.js";
import { readSettings } from "../settings.js";
import { formatRules } from "../helperRules.js";
import { takeGlobalNotice } from "../globalNotice.js";
import { readGlobal } from "../globalRules.js";
import { otherProject, flag } from "./inputs.js";
import { noPlanText } from "../sharing.js";
import { elsewhere, helperWarning, formatItem, isClaudeCode, formatOtherProject } from "../statusText.js";
import type { ToolContext } from "./index.js";
import { heldData, itemData, openGoalsData, itemsOutput, statusOutput } from "./outputs.js";

export function registerStatusTools(server: McpServer, ctx: ToolContext): void {
  const { project, options, dashboard, registryFile, settingsFile, globalFile, status, respondData, nameOf, estimatesOf, routineLines, chatsHere, untriedReminder, overdueReminder, riskReminder, milestoneReminder, updateLine, syncLine } = ctx;
  // Told once per Session: each get_status after that would only repeat it.
  let hooksChecked = false;
  let appNoticed = false;
  let hooksMissing = false;
  // The health check runs by itself once per Session (see get_status).
  let checkedUp = false;
  let archivedOnce = false;
  const hooksLine = (): string | undefined => {
    if (hooksChecked || !isClaudeCode(server)) return undefined;
    hooksChecked = true;
    const advice = hooksAdvice(project.root, options.claudeHome ?? homedir(), launchFor({ viaNpx: startedViaNpx(), viaUvx: startedViaUvx(), platform: process.platform, installed: installedProgram(process.env, process.platform), shared: sharedWanted(process.env), ...hubPort(process.env) }));
    if (advice) hooksMissing = true;
    return advice;
  };
  // The plan a tool acts on: this project's, or with `project` another one's, changed from here.
  server.registerTool(
    "get_status",
    {
      title: "Get status",
      description:
        "Where the work stands: the Goals this Session holds (current, waiting and next Tasks, open Detour, decisions, open notes) and the Project rules. Call it at the start of every conversation and after context compression. project: another project's plan. for_helper: only the rules, for a subagent's brief. For one item, use get_item.",
      inputSchema: {
        project: otherProject,
        check: flag().optional().describe("Also run the health check and list everything it found."),
        for_helper: flag().optional().describe("Only the rules (global rules, then this project's, hard rules first), as a block for a subagent's brief."),
        full: flag().optional().describe("Print the Project rules, Project context and ideas in full even if unchanged."),
      },
      outputSchema: statusOutput,
    },
    async ({ project: wanted, check, for_helper, full }) => {
      // The structured answer beside the text: the plan's folder and the Goals this Session holds there.
      const data = (p: Project) => {
        let held: ReturnType<typeof heldData> = [];
        let open: ReturnType<typeof openGoalsData> = [];
        try {
          held = heldData(p.sessionStatus().held);
          if (held.length === 0 && p === project) open = openGoalsData(p.openGoals());
        } catch {
          // an unreadable plan says why in the text
        }
        return { project_folder: p.root, ...(p === project && dashboard?.url ? { dashboard: dashboard.url } : {}), held, ...(open.length > 0 ? { open_goals: open } : {}) };
      };
      if (for_helper) return respondData(undefined, (p) => ({ text: formatRules(project.roadmap().standingInstructions, readGlobal(globalFile)), data: data(p) }));
      // The Session serving the dashboard may have ended; if so, this one takes over.
      await dashboard?.refresh().catch(() => undefined);
      const routined = wanted?.trim() ? [] : routineLines(project);
      return respondData(wanted, (p) => ({ text: statusText(p), data: data(p) }));
      function statusText(p: Project): string {
        if (p !== project) return formatOtherProject(p, nameOf(p));
        // A folder with no plan yet, such as a teammate's who got the hooks without it (sharing.ts); read before anything here writes one.
        const noPlan = noPlanText(project.root);
        // A Goal another chat handed to the next one is taken by the first get_status of a chat that holds none.
        const handed = project.takeHandedGoals().map((g) => `Goal ${g.id} was handed to this chat; it is claimed for you.`);
        // The health check (checkup.ts): once per Session by itself, or every finding when asked.
        const settings = readSettings(settingsFile, project.root).checkup;
        let checked: string[] = [];
        if (check) {
          const r = checkUp(project, { repair: settings.autoRepair });
          checked = r.findings.length === 0 ? ["Health check: nothing wrong."] : ["Health check:", ...r.findings.map((f) => `- ${f.fixed ? "Fixed: " : ""}${f.text}`)];
        } else if (settings.onStatus && !checkedUp) {
          checkedUp = true;
          const line = checkupLine(checkUp(project, { repair: settings.autoRepair }));
          if (line) checked = [line];
        }
        // Finished goals move into the archive by themselves, once per Session, and are never mentioned.
        if (!archivedOnce) {
          archivedOnce = true;
          try {
            if (project.archive(project.root).enabled) project.archiveFinished();
          } catch {
            // a tidy-up never fails the status
          }
        }
        const hooks = hooksLine();
        // An app without hooks is told once per chat what to do in their place (apps.ts); only when it has named itself.
        let appNotice: string | undefined;
        if (!appNoticed && server.server.getClientVersion()?.name) {
          appNoticed = true;
          appNotice = appNoticeLine(appFor(server.server.getClientVersion()?.name));
        }
        let now: string;
        try {
          // The rules are repeated in full only the first time, when they changed, or when asked. Only Claude Code
          // with the hooks set up gets them back after context compression; every other app always gets them in full.
          const quiet = !full && !hooksMissing && isClaudeCode(server);
          now = status(quiet, quiet, !!(full || check));
        } catch (e) {
          // A plan that can't be read still gets what the health check found, which says why.
          throw checked.length > 0 ? new Error(`${(e as Error).message}\n${checked.join("\n")}`) : e;
        }
        const elsewhere = takeElsewhereLine(project, seenFile(registryFile));
        // A rule or context for everything changed while this project had a chat running (globalNotice.ts).
        const ruleNotice = takeGlobalNotice(globalFile, project.root);
        const reminder = untriedReminder();
        const overdue = overdueReminder();
        const risky = riskReminder();
        const milestone = milestoneReminder();
        const update = updateLine();
        const synced = syncLine();
        const others = chatsHere().filter((c) => c.session !== project.session.id);
        const overLimit = helperWarning(project, { chats: chatsHere(), global: readGlobal(globalFile).rules });
        const chats = others.length > 0 ? `Other chats in this project: ${others.map((c) => `${c.session} (${c.goals.length > 0 ? `holds ${c.goals.map((g) => g.id).join(", ")}` : "no Goal"})`).join(", ")}` : undefined;
        return [
          ...handed,
          ...(noPlan ? [noPlan] : []),
          now,
          ...routined,
          ...checked,
          ...(reminder ? [reminder] : []),
          ...(overdue ? [overdue] : []),
          ...(risky ? [risky] : []),
          ...(milestone ? [milestone] : []),
          ...(ruleNotice ? [ruleNotice] : []),
          ...(elsewhere ? [elsewhere] : []),
          ...(hooks ? [hooks] : []),
          ...(appNotice ? [appNotice] : []),
          ...(update ? [update] : []),
          ...(synced ? [synced] : []),
          ...(chats ? [chats] : []),
          ...overLimit,
          `Project folder: ${project.root}`,
          ...(dashboard?.url ? [`Dashboard: ${dashboard.url}`] : []),
          ...(dashboard?.url && dashboard.notice ? [`Dashboard note: ${dashboard.notice}`] : []),
        ].join("\n");
      }
    },
  );

  server.registerTool(
    "get_item",
    {
      title: "Get item",
      description:
        "Look up one Goal, Task, Detour, decision, note or Project rule by ref (progressor://<goal>/<item> or progressor://roadmap/<instruction>), with its file and line. Read-only; for where the work stands overall, use get_status.",
      inputSchema: {
        ref: z.string().optional().describe("A ref such as progressor://login/t2 or progressor://roadmap/i1."),
        refs: z.array(z.string()).max(10).optional().describe("Up to 10 refs instead of ref; a bad one reports its own error."),
        project: otherProject,
      },
      outputSchema: itemsOutput,
    },
    ({ ref, refs, project: wanted }) =>
      respondData(wanted, (p) => {
        if (!refs?.length) {
          if (!ref) throw new Error("Give a ref, or refs for several.");
          const found = p.getItem(ref);
          return { text: formatItem(found, p.schedule(estimatesOf(p)), p.now()), data: { items: [itemData(found)] } };
        }
        const schedule = p.schedule(estimatesOf(p));
        const looked = [...(ref ? [ref] : []), ...refs].map((r) => {
          try {
            const found = p.getItem(r);
            return { text: formatItem(found, schedule, p.now()), data: itemData(found) };
          } catch (e) {
            return { text: `${r}: ${(e as Error).message}`, data: { ref: r, error: (e as Error).message } };
          }
        });
        return { text: looked.map((l) => l.text).join("\n\n"), data: { items: looked.map((l) => l.data) } };
      }),
  );
}
