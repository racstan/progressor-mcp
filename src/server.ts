import { rulesFingerprint, startTold, startToldFile } from "./startTold.js";
import { backlogNudge } from "./backlog.js";
import { upkeepAtFinish } from "./planUpkeep.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv-provider.js";
import type { jsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/types.js";
import * as z from "zod";
// No compiled parser for every schema in every chat: the shared process serves them all (memory rule s11),
// and tool calls are few, so parsing without them costs nothing that shows.
z.config({ jitless: true });
import { defaultRegistryFile, projectEntry } from "./dashboard/registry.js";
import { type CiDeps, ciCacheFile, realCiDeps } from "./ci.js";
import { resolveProject, sameFolder } from "./elsewhere.js";
import { type GoalLookup, waitsText } from "./dependencies.js";
import { hubPort, installedProgram, launchFor, sharedWanted, startedViaNpx, startedViaUvx } from "./init.js";
import { type Detour, type Note, type Task } from "./planFile.js";
import { PROJECT_TALK, Project } from "./project.js";
import { dashboardPrompt, nextPrompt, planPrompt, reviewPrompt, setupPrompt, statusPrompt } from "./prompts.js";
import { elsewhereNewsLine, newsLines, projectTalkLine } from "./talkText.js";
import { oncePerDay, overdueLine, reminderLine, summarizeUntried } from "./untried.js";
import { type Goal } from "./roadmap.js";
import { type Risk, unreducedSeriousRisks } from "./risks.js";
import { type Milestone, currentMilestone } from "./milestones.js";
import { readSettings, settingsFileFor, settingsProblem } from "./settings.js";
import { howInstalled, refreshUpdate, takeUpdateLine, updateFileFor } from "./updateCheck.js";
import { syncToldFileFor, takeSyncLine } from "./sync/notice.js";
import { syncStateFileFor } from "./sync/run.js";
import { everyWords } from "./routines.js";
import { releaseFacts } from "./facts.js";
import { offerHint } from "./alternatives.js";
import { unwatchFile, watchFile } from "node:fs";
import { offTools, withoutTools } from "./features.js";
import { tagLine } from "./notes.js";
import { registerCoreTools, registerFeatureTools } from "./tools/index.js";
import { withAnnotations } from "./tools/annotations.js";
import { HOOK_FRESH_MS, HOOK_SLACK_MS, INSTRUCTIONS_AT_START, INSTRUCTIONS_UNCHANGED, driftSaid, estimateLine, formatItem, formatOtherProject, formatStatus, helperWarning, instructionLines, milestoneSaid, nowLine, resourceLines, scheduleLines, wishlistLines } from "./statusText.js";
export { INSTRUCTIONS_AT_START, INSTRUCTIONS_UNCHANGED, estimateLine, formatItem, formatOtherProject, formatStatus, helperWarning, instructionLines, nowLine, resourceLines, scheduleLines };
import { formatRules } from "./helperRules.js";
import { topicsOn } from "./ruleTopics.js";
export { formatRules };
import { type ServerRecord, defaultServersDir, listServers, noteCall } from "./servers.js";
import { liveSessions } from "./liveSessions.js";
import { type GlobalNotes, globalFileFor, globalInstructions, readGlobal } from "./globalRules.js";

import { VERSION } from "./paths.js";
const BUILD_SEAL = "368785021a7bdfc977b37e328e88f7750027fa2b92ecb8f73cfeeb2b2e433fa0";
const BUILD = { version: VERSION, seal: BUILD_SEAL } as const;

export const INSTRUCTIONS = `Progressor keeps the plan for this project in .progressor/ and shows it to the Developer on a live dashboard. Change the plan only with these tools, never by editing those files. The Developer may not be a programmer: you run the plan, they watch.

1. At the start of every conversation and after context compression, call get_status and follow its rules (brief if the chat began with them). If one Goal is paused, claim it (claim_goal) and carry on. If tools are deferred, load them once: ToolSearch "select:mcp__progressor__get_status,mcp__progressor__claim_goal,mcp__progressor__add_goal,mcp__progressor__add_tasks,mcp__progressor__update_tasks,mcp__progressor__save_hand_test,mcp__progressor__save_decision,mcp__progressor__complete_goal".
2. When the Developer asks for work no Goal covers, plan it as a Goal: a short title, Done when (outcome: one sentence) and Tasks, each with the files it touches, a one-line summary and an estimate ("45m", "2h"). Tell the Developer the plan in a few plain lines, then add_goal with claim: true. A quick question needs no Goal.
3. Before code for a Task longer than a few minutes, start it with update_tasks. One Task is one update_tasks call: complete it (files touched, new summary if it differs, hand_tests, decisions) and start the next in the same call; drop what is not needed. Record a small finished change in one call: add_tasks with done: true (and hand_test). Keep summaries and estimates true with update_task. set_task_state records Tasks in other hands (with a helper, waiting on you, checked, released); keep to any subagent limit get_status shows.
4. To change several Tasks at once, give update_tasks several operations (applied in order, all or nothing). move_task moves a Task to another Goal. To hold several Goals, claim each one and pass goal (its ID) to the tools that change a Goal.
5. About to change code for something that is not the current Task? Call start_detour with the reason first; afterwards end_detour ("merge back", "return" or "recalibrate").
6. When every Task is done, released or dropped and its Done when is true, call complete_goal once (with hand_tests, and next to claim the next Goal) and tell the Developer in one sentence.
7. Talk to the Developer in plain words with the dashboard's terms (Task, Detour, Done when), and leave out tool names, IDs and the files in .progressor/. Give them the dashboard link from get_status at the start and when a Goal is finished.
8. A lasting rule ("always...", "never...") is saved with save_standing_instruction (with its id: change or remove); one that must never be broken ("never", "hard rule") with hard: true; one for all their projects ("in all my projects") with global: true. update_context keeps the project's Project context page; save_decision records a choice only if it would surprise a later session (small technical choices go in the commit message); save_note records something that belongs to a Goal instead of fixing it now.
9. Anything only the Developer can try by hand goes in a manual test (hand_tests on update_tasks or complete_goal, or save_hand_test), not in your chat summary. Show a screenshot with attach_picture.
10. The Developer can write to you on the dashboard: their messages and answers arrive at the end of your next Progressor reply under "New from the Developer". Act on each one and answer with reply_to_developer (whole_project: true for the whole project). For a product or UX choice, use ask_developer with 2 to 4 short choices instead of stopping in the chat.
11. When you brief a subagent, paste in get_status with for_helper: true (worktree subagents get it by themselves). Before using something only one can use at a time (a dev window, a port), claim it with resource; release it there.
12. Work that belongs to another project using Progressor goes in that project's plan: pass project (its name on the dashboard) to get_status, add_goal and the other tools that take it.
13. A * line in .progressor/.gitignore keeps the plan out of git. share_plan puts it in git.`;

/** One correct call per tool, added to the SDK's answer when a call has the wrong shape, so the next try is right. */
export const TOOL_EXAMPLES: Record<string, string> = {
  get_status: "get_status({})",
  get_item: 'get_item({ ref: "progressor://login/t2" })',
  add_hotfix: 'add_hotfix({ report: "Checkout fails with a 500 when the cart has a coupon" })',
  add_goal: 'add_goal({ title: "Ship login", outcome: "Users can sign in", tasks: [{ title: "Add form", estimate: "45m" }], claim: true })',
  update_goal: 'update_goal({ goal: "login", outcome: "Users can sign in with Google" })',
  move_goal: 'move_goal({ goal: "login", before: "billing" })',
  drop_goal: 'drop_goal({ goal: "login", reason: "Not needed any more" })',
  claim_goal: 'claim_goal({ goal: "login" }), or in another project: claim_goal({ goal: "login", project: "shop" })',
  start_project: 'start_project({ folder: "C:/Code/shop" })',
  resource: 'resource({ action: "claim", resource: "dev-window", reason: "running the UI test" })',
  release_goal: "release_goal({})",
  complete_goal: "complete_goal({})",
  add_tasks: 'add_tasks({ tasks: [{ title: "Fix typo", done: true, code: ["src/a.ts"], hand_test: "Check the button text" }] })',
  launch_readiness: "launch_readiness()",
  save_risk: 'save_risk({ title: "Windows paths break setup", likelihood: "medium", impact: "high", mitigation: "Test setup on Windows in CI", goals: ["tests-ci-deps"] })',
  share_plan: 'share_plan({ shared: true })',
  save_milestone: 'save_milestone({ title: "First public release", why: "People can install it", target: "2026-12-15", goals: ["login", "docs"] })',
  add_small_fix: 'add_small_fix({ title: "Faster dev server start", summary: "Skip the type check on start.", code: ["vite.config.ts"] })',
  set_task_state: 'set_task_state({ task: "t2", state: "checked", evidence: "715 passed" })',
  update_tasks: 'update_tasks({ operations: [{ action: "complete", task: "t2" }, { action: "start", task: "t3" }] })',
  move_task: 'move_task({ task: "t2", to_goal: "billing" })',
  update_task: 'update_task({ task: "t2", estimate: "2h" })',
  start_detour: 'start_detour({ title: "Fix flaky test", reason: "It blocks the build" })',
  end_detour: 'end_detour({ ending: "merge back" })',
  save_decision: 'save_decision({ text: "Keep the old API for a release" })',
  save_note: 'save_note({ goal: "login", text: "The logout link is broken" })',
  find_notes: 'find_notes({ tags: ["buttons"] })',
  ask_developer: 'ask_developer({ question: "Dark mode by default?", choices: ["Yes", "Follow the computer"] })',
  reply_to_developer: 'reply_to_developer({ message: "m2", reply: "Done: the button is bigger now." })',
  save_hand_test: 'save_hand_test({ text: "Open the login page and sign in", task: "t2" })',
  attach_picture: 'attach_picture({ path: "shot.png", caption: "The new login page" })',
  attach_report: 'attach_report({ goal: "login", task: "t2", title: "Test run", text: "715 passed" })',
  save_standing_instruction: 'save_standing_instruction({ text: "Ask me before changing the plan" })',
  update_context: 'update_context({ text: "What the project is, in a few lines" })',
  plan_history: 'plan_history({ restore: "20261107T101500123Z-1" })',
  restore_code: 'restore_code({ to: "login-page", go: true })',
  import_plan: 'import_plan({ from: "specs", go: true })',
  handoff: 'handoff({ since: "2026-11-01", title: "Week of 2 November", text: "# Week of 2 November ..." })',
};

/**
 * Adds the fields a tool takes and its example to the SDK's answer to arguments of the wrong shape,
 * which otherwise names only the field that failed. The SDK builds every such answer in its createToolError.
 */
function withExamples(server: McpServer): void {
  const sdk = server as unknown as {
    createToolError?: (message: string) => { content: { type: "text"; text: string }[]; isError: true };
    _registeredTools?: Record<string, { inputSchema?: { shape?: Record<string, { isOptional?: () => boolean }> } }>;
  };
  const original = sdk.createToolError?.bind(server);
  if (!original) return;
  sdk.createToolError = (message) => {
    const name = /Invalid arguments for tool (\w+)/.exec(message)?.[1] ?? "";
    const shape = sdk._registeredTools?.[name]?.inputSchema?.shape ?? {};
    const required = Object.keys(shape).filter((f) => !shape[f]!.isOptional?.());
    const optional = Object.keys(shape).filter((f) => shape[f]!.isOptional?.());
    const fields = [...required.map((f) => `${f} (required)`), ...optional];
    const example = TOOL_EXAMPLES[name];
    const thisPlanOnly =
      /unrecognized key/i.test(message) && /"project"/.test(message) && !("project" in shape)
        ? [`${name} only works on this project's plan, so nothing was changed. To change another project's plan, use a tool that takes project.`]
        : [];
    return original(
      [message, ...thisPlanOnly, ...(fields.length > 0 ? [`${name} takes: ${fields.join(", ")}.`] : []), ...(example ? [`A correct call: ${example}`] : [])].join("\n"),
    );
  };
}

const settingsWatchers = new Map<string, Set<() => void>>();
/**
 * Calls `onChange` when the settings file changes: one slow look per file however many servers ask, and it
 * never keeps the process alive. Returns the way to stop: the shared process serves many chats over days,
 * so a closed chat must let go (memory rule s11). The look itself stops when no chat is left.
 */
function watchSettings(file: string, onChange: () => void): () => void {
  let set = settingsWatchers.get(file);
  if (!set) {
    const callbacks = (set = new Set());
    settingsWatchers.set(file, callbacks);
    watchFile(file, { interval: 3000, persistent: false }, () => callbacks.forEach((f) => f()));
  }
  set.add(onChange);
  return () => {
    const callbacks = settingsWatchers.get(file);
    if (!callbacks?.delete(onChange) || callbacks.size > 0) return;
    settingsWatchers.delete(file);
    unwatchFile(file);
  };
}

/** How many chats watch a settings file (for tests). */
export const settingsWatchCount = (file: string): number => settingsWatchers.get(file)?.size ?? 0;

/**
 * Leaves the JSON Schema version line ("$schema") out of every tool's input schema in the tool list:
 * it tells the AI nothing and costs every app tokens on each tool. The SDK sets the tool-list handler
 * through setRequestHandler the first time a tool is registered, so call this before any is.
 */
function withoutSchemaVersion(server: McpServer, off: () => Set<string>): void {
  const inner = server.server;
  const set = inner.setRequestHandler.bind(inner) as (schema: unknown, handler: (...args: unknown[]) => unknown) => void;
  (inner as { setRequestHandler: unknown }).setRequestHandler = (schema: unknown, handler: (...args: unknown[]) => unknown) => {
    if (schema !== ListToolsRequestSchema) return set(schema, handler);
    return set(schema, async (...args: unknown[]) => {
      const result = (await handler(...args)) as { tools: { inputSchema?: Record<string, unknown> }[] };
      for (const tool of result.tools) {
        delete tool.inputSchema?.$schema;
      }
      // Tools of features switched off in Settings are not listed (features.ts), so the AI reads less.
      const hidden = off();
      const listed = result.tools.filter((t) => !hidden.has((t as { name?: string }).name ?? ""));
      // Nor do the other tools' descriptions point to one.
      return { ...result, tools: hidden.size > 0 ? listed.map((t) => describedWithout(t, hidden) as typeof t) : listed };
    });
  };
}

/** A tool as listed, every description in it without the sentences that name a switched-off tool. */
function describedWithout(node: unknown, off: ReadonlySet<string>): unknown {
  if (Array.isArray(node)) return node.map((x) => describedWithout(x, off));
  if (!node || typeof node !== "object") return node;
  return Object.fromEntries(
    Object.entries(node).map(([k, v]) => [k, k === "description" && typeof v === "string" ? withoutTools(v, off) : describedWithout(v, off)]),
  );
}

/**
 * A tool's fields as a strict object: a field it doesn't take (a typo such as goall, or project on a
 * tool that only works on this plan) is refused instead of quietly dropped while the change goes ahead.
 */
function strictInput(config: unknown): unknown {
  const c = config as { inputSchema?: unknown };
  if (!c?.inputSchema || c.inputSchema instanceof z.ZodType) return config;
  return { ...c, inputSchema: z.strictObject(c.inputSchema as z.ZodRawShape) };
}

/** Runs a tool body, turning thrown domain errors into MCP tool errors the Agent can read. */
function respond(body: () => string) {
  try {
    return { content: [{ type: "text" as const, text: body() }] };
  } catch (e) {
    return { content: [{ type: "text" as const, text: (e as Error).message }], isError: true };
  }
}

export interface ServerOptions {
  /** The dashboard, so get_status can say where the Developer can open it; its url may come later. */
  dashboard?: { readonly url: string | undefined; readonly notice?: string | undefined; refresh(): Promise<void> };
  /** The project registry, for finding other projects; `~/.progressor/projects.json` unless set. */
  registryFile?: string;
  /** The settings for how Progressor works (settings.ts); `settings.json` next to the registry unless set. */
  settingsFile?: string;
  /** Where Claude Code keeps the user's settings (`.claude/settings.json` in it), for the hooks check; the home folder unless set. */
  claudeHome?: string;
  /** Where the answer to "is a newer Progressor out?" is kept (updateCheck.ts); beside the registry unless set, and not used under the tests unless set. */
  updateFile?: string;
  /** The running Progressor processes (servers.ts), for the chats in this project; read from `servers/` beside the registry unless set. */
  servers?: () => ServerRecord[];
  /** What to tell the AI while its chat's project folder is not known (mcpSessions.ts); undefined once it is. */
  folderUnknown?: () => string | undefined;
  /** How pull requests are asked for (ci.ts), so Tasks follow them; the real commands and network unless set, and not used under the tests unless set. */
  ci?: CiDeps;
}


/**
 * The folders the app has open, as MCP root URIs, or undefined when it does not report any (or
 * takes longer than `timeoutMs`). Call it once the app has connected.
 */
export async function appRoots(server: McpServer, timeoutMs: number): Promise<string[] | undefined> {
  if (!server.server.getClientCapabilities()?.roots) return undefined;
  try {
    const { roots } = await server.server.listRoots(undefined, { timeout: timeoutMs });
    return roots.map((r) => r.uri);
  } catch {
    return undefined;
  }
}

/**
 * The instructions an app gets when it connects: INSTRUCTIONS, then the rules and context for
 * everything (globalRules.ts), so they hold wherever Progressor runs, even in a folder with no plan.
 */
export function serverInstructions(global: GlobalNotes, off: ReadonlySet<string> = new Set(), topics = false): string {
  const extra = globalInstructions(global, topics);
  // The Developer's own rules are never trimmed, only Progressor's text.
  const own = withoutTools(INSTRUCTIONS, off);
  return extra ? `${own}\n\n${extra}` : own;
}


/**
 * The SDK's Server makes an Ajv for itself unless given a validator, and the shared process makes a
 * server per chat (memory rule s11). It is used only for elicitation forms, which Progressor does not
 * send, so every server shares one, made the first time anything asks.
 */
let ajv: AjvJsonSchemaValidator | undefined;
const sharedValidator: jsonSchemaValidator = { getValidator: (schema) => (ajv ??= new AjvJsonSchemaValidator()).getValidator(schema) };

export function createServer(project: Project, options: ServerOptions = {}): McpServer {
  // The rules and context for everything (globalRules.ts), beside the project list.
  const globalFile = globalFileFor(options.registryFile ?? defaultRegistryFile());
  const settingsFile = options.settingsFile ?? settingsFileFor(options.registryFile ?? defaultRegistryFile());
  const offNow = () => {
    try {
      return offTools(readSettings(settingsFile, project.root).features);
    } catch {
      return new Set<string>();
    }
  };
  const topicsNow = () => {
    try {
      return topicsOn(readSettings(settingsFile, project.root).features);
    } catch {
      return false;
    }
  };
  const server = new McpServer(
    { name: "progressor", version: BUILD.version },
    { instructions: serverInstructions(readGlobal(globalFile), offNow(), topicsNow()), jsonSchemaValidator: sharedValidator },
  );
  withExamples(server);
  // Every tool call notes when this chat last used Progressor (servers.ts), so a busy chat keeps its Goals.
  const registerTool = server.registerTool.bind(server) as (...a: unknown[]) => unknown;
  (server as { registerTool: unknown }).registerTool = (name: unknown, config: unknown, cb: (...a: unknown[]) => unknown) =>
    registerTool(name, config, (...args: unknown[]) => {
      noteCall(project.session.id);
      return cb(...args);
    });
  withoutSchemaVersion(server, offNow);
  // Tasks follow pull requests (stepSync.ts): the kept answers beside the project list, as the dashboard keeps them.
  const ciDeps = options.ci ?? (process.env.VITEST ? undefined : realCiDeps());
  if (ciDeps) {
    const registry = options.registryFile ?? defaultRegistryFile();
    const settings = options.settingsFile ?? settingsFileFor(registry);
    project.followPullRequests({
      cacheFile: () => ciCacheFile(registry, project.root),
      deps: ciDeps,
      on: () => {
        try {
          return readSettings(settings, project.root).ci.enabled;
        } catch {
          return true;
        }
      },
    });
  }
  const servers = options.servers ?? (() => listServers(defaultServersDir(options.registryFile ?? defaultRegistryFile())));
  /** What the subagent limit is counted against: the chats here (this project only) and the global rules. */
  const helperContext = (p: Project) => ({ ...(p === project ? { chats: chatsHere() } : {}), global: readGlobal(globalFile).rules });
  /** The chats running in this project now, this one included. */
  const chatsHere = () => {
    try {
      return liveSessions(project, servers());
    } catch {
      return [];
    }
  };
  // Each tool call is one change in the plan's history, named after the tool (history.ts).
  const toolName = new AsyncLocalStorage<string>();
  const register = server.registerTool.bind(server) as (name: string, config: unknown, cb: (...args: unknown[]) => unknown) => unknown;
  (server as { registerTool: unknown }).registerTool = (name: string, config: unknown, cb: (...args: unknown[]) => unknown) =>
    register(name, withAnnotations(name, strictInput(config)), (...args: unknown[]) => {
      if (offNow().has(name)) return { content: [{ type: "text", text: `${name} is switched off in Progressor's settings (Features). Carry on without it, or ask the Developer to switch it on.` }], isError: true };
      return toolName.run(name, () => cb(...args));
    });
  // What the Developer wrote on the dashboard to the whole project (shown to whichever Session calls
  // first, with or without a Goal) and to the Goals this Session holds, now marked as shown.
  const takeNews = () =>
    newsLines(
      [PROJECT_TALK, ...project.claimedGoals().map((g) => g.id)]
        .filter((id) => project.hasNewFromDeveloper(id))
        .map((id) => ({ goal: id, from: project.takeNewFromDeveloper(id) })),
      !toolOff("reply_to_developer"),
    );
  // The rules, context and ideas this chat was last sent; tools that end with a status leave them
  // out while they are unchanged. get_status leaves them out too, but only in Claude Code with the hooks set up.
  let sentInstructions: string | undefined;
  const started = Date.now();
  // What this chat has already been told in the lines that repeat (warnings, hints): said again only when asked in full or changed.
  let toldLines = new Set<string>();
  /** The notes' tag line this chat last got: said whenever the whole status is, else only when it changed. */
  let sentTags: string | undefined;
  const noteTags = (brief: boolean): string[] => {
    if (toolOff("find_notes")) return [];
    try {
      const line = tagLine(project.projectNotes(), project.taggedItems());
      const said = line && !(brief && line === sentTags) ? [line] : [];
      sentTags = line;
      return said;
    } catch {
      return []; // a notes file that can't be read never fails the status
    }
  };
  const status = (brief = false, afterHook = false, showAll = false) => {
    const news = takeNews();
    const session = project.sessionStatus();
    const global = readGlobal(globalFile);
    const topics = topicsNow();
    const instructions = instructionLines(session, global, topics);
    const said = instructions.join("\n");
    // The first status in a Claude Code chat whose session-start hook just gave the same rules and context in full.
    const fromHook =
      afterHook &&
      sentInstructions === undefined &&
      instructions.length > 0 &&
      startTold(startToldFile(options.registryFile), project.root, rulesFingerprint(session.standingInstructions, session.context, global, topics), new Date(Math.min(started - HOOK_SLACK_MS, Date.now() - HOOK_FRESH_MS)));
    const shown = fromHook
      ? [INSTRUCTIONS_AT_START, ...wishlistLines(session.wishes)]
      : brief && instructions.length > 0 && said === sentInstructions
        ? [INSTRUCTIONS_UNCHANGED]
        : instructions;
    sentInstructions = said;
    const held = new Set(session.held.map((s) => s.goal!.id));
    // Goals nobody is working on: said, but left unseen for the Session that claims them.
    const unheld = project
      .roadmap()
      .goals.filter((g) => !held.has(g.id) && g.status !== "dropped" && !project.heldElsewhere(g))
      .map((g) => {
        try {
          if (!project.hasNewFromDeveloper(g.id)) return { goal: g.id, messages: 0, answers: 0 };
          const talk = project.talk(g.id);
          return { goal: g.id, messages: talk.messages.filter((m) => m.state === "new").length, answers: talk.questions.filter((q) => q.state === "answered" && !q.seen).length };
        } catch {
          return { goal: g.id, messages: 0, answers: 0 };
        }
      });
    const elsewhereNews = elsewhereNewsLine(unheld);
    const toProject = projectTalkLine(project.projectMessages());
    const text = [
      ...news,
      ...(elsewhereNews ? [elsewhereNews] : []),
      ...(toProject ? [toProject] : []),
      formatStatus(
        session,
        project.schedule(estimatesOf(project)),
        [
          ...(() => {
            const lines = [
              ...[project.formatNote(), settingsProblem(settingsFile)?.message, calibrationLine(project), session.held.length > 0 ? offerHint(readSettings(settingsFile, project.root).alternatives.offer) : undefined].filter((l): l is string => !!l),
              ...project.helperWarnings(),
            ];
            const fresh = lines.filter((l) => showAll || !toldLines.has(l));
            toldLines = new Set(lines);
            return fresh;
          })(),
          ...(toolOff("resource") ? [] : resourceLines(project.resources().list(), project.now())),
          ...noteTags(brief),
        ],
        goalWaits(session.goals),
        global,
        shown,
        session.held.length === 0 ? project.openGoals() : undefined,
      ),
      ...session.held.filter((h) => h.goal!.release !== undefined && h.goal!.status !== "done").map((h) => `\n${releaseFor(project, h.goal!).text}`),
    ].join("\n");
    // The Developer's new hand-test marks are now shown, so the next status calls only later ones new.
    for (const s of session.held) if (s.handTests.some((h) => h.result !== "pending" && !h.seen)) project.acknowledgeHandTests(s.goal!.id);
    return text;
  };
  // Apps without Claude Code's hooks never hand the Agent the plan between calls, so results that
  // don't show the whole status end with where the work stands.
  // When a feature is switched on or off, tell the AI app its tool list changed (a slow look at the file, never keeping the process alive).
  let toolsOff = [...offNow()].sort().join();
  const unwatch = watchSettings(settingsFile, () => {
    const now = [...offNow()].sort().join();
    if (now === toolsOff) return;
    toolsOff = now;
    if (server.isConnected()) void server.sendToolListChanged();
  });
  // Stop watching when the chat ends: closed by its owner, or its connection gone.
  const close = server.close.bind(server);
  server.close = async () => {
    unwatch();
    return close();
  };
  const closed = server.server.onclose;
  server.server.onclose = () => {
    unwatch();
    closed?.();
  };
  const estimatesOf = (p: Project) => readSettings(settingsFile, p.root).estimates;
  const updateFile = options.updateFile ?? (process.env.VITEST ? undefined : updateFileFor(options.registryFile ?? defaultRegistryFile()));
  /** Once per newer version: the line telling the AI it is out; asks npm in the background when the answer is a day old. */
  const updateLine = (): string | undefined => {
    if (!updateFile) return undefined;
    const enabled = readSettings(settingsFile).updates.check;
    void refreshUpdate(updateFile, { enabled }).catch(() => undefined);
    return takeUpdateLine(updateFile, VERSION, howInstalled(), enabled);
  };
  /** Once per problem or new clash: what plan sync wants the AI to know (sync/notice.ts). */
  const syncLine = (): string | undefined => {
    if (!updateFile) return undefined;
    try {
      const { enabled, clash } = readSettings(settingsFile).sync;
      return takeSyncLine(syncStateFileFor(settingsFile), syncToldFileFor(settingsFile), enabled, clash);
    } catch {
      return undefined;
    }
  };
  // Release goals (facts.ts): the facts the AI writes the changelog entry and version bump from.
  const releaseFor = (p: Project, g: Goal, bundles?: string[]) => {
    const r = readSettings(settingsFile, p.root).release;
    return releaseFacts(p, {
      goalId: g.id,
      bundles: bundles ?? (g.release !== undefined ? (g.bundles ?? []) : undefined),
      version: g.release !== undefined && g.release !== "next" ? g.release : undefined,
      files: r.files,
      changelog: r.changelog,
    });
  };
  const calibrationLine = (p: Project) => estimateLine(p.calibration(estimatesOf(p)));
  // Tasks linked to their commits and tests (gitFacts.ts): recorded as they finish, with one warning
  // line for a Task whose files still have changes not saved in git.
  const recordEvidence = (p: Project, finished: { task: Task; goal?: string; commits?: string[]; tests?: string }[]): string[] => {
    const s = readSettings(settingsFile, p.root).evidence;
    if (!s.record) return [];
    return finished.flatMap(({ task, goal, commits, tests }) => {
      if (task.status !== "done" && task.status !== "released") return [];
      // Said once per goal: later Tasks of a goal that is committed at the end stay quiet (complete_goal says it again).
      const warned = s.warnUncommitted && p.uncommittedWarned(task.id!, goal);
      const t = p.recordEvidence(task.id!, goal, { commits, tests });
      return s.warnUncommitted && t.uncommitted && !warned ? [`Warning: ${t.id} is done but its files have changes not saved in git. This is said once for each goal; the files still need saving before the goal is finished.`] : [];
    });
  };
  // Goals that wait on other goals (dependencies.ts): another project's goals are read, never changed.
  const goalLookup: GoalLookup = (wantedProject, goalId) => {
    try {
      const target = resolveProject(wantedProject, { registryFile });
      const other = new Project({ root: target.root, session: { id: "lookup", pid: process.pid }, clearStaleClaims: false });
      const g = other.roadmap().goal(goalId);
      return g ? { title: g.title, status: g.status } : undefined;
    } catch {
      return undefined;
    }
  };
  const unknownWaits = (p: Project, goalId: string) =>
    p
      .waitingOn(goalId, goalLookup)
      .filter((w) => w.state === "unknown")
      .map((w) => `Note: found no goal ${w.ref.raw}; it won't hold ${goalId} up.`);
  /** "waits on X (not finished)" for each open goal that still waits on another. */
  const goalWaits = (goals: Goal[]) =>
    new Map(
      goals
        .filter((g) => g.waitsOn?.length && g.status !== "done" && g.status !== "dropped")
        .flatMap((g) => {
          const text = waitsText(project.waitingOn(g.id, goalLookup));
          return text ? [[g.id, text] as const] : [];
        }),
    );
  // Recurring goals (routines.ts): due ones are added by get_status without asking, one line each.
  const routineLines = (p: Project): string[] => {
    try {
      if (!readSettings(settingsFile, p.root).routines.enabled) return [];
      return p.runRoutines().map((g) => `Routine ${g.fromRoutine} added goal ${g.id} "${g.title}" (${everyWords(p.roadmap().routine(g.fromRoutine!)?.every ?? "")}).`);
    } catch {
      return []; // a routine never fails the status
    }
  };
  const withNow = (text: string) => `${text}\n${nowLine(project.sessionStatus())}`;
  const { dashboard, registryFile } = options;
  project.history = (root) => readSettings(settingsFile, root).history;
  project.claims = (root) => readSettings(settingsFile, root).claims;
  // Archiving by itself pauses while the plan is synced between computers: the archive is not synced.
  project.archive = (root) => {
    const s = readSettings(settingsFile, root);
    return { ...s.archive, enabled: s.archive.enabled && !s.sync.enabled };
  };
  // The reminder about untried things to try: at most one line a day (untried.ts), by the project's clock.
  const remindOnce = oncePerDay(() => project.now());
  const untriedReminder = (): string | undefined => {
    try {
      const untried = project
        .roadmap()
        .goals.filter((g) => g.status !== "dropped")
        .flatMap((g) => project.plan(g.id).handTests.filter((h) => h.result === "pending").map((h) => ({ goal: g.id, at: h.added?.at })));
      const line = reminderLine(summarizeUntried(untried), project.now());
      const grown = backlogNudge(untried, project.now()) !== undefined;
      return remindOnce(
        line && grown
          ? `${line} The pile has grown: try them yourself now (save_hand_test with an id and a result), and tell the Developer the dashboard's Manual tests page can close the old ones in one go.`
          : line,
      );
    } catch {
      return undefined; // a reminder never fails the status
    }
  };
  // Manual tests waiting longer than the Settings say (settings.ts "handTests"): listed on every get_status
  // while the switch is on, so the AI tries them itself. Those that need the Developer are left out.
  const overdueReminder = (): string | undefined => {
    try {
      const { autoTry, afterDays } = readSettings(settingsFile, project.root).handTests;
      if (!autoTry) return undefined;
      return overdueLine(project.overdueHandTests(afterDays), afterDays, project.now());
    } catch {
      return undefined; // a reminder never fails the status
    }
  };
  // The risks list (risks.ts) is the AI's to keep: a project without one is nudged once per chat, and
  // serious risks nothing is reducing are named in get_status until a goal is linked or they change.
  let riskNudged = false;
  /** Whether a feature's tool is switched off in Settings (features.ts): nothing then suggests it to the AI. */
  const toolOff = (tool: string) => offNow().has(tool);
  const riskReminder = (): string | undefined => {
    if (toolOff("save_risk")) return undefined;
    try {
      const risks = project.risks();
      if (risks.length === 0) {
        if (riskNudged) return undefined;
        riskNudged = true;
        return "This project has no risks list yet: add the risks you notice as you work (what could go wrong, how likely, how bad, what would reduce it) with save_risk. Nobody has to ask.";
      }
      const goals = new Map(project.roadmap().goals.map((g) => [g.id, g.status]));
      const serious = unreducedSeriousRisks(risks, (id) => goals.get(id));
      return serious.length > 0
        ? `Serious risks nothing is reducing: ${serious.map((r) => `${r.id} ${r.title}`).join("; ")}. Link a goal that reduces each (save_risk with goals), plan one, or update the risk if it has changed.`
        : undefined;
    } catch {
      return undefined; // a reminder never fails the status
    }
  };
  // Milestones (milestones.ts) are the AI's to plan and keep: a project without any is nudged once per
  // chat, and get_status names the milestone being worked towards and how it stands against its plan.
  let milestoneNudged = false;
  const milestoneReminder = (): string | undefined => {
    if (toolOff("save_milestone")) return undefined;
    try {
      if (project.milestones().length === 0) {
        if (milestoneNudged) return undefined;
        milestoneNudged = true;
        return "This project has no milestones yet: once its direction is clear, plan 2 to 5 milestones above its goals (save_milestone with a title, why it matters, a target date and the goals under it). The plan as first made is kept and set beside what really happens, so plan them with care. Nobody has to ask.";
      }
      const now = currentMilestone(project.actualMilestones());
      return now ? `Milestone now: ${milestoneSaid(now)}.` : undefined;
    } catch {
      return undefined; // a reminder never fails the status
    }
  };
  /** After a goal is finished: the milestone it reached, if it was the last goal left under one. */
  const finishedGoalMilestone = (p: Project, goalId: string): string => {
    if (toolOff("save_milestone")) return "";
    try {
      const m = p.actualMilestones().find((x) => x.status === "open" && x.reached && x.goals.some((g) => g.id === goalId));
      return m ? ` Milestone ${m.id} ${m.title} is reached with this goal${m.driftDays !== undefined ? ` (${driftSaid(m.driftDays)} against its first plan)` : ""}.` : "";
    } catch {
      return "";
    }
  };
  /** After a goal is finished: the open risks linked to it, for the AI to mark reduced or closed. */
  const finishedGoalRisks = (p: Project, goalId: string): string => {
    if (toolOff("save_risk")) return "";
    try {
      return p
        .risks()
        .filter((r) => r.status === "open" && r.goals.includes(goalId))
        .map((r) => ` Risk ${r.id} ${r.title} is linked to this goal: now that it is finished, mark it reduced or closed with save_risk, or say why it is still open.`)
        .join("");
    } catch {
      return "";
    }
  };
  /** After a goal is finished: ask the AI to draft milestones and risks when the project has none in use. */
  const finishedGoalUpkeep = (p: Project): string => {
    try {
      const milestones = p.actualMilestones();
      const risks = p.risks();
      // a feature that is off counts as in use, so it is not asked for
      const [milesOff, risksOff] = [toolOff("save_milestone"), toolOff("save_risk")];
      return upkeepAtFinish({
        milestones: milesOff ? 1 : milestones.length,
        milestonesAhead: milesOff ? 1 : milestones.filter((m) => m.status === "open" && !m.reached).length,
        risks: risksOff ? 1 : risks.length,
        risksOpen: risksOff ? 1 : risks.filter((r) => r.status !== "closed").length,
      });
    } catch {
      return ""; // a nudge never fails the completion
    }
  };
  const planOf = (wanted: string | undefined): Project => {
    if (!wanted?.trim()) return project;
    const target = resolveProject(wanted, { registryFile });
    return sameFolder(target.root, project.root) ? project : project.elsewhere(target.root, options.folderUnknown?.() ? undefined : projectEntry(project.root).name);
  };
  // Answers are text alone: Claude Code shows the AI only structuredContent when an answer has it, so the
  // rules, warnings and the Developer's messages in the text would go unseen (test/toolHygiene.test.ts).
  // Every tool holds the plan it acts on while it reads and rewrites it (lock.ts), as one change in its history.
  // Every reply on this project's plan ends with anything new from the Developer (get_status puts it first).
  const respondIn = (wanted: string | undefined, body: (p: Project) => string) =>
    respond(() => {
      const p = planOf(wanted);
      return p.transaction(toolName.getStore() ?? "tool", () => {
        // Tasks follow local git by themselves (stepSync.ts); a failure here never fails the tool.
        let synced: string | undefined;
        if (p === project) {
          try {
            synced = project.syncWithGit(chatsHere());
          } catch {
            synced = undefined;
          }
        }
        const text = body(p);
        if (p !== project) return text;
        const news = takeNews();
        return [text, ...project.takeNotices(), ...(synced ? [synced] : []), ...news].join("\n");
      });
    });
  const nameOf = (p: Project) => projectEntry(p.root).name;
  // Working on another project from here (settings.ts anyFolder): claiming its goals and starting a plan in a folder.
  const NEEDS_ANY_FOLDER = "Working on another project from here is turned off in Settings (Work on other projects from any folder), so nothing was changed. Turn it on there, or do this from that project's own folder.";
  const requireAnyFolder = () => {
    if (!readSettings(settingsFile, project.root).anyFolder.enabled) throw new Error(NEEDS_ANY_FOLDER);
  };
  const awayOk = (p: Project) => {
    if (p !== project) requireAnyFolder();
  };
  // What a change to another project's plan answers with, instead of where this project's work stands.
  const doneIn = (p: Project, text: string) =>
    p === project ? withNow(text) : `${text}\nThat was in project ${nameOf(p)}${p.from ? `; it is marked there as updated from ${p.from}` : ""}.`;

  const ctx = {
    project, options, dashboard, registryFile, settingsFile, globalFile,
    status, withNow, doneIn, respondIn, planOf, nameOf, requireAnyFolder, awayOk, estimatesOf, releaseFor, calibrationLine,
    recordEvidence, goalLookup, unknownWaits, goalWaits, routineLines, chatsHere, helperContext, takeNews,
    untriedReminder, overdueReminder, riskReminder, milestoneReminder, finishedGoalMilestone, finishedGoalRisks, finishedGoalUpkeep,
    updateLine, syncLine,
  };
  registerCoreTools(server, ctx);
  registerFeatureTools(server, ctx);

  // Slash commands: Claude Code lists them in its / menu as /<server name>:status (MCP) and so on.

  const message = (text: string) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text } }] });

  server.registerPrompt(
    "status",
    { title: "Progressor status", description: "Where the work stands: the Goals, their Done whens, the current Tasks, any open Detour and what comes next." },
    () => {
      const text = project.transaction("status", status);
      // What get_status ends with and this text leaves out: where the dashboard is, and what waits for the Developer.
      const others = chatsHere().filter((c) => c.session !== project.session.id);
      const facts = [
        untriedReminder(),
        milestoneReminder(),
        updateLine(),
        syncLine(),
        others.length > 0 ? `Other chats in this project: ${others.length}` : undefined,
        `Project folder: ${project.root}`,
        dashboard?.url ? `Dashboard: ${dashboard.url}` : undefined,
        dashboard?.url && dashboard.notice ? `Dashboard note: ${dashboard.notice}` : undefined,
      ].filter((l): l is string => !!l);
      return message(statusPrompt(text, facts));
    },
  );

  server.registerPrompt(
    "plan",
    {
      title: "Plan a Goal",
      description: "Turn a piece of work into a Goal with a Done when and Tasks, agreed with you before anything is added.",
      argsSchema: {
        goal: z.string().optional().describe("What you want done, in plain words. Leave it empty to describe it in the chat, with links or code."),
      },
    },
    ({ goal }) => message(planPrompt(goal?.trim() || undefined)),
  );

  server.registerPrompt(
    "review",
    {
      title: "Review a Goal",
      description: "Go through a Goal's Tasks against its Done when, find what is missing, and reopen it with new Tasks if needed.",
      argsSchema: { goal: z.string().optional().describe("The Goal ID; the claimed Goal when left out.") },
    },
    ({ goal }) => message(reviewPrompt(project, goal?.trim() || undefined)),
  );

  server.registerPrompt(
    "setup",
    { title: "Set up this project", description: "Add Progressor's hooks, its notes in CLAUDE.md and AGENTS.md and a Roadmap to this folder." },
    () => message(setupPrompt(project.root, launchFor({ viaNpx: startedViaNpx(), viaUvx: startedViaUvx(), platform: process.platform, installed: installedProgram(process.env, process.platform), shared: sharedWanted(process.env), ...hubPort(process.env) }))),
  );

  server.registerPrompt(
    "next",
    { title: "Pick up the work", description: "Carry on where the plan left off: the open Detour, the Task in progress, or the next Task, claiming a Goal if needed." },
    () => message(project.transaction("next", () => nextPrompt(project.sessionStatus(), status()))),
  );

  server.registerPrompt(
    "dashboard",
    { title: "Open the dashboard", description: "The link to this project's dashboard, opened in a browser pane where the app has one." },
    async () => {
      await dashboard?.refresh().catch(() => undefined);
      return message(dashboardPrompt(dashboard?.url));
    },
  );

  return server;
}
