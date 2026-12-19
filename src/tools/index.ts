// The MCP tools that belong to a feature. Each feature keeps its tools in src/tools/<feature>.ts,
// exporting `register<Feature>Tools(server, ctx)`, and adds one line to registerFeatureTools below;
// server.ts calls it once, after its own tools. Prefer extending an existing tool over adding one:
// every tool's description costs the AI tokens on every call (see test/lighter.test.ts). A new tool
// also gets a line in annotations.ts (test/toolHygiene.test.ts fails without one).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Project } from "../project.js";
import { registerHistoryTools } from "./history.js";
import { registerRestoreTools } from "./restore.js";
import { registerImportTools } from "./import.js";
import { registerHandoffTools } from "./handoff.js";
import { registerStatusTools } from "./status.js";
import { registerGoalsTools } from "./goals.js";
import { registerResourcesTools } from "./resources.js";
import { registerStepsTools } from "./steps.js";
import { registerPlanningTools } from "./planning.js";
import { registerDetoursTools } from "./detours.js";
import { registerDecisionsTools } from "./decisions.js";
import { registerTalkTools } from "./talk.js";
import { registerHandTestsTools } from "./handTests.js";
import { registerAttachmentsTools } from "./attachments.js";
import { registerRulesTools } from "./rules.js";
import { registerSharingTools } from "./sharing.js";
import type { Goal } from "../roadmap.js";
import type { GoalLookup } from "../dependencies.js";
import type { Task } from "../planFile.js";
import type { readSettings } from "../settings.js";
import type { releaseFacts } from "../facts.js";
import type { liveSessions } from "../liveSessions.js";
import type { readGlobal } from "../globalRules.js";
import type { ServerOptions } from "../server.js";

/** What server.ts gives every feature's tools. */
export interface FeatureToolContext {
  /** This Session's project. */
  project: Project;
  /** The project list (registry.ts), for finding other projects. */
  registryFile: string | undefined;
  /** The settings for how Progressor works (settings.ts); read it fresh with readSettings when needed. */
  settingsFile: string;
  /** Runs a tool body on the plan named (this project's when undefined) under its lock, and answers with its text or error. */
  respondIn(wanted: string | undefined, body: (p: Project) => string): { content: { type: "text"; text: string }[]; isError?: boolean };
  /** The same, with a structured answer beside the text, for a tool with an outputSchema (outputs.ts). */
  respondData<T extends Record<string, unknown>>(
    wanted: string | undefined,
    body: (p: Project) => { text: string; data: T },
  ): { content: { type: "text"; text: string }[]; isError?: boolean; structuredContent?: T };
  /** Refuses a change to another project's plan (p) while Settings' 'Work on other projects from any folder' is off. */
  awayOk(p: Project): void;
  /** Ends a short reply with the Now line: where the work stands. */
  withNow(text: string): string;
  /** What a change answers with: the Now line here, or which project it was in. */
  doneIn(p: Project, text: string): string;
}

/** What the core areas' tools need from createServer (server.ts): the closures over this chat's state. */
export interface ToolContext extends FeatureToolContext {
  options: ServerOptions;
  dashboard: ServerOptions["dashboard"];
  globalFile: string;
  /** The status text; brief leaves unchanged rules out. */
  status(brief?: boolean, afterHook?: boolean, showAll?: boolean): string;
  planOf(wanted: string | undefined): Project;
  nameOf(p: Project): string;
  requireAnyFolder(): void;
  estimatesOf(p: Project): ReturnType<typeof readSettings>["estimates"];
  releaseFor(p: Project, g: Goal, bundles?: string[]): ReturnType<typeof releaseFacts>;
  calibrationLine(p: Project): string | undefined;
  recordEvidence(p: Project, finished: { task: Task; goal?: string; commits?: string[]; tests?: string }[]): string[];
  goalLookup: GoalLookup;
  unknownWaits(p: Project, goalId: string): string[];
  goalWaits(goals: Goal[]): Map<string, string>;
  routineLines(p: Project): string[];
  chatsHere(): ReturnType<typeof liveSessions>;
  helperContext(p: Project): { chats?: ReturnType<typeof liveSessions>; global: ReturnType<typeof readGlobal>["rules"] };
  takeNews(): string[];
  untriedReminder(): string | undefined;
  /** The overdue manual tests for the AI to try itself, while that setting is on (untried.ts overdueLine). */
  overdueReminder(): string | undefined;
  riskReminder(): string | undefined;
  milestoneReminder(): string | undefined;
  finishedGoalMilestone(p: Project, goalId: string): string;
  finishedGoalRisks(p: Project, goalId: string): string;
  finishedGoalUpkeep(p: Project): string;
  updateLine(): string | undefined;
  syncLine(): string | undefined;
}

/** Registers the core areas' tools, one register function each, in the order the tools are listed. */
export function registerCoreTools(server: McpServer, ctx: ToolContext): void {
  registerStatusTools(server, ctx);
  registerGoalsTools(server, ctx);
  registerResourcesTools(server, ctx);
  registerStepsTools(server, ctx);
  registerPlanningTools(server, ctx);
  registerDetoursTools(server, ctx);
  registerDecisionsTools(server, ctx);
  registerTalkTools(server, ctx);
  registerHandTestsTools(server, ctx);
  registerAttachmentsTools(server, ctx);
  registerRulesTools(server, ctx);
}

/** Registers every feature's tools. A feature adds one line: `registerMyFeatureTools(server, ctx);`. */
export function registerFeatureTools(server: McpServer, ctx: FeatureToolContext): void {
  registerHistoryTools(server, ctx);
  registerRestoreTools(server, ctx);
  registerImportTools(server, ctx);
  registerHandoffTools(server, ctx);
  registerSharingTools(server, ctx);
}
