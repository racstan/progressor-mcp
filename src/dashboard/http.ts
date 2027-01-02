// The dashboard's web server: one address (localhost, port.ts) for every project that runs Progressor
// (ADR 0001). Whichever Progressor process holds the port is the hub: it serves the built UI and a
// JSON API for each project in the per-user registry or found in one of its Workspaces,
// reading that project's .progressor/
// markdown straight from disk, and pushes server-sent events when those files change. It binds to
// the loopback interface only. The Developer can change two things there, and nothing else: stop a
// running Progressor server, and mark a manual test on a Goal (ADR 0004).
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { type Origin, latestOrigin } from "../origin.js";
import { ownTexts } from "../ownText.js";
import { HAND_PRIORITIES, type Decision, type HandPriority, type HandResult, type HandTest, Message, Note, Question, TaskStatus } from "../planFile.js";
import type { Roadmap } from "../roadmap.js";
import type { McpSessions, McpTimings } from "./mcpSessions.js";
import { blockedOnTitles } from "../stuck.js";
import { type EstimateSettings, MAX_ATTACHMENT_BYTES, MAX_PICTURE_BYTES, MIN_SAMPLES, PROGRESSOR_DIR, PROJECT_TALK, Project, ROADMAP_FILE, type SessionOf, claimMayBeLive, processIsAlive } from "../project.js";
import { DEFAULT_EDITOR } from "./editor.js";
import { buildGoalGraph } from "./graph.js";
import { ownMemoryNow } from "../memoryUse.js";
import { type ServerRecord, defaultServersDir, listServers, requestStop, sessionOfProcess } from "../servers.js";
import { type SearchableProject, SearchIndex, compactProject, search } from "./search.js";
import {
  forgetMissingProjects,
  listProjects,
  type ProjectEntry,
  type WorkspaceEntry,
  addWorkspace,
  defaultRegistryFile,
  listWorkspaces,
  pathKey,
  projectEntry,
  registerProject,
} from "./registry.js";
import { answerTooBig, dashboardToken, isCrossSite, isFromDashboardPage, json, markFromNetwork, networkOrigin, readBody, readBytes } from "./respond.js";
import { PairGuard, deviceCookieHeader, isPaired, lanAddresses, networkHostAllowed, sameCode, sameKey, signInPage } from "./network.js";
import { type HubContext, type PortControl, featureRoutes, runFeatureRoute } from "./routes.js";
import { TailscaleWatch } from "./tailscale.js";
import { homedir, hostname } from "node:os";
import { runRoutinesIn } from "./routes/routines.js";
import { buildInsights } from "./routes/insights.js";
import { insightsFileFor, maybeSendInsights, noteApps } from "../insights.js";
import { appFor } from "../apps.js";
import { peopleList, waitingOnOthersLines } from "./routes/others.js";
import { type MilestoneView, milestoneViews } from "./routes/milestones.js";
import { seriousRiskLines } from "./routes/risks.js";
import { failedCheckLines, refreshProjectCi } from "./routes/ci.js";
import type { CiDeps } from "../ci.js";
import { type FetchFn, lookAtProject, sendNew } from "../ntfy.js";
import { type Look, eventsBetween } from "../events.js";
import { sendWebhooks } from "../webhooks.js";
import { readSettings, settingsFileFor, writeSettings } from "../settings.js";
import { forDeveloper, summarizeUntried } from "../untried.js";
import { globalFileFor, readGlobal } from "../globalRules.js";
import type { GoalLookup } from "../dependencies.js";
import { POLL_MS, type ProjectWatch, opensProject, watchLive, watchProject } from "./watch.js";
import { defaultPlansDir } from "../sync/connect.js";
import { projectFolders } from "../sync/find.js";
import { defaultLinksFile } from "../sync/identity.js";
import { syncView } from "./routes/sync.js";
import { type Background, startBackgroundSync } from "../sync/run.js";
import { WorkspaceScans, allProjects } from "./workspace.js";
import { calibration, combineStats, projectStats } from "../stats.js";
import type { Prices } from "../cost.js";
import { costPrices, costView } from "./routes/cost.js";
import { catchUpCost, catchUpNext } from "../costCatchUp.js";
import { type StatsRange, insights as rangeInsights, parseRange } from "../statsInsights.js";
import { type RevealRunner, insideProject, revealCommand, runReveal } from "./reveal.js";
import { DEFAULT_PORT, keptPort, savePort } from "../port.js";
import { type Places, moveAddresses, otherUses } from "../addresses.js";
import { CLI_PATH, VERSION } from "../paths.js";
import { collectWhenQuiet, growthGuard } from "../gcTrim.js";

// Not `import ... from "node:http"`: an ES import builds the module's whole namespace, which loads Node's
// fetch and WebSocket code, about 7 MB more in the one shared process (memory rule s11, test/mcpTransport.test.ts).
const { createServer: plainServer } = createRequire(import.meta.url)("node:http") as typeof import("node:http");

/**
 * Idle connections stay open this long. Node's default (5 s) is shorter than the keep-alive of AI apps'
 * HTTP clients, which then reuse a socket the server is just closing and fail the call with ECONNRESET.
 */
export const KEEP_ALIVE_MS = 65_000;

/** An HTTP server that keeps idle connections open long enough for AI apps' clients (KEEP_ALIVE_MS). */
export function createServer(): Server {
  const s = plainServer();
  s.keepAliveTimeout = KEEP_ALIVE_MS;
  s.headersTimeout = KEEP_ALIVE_MS + 1_000;
  return s;
}

export { DEFAULT_PORT };
/** The loopback address this process uses to reach a dashboard (its own or another Progressor's). */
const HOST = "127.0.0.1";

/**
 * The address the dashboard listens on: loopback, unless PROGRESSOR_HOST names another, such as
 * 0.0.0.0 in the Docker image, where the page must be reachable from outside the container.
 * Requests still have to be addressed to localhost (isLocalHost), so this does not open it to
 * other web pages.
 */
export function dashboardHost(env: Record<string, string | undefined> = process.env): string {
  return env.PROGRESSOR_HOST?.trim() || HOST;
}
/** Bumped when the hub's API changes, so a hub from an older version is not shared. */
const HUB_VERSION = 11;

export interface DashboardOptions {
  /** This Session's project; it is added to the registry. Absent when only a Workspace is opened. */
  project?: Project;
  /** A folder to remember as a Workspace and open the dashboard on. */
  workspace?: string;
  /** The registry of projects; `~/.progressor/projects.json` unless set (see registry.ts). */
  registryFile?: string;
  /** The port to try first (PROGRESSOR_PORT); the one kept on this computer (port.ts) unless set. The next ones are tried when it is taken by something else. */
  port?: number;
  /** Also answer on the other ports this computer's AI apps and projects name (addresses.ts). */
  oldAddresses?: boolean;
  /** Folder of the built UI. */
  uiDir?: string;
  /** Editor name or URL template for "Open in file" (see editor.ts). */
  editor?: string;
  /** How many ports to try before giving up. */
  attempts?: number;
  /** The address to listen on; dashboardHost() (PROGRESSOR_HOST, else loopback) unless set. */
  host?: string;
  /** How often the hub re-reads the registry, for projects it was not told about. */
  rescanMs?: number;
  /** How often a project not in use (no AI chat, page not open) is checked for plan changes; 2 s unless set. */
  pollMs?: number;
  /** How long a Workspace's scan for projects is reused before the folder is scanned again. */
  workspaceScanMs?: number;
  /** While another process serves the dashboard, how often to check it is still there and take over if not. */
  hubCheckMs?: number;
  /** Opens the file manager for "Show in folder"; tests pass their own (reveal.ts). */
  reveal?: RevealRunner;
  /** The settings file (settings.ts); `settings.json` next to the registry unless set. */
  settingsFile?: string;
  /** Stands in for the network when the hub sends phone notifications (tests). */
  ntfyFetch?: FetchFn;
  /** Stands in for git, gh and the network when pull requests and CI checks are asked for (tests; ci.ts). */
  ciDeps?: CiDeps;
  /** Where Claude Code keeps the user's own settings, for telling whether hooks are set up (tests); the home folder unless set. */
  claudeHome?: string;
  /** Called after this process stopped serving because a newer Progressor took the port over (daemon.ts). */
  onStepDown?: () => void;
  /**
   * This is the background dashboard (daemonCommand.ts): it takes the serving over from an AI
   * session's process of the same version, which goes on sharing it, and never hands it to another.
   */
  background?: boolean;
  /** This computer's network addresses, for the dashboard on the network (network.ts); tests pass their own. */
  networkAddresses?: () => string[];
  /** This computer on Tailscale, read now and then (tailscale.ts); tests pass one with a stand-in tailscale program. */
  tailscale?: TailscaleWatch;
  /** How long AI chats connected over HTTP (/mcp) stay without a word; tests shorten it (mcpSessions.ts). */
  mcp?: McpTimings;
}

export interface Dashboard {
  /** Where the Developer opens this Session's project on the dashboard. */
  readonly url: string;
  /** "serving" when this process is the hub, "shared" when another Progressor process is. */
  readonly role: "serving" | "shared";
  /** The port the dashboard is on. */
  readonly port: number;
  /** Why the dashboard is not on the port asked for, when an older Progressor still holds it. */
  readonly notice: string | undefined;
  readonly project: ProjectEntry | undefined;
  /** If the hub has gone, become the hub. */
  refresh(): Promise<void>;
  close(): Promise<void>;
  /**
   * After close: resolves once a plan-sync round that was still running has finished, and with it the git
   * processes it started. close() does not wait for it, so a round on a slow network never holds the
   * process up; a test waits for it before removing the folders the round works in.
   */
  syncIdle(): Promise<void>;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

/**
 * What a device that is not signed in may still read: the manifest and its icons, which browsers fetch
 * without the sign-in cookie. Exact paths only, since a file not found falls back to the page and its token.
 */
const OPEN_FILES = new Set(["/manifest.webmanifest", "/favicon.png", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png", "/icons/apple-touch-icon.png"]);

export { VERSION };
/** This Progressor's command line program, so an older background dashboard can move to it (daemon.ts). */
const CLI = CLI_PATH;

/** What the overview and the roadmap take from one Goal's Plan File (dashboardApi's planFacts). */
interface PlanFacts {
  counts: Record<TaskStatus, number>;
  currentStep: string | undefined;
  oldestWaiting: string | undefined;
  /** The tries not yet marked, with the Goal they belong to. */
  pendingTests: (HandTest & { goal: string; id: string; at: string | undefined })[];
  /** The latest change an AI chat in another project made to a Task, decision or note. */
  origin: Origin | undefined;
}
const TASK_STATES: TaskStatus[] = ["pending", "in progress", "waiting on someone", "with a helper", "waiting on you", "checked", "done", "released", "dropped"];

/**
 * The JSON views of one project. Each call re-reads the markdown, which is the source of truth.
 * `sessionOf` names the Session a running process has announced, to spot a Claim whose pid was reused.
 */
export function dashboardApi(
  project: Project,
  sessionOf?: SessionOf,
  estimates: () => EstimateSettings = () => ({ learn: false, window: 20 }),
  lookup?: GoalLookup,
  prices?: () => Prices,
  /** Settings' auto-try: tests the AI can still try stay off what a goal needs from the Developer. */
  handTestSettings: () => { autoTry: boolean; afterDays: number } = () => ({ autoTry: false, afterDays: 3 }),
) {
  const roadmapFile = `${PROGRESSOR_DIR}/${ROADMAP_FILE}`;
  /**
   * What the dashboard needs from a Goal's Plan File, kept until the file changes (its size or modified
   * time): the overview, the roadmap and Home read every Goal of a project, and parsing them all each
   * time made 10 MB of garbage for a project with 200 Goals (memory rule s11).
   */
  const kept = new Map<string, { key: string; facts: PlanFacts }>();
  const planFacts = (goalId: string): PlanFacts => {
    const st = statSync(join(project.root, project.planFilePath(goalId)), { throwIfNoEntry: false });
    const key = st?.isFile() ? `${st.mtimeMs}:${st.size}` : undefined;
    const hit = key ? kept.get(goalId) : undefined;
    if (hit && hit.key === key) return hit.facts;
    const plan = project.plan(goalId);
    const counts = Object.fromEntries(TASK_STATES.map((state) => [state, 0])) as Record<TaskStatus, number>;
    for (const t of plan.tasks) counts[t.status]++;
    const facts: PlanFacts = {
      counts,
      currentStep: plan.tasks.find((t) => t.status === "in progress")?.title,
      oldestWaiting: plan.tasks
        .filter((t) => t.status === "waiting on you" && t.waitingSince)
        .map((t) => t.waitingSince!.at)
        .sort((a, b) => Date.parse(a) - Date.parse(b))[0],
      pendingTests: plan.handTests.filter((h) => h.result === "pending").map((h) => ({ ...h, goal: goalId, id: h.id ?? "", at: h.added?.at })),
      origin: latestOrigin([...plan.tasks, ...plan.decisions, ...plan.notes].map((i) => i.updatedFrom)),
    };
    if (key) kept.set(goalId, { key, facts });
    else kept.delete(goalId);
    return facts;
  };
  // `roadmap` is passed in when the caller already read it, so a list of goals reads it once, not once per goal.
  const goalSummary = (goalId: string, roadmap: Roadmap = project.roadmap(), tests = handTestSettings()) => {
    const goal = roadmap.goal(goalId);
    if (!goal) return undefined;
    let done = 0;
    let total = 0;
    // How many of the Goal's Tasks are in each state.
    const counts: Record<TaskStatus, number> = {
      pending: 0,
      "in progress": 0,
      "waiting on someone": 0,
      "with a helper": 0,
      "waiting on you": 0,
      checked: 0,
      done: 0,
      released: 0,
      dropped: 0,
    };
    // The latest change an AI chat in another project made to the Goal, its Tasks, decisions or notes.
    let fromElsewhere: Origin | undefined = goal.updatedFrom;
    let openQuestions = 0;
    let untriedTests = 0;
    let oldestUntried: string | undefined;
    // When the oldest Task waiting on the Developer began to wait, for the Stuck page.
    let oldestWaiting: string | undefined;
    // The Task the AI is on, for "Now: ..." on Home.
    let currentStep: string | undefined;
    try {
      const facts = planFacts(goalId);
      for (const state of Object.keys(counts) as TaskStatus[]) counts[state] = facts.counts[state];
      currentStep = facts.currentStep;
      oldestWaiting = facts.oldestWaiting;
      // Only the ones waiting on the Developer: those needing them, and those the AI has left too long.
      const untried = forDeveloper(facts.pendingTests, tests, project.now());
      untriedTests = untried.length;
      oldestUntried = summarizeUntried(untried.map((h) => ({ goal: goalId, at: h.added?.at }))).oldestAt;
      openQuestions = project.openQuestions(goalId);
      fromElsewhere = latestOrigin([goal.updatedFrom, facts.origin]);
      done = counts.done + counts.released;
      total = Object.values(counts).reduce((a, b) => a + b, 0) - counts.dropped;
    } catch {
      // A Goal whose Plan File is missing or unreadable still shows, with no progress.
    }
    // When the plan last changed, for "last update 2 min ago": the Plan File, else the Roadmap.
    const changed = (file: string) => {
      try {
        return statSync(join(project.root, file)).mtimeMs;
      } catch {
        return undefined;
      }
    };
    const planFile = project.planFilePath(goalId);
    // A Goal with a Task waiting on the Developer, a question for them or something to try by hand waits on them.
    const waitingSteps = counts["waiting on you"];
    const waitingOnYou = waitingSteps > 0 || openQuestions > 0 || untriedTests > 0;
    // The goals it waits on (dependencies.ts): blocked while one of them is not finished.
    const waiting = goal.waitsOn?.length ? project.waitingOn(goalId, lookup).map((w) => ({ raw: w.ref.raw, state: w.state, ...(w.title ? { title: w.title } : {}), ...(w.ref.project ? {} : { here: w.ref.goal }) })) : [];
    const blocked = waiting.some((w) => w.state === "open");
    // Held by a chat that has closed: the Claim's process is gone (the next Session clears it).
    const staleClaim = !!goal.claim && goal.status === "active" && !claimMayBeLive(goal.claim, { isAlive: processIsAlive, sessionOf });
    return { ...goal, planFile, done, total, counts, waitingOnYou, openQuestions, untriedTests, ...(oldestUntried ? { oldestUntried } : {}), ...(oldestWaiting ? { oldestWaiting } : {}), ...(currentStep ? { currentStep } : {}), waitingSteps, updatedAt: changed(planFile) ?? changed(roadmapFile), fromElsewhere, waiting, blocked, staleClaim };
  };
  return {
    /** Only the goals' summaries, for the overview of every project: none of the rest of the roadmap view. */
    goals: () => {
      const roadmap = project.roadmap();
      const tests = handTestSettings();
      return roadmap.goals.map((g) => goalSummary(g.id, roadmap, tests)!);
    },
    roadmap: () => {
      const roadmap = project.roadmap();
      const tests = handTestSettings();
      const projectTalkMessages = (): Message[] => {
        try {
          return project.talk(PROJECT_TALK).messages;
        } catch {
          return [];
        }
      };
      return {
        root: project.root,
        file: roadmapFile,
        goals: roadmap.goals.map((g) => goalSummary(g.id, roadmap, tests)!),
        sessions: roadmap.goals
          .filter((g) => g.claim && g.status === "active")
          .map((g) => {
            const { session, pid } = g.claim!;
            // A Claim whose process has died, or now runs another Session, is stale: the next Session
            // to read the plan clears it. The dashboard only shows what the files say.
            return { session, pid, goal: g.id, running: claimMayBeLive(g.claim!, { isAlive: processIsAlive, sessionOf }) };
          }),
        ideas: roadmap.ideas,
        standingInstructions: roadmap.standingInstructions,
        context: project.context(),
        // The Developer's ideas (wishlist.ts), which they edit on the Ideas page.
        wishes: project.wishes(),
        // Serious risks nothing is reducing, for Inbox (risks.ts); the Risks page has the whole list.
        seriousRisks: seriousRiskLines(project),
        // Tasks waiting on someone other than the Developer, and the people file (people.ts).
        waitingOnOthers: waitingOnOthersLines(project),
        people: peopleList(project),
        // What runs now, what comes next and when each open Goal should be done (schedule.ts).
        schedule: project.schedule(estimates()),
        // Shared resources in use right now (resources.ts); runtime state, not part of the plan.
        resources: project.resources(sessionOf).list(),
        // The Developer's messages to the whole project and the AI's replies (talk/_project.md).
        projectTalk: { messages: projectTalkMessages() },
      };
    },
    /** `projectId` is the project's ID on the dashboard, which a picture's address needs. */
    goal: (goalId: string, projectId = "") => {
      const goal = goalSummary(goalId);
      if (!goal) return undefined;
      const plan = project.plan(goalId);
      const decisions: Decision[] = plan.decisions;
      const notes: Note[] = plan.notes;
      const handTests: HandTest[] = plan.handTests;
      const talk = project.talk(goalId);
      const messages: Message[] = talk.messages;
      const questions: Question[] = talk.questions;
      // Each picture comes with the address the page loads it from (served by the hub below); the
      // time it was added is in it, so a new picture that reuses a removed one's name is not cached.
      const pictures = project.pictures(goalId).map((p) => ({ ...p, url: `/api/projects/${encodeURIComponent(projectId)}/goals/${encodeURIComponent(goalId)}/pictures/${encodeURIComponent(p.file)}?v=${encodeURIComponent(p.addedAt)}` }));
      // A hotfix's bug report, word for word (planFile.ts).
      const report = goal.hotfix ? plan.report : undefined;
      // Where a Task's commits can be seen online; git is only asked when some Task has commits.
      const commitLink = plan.tasks.some((t) => t.commits?.length) ? project.commitLink() : undefined;
      return { goal, graph: buildGoalGraph(plan), decisions, notes, handTests, messages, questions, pictures, ...(report ? { report } : {}), ...(commitLink ? { commitLink } : {}) };
    },
    item: (ref: string) => project.getItem(ref),
    /** Statistics over every goal's Tasks and Detours (stats.ts); a goal whose plan cannot be read counts as empty. */
    stats: (range: StatsRange = 30) => {
      catchUpCost(project); // chats no hook counted (costCatchUp.ts)
      const goals = project.roadmap().goals.map((g) => {
        try {
          const plan = project.plan(g.id);
          return { id: g.id, title: g.title, status: g.status, tasks: plan.tasks, detours: plan.detours };
        } catch {
          return { id: g.id, title: g.title, status: g.status, tasks: [], detours: [] };
        }
      });
      const { learn, window } = estimates();
      // How far the estimates have run off, with or without the setting that adjusts the schedule by it.
      const looked = calibration(goals, new Date(), { window, min: MIN_SAMPLES });
      const now = new Date();
      const activity = project.activity();
      // Tokens for each day (the cost book keeps them from the version that added them, and reads older days back from the chats once).
      let tokensPerDay: Record<string, number> | undefined;
      try {
        tokensPerDay = project.dailyTokens();
      } catch {
        tokensPerDay = undefined;
      }
      // Tokens the hooks counted, all time (the book keeps no dates); none until some were counted.
      let cost: { tokens: number; money?: number } | undefined;
      try {
        const view = costView(project.costBook(), prices?.() ?? { input: 0, output: 0 });
        const lines = [...Object.values(view.goals), view.other];
        const tokens = lines.reduce((n, l) => n + l.tokens, 0);
        if (tokens > 0) cost = { tokens, ...(view.priced ? { money: lines.reduce((n, l) => n + (l.money ?? 0), 0) } : {}) };
      } catch {
        cost = undefined;
      }
      return {
        ...projectStats(goals, now, activity),
        estimates: { learn, window, factor: looked.factor, samples: looked.samples },
        insights: rangeInsights(goals, now, activity, range, tokensPerDay),
        ...(cost ? { cost } : {}),
      };
    },
  };
}

/** What the Developer may send as a mark: a result, or "clear" to undo it. */
const MARKS: Record<string, HandResult> = { works: "works", "doesn't work": "doesn't work", "won't test": "won't test", clear: "pending" };
/** A mark is a few words and a short note, so a bigger body is refused unread. */
const MAX_MARK_BODY = 4096;
/** A message is at most MAX_MESSAGE characters, which JSON can make a few times bigger. */
const MAX_TALK_BODY = 16_384;
/** A hook's JSON from Claude Code: the prompt is in it, which can be long. */
const MAX_HOOK_BODY = 4 * 1_048_576;
/** The hooks Claude Code may post (init.ts), by the name in the address, with the event name its answer gives. */
const HOOK_EVENTS: Record<string, string> = { "session-start": "SessionStart", prompt: "UserPromptSubmit", stop: "Stop", "session-end": "SessionEnd" };
/** An idea has no length limit, so what is sent for one may be large (this is only a guard against runaway requests). */
const MAX_WISH_BODY = 8 * 1024 * 1024;
/** How much of a long idea is quoted to the AI in the message that tells it of the idea. */
const WISH_QUOTE = 200;
/** How many files may be on their way in at once; more are told to wait. */
const MAX_UPLOADS_AT_ONCE = 3;

/** What a change to the project notes is called in the plan's history. */
function notesLabel(action: string): string {
  if (action === "context") return "Changed the Project context";
  if (action === "rules") return "Added a rule";
  if (action === "hotfixes") return "Reported a bug";
  if (action === "wishes") return "Added an idea";
  if (/^rules\/[^/]+\/delete$/.test(action)) return "Removed a rule";
  if (action.startsWith("rules/")) return "Changed a rule";
  if (/^wishes\/[^/]+\/attachments\//.test(action)) return "Took a file off an idea";
  if (/^wishes\/[^/]+\/delete$/.test(action)) return "Removed an idea";
  return "Changed an idea";
}

/** Only answer requests addressed to the loopback host, so other web pages cannot read the record through DNS rebinding. */
function isLocalHost(req: IncomingMessage): boolean {
  const host = (req.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

/** The sign-in page for a device on the network that is not signed in (network.ts). */
function signIn(res: ServerResponse, status: number, error?: string): void {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(signInPage({ error }));
}

/** Which build of the page is served, from its script's time and size; an open page compares it with the one it was opened with. */
function uiBuild(uiDir: string | undefined): string | undefined {
  if (!uiDir) return undefined;
  try {
    const s = statSync(join(uiDir, "app.js"));
    return `${Math.round(s.mtimeMs)}-${s.size}`;
  } catch {
    return undefined;
  }
}

function serveStatic(res: ServerResponse, uiDir: string | undefined, path: string): void {
  if (!uiDir || !existsSync(join(uiDir, "index.html"))) {
    res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
    res.end("The dashboard UI is not built. Run `npm run build`.");
    return;
  }
  const base = resolve(uiDir);
  let file = resolve(base, `.${normalize(decodeURIComponent(path))}`);
  if (!file.startsWith(base + sep) || !existsSync(file) || !statSync(file).isFile()) file = join(base, "index.html");
  const type = MIME[extname(file)] ?? "application/octet-stream";
  if (extname(file) === ".html") {
    // The page gets this dashboard's token, which it sends back with every change (respond.ts).
    const page = readFileSync(file, "utf8").replace("</head>", `<meta name="progressor-token" content="${dashboardToken}">\n</head>`);
    res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
    res.end(page);
    return;
  }
  res.writeHead(200, { "content-type": type, "cache-control": "no-cache" });
  res.end(readFileSync(file));
}

/** Sends a stored picture or recording, with Range support so a video can be skipped through. */
function servePicture(req: IncomingMessage, res: ServerResponse, file: { path: string; mime: string; download?: string }): void {
  const size = statSync(file.path).size;
  const headers = {
    "content-type": file.mime,
    "x-content-type-options": "nosniff",
    "cache-control": "no-cache",
    "accept-ranges": "bytes",
    ...(file.download ? { "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.download)}` } : {}),
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ""));
  let start = 0;
  let end = size - 1;
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    } else {
      start = Math.max(0, size - Number(range[2]));
    }
    if (start > end || start >= size) {
      res.writeHead(416, { ...headers, "content-range": `bytes */${size}` });
      res.end();
      return;
    }
    res.writeHead(206, { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 });
  } else res.writeHead(200, { ...headers, "content-length": size });
  if (req.method === "HEAD") return void res.end();
  sendBytes(res, file.path, start, end);
}

/**
 * Sends bytes start to end of a file, 64 KB at a time as the connection takes them. It reads them
 * synchronously: a read stream would wake libuv's worker thread, whose 8 MB stack Windows commits for
 * good (memory rule s11).
 */
function sendBytes(res: ServerResponse, path: string, start: number, end: number): void {
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
  } catch {
    return void res.destroy();
  }
  const close = () => {
    if (fd !== undefined) closeSync(fd);
    fd = undefined;
  };
  res.on("close", close);
  const chunk = Buffer.allocUnsafe(64 * 1024);
  let at = start;
  const pump = (): void => {
    try {
      while (at <= end && fd !== undefined) {
        const n = readSync(fd, chunk, 0, Math.min(chunk.length, end - at + 1), at);
        if (n === 0) break;
        at += n;
        if (!res.write(Buffer.from(chunk.subarray(0, n)))) return void res.once("drain", pump);
      }
      close();
      res.end();
    } catch {
      close();
      res.destroy();
    }
  };
  pump();
}

/** The hub: serves every registered project, and watches each one's .progressor/ folder. */
/** How often the hub looks for due routines. */
const ROUTINES_EVERY_MS = 60_000;

/** How often the hub looks whether the weekly usage insights are due (insights.ts). */
const INSIGHTS_EVERY_MS = 60 * 60_000;

/** How long Home's answers for a project are kept while its plan does not change (Hub.cachedFor). */
const CACHE_MS = 2 * 60_000;
/** When the hub starts working out Home's answers ahead of the first visit (Hub.warm). */
const WARM_AFTER_MS = 300;
/** How long the dashboard is quiet before the hub collects garbage (gcTrim.ts). */
const QUIET_GC_MS = 1500;
/** How much the heap may grow between two collections while the hub works through projects or requests. */
const GROWTH_GC_BYTES = 3 * 1024 * 1024;
/** A change only to the token book the hooks keep (cost.ts), which Home does not show. */
const onlyCounting = (file: string) => file === "cost" || file.startsWith("cost/");

/** Lets go of Home's answers too old for cachedFor to use again, so a project not looked at keeps none (memory rule s11). */
export function dropStaleAnswers(answers: Map<string, { at: number }>, now: number, maxMs = CACHE_MS, keep: (key: string) => boolean = () => false): void {
  for (const [key, a] of answers) if (now - a.at >= maxMs && !keep(key)) answers.delete(key);
}

/** The answers Home shows when it opens. They are small and kept however old, so Home never waits for every project to be read. */
export const homeAnswer = (key: string): boolean => /^(?:overview|milestones|stats:30):/.test(key);

/**
 * Which pages may show the dashboard inside their own: none but itself and an editor's built-in browser
 * (VS Code and Cursor), so no website can put it under a trick button.
 */
const FRAMES = "frame-ancestors 'self' vscode-webview: vscode-file:";

class Hub {
  private readonly clients = new Set<ServerResponse>();
  private readonly projects = new Map<string, { api: ReturnType<typeof dashboardApi>; project: Project; watch: ProjectWatch }>();
  /** When each project's page on the dashboard last asked for something, so it is watched live while open (watch.ts). */
  private readonly viewedAt = new Map<string, number>();
  private readonly timer: NodeJS.Timeout;
  private readonly scans: WorkspaceScans;
  private entries: ProjectEntry[] = [];
  /** The port this hub serves on, for the links in phone notifications. */
  port = DEFAULT_PORT;
  /** Changing the port, and what still uses another one (routes/port.ts); set by startDashboard. */
  ports: PortControl | undefined;
  /** Whether this is the background dashboard (daemonCommand.ts). */
  background = false;
  /** The network addresses the dashboard is open on now, when it is on the network (network.ts). */
  networkAddresses: string[] = [];
  /** This computer on Tailscale: its .ts.net name and whether tailscale serve passes HTTPS on (tailscale.ts). */
  tailscale?: TailscaleWatch;
  /** Called when a settings change was saved from the dashboard, so the network listeners follow it. */
  onSettings: (() => void) | undefined;
  /** Where Claude Code keeps the user's own settings, when not the home folder (tests). */
  claudeHome: string | undefined;
  /** Wrong sign-in codes, by the address of the device that typed them. */
  private readonly pairGuard = new PairGuard();
  /**
   * Each project's plan version, moved on when its plan files change (watchProgress), and Home's
   * answers worked out from it (overview, statistics). Worked out again only for a project whose plan
   * changed, or after CACHE_MS for what depends on the time (live chats, how long ago): working every
   * project out on every change kept the hub busy for seconds at a time, and clicks such as Remove
   * waited behind it.
   */
  private readonly planVersion = new Map<string, number>();
  private readonly answers = new Map<string, { version: number; at: number; value: unknown }>();
  private cachedFor<T>(kind: string, projectId: string, compute: () => T): T {
    const key = `${kind}:${projectId}`;
    const version = this.planVersion.get(projectId) ?? 0;
    const hit = this.answers.get(key);
    if (hit && hit.version === version) {
      if (Date.now() - hit.at < CACHE_MS) return hit.value as T;
      // Only old (how long ago, live chats): given as it is now, and worked out again once this is answered.
      if (homeAnswer(key)) {
        this.oldAnswers.set(key, () => this.answerAgain(key, projectId, compute));
        this.catchUp();
        return hit.value as T;
      }
    }
    const value = compute();
    this.answers.set(key, { version, at: Date.now(), value: ownTexts(value) }); // kept: not with the plan files its titles came from
    return value;
  }
  /** Work put off until the request that asked for it is answered, by what it is for (catchUp). */
  private readonly oldAnswers = new Map<string, () => void>();
  private catchingUp = false;
  /** A project whose answer came out different while catching up: open pages are told once, at the end. */
  private caughtUp: string | undefined;
  /** Works through oldAnswers one at a time, so a click that comes meanwhile is answered in between. */
  private catchUp(): void {
    if (this.catchingUp) return;
    this.catchingUp = true;
    const next = () => {
      const [first] = this.oldAnswers;
      if (this.closed || !first) {
        this.catchingUp = false;
        if (!this.closed && this.caughtUp !== undefined) this.send("change", { project: this.caughtUp, files: [] });
        this.caughtUp = undefined;
        return;
      }
      this.oldAnswers.delete(first[0]);
      try {
        first[1]();
      } catch {
        // a plan that cannot be read is left for the visit itself to say so
      }
      this.growth.check();
      setImmediate(next);
    };
    setTimeout(next, 20).unref();
  }

  /** Works out an old answer again, and notes when it came out different (caughtUp). */
  private answerAgain(key: string, projectId: string, compute: () => unknown): void {
    if (!this.projects.has(projectId)) return;
    const before = JSON.stringify(this.answers.get(key)?.value);
    const version = this.planVersion.get(projectId) ?? 0;
    const value = compute();
    this.answers.set(key, { version, at: Date.now(), value: ownTexts(value) }); // kept: not with the plan files its titles came from
    if (JSON.stringify(value) !== before) this.caughtUp = projectId;
  }

  private look: Look | undefined;
  /** Projects whose plan changed since the last look: only they are looked at again. */
  private readonly lookStale = new Set<string>();
  private readonly planSync: Background;
  /** AI chats connected over HTTP (mcpSessions.ts), loaded with the first one. */
  private mcpSessions: Promise<McpSessions> | undefined;
  /** How long those chats stay without a word (tests shorten it). */
  mcpTimings: McpTimings | undefined;
  private lookTimer: NodeJS.Timeout | undefined;

  constructor(
    private readonly registryFile: string,
    private readonly uiDir: string | undefined,
    private readonly editor: string,
    rescanMs: number,
    workspaceScanMs: number,
    private readonly serversDir: string,
    /** Called once a newer Progressor, or the background dashboard, has asked this hub to hand the port over. */
    private readonly onStepDown: (toBackground: boolean) => void,
    /** Opens the file manager for "Show in folder". */
    private readonly reveal: RevealRunner = runReveal,
    /** The settings for how Progressor works (settings.ts). */
    private readonly settingsFile: string = settingsFileFor(registryFile),
    private readonly ntfyFetch?: FetchFn,
    private readonly ciDeps?: CiDeps,
    /** How often a project not in use is checked for plan changes (watch.ts). */
    private readonly pollMs: number = POLL_MS,
  ) {
    // a Workspace scanned again in the background that holds other projects now updates the list
    this.scans = new WorkspaceScans({ maxAgeMs: workspaceScanMs, onFresh: () => this.sync() });
    this.sync();
    this.look = this.lookNow();
    // Plan sync (sync/run.js): does nothing until `progressor-mcp sync connect` has turned it on.
    this.planSync = startBackgroundSync({
      settingsFile: this.settingsFile,
      plansDir: defaultPlansDir(this.registryFile),
      linksFile: defaultLinksFile(this.registryFile),
      globalFile: globalFileFor(this.registryFile),
      projects: () => this.entries.map((e) => e.root),
      find: () => this.folders(),
      onFound: (root) => void registerProject(root, this.registryFile),
      onStart: () => this.send("sync", syncView(this.settingsFile, this.registryFile, true, true)),
      onRound: () => this.send("sync", syncView(this.settingsFile, this.registryFile, false, true)),
    });
    this.timer = setInterval(() => {
      this.sync();
      this.followUse();
      this.runRoutines();
      this.sendInsights();
      this.countChats();
      dropStaleAnswers(this.answers, Date.now(), CACHE_MS, homeAnswer);
    }, rescanMs);
    this.timer.unref();
    // Home's answers, worked out ahead of the first visit (warm): one project at a time, so a click
    // that comes meanwhile is answered between two projects. After WARM_AFTER_MS, since each
    // project's watcher reports a change as it starts (watch.ts), which would make them old at once.
    this.warmTimer = setTimeout(() => this.warm(), WARM_AFTER_MS);
    this.warmTimer.unref();
  }

  private warmTimer: NodeJS.Timeout | undefined;
  private closed = false;
  /** Works out Home's answers (overview, statistics, milestones) for each project in turn, in the background. */
  private warm(): void {
    const ids = this.entries.map((e) => e.id);
    const next = (i: number) => {
      if (this.closed) return;
      if (i >= ids.length) return this.quiet.touch(); // what working them out left behind is collected once
      const entry = this.entries.find((e) => e.id === ids[i]);
      try {
        if (entry) {
          const live = this.projects.get(entry.id)?.project;
          if (live) refreshProjectCi(live, entry.id, this.hubContext());
          this.cachedFor("overview", entry.id, () => this.projectOverview(entry));
          // Switched off under Features (features.ts): no statistics worked out in the background.
          if (readSettings(this.settingsFile, entry.root).features.statistics !== false) this.statsOf(entry);
          this.milestonesOf(entry);
        }
      } catch {
        // a plan that cannot be read is left for the visit itself to say so
      }
      this.growth.check();
      setImmediate(() => next(i + 1));
    };
    next(0);
  }

  /** Whether a project is in use now (an AI chat runs in it, or its page was open lately), so watched live. */
  private inUse(entry: ProjectEntry, records: readonly ServerRecord[]): boolean {
    return watchLive(entry.root, { records, viewedAt: this.viewedAt.get(entry.id), now: Date.now() });
  }

  /** Watches the projects in use live and only checks the others, as chats start and end and pages close. */
  private followUse(): void {
    const records = listServers(this.serversDir);
    for (const entry of this.entries) this.projects.get(entry.id)?.watch.setActive(this.inUse(entry, records));
  }

  /** A project's page asked for something: watch it live from now on, while it stays open. */
  private viewed(id: string): void {
    const p = this.projects.get(id);
    if (!p) return;
    this.viewedAt.set(id, Date.now());
    p.watch.setActive(true);
  }

  private routinesAt = 0;
  /** Recurring goals (routines.ts): adds the goals of due routines about once a minute, even with no AI chat open. */
  private runRoutines(): void {
    if (Date.now() - this.routinesAt < ROUTINES_EVERY_MS) return;
    this.routinesAt = Date.now();
    for (const e of this.entries) runRoutinesIn(e.root, this.settingsFile);
  }

  /** Counts chats from the AI app's logs, one project per tick (costCatchUp.ts): no hook is needed. */
  private countChats(): void {
    catchUpNext(this.entries.flatMap((e) => { const p = this.projects.get(e.id)?.project; return p ? [p] : []; }));
  }

  private insightsAt = 0;
  /**
   * Opt-in usage insights (insights.ts): about once an hour, while the switch is on and a destination
   * is set, notes the AI apps connected now and sends the counts when a week has passed. Off, it reads nothing.
   */
  private sendInsights(): void {
    if (Date.now() - this.insightsAt < INSIGHTS_EVERY_MS) return;
    this.insightsAt = Date.now();
    const settings = readSettings(this.settingsFile).insights;
    if (!settings.send || !settings.destination) return;
    const insightsFile = insightsFileFor(this.registryFile);
    const records = listServers(this.serversDir);
    noteApps(insightsFile, records.flatMap((r) => (r.app ? [appFor(r.app).id] : [])));
    const projects = this.entries.flatMap((e) => {
      const p = this.projects.get(e.id)?.project;
      return p ? [p] : [];
    });
    void maybeSendInsights({ settings, file: insightsFile, build: () => buildInsights({ settingsFile: this.settingsFile, insightsFile, projects, records }) }).catch(() => undefined);
  }

  /**
   * Every project as it is now, for phone notifications; undefined when the list cannot be read. A
   * project whose plan has not changed since the last look keeps what that look saw: this runs after
   * every plan change, and reading every project's plan each time kept the process busy.
   */
  private lookNow(): Look | undefined {
    const before = new Map((this.look ?? []).map((p) => [p.id, p]));
    try {
      return this.entries.flatMap((e) => {
        const kept = before.get(e.id);
        if (kept && !this.lookStale.has(e.id)) return [kept];
        this.lookStale.delete(e.id);
        const project = this.projects.get(e.id)?.project;
        try {
          if (!project) return [];
          const failed = new Set(failedCheckLines(project, this.registryFile, this.settingsFile).map((g) => g.id));
          return [ownTexts(lookAtProject(project, e.id, e.name, failed))];
        } catch {
          return []; // a roadmap that cannot be read leaves the project out of this look
        }
      });
    } catch {
      return undefined;
    }
  }

  /** Phone notifications and webhooks: only this hub sends them, a moment after the plan files settle, each once (ntfy.ts, webhooks.ts). */
  private pushSoon(): void {
    clearTimeout(this.lookTimer);
    this.lookTimer = setTimeout(() => {
      const before = this.look;
      const after = this.lookNow();
      if (!after) return;
      this.look = after;
      const { ntfy, webhooks } = readSettings(this.settingsFile);
      if (!ntfy.enabled && !(webhooks.enabled && webhooks.hooks.length > 0)) return;
      const events = eventsBetween(before, after, new Date().toISOString().slice(0, 16));
      // On the network, the link in a notification opens the dashboard on the phone itself.
      const host = this.networkAddresses[0] ?? "localhost";
      if (ntfy.enabled) void sendNew(this.settingsFile, ntfy, events, `http://${host}:${this.port}`, this.ntfyFetch).catch(() => undefined);
      void sendWebhooks(this.settingsFile, webhooks, events, `http://${host}:${this.port}`).catch(() => undefined);
    }, 400);
    this.lookTimer.unref();
  }

  private send(event: string, data: unknown): void {
    const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of this.clients) c.write(message);
  }

  /** The project list as pages get it: each project marked when its folder could not be watched live (watch.ts). */
  private listed(entries: ProjectEntry[]): ProjectEntry[] {
    return entries.map((e) => (this.projects.get(e.id)?.watch.watchedLive === false ? { ...e, notWatchedLive: true } : e));
  }

  /** A Workspace's projects, from the last scan; an old one is scanned again in the background (WorkspaceScans). */
  private scan = (root: string, force: boolean): string[] => this.scans.get(root, force);

  /** Project folders with or without a plan, for plan sync; looked for again after 10 minutes, as rounds come every 5. */
  private folders(): string[] {
    if (!this.foundFolders || Date.now() - this.foundFolders.at > 10 * 60_000) this.foundFolders = { at: Date.now(), roots: projectFolders(this.registryFile) };
    return this.foundFolders.roots;
  }
  private foundFolders?: { at: number; roots: string[] };

  /**
   * Re-reads the registry and the Workspaces: starts watching new projects and stops watching
   * vanished ones. `force` scans the Workspaces' folders again even if they were scanned recently.
   */
  sync(force = false): ProjectEntry[] {
    const entries = allProjects(this.registryFile, (root) => this.scan(root, force));
    let changed = false;
    let records: ServerRecord[] | undefined;
    for (const [id, p] of this.projects)
      if (!entries.some((e) => e.id === id)) {
        p.watch.stop();
        this.projects.delete(id);
        this.viewedAt.delete(id);
        this.planVersion.delete(id);
        for (const key of [...this.answers.keys()]) if (key.endsWith(`:${id}`)) this.answers.delete(key);
        changed = true;
      }
    for (const entry of entries)
      if (!this.projects.has(entry.id)) {
        // The dashboard is not a Session: it never changes the plan, not even to clear stale Claims.
        const project = new Project({
          root: entry.root,
          session: { id: "dashboard", pid: process.pid },
          clearStaleClaims: false,
          history: (root) => readSettings(this.settingsFile, root).history,
          claims: (root) => readSettings(this.settingsFile, root).claims,
          archive: (root) => readSettings(this.settingsFile, root).archive,
        });
        // Live only while the project is in use (an AI chat, or its page open): a live watch keeps the
        // folders open, and Windows then refuses to rename or delete the project folder (watch.ts).
        const watch = watchProject(entry.root, (files) => {
          // the token book changes on every AI message and is no part of the plan Home shows
          if (!files.every(onlyCounting)) this.planVersion.set(entry.id, (this.planVersion.get(entry.id) ?? 0) + 1);
          this.searchIndex.drop(entry.id);
          this.send("change", { project: entry.id, files });
          // the token book is no part of what phone notifications look at
          if (!files.every(onlyCounting)) {
            this.lookStale.add(entry.id);
            this.pushSoon();
          }
          this.planSync?.changed();
        }, {
          active: this.inUse(entry, (records ??= listServers(this.serversDir))),
          pollMs: this.pollMs,
          onGiveUp: () => this.send("projects", this.listed(this.entries)),
        });
        this.projects.set(entry.id, {
          api: dashboardApi(project, (pid) => sessionOfProcess(this.serversDir, pid), () => readSettings(this.settingsFile, project.root).estimates, this.goalLookup, () => costPrices(project, this.settingsFile), () => readSettings(this.settingsFile, project.root).handTests),
          project,
          watch,
        });
        changed = true;
      }
    // a project that moved into or out of a Workspace changes the list too
    if (!changed && JSON.stringify(entries) !== JSON.stringify(this.entries)) changed = true;
    this.entries = entries;
    if (changed) this.send("projects", this.listed(entries));
    this.watchGlobal();
    return entries;
  }

  private globalSeen: number | undefined;
  /** Tells open pages when the rules and context for every project changed, such as by an AI's tool call (globalRules.ts). */
  private watchGlobal(): void {
    const file = globalFileFor(this.registryFile);
    let at = 0;
    try {
      at = statSync(file).mtimeMs;
    } catch {
      // no file yet: nothing for every project
    }
    if (this.globalSeen !== undefined && at !== this.globalSeen) this.send("global", readGlobal(file));
    this.globalSeen = at;
  }

  /** Every project with its Goals' progress, for the overview page. */
  /** Every project's statistics added up, for Home; a project whose plan cannot be read is left out. */
  allStats(range: StatsRange = 30) {
    return combineStats(
      this.sync().flatMap((entry) => {
        try {
          const stats = this.statsOf(entry, range);
          return stats ? [{ id: entry.id, name: entry.name, stats }] : [];
        } catch {
          return [];
        }
      }),
      range,
    );
  }

  /** One project's statistics for a range, kept per project and range while its plan does not change. */
  private statsOf(entry: ProjectEntry, range: StatsRange = 30) {
    const api = this.projects.get(entry.id)?.api;
    return api ? this.cachedFor(`stats:${range}`, entry.id, () => api.stats(range)) : undefined;
  }

  /** One project's milestones, planned beside actual (milestones.ts); none when they cannot be read. */
  private milestonesOf(entry: ProjectEntry): MilestoneView[] {
    const project = this.projects.get(entry.id)?.project;
    if (!project) return [];
    return this.cachedFor("milestones", entry.id, () => {
      try {
        return milestoneViews(project, this.settingsFile);
      } catch {
        return [];
      }
    });
  }

  /** Every project's milestones, for Home's Coming up. */
  allMilestones() {
    return this.sync().map((entry) => ({ projectId: entry.id, projectName: entry.name, milestones: this.milestonesOf(entry) }));
  }

  overview() {
    return this.sync().map((entry) => {
      // Goals whose latest CI checks failed, from the kept answers; a refresh starts when they are old (ci.ts).
      // It reads every plan of the project, so it waits until this is answered.
      this.oldAnswers.set(`ci:${entry.id}`, () => {
        const live = this.projects.get(entry.id)?.project;
        if (live) refreshProjectCi(live, entry.id, this.hubContext());
      });
      this.catchUp();
      return { ...entry, ...this.cachedFor("overview", entry.id, () => this.projectOverview(entry)) };
    });
  }

  /** One project's part of the overview: its Goals' progress and what Inbox shows for it. */
  private projectOverview(entry: ProjectEntry) {
    const api = this.projects.get(entry.id)?.api;
    let goals: {
      id: string;
      title: string;
      status: string;
      done: number;
      total: number;
      waitingOnYou: boolean;
      openQuestions: number;
      untriedTests: number;
      /** When the oldest untried thing to try was added. */
      oldestUntried?: string;
      /** The Task the AI is on, if one is in progress. */
      currentStep?: string;
      waitingSteps: number;
      /** For the Stuck page: when the oldest Task waiting on you began, what it is blocked on, a closed chat's claim. */
      oldestWaiting?: string;
      blocked: boolean;
      blockedOn: string[];
      staleClaim: boolean;
      updatedAt: number | undefined;
    }[] = [];
    try {
      goals = (api?.goals() ?? []).map(({ id, title, status, done, total, waitingOnYou, openQuestions, untriedTests, oldestUntried, currentStep, waitingSteps, updatedAt, oldestWaiting, blocked, waiting, staleClaim }) => ({
        id,
        title,
        status,
        done,
        total,
        waitingOnYou,
        openQuestions,
        untriedTests,
        ...(oldestUntried ? { oldestUntried } : {}),
        ...(currentStep ? { currentStep } : {}),
        waitingSteps,
        ...(oldestWaiting ? { oldestWaiting } : {}),
        blocked,
        blockedOn: blockedOnTitles(waiting),
        staleClaim,
        updatedAt,
      }));
    } catch {
      // a Roadmap that cannot be read shows as a project with no Goals
    }
    const live = this.projects.get(entry.id)?.project;
    return { goals, seriousRisks: live ? seriousRiskLines(live) : [], failedChecks: live ? failedCheckLines(live, this.registryFile, this.settingsFile) : [], waitingOnOthers: live ? waitingOnOthersLines(live) : [], people: live ? peopleList(live) : [] };
  }

  /** Each project's searchable text, dropped when its plan files change (watchProgress). */
  private readonly searchIndex = new SearchIndex();

  /**
   * Projects, Goals and Tasks matching a search, across every project. Reads only the Roadmap and
   * the Plan Files' Tasks, once per project until its plan changes, not the full Goal views.
   */
  search(query: string) {
    if (!query.trim()) return [];
    const entries = this.sync();
    this.searchIndex.keepOnly(entries.map((e) => e.id));
    const projects: SearchableProject[] = entries.map((entry) => {
      this.growth.check();
      return this.searchIndex.get(entry.id, () => {
        const project = this.projects.get(entry.id)?.project;
        const base = { id: entry.id, name: entry.name, root: entry.root };
        try {
          const tasksOf = (goalId: string) => {
            try {
              return project!.plan(goalId).tasks.flatMap((t) => (t.id ? [{ id: t.id, title: t.title, status: t.status, summary: t.summary }] : []));
            } catch {
              return []; // a Plan File that cannot be read still lets its Goal be found
            }
          };
          return compactProject({
            ...base,
            goals: project!.roadmap().goals.map((g) => ({ id: g.id, title: g.title, status: g.status, outcome: g.outcome, tasks: tasksOf(g.id) })),
          });
        } catch {
          return { ...base, goals: [] };
        }
      });
    });
    return search(projects, query);
  }

  /** The running Progressor processes, with each one's project and the Goal its Session holds. */
  servers() {
    const entries = this.sync();
    return {
      hub: process.pid,
      servers: listServers(this.serversDir).map((s) => {
        const entry = entries.find((e) => pathKey(e.root) === pathKey(s.root));
        // A Session can hold several Goals at once: `goals` has them all, `goal` the first.
        let goals: { id: string; title: string }[] = [];
        try {
          const held = s.session ? (this.projects.get(entry?.id ?? "")?.api.roadmap().goals.filter((x) => x.claim?.session === s.session) ?? []) : [];
          goals = held.map((g) => ({ id: g.id, title: g.title }));
        } catch {
          // a Roadmap that cannot be read shows the server without its Goals
        }
        // each process's own (private) memory, the way `status` counts it, not the resident memory its record holds
        const memory = s.shared ? 0 : ownMemoryNow(s.pid, s.memory);
        const name = entry?.name ?? (s.root ? projectEntry(s.root).name : "A chat's relay");
        return { ...s, memory, name, project: entry?.id, goal: goals[0], goals, serving: s.pid === process.pid };
      }),
    };
  }

  /** The one thing the dashboard changes: asking a running server to stop. */
  private stopServer(req: IncomingMessage, res: ServerResponse, pid: number): void {
    if (!isFromDashboardPage(req, "stop")) return json(res, 403, { error: "Servers can only be stopped from the dashboard's own page." });
    if (!requestStop(this.serversDir, pid)) return json(res, 404, { error: "No running Progressor server has that process ID." });
    return json(res, 202, { stopping: pid });
  }

  /**
   * "Show in folder": opens the file manager at a file or folder inside the project, such as a plan
   * file. Guarded like the other changes (only this page can ask); nothing outside the project.
   */
  private async showInFolder(req: IncomingMessage, res: ServerResponse, projectId: string): Promise<void> {
    const got = await this.guardedBody(req, res, "reveal", projectId, 4096);
    if (!got) return;
    const { project, body } = got;
    if (typeof body.path !== "string") return json(res, 400, { error: "Say which file to show." });
    const found = insideProject(project.root, body.path);
    if (!found) return json(res, 404, { error: "There is no such file in this project." });
    this.reveal(revealCommand(process.platform, found.path, found.isDir));
    return json(res, 200, { shown: body.path });
  }

  /**
   * The Developer's mark on a manual test: works, doesn't work (with a note), won't test, or clear to
   * undo. It is written through the same code the Agent's tools use, holding the plan's lock, and
   * only for this page: the custom header and the page's own Origin keep other web pages out.
   */
  /**
   * The Developer adding a screenshot to a manual test (pasted or picked): the bytes are the body, the
   * name is in the x-file-name header. Kept with the goal's pictures; the AI is told only its path.
   */
  private async handTestPicture(req: IncomingMessage, res: ServerResponse, projectId: string, goalId: string, testId: string): Promise<void> {
    if (!isFromDashboardPage(req, "mark")) return json(res, 403, { error: "Screenshots can only be added from the dashboard's own page." });
    if (!this.projects.has(projectId)) this.sync();
    const project = this.projects.get(projectId)?.project;
    if (!project) return json(res, 404, { error: "No such project on the dashboard." });
    if (this.uploading >= MAX_UPLOADS_AT_ONCE) {
      res.setHeader("connection", "close");
      res.once("finish", () => req.destroy());
      return json(res, 429, { error: "Too many files are being added at once. Wait a moment and try again." });
    }
    this.uploading += 1;
    let data: Buffer | undefined;
    try {
      data = await readBytes(req, MAX_PICTURE_BYTES);
    } finally {
      this.uploading -= 1;
    }
    if (!data) return answerTooBig(req, res, `That file is too big: the limit is ${MAX_PICTURE_BYTES / 1024 / 1024} MB.`);
    let name = "screenshot.png";
    try {
      name = decodeURIComponent(String(req.headers["x-file-name"] ?? "")) || name;
    } catch {
      // keep the plain name
    }
    try {
      const picture = await project.transactionAsync("Added a screenshot to a manual test", () => {
        const p = project.addHandTestPicture(goalId, testId, name, data);
        const goal = project.roadmap().goal(goalId)!;
        const test = project.plan(goal.id).handTest(testId)!;
        project.sendMessage(
          goal.id,
          `On the dashboard I added a screenshot to the manual test ${testId} ("${test.text}"). It is at ${PROGRESSOR_DIR}/pictures/${goal.id}/${p.file}: open it by that path if you need it.`,
        );
        return p;
      });
      return json(res, 201, picture);
    } catch (e) {
      const message = (e as Error).message;
      return json(res, /^No /.test(message) ? 404 : 400, { error: message });
    }
  }

  private async markHandTest(req: IncomingMessage, res: ServerResponse, projectId: string, goalId: string, itemId: string): Promise<void> {
    if (!isFromDashboardPage(req, "mark")) return json(res, 403, { error: "Manual tests can only be marked from the dashboard's own page." });
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return json(res, 415, { error: "Send the mark as JSON." });
    if (!this.projects.has(projectId)) this.sync();
    const project = this.projects.get(projectId)?.project;
    if (!project) return json(res, 404, { error: "No such project on the dashboard." });
    const text = await readBody(req, MAX_MARK_BODY);
    if (text === undefined) return answerTooBig(req, res, "That mark is too big.");
    let body: { mark?: unknown; note?: unknown; priority?: unknown; tryNow?: unknown };
    try {
      body = JSON.parse(text) as typeof body;
    } catch {
      return json(res, 400, { error: "The mark is not valid JSON." });
    }
    // No mark, only a priority and/or the try-now highlight: change how the test ranks.
    if (body.mark === undefined && (body.priority !== undefined || body.tryNow !== undefined)) {
      if (body.priority !== undefined && !(typeof body.priority === "string" && (HAND_PRIORITIES as readonly string[]).includes(body.priority))) return json(res, 400, { error: "The priority must be high, normal or low." });
      if (body.tryNow !== undefined && typeof body.tryNow !== "boolean") return json(res, 400, { error: "Try now must be true or false." });
      try {
        const rank = { ...(body.priority !== undefined ? { priority: body.priority as HandPriority } : {}), ...(body.tryNow !== undefined ? { tryNow: body.tryNow } : {}) };
        const test = await project.transactionAsync("Ranked a manual test", () => project.setHandTestRank(goalId, itemId, rank));
        return json(res, 200, test);
      } catch (e) {
        const message = (e as Error).message;
        return json(res, /^No (Goal|manual test)/.test(message) ? 404 : 400, { error: message });
      }
    }
    const result = typeof body.mark === "string" ? MARKS[body.mark] : undefined;
    if (!result) return json(res, 400, { error: `The mark must be one of: ${Object.keys(MARKS).join(", ")}.` });
    if (body.note !== undefined && typeof body.note !== "string") return json(res, 400, { error: "The note must be text." });
    try {
      const test = await project.transactionAsync("Marked a manual test", () => project.markHandTest(goalId, itemId, result, body.note as string | undefined));
      return json(res, 200, test);
    } catch (e) {
      const message = (e as Error).message;
      return json(res, /^No (Goal|manual test)/.test(message) ? 404 : 400, { error: message });
    }
  }

  /**
   * Reads a JSON body the dashboard's own page sent with the given header, for the project named;
   * answers the request itself and gives undefined when anything is wrong.
   */
  private async guardedBody(req: IncomingMessage, res: ServerResponse, header: "talk" | "reveal" | "notes", projectId: string, limit: number) {
    if (!isFromDashboardPage(req, header)) return void json(res, 403, { error: "This can only be sent from the dashboard's own page." });
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return void json(res, 415, { error: "Send it as JSON." });
    if (!this.projects.has(projectId)) this.sync();
    const project = this.projects.get(projectId)?.project;
    if (!project) return void json(res, 404, { error: "No such project on the dashboard." });
    const text = await readBody(req, limit);
    if (text === undefined) return void answerTooBig(req, res, "That is too long.");
    try {
      const body = JSON.parse(text) as unknown;
      if (body && typeof body === "object") return { project, body: body as Record<string, unknown> };
    } catch {
      // answered below
    }
    return void json(res, 400, { error: "That is not valid JSON." });
  }

  /**
   * The Developer talking to their AI: send a message, take back one the AI has not seen, or answer
   * one of its questions. Written under the plan's lock through the same code the tools use.
   */
  private async talk(req: IncomingMessage, res: ServerResponse, projectId: string, goalId: string, action: string): Promise<void> {
    const got = await this.guardedBody(req, res, "talk", projectId, MAX_TALK_BODY);
    if (!got) return;
    const { project, body } = got;
    const words = (key: string) => {
      const v = body[key];
      if (typeof v !== "string" || !v.trim()) throw new Error(`Write the ${key === "text" ? "message" : key} first.`);
      return v;
    };
    try {
      const label =
        action === "messages" ? "Sent a message"
        : action === "clear" ? "Cleared finished messages"
        : action.endsWith("/remove") ? "Removed a message"
        : action.endsWith("/more") ? "Asked for other options"
        : action.startsWith("questions") ? "Answered a question"
        : "Took back a message";
      const answer = await project.transactionAsync(label, () => {
        if (action === "messages") return { status: 201, body: project.sendMessage(goalId, words("text")) };
        if (action === "clear") return { status: 200, body: { removed: project.clearFinishedTalk(goalId) } };
        const remove = /^(?:messages|questions)\/([^/]+)\/remove$/.exec(action);
        if (remove) {
          project.removeFromTalk(goalId, remove[1]!);
          return { status: 200, body: { removed: remove[1] } };
        }
        const del = /^messages\/([^/]+)\/delete$/.exec(action);
        if (del) {
          project.deleteMessage(goalId, del[1]!);
          return { status: 200, body: { deleted: del[1] } };
        }
        const ans = /^questions\/([^/]+)\/answer$/.exec(action);
        if (ans) return { status: 200, body: project.answerQuestion(goalId, ans[1]!, words("answer")) };
        const more = /^questions\/([^/]+)\/more$/.exec(action);
        if (more) return { status: 200, body: project.requestMoreAlternatives(goalId, more[1]!) };
        return { status: 404, body: { error: "Nothing to do here." } };
      });
      return json(res, answer.status, answer.body);
    } catch (e) {
      const message = (e as Error).message;
      return json(res, /^No /.test(message) ? 404 : /already|withdrawn|still waiting/.test(message) ? 409 : 400, { error: message });
    }
  }

  /**
   * The Developer editing the project notes: add, reword or remove a rule (a Project rule),
   * replace the Project context, or change the ideas. Written under the plan's lock through the same code the tools
   * use; each change also leaves a message to the whole project, so the AI hears of it at its next call.
   */
  private async notes(req: IncomingMessage, res: ServerResponse, projectId: string, action: string): Promise<void> {
    const got = await this.guardedBody(req, res, "notes", projectId, action.startsWith("wishes") ? MAX_WISH_BODY : MAX_TALK_BODY);
    if (!got) return;
    const { project, body } = got;
    const hard = body.hard;
    if (hard !== undefined && typeof hard !== "boolean") return json(res, 400, { error: "Say yes or no to must never be broken." });
    const text = body.text;
    if (text !== undefined && typeof text !== "string") return json(res, 400, { error: "The text must be text." });
    const rule = (s: { id: string | undefined; text: string; hard: boolean }) => `${s.hard ? "a rule that must never be broken, " : ""}${s.id}: "${s.text}"`;
    try {
      const answer = await project.transactionAsync(notesLabel(action), () => {
        if (action === "context") {
          if (text === undefined) throw new Error("Write the project notes first.");
          const context = project.setContext(text);
          project.sendMessage(
            PROJECT_TALK,
            context
              ? "On the dashboard I changed the Project context. Read it again with get_status before your next Task."
              : "On the dashboard I removed the Project context. Fill it in again with update_context only if I ask.",
          );
          return { status: 200, body: { context } };
        }
        if (action === "rules") {
          if (!text?.trim()) throw new Error("Write the rule first.");
          const added = project.addStandingInstruction(text, hard ?? false);
          project.sendMessage(PROJECT_TALK, `On the dashboard I added ${rule(added)}. Follow it from now on.`);
          return { status: 201, body: added };
        }
        const del = /^rules\/([^/]+)\/delete$/.exec(action);
        if (del) {
          const old = project.roadmap().standingInstruction(del[1]!);
          if (!old) throw new Error(`No rule ${del[1]} in this project.`);
          project.updateStandingInstruction(del[1]!, { text: "" });
          project.sendMessage(PROJECT_TALK, `On the dashboard I removed rule ${del[1]}: "${old.text}". Stop following it.`);
          return { status: 200, body: { deleted: del[1] } };
        }
        const edit = /^rules\/([^/]+)$/.exec(action);
        if (edit) {
          if (text === undefined && hard === undefined) throw new Error("Give the new wording or say whether it must never be broken.");
          if (text !== undefined && !text.trim()) throw new Error("Write the rule first; to remove it, use Remove.");
          if (!project.roadmap().standingInstruction(edit[1]!)) throw new Error(`No rule ${edit[1]} in this project.`);
          const changed = project.updateStandingInstruction(edit[1]!, { text, hard })!;
          project.sendMessage(PROJECT_TALK, `On the dashboard I changed rule ${changed.id} to: "${changed.text}"${changed.hard ? " (it must never be broken)" : ""}. Follow it from now on.`);
          return { status: 200, body: changed };
        }
        if (action === "hotfixes") return this.hotfix(project, body);
        if (action.startsWith("wishes")) return this.wish(project, action, body);
        return { status: 404, body: { error: "Nothing to do here." } };
      });
      return json(res, answer.status, answer.body);
    } catch (e) {
      const message = (e as Error).message;
      return json(res, /^No /.test(message) ? 404 : 400, { error: message });
    }
  }

  /**
   * The Developer adding a hotfix: a bug report to fix before any other work (Project.addHotfix). The
   * AI hears of it at its next call, and every Session is told it is waiting until one claims it.
   */
  private hotfix(project: Project, body: Record<string, unknown>): { status: number; body: unknown } {
    const { text, title } = body;
    if (typeof text !== "string" || !text.trim()) throw new Error("Paste the bug report first.");
    if (title !== undefined && typeof title !== "string") throw new Error("The title must be text.");
    const added = project.addHotfix(text, { title });
    project.sendMessage(PROJECT_TALK, `On the dashboard I added hotfix ${added.id}: "${added.title}". Finish the Task you are on, then claim it and fix it test first.`);
    return { status: 201, body: added };
  }

  /**
   * The Developer adding, rewording, ticking off or removing an idea (wishlist.ts), under the plan's
   * lock. The AI is told of each change; it may suggest Goals from the ideas but never edits it.
   */
  private wish(project: Project, action: string, body: Record<string, unknown>): { status: number; body: unknown } {
    const { text, granted } = body;
    if (text !== undefined && typeof text !== "string") throw new Error("The text must be text.");
    if (granted !== undefined && typeof granted !== "boolean") throw new Error("Say yes or no to whether you have it.");
    const tell = (text: string) => project.sendMessage(PROJECT_TALK, `On the dashboard I ${text}`);
    // A long idea is only started in the message (the AI reads all of it from its status), so a message never swells.
    const quote = (full: string) => quoted(full.replace(/\s+/g, " "));
    const quoted = (wish: string) => (wish.length > WISH_QUOTE ? `"${wish.slice(0, WISH_QUOTE).trimEnd()}…" (it is long: read all of it in the ideas)` : `"${wish}"`);
    if (action === "wishes") {
      const added = project.addWish(text ?? "");
      tell(`added idea ${added.id} to the ideas: ${quote(added.text)}.`);
      return { status: 201, body: added };
    }
    const del = /^wishes\/([^/]+)\/delete$/.exec(action);
    if (del) {
      const removed = project.removeWish(del[1]!);
      tell(`removed idea ${removed.id} from the ideas: ${quote(removed.text)}. I don't want it any more.`);
      return { status: 200, body: { deleted: removed.id } };
    }
    const unattach = /^wishes\/([^/]+)\/attachments\/([^/]+)\/delete$/.exec(action);
    if (unattach) {
      const removed = project.removeAttachment(unattach[1]!, decodeURIComponent(unattach[2]!));
      tell(`took the file "${removed.name}" off idea ${unattach[1]}. Ignore it.`);
      return { status: 200, body: { deleted: removed.file } };
    }
    const edit = /^wishes\/([^/]+)$/.exec(action);
    if (!edit) return { status: 404, body: { error: "Nothing to do here." } };
    if (text === undefined && granted === undefined) throw new Error("Give the new wording or say whether you have it.");
    const old = project.wishes().find((w) => w.id === edit[1]);
    const changed = project.updateWish(edit[1]!, { text, granted });
    if (old && changed.text !== old.text) tell(`changed idea ${changed.id} to: ${quote(changed.text)}.`);
    if (old && changed.granted !== old.granted)
      tell(
        changed.granted
          ? `ticked off idea ${changed.id}, ${quote(changed.text)}: I have what I wished for.`
          : `put idea ${changed.id}, ${quote(changed.text)}, back on the ideas: I still want it.`,
      );
    return { status: 200, body: changed };
  }

  /**
   * The Developer attaching a file to an idea: the file's bytes are the body, its name is in the
   * x-file-name header. Kept under .progressor/attachments/; the AI is told only its path.
   */
  private uploading = 0;

  private async attach(req: IncomingMessage, res: ServerResponse, projectId: string, wishId: string): Promise<void> {
    if (!isFromDashboardPage(req, "notes")) return json(res, 403, { error: "This can only be sent from the dashboard's own page." });
    if (!this.projects.has(projectId)) this.sync();
    const project = this.projects.get(projectId)?.project;
    if (!project) return json(res, 404, { error: "No such project on the dashboard." });
    if (this.uploading >= MAX_UPLOADS_AT_ONCE) {
      res.setHeader("connection", "close");
      res.once("finish", () => req.destroy());
      return json(res, 429, { error: "Too many files are being added at once. Wait a moment and try again." });
    }
    this.uploading += 1;
    let data: Buffer | undefined;
    try {
      data = await readBytes(req, MAX_ATTACHMENT_BYTES);
    } finally {
      this.uploading -= 1;
    }
    if (!data) return answerTooBig(req, res, `That file is too big: the limit is ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB.`);
    let name = "file";
    try {
      name = decodeURIComponent(String(req.headers["x-file-name"] ?? "")) || name;
    } catch {
      // keep the plain name
    }
    try {
      const attached = await project.transactionAsync("Attached a file to an idea", () => {
        const a = project.attachToWish(wishId, name, data);
        project.sendMessage(
          PROJECT_TALK,
          `On the dashboard I attached the file "${a.name}" to idea ${wishId}. It is at ${a.path}: open it by that path only if you need to.`,
        );
        return a;
      });
      return json(res, 201, attached);
    } catch (e) {
      const message = (e as Error).message;
      return json(res, /^No /.test(message) ? 404 : 400, { error: message });
    }
  }

  /**
   * A newer Progressor asks for the port, so the dashboard is served by the newest version. Only
   * the serving stops: this process's Session goes on, and it shares the newer hub from then on.
   * Browsers always send Origin on a POST, and cannot send the custom header to another site
   * without a CORS preflight, which is never answered, so web pages cannot ask.
   */
  private stepDown(req: IncomingMessage, res: ServerResponse): void {
    if (req.headers["x-progressor"] !== "step-down" || req.headers.origin !== undefined)
      return json(res, 403, { error: "Only another Progressor can ask the dashboard to step down." });
    const hub = Number(req.headers["x-progressor-hub"]);
    // The background dashboard of this version takes it over from an AI session's process, which goes on sharing it.
    const toBackground = req.headers["x-progressor-from"] === "background" && hub === HUB_VERSION && !this.background;
    if (!(hub > HUB_VERSION) && !toBackground)
      return json(res, 409, { error: "Only a newer Progressor, or the background dashboard, can take the dashboard over." });
    res.once("finish", () => this.onStepDown(toBackground));
    return json(res, 202, { steppingDown: process.pid });
  }

  /** A goal in another project on this dashboard, by the project's ID or name, for goals that wait on it. */
  private readonly goalLookup: GoalLookup = (wanted, goalId) => {
    const key = wanted.toLowerCase();
    const entry = this.entries.find((e) => e.id.toLowerCase() === key) ?? this.entries.find((e) => e.name.toLowerCase() === key);
    try {
      const g = entry ? this.projects.get(entry.id)?.project.roadmap().goal(goalId) : undefined;
      return g ? { title: g.title, status: g.status } : undefined;
    } catch {
      return undefined;
    }
  };

  /** What the feature routes (routes.ts) get from the hub. */
  private hubContext(): HubContext {
    return {
      project: (id) => {
        if (!this.projects.has(id)) this.sync();
        return this.projects.get(id)?.project;
      },
      settingsFile: this.settingsFile,
      registryFile: this.registryFile,
      syncSoon: () => this.planSync.changed(),
      send: (event, data) => {
        this.send(event, data);
        if (event === "settings") this.onSettings?.();
        // new CI results, or settings that change what Home shows: worked out again (cachedFor)
        if (event === "settings") this.answers.clear();
        const ci = event === "ci" ? (data as { project?: unknown } | undefined)?.project : undefined;
        if (typeof ci === "string") {
          this.planVersion.set(ci, (this.planVersion.get(ci) ?? 0) + 1);
          // new check results may be a failure to tell webhooks about
          this.lookStale.add(ci);
          this.pushSoon();
        }
      },
      networkUrls: () => this.networkAddresses.map((a) => `http://${a}:${this.port}/`),
      tailscale: () => {
        void this.tailscale?.soon(this.port);
        return this.tailscale?.current();
      },
      port: this.port,
      ...(this.ports ? { ports: this.ports } : {}),
      refresh: () => void this.sync(),
      fetch: this.ntfyFetch,
      ...(this.ciDeps ? { ci: this.ciDeps } : {}),
      ...(this.claudeHome ? { claudeHome: this.claudeHome } : {}),
    };
  }

  /**
   * A request on localhost. One that names this computer's own Tailscale name came through tailscale
   * serve from another device (tailscale.ts): it is a network request, never this computer's own.
   */
  handle = (req: IncomingMessage, res: ServerResponse): void =>
    this.guarded(res, () => {
      const host = (req.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
      const name = this.tailscale?.current().name;
      if (name && host === name) return this.fromNetwork(req, res, "https");
      // a .ts.net name not known yet: Tailscale may have just started or been renamed, so look again soon
      if (host.endsWith(".ts.net")) void this.tailscale?.soon(this.port);
      this.route(req, res, false);
    });

  /** A request that came in on one of this computer's network addresses (network.ts). */
  handleNetwork = (req: IncomingMessage, res: ServerResponse): void => this.guarded(res, () => this.fromNetwork(req, res, "http"));

  /**
   * A request from another device, on a network address or through tailscale serve: only for a
   * signed-in device, and the sign-in page otherwise.
   */
  private fromNetwork(req: IncomingMessage, res: ServerResponse, scheme: "http" | "https"): void {
    const tailscale = this.tailscale?.current();
    if (!networkHostAllowed(req.headers.host, hostname(), tailscale?.name)) return json(res, 403, { error: "Open the dashboard by this computer's address." });
    // Funnel puts tailscale serve on the public internet: the dashboard stays on the tailnet
    if (scheme === "https" && (req.headers["tailscale-funnel-request"] !== undefined || tailscale?.funnel))
      return json(res, 403, { error: "The dashboard does not answer through Tailscale Funnel. Use tailscale serve without Funnel." });
    const { enabled, key } = readSettings(this.settingsFile).network;
    if (!enabled || !key) return json(res, 403, { error: "The dashboard is not on the network." });
    markFromNetwork(req, scheme);
    const url = new URL(`http://localhost${req.url ?? "/"}`);
    if (url.pathname === "/pair")
      return void this.pair(req, res, url, key).catch(() => (res.headersSent ? res.destroy() : json(res, 500, { error: "Something went wrong with that request." })));
    if (!isPaired(req, key)) {
      if ((req.method === "GET" || req.method === "HEAD") && OPEN_FILES.has(url.pathname) && this.uiDir && existsSync(join(this.uiDir, url.pathname)))
        return serveStatic(res, this.uiDir, url.pathname);
      if (url.pathname.startsWith("/api/")) return json(res, 401, { error: "Sign in on this device first.", signIn: true });
      return signIn(res, 401);
    }
    this.route(req, res, true);
  }

  /** Signs a device in: from the QR code's link (GET /pair?key=) or with the typed code (POST /pair). */
  private async pair(req: IncomingMessage, res: ServerResponse, url: URL, key: string): Promise<void> {
    const signedIn = () => {
      res.writeHead(303, { location: "/", "set-cookie": deviceCookieHeader(key, networkOrigin(req)?.startsWith("https:")), "cache-control": "no-store" });
      res.end();
    };
    if (req.method === "GET" || req.method === "HEAD") {
      const given = url.searchParams.get("key");
      if (given !== null && sameKey(key, given)) return signedIn();
      if (given === null && isPaired(req, key)) return signedIn();
      return signIn(res, 401, given === null ? undefined : "That sign-in link no longer works. Scan the QR code again, or type the code.");
    }
    if (req.method !== "POST") return json(res, 405, { error: "Sign in with the code." });
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== networkOrigin(req)) return json(res, 403, { error: "Sign in from the dashboard's own page." });
    const address = req.socket.remoteAddress ?? "";
    const text = await readBody(req, 1024);
    if (text === undefined) return answerTooBig(req, res, "That is too long.");
    if (!this.pairGuard.allowed(address)) return signIn(res, 429, "Too many wrong codes. Wait 15 minutes, or scan the QR code instead.");
    if (sameCode(key, new URLSearchParams(text).get("code") ?? "")) {
      this.pairGuard.succeeded(address);
      return signedIn();
    }
    this.pairGuard.failed(address);
    return signIn(res, 401, "That code is not right. Check it in Settings > Connections on the computer that runs Progressor.");
  }

  private guarded(res: ServerResponse, body: () => void): void {
    res.setHeader("content-security-policy", FRAMES);
    try {
      body();
    } catch (e) {
      // An address that is not valid (a broken % in it) is refused; nothing a request holds may stop the server.
      if (res.headersSent) return void res.destroy();
      if (e instanceof URIError || (e as { code?: string }).code === "ERR_INVALID_URL") return json(res, 400, { error: "That address is not valid." });
      return json(res, 500, { error: "Something went wrong with that request." });
    }
  }

  /** Collects garbage once the dashboard goes quiet after a burst of requests (gcTrim.ts). */
  private readonly quiet = collectWhenQuiet(QUIET_GC_MS);
  private readonly growth = growthGuard(GROWTH_GC_BYTES);

  private route(req: IncomingMessage, res: ServerResponse, fromNetwork: boolean): void {
    if (!req.url?.startsWith("/api/events")) {
      this.quiet.touch();
      res.once("finish", () => this.growth.check());
    }
    if (!fromNetwork && !isLocalHost(req)) return json(res, 403, { error: "The dashboard only answers on localhost." });
    const url = new URL(`http://localhost${req.url ?? "/"}`);
    const path = url.pathname;
    if (path === "/mcp") {
      if (fromNetwork) return json(res, 403, { error: "AI apps connect to Progressor on this computer only." });
      return void this.mcp(req, res, url);
    }
    const hooked = /^\/hook\/([a-z-]+)$/.exec(path);
    if (hooked && req.method === "POST") {
      if (fromNetwork || req.headers.origin !== undefined) return json(res, 403, { error: "Only Claude Code on this computer sends hooks." });
      return void this.hook(req, res, hooked[1]!);
    }
    const opened = req.method === "GET" && !isCrossSite(req) ? opensProject(path) : undefined;
    if (opened) this.viewed(opened);
    if (runFeatureRoute(featureRoutes, req, res, url, this.hubContext())) return;
    const stop = /^\/api\/servers\/(\d+)\/stop$/.exec(path);
    if (req.method === "POST" && stop) return this.stopServer(req, res, Number(stop[1]));
    if (req.method === "POST" && path === "/api/hub/step-down")
      return fromNetwork ? json(res, 403, { error: "Only another Progressor on this computer can ask the dashboard to step down." }) : this.stepDown(req, res);
    const shown = /^\/api\/projects\/([^/]+)\/reveal$/.exec(path);
    if (req.method === "POST" && shown) return void this.showInFolder(req, res, decodeURIComponent(shown[1]!));
    const upload = /^\/api\/projects\/([^/]+)\/wishes\/([^/]+)\/attachments$/.exec(path);
    if (req.method === "POST" && upload) return void this.attach(req, res, decodeURIComponent(upload[1]!), decodeURIComponent(upload[2]!));
    const notes = /^\/api\/projects\/([^/]+)\/(context|hotfixes|(?:rules|wishes)(?:\/[^/]+(?:\/attachments\/[^/]+)?(?:\/delete)?)?)$/.exec(path);
    if (req.method === "POST" && notes) return void this.notes(req, res, decodeURIComponent(notes[1]!), notes[2]!);
    const talk = /^\/api\/projects\/([^/]+)\/goals\/([^/]+)\/((?:messages|questions)(?:\/[^/]+\/(?:delete|answer|more|remove))?|clear)$/.exec(path);
    if (req.method === "POST" && talk) return void this.talk(req, res, decodeURIComponent(talk[1]!), decodeURIComponent(talk[2]!), talk[3]!);
    const shot = /^\/api\/projects\/([^/]+)\/goals\/([^/]+)\/hand-tests\/([^/]+)\/pictures$/.exec(path);
    if (req.method === "POST" && shot)
      return void this.handTestPicture(req, res, decodeURIComponent(shot[1]!), decodeURIComponent(shot[2]!), decodeURIComponent(shot[3]!));
    const mark = /^\/api\/projects\/([^/]+)\/goals\/([^/]+)\/hand-tests\/([^/]+)$/.exec(path);
    if (req.method === "POST" && mark)
      return void this.markHandTest(req, res, decodeURIComponent(mark[1]!), decodeURIComponent(mark[2]!), decodeURIComponent(mark[3]!));
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "The dashboard only shows the plan; it changes nothing else." });
    try {
      if (path === "/api/servers") return json(res, 200, this.servers());
      // Another site's page may not make the dashboard do work: its searches and rescans are not carried out.
      if (path === "/api/search") return json(res, 200, isCrossSite(req) ? [] : this.search(url.searchParams.get("q") ?? ""));
      if (path === "/api/info")
        return json(res, 200, { app: "progressor", hub: HUB_VERSION, version: VERSION, build: uiBuild(this.uiDir), editor: this.editor, pid: process.pid, stepDown: true, cli: CLI, background: this.background, mcp: "/mcp" });
      if (path === "/api/projects") return json(res, 200, this.listed(this.sync(url.searchParams.has("rescan") && !isCrossSite(req))));
      if (path === "/api/workspaces") return json(res, 200, listWorkspaces(this.registryFile));
      if (path === "/api/overview") return json(res, 200, this.overview());
      if (path === "/api/stats") return json(res, 200, this.allStats(parseRange(url.searchParams.get("range"))));
      if (path === "/api/milestones") return json(res, 200, this.allMilestones());
      if (path === "/api/events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
        res.write("retry: 2000\n: connected\n\n");
        this.clients.add(res);
        req.on("close", () => this.clients.delete(res));
        return;
      }
      const pic = /^\/api\/projects\/([^/]+)\/goals\/([^/]+)\/pictures\/([^/]+)$/.exec(path);
      if (pic) {
        if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "Pictures can only be read." });
        const id = decodeURIComponent(pic[1]!);
        if (!this.projects.has(id)) this.sync();
        let file: { path: string; mime: string } | undefined;
        try {
          file = this.projects.get(id)?.project.pictureFile(decodeURIComponent(pic[2]!), decodeURIComponent(pic[3]!));
        } catch {
          file = undefined;
        }
        return file ? servePicture(req, res, file) : json(res, 404, { error: "No such picture." });
      }
      const attachment = /^\/api\/projects\/([^/]+)\/wishes\/([^/]+)\/attachments\/([^/]+)$/.exec(path);
      if (attachment) {
        const id = decodeURIComponent(attachment[1]!);
        if (!this.projects.has(id)) this.sync();
        let file: { path: string; name: string; mime: string; inline: boolean } | undefined;
        try {
          file = this.projects.get(id)?.project.attachmentFile(decodeURIComponent(attachment[2]!), decodeURIComponent(attachment[3]!));
        } catch {
          file = undefined;
        }
        return file ? servePicture(req, res, { path: file.path, mime: file.mime, download: file.inline ? undefined : file.name }) : json(res, 404, { error: "No such file." });
      }
      const m = /^\/api\/projects\/([^/]+)\/(roadmap|goals\/([^/]+)|item|stats)$/.exec(path);
      if (m) {
        const id = decodeURIComponent(m[1]!);
        if (!this.projects.has(id)) this.sync();
        const api = this.projects.get(id)?.api;
        if (!api) return json(res, 404, { error: "No such project on the dashboard." });
        if (m[2] === "roadmap") return json(res, 200, api.roadmap());
        if (m[2] === "stats") {
          const range = parseRange(url.searchParams.get("range"));
          const entry = this.entries.find((e) => e.id === id);
          return json(res, 200, entry ? this.statsOf(entry, range) : api.stats(range));
        }
        if (m[2] === "item") {
          try {
            return json(res, 200, api.item(url.searchParams.get("ref") ?? ""));
          } catch (e) {
            return json(res, 404, { error: (e as Error).message });
          }
        }
        const found = api.goal(decodeURIComponent(m[3]!), id);
        return found ? json(res, 200, found) : json(res, 404, { error: "No such Goal." });
      }
      if (path.startsWith("/api/")) return json(res, 404, { error: "No such endpoint." });
      return serveStatic(res, this.uiDir, path);
    } catch (e) {
      if (e instanceof URIError) throw e; // answered 400 by handle
      return json(res, 500, { error: (e as Error).message });
    }
  }

  /**
   * A Claude Code http hook (memory rule s11): what `progressor-mcp hook <event>` printed, without a
   * Node process for every message. The answer is the hook's JSON: the text goes in as context for the AI.
   */
  private async hook(req: IncomingMessage, res: ServerResponse, event: string): Promise<void> {
    const name = HOOK_EVENTS[event];
    if (!name) return json(res, 404, { error: "No such hook." });
    try {
      const input = await readBody(req, MAX_HOOK_BODY);
      if (input === undefined) return json(res, 200, {});
      const { runHook } = await import("../hooks.js");
      const text = runHook({ event, input, env: { PROGRESSOR_REGISTRY: this.registryFile }, shared: true, sessionOf: (pid) => sessionOfProcess(this.serversDir, pid) });
      return json(res, 200, text && name !== "Stop" && name !== "SessionEnd" ? { hookSpecificOutput: { hookEventName: name, additionalContext: text } } : {});
    } catch {
      // a hook never gets in the way of the chat
      if (!res.headersSent) json(res, 200, {});
    }
  }

  /** An AI chat's MCP message (one process for every chat, mcpSessions.ts). */
  private async mcp(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    try {
      this.mcpSessions ??= import("./mcpSessions.js").then(
        ({ McpSessions }) =>
          new McpSessions({
            registryFile: this.registryFile,
            serversDir: this.serversDir,
            dashboardUrl: (root) => `http://localhost:${this.port}/?project=${encodeURIComponent(projectEntry(root).id)}`,
            ...(this.mcpTimings ? { timings: this.mcpTimings } : {}),
          }),
      );
      await (await this.mcpSessions).handle(req, res, url);
    } catch {
      if (res.headersSent) res.destroy();
      else json(res, 500, { error: "Something went wrong with that request." });
    }
  }

  /** Resolves when no plan-sync round is running or waiting. */
  syncIdle(): Promise<void> {
    return this.planSync.idle();
  }

  close(): void {
    this.closed = true;
    void this.mcpSessions?.then((m) => m.close());
    clearTimeout(this.warmTimer);
    this.quiet.stop();
    this.planSync.stop();
    clearInterval(this.timer);
    clearTimeout(this.lookTimer);
    for (const p of this.projects.values()) p.watch.stop();
    this.projects.clear();
    for (const c of this.clients) c.end();
    this.clients.clear();
  }
}

/** Ports answered on besides the dashboard's own, at most: a settings file with more is not a real one. */
const MAX_OLD_ADDRESSES = 8;

/** Listens on a port: "ok", "in use" (something may be serving there) or "unavailable" (reserved). */
function listen(server: Server, port: number, host = HOST): Promise<"ok" | "in use" | "unavailable"> {
  return new Promise((done, fail) => {
    const onError = (e: NodeJS.ErrnoException) => {
      server.off("listening", onListening);
      if (e.code === "EADDRINUSE") done("in use");
      else if (e.code === "EACCES") done("unavailable");
      else fail(e);
    };
    const onListening = () => {
      server.off("error", onError);
      done("ok");
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

/** What /api/info says about the Progressor hub on a port. */
export interface HubInfo {
  app?: string;
  hub?: number;
  version?: string;
  pid?: number;
  /** Whether the hub hands the port over when a newer Progressor asks (from hub version 3). */
  stepDown?: boolean;
  /** Its command line program (from 1.3.0). */
  cli?: string;
  /** Whether it is the background dashboard (from 1.3.0). */
  background?: boolean;
}

/**
 * Asks whatever holds a port what it is: its /api/info, null when it answered but is not a
 * Progressor dashboard, or undefined when it did not answer. A hub that is busy (scanning a big
 * Workspace, say) gets a second, longer chance, so it is not mistaken for something else.
 */
export async function hubInfo(port: number): Promise<HubInfo | null | undefined> {
  for (const timeout of [1500, 5000]) {
    let res: Response;
    try {
      res = await fetch(`http://${HOST}:${port}/api/info`, { signal: AbortSignal.timeout(timeout) });
    } catch {
      continue;
    }
    try {
      const info = (await res.json()) as HubInfo;
      return info && typeof info === "object" && info.app === "progressor" ? info : null;
    } catch {
      return null;
    }
  }
  return undefined;
}

/** A hub this version can share: the same version, or a newer one, which serves its own page. */
const canShare = (info: HubInfo | null | undefined): boolean => typeof info?.hub === "number" && info.hub >= HUB_VERSION;

/** Asks a hub to hand its port over (an older one, or any AI session's for the background dashboard); true when it agreed. */
async function askToStepDown(port: number, background = false): Promise<boolean> {
  try {
    const res = await fetch(`http://${HOST}:${port}/api/hub/step-down`, {
      method: "POST",
      headers: { "x-progressor": "step-down", "x-progressor-hub": String(HUB_VERSION), ...(background ? { "x-progressor-from": "background" } : {}) },
      signal: AbortSignal.timeout(1500),
    });
    return res.status === 202;
  } catch {
    return false;
  }
}

/**
 * Joins the dashboard: registers this Session's project and serves every registered project from
 * the first free port starting at the one kept on this computer (port.ts), or, when a Progressor hub of this version or a newer one
 * already holds it, shares that. An older hub that can step down is asked to hand the port over;
 * past one that cannot (it is still running), and past anything else, the next port is used, and
 * the hub moves back to the first port once it is free again.
 */
export async function startDashboard(options: DashboardOptions): Promise<Dashboard> {
  const { project, uiDir, editor = DEFAULT_EDITOR, attempts = 20, rescanMs = 5000, workspaceScanMs = 300_000, hubCheckMs = 5000, reveal = runReveal } = options;
  const registryFile = options.registryFile ?? defaultRegistryFile();
  const serversDir = defaultServersDir(registryFile);
  const portFolder = dirname(registryFile);
  let firstPort = options.port ?? keptPort(portFolder);
  const host = options.host ?? dashboardHost();
  const entry = project && registerProject(project.root, registryFile);
  const workspace: WorkspaceEntry | undefined = options.workspace ? addWorkspace(options.workspace, registryFile) : undefined;
  // The hub listens on IPv4 loopback, and on IPv6 loopback too where there is one: browsers try
  // "localhost" as ::1 first, and waiting for that to fail slowed every new connection.
  let servers: Server[] = [];
  /** The listeners on other ports, for what still connects there (oldAddresses, or a port just changed). */
  const also = new Map<number, Server[]>();
  /** Ports left since this process started, because the port was changed: open chats and pages may still use them. */
  const left = new Set<number>();
  let hub: Hub | undefined;
  let port = firstPort;
  let role: "serving" | "shared" = "shared";
  let notice: string | undefined;

  const closeServers = async (closing: Server[]) => {
    await Promise.all(
      closing.map((s) => {
        s.closeAllConnections();
        return new Promise<void>((done) => s.close(() => done()));
      }),
    );
  };

  // The dashboard on the network (network.ts): while this process serves it and the setting is on,
  // one more listener on each of this computer's network addresses, on the same port.
  const settingsFile = options.settingsFile ?? settingsFileFor(registryFile);
  const findAddresses = options.networkAddresses ?? (() => lanAddresses());
  // read in the background now and then while the dashboard is on the network, never while a request waits
  const tailscale = options.tailscale ?? new TailscaleWatch();
  const lan = new Map<string, Server>();
  let lanKey = "";
  let lanBusy: Promise<void> = Promise.resolve();
  /** Opens or closes the network listeners to match the setting, the addresses and the port; one at a time. */
  const syncNetwork = (): Promise<void> => {
    lanBusy = lanBusy.then(async () => {
      let want: string[] = [];
      let key = "";
      if (role === "serving" && hub && !["0.0.0.0", "::"].includes(host)) {
        try {
          let network = readSettings(settingsFile).network;
          // a key that went missing is made again, so the setting never leaves devices unable to sign in
          if (network.enabled && !network.key) network = writeSettings(settingsFile, "network", {}).network;
          if (network.enabled) [want, key] = [findAddresses().filter((a) => a !== host), network.key];
          if (network.enabled) void tailscale.refresh(port);
        } catch {
          want = [];
        }
      }
      const at = (a: string) => `${a}:${port}`;
      for (const [where, s] of lan)
        if (!want.some((a) => at(a) === where)) {
          lan.delete(where);
          await closeServers([s]);
        }
      // a new key signs every device out: connections open with the old one (live updates) are closed
      if (key !== lanKey) for (const s of lan.values()) s.closeAllConnections();
      lanKey = key;
      for (const a of want) {
        if (lan.has(at(a)) || !hub) continue;
        const s = createServer();
        if ((await listen(s, port, a).catch(() => "unavailable")) !== "ok") continue;
        s.on("request", hub.handleNetwork);
        lan.set(at(a), s);
      }
      if (hub) hub.networkAddresses = [...lan.keys()].map((w) => w.slice(0, w.lastIndexOf(":")));
    }).catch(() => undefined);
    return lanBusy;
  };

  /** The plan-sync round of a hub that was closed, while it still runs. */
  let lastSync: Promise<void> = Promise.resolve();

  /** Stops serving the dashboard; the Session goes on. */
  const stopServing = async () => {
    hub?.close();
    if (hub) lastSync = hub.syncIdle();
    hub = undefined;
    role = "shared";
    const closing = [...servers, ...[...also.values()].flat()];
    servers = [];
    also.clear();
    await closeServers(closing);
    await syncNetwork();
  };

  /** Listens on a port, on IPv4 and, where there is one, IPv6 loopback. */
  const open = async (p: number): Promise<Server[] | "in use" | "unavailable"> => {
    const http = createServer();
    const result = await listen(http, p, host);
    if (result !== "ok") return result;
    const ipv6 = createServer();
    return (await listen(ipv6, p, "::1").catch(() => "unavailable")) === "ok" ? [http, ipv6] : [http];
  };

  /** Serves the dashboard on a port, moving there from the port it was served on before, if any. */
  const serveOn = async (p: number): Promise<"ok" | "in use" | "unavailable"> => {
    // a port answered on for old addresses is ours already
    const mine = also.get(p);
    const opened = mine ?? (await open(p));
    if (!Array.isArray(opened)) return opened;
    also.delete(p);
    left.delete(p);
    if (!hub) forgetMissingProjects(registryFile);
    hub ??= new Hub(registryFile, uiDir, editor, rescanMs, workspaceScanMs, serversDir, (toBackground) => {
      // the background dashboard takes the port a moment after this lets it go: don't take it back meanwhile
      if (toBackground) holdOffUntil = Date.now() + 4000;
      void stopServing().then(() => options.onStepDown?.());
    }, reveal, settingsFile, options.ntfyFetch, options.ciDeps, options.pollMs);
    hub.claudeHome = options.claudeHome;
    hub.tailscale = tailscale;
    hub.onSettings = () => void syncNetwork();
    hub.ports = ports;
    hub.port = p;
    hub.background = !!options.background;
    hub.mcpTimings = options.mcp;
    if (!mine) for (const s of opened) s.on("request", hub.handle);
    const [previous, before] = [servers, port];
    [servers, port, role] = [opened, p, "serving"];
    // after a change of port, what is connected to the old one stays connected
    if (previous.length > 0 && left.has(before)) also.set(before, previous);
    else await closeServers(previous);
    await syncNetwork();
    return "ok";
  };

  /** Serves a port once an older hub that agreed to step down has let it go. */
  const serveWhenFree = async (p: number): Promise<boolean> => {
    const end = Date.now() + 3000;
    do {
      if ((await serveOn(p)) === "ok") return true;
      await new Promise((r) => setTimeout(r, 100));
    } while (Date.now() < end);
    return false;
  };

  /** An older Progressor's hub that holds the first port, for the notice. */
  let blocker: HubInfo | undefined;
  /** Until when, after handing the port to the background dashboard, not to take it back while it moves in. */
  let holdOffUntil = 0;

  /** Serves or shares the dashboard on one port; false when the port is held by something this cannot use. */
  const tryPort = async (p: number): Promise<boolean> => {
    const result = await serveOn(p);
    if (result === "ok") return true;
    if (result !== "in use") return false;
    const info = await hubInfo(p);
    // The background dashboard serves in place of an AI session's process of its version.
    if (options.background && info?.hub === HUB_VERSION && !info.background && info.stepDown && (await askToStepDown(p, true)) && (await serveWhenFree(p)))
      return true;
    if (canShare(info)) {
      if (role === "serving") await stopServing();
      [port, role] = [p, "shared"];
      // Tell the hub about this project now, rather than at its next rescan; a new Workspace is scanned straight away.
      await fetch(`http://${HOST}:${p}/api/projects${workspace ? "?rescan" : ""}`, { signal: AbortSignal.timeout(workspace ? 30_000 : 1500) }).catch(
        () => undefined,
      );
      return true;
    }
    if (!info) return false; // something that is not Progressor, or does not answer: never disturbed
    if (info.stepDown && (await askToStepDown(p)) && (await serveWhenFree(p))) return true;
    if (p === firstPort) blocker = info;
    return false;
  };

  const about = (info: HubInfo) => [info.version, info.pid !== undefined && `process ${info.pid}`].filter(Boolean).join(", ");
  const updateNotice = () => {
    notice =
      port !== firstPort && blocker
        ? `Port ${firstPort} is held by an older Progressor${about(blocker) ? ` (${about(blocker)})` : ""} that is still running, ` +
          `so the dashboard is on port ${port} until it stops. Closing the chats that started before Progressor was updated frees it.`
        : undefined;
  };

  const claimPort = async (): Promise<void> => {
    blocker = undefined;
    try {
      for (let p = firstPort; p < firstPort + attempts; p++) if (await tryPort(p)) return;
      throw new Error(`No free port for the dashboard between ${firstPort} and ${firstPort + attempts - 1}.`);
    } finally {
      updateNotice();
    }
  };

  // Old addresses (addresses.ts): the home folder's settings are looked at only for the user's own
  // Progressor, never for one with another project list (a test's, say), which must not take its ports.
  const own = pathKey(registryFile) === pathKey(join(homedir(), ".progressor", "projects.json"));
  const places = (): Places => ({ projects: listProjects(registryFile), home: options.claudeHome ?? (own ? homedir() : undefined) });
  let lookedAt = 0;
  let lookedList = "";
  let wanted: number[] = [];
  /** Answers on the other ports still in use, and lets go of those nothing names any more. Looks at the files every minute, or when the project list changed. */
  const syncAlso = async (now = false) => {
    if (role !== "serving" || !hub) return;
    if (options.oldAddresses) {
      const list = String(statSync(registryFile, { throwIfNoEntry: false })?.mtimeMs);
      if (now || list !== lookedList || Date.now() - lookedAt > 60_000) {
        [lookedAt, lookedList] = [Date.now(), list];
        wanted = [...new Set(otherUses(places(), port).map((u) => u.port))].slice(0, MAX_OLD_ADDRESSES);
      }
    }
    const want = new Set([...left, ...wanted].filter((p) => p !== port && p !== firstPort));
    for (const [p, s] of also)
      if (!want.has(p)) {
        also.delete(p);
        await closeServers(s);
      }
    for (const p of want) {
      if (also.has(p)) continue;
      const opened = await open(p).catch(() => "unavailable" as const);
      if (!Array.isArray(opened)) continue; // another program's now, or an older Progressor's: tried again later
      for (const s of opened) s.on("request", hub.handle);
      also.set(p, opened);
    }
  };

  /** One change of the listeners at a time: the regular check, or a change of port. */
  let checking = false;
  const ports: PortControl = {
    forced: options.port !== undefined,
    answering: () => [...also.keys()],
    uses: () => otherUses(places(), port),
    async change(p) {
      while (checking) await new Promise((r) => setTimeout(r, 50));
      checking = true;
      const before = port;
      try {
        if (p !== port) {
          left.add(before);
          const result = await serveOn(p).catch(() => "unavailable" as const);
          if (result !== "ok") {
            left.delete(before);
            return `Port ${p} is used by another program on this computer. Pick another.`;
          }
        }
        try {
          savePort(portFolder, p);
        } catch (e) {
          if (p !== before) await serveOn(before);
          return `The port could not be saved: ${(e as Error).message}`;
        }
        firstPort = p;
        blocker = undefined;
        updateNotice();
        await syncAlso(true);
        return undefined;
      } finally {
        checking = false;
      }
    },
    async moveFiles() {
      const result = await moveAddresses(places(), port);
      await syncAlso(true);
      return result;
    },
  };

  await claimPort();
  await syncAlso(true).catch(() => undefined);

  // Now and then: while another process serves the dashboard, check that it still does, and take
  // over when it has gone (stopped from the dashboard, or its Session ended), so the page stays up.
  // While this one serves it on another port than the first, move back to the first port as soon as
  // it is free, or share the hub there, so the dashboard's address goes back to the usual one.
  const refresh = async () => {
    if (checking) return;
    checking = true;
    try {
      // the port was changed from outside, with `progressor-mcp port`
      const kept = options.port ?? keptPort(portFolder);
      if (kept !== firstPort) {
        firstPort = kept;
        if (role === "serving") left.add(port);
      }
      if (role === "serving") {
        if (port !== firstPort) {
          blocker = undefined;
          await tryPort(firstPort);
          updateNotice();
        }
        await syncAlso();
      } else {
        const info = await hubInfo(port);
        if (canShare(info)) {
          holdOffUntil = 0;
          // the hub moved to another port and still answers here for a while: follow it
          if (port !== firstPort && canShare(await hubInfo(firstPort))) port = firstPort;
          // the background dashboard takes over from an AI session's process that got the port while it was away
          if (options.background && info?.hub === HUB_VERSION && !info.background) await tryPort(port);
        } else if (Date.now() >= holdOffUntil) await claimPort();
      }
      // the setting may have been changed by another process, or the computer may have joined another network
      await syncNetwork();
    } finally {
      checking = false;
    }
  };
  const watcher = setInterval(() => void refresh().catch(() => undefined), hubCheckMs);
  watcher.unref();

  return {
    get url() {
      const base = `http://localhost:${port}/`;
      if (entry) return `${base}?project=${encodeURIComponent(entry.id)}`;
      return workspace ? `${base}?workspace=${encodeURIComponent(workspace.id)}` : base;
    },
    get role() {
      return role;
    },
    get port() {
      return port;
    },
    get notice() {
      return notice;
    },
    project: entry,
    refresh,
    async close() {
      clearInterval(watcher);
      await stopServing();
    },
    syncIdle: () => lastSync,
  };
}

export type DashboardApi = ReturnType<typeof dashboardApi>;
/** `pid` is missing from hubs older than 0.3.2. */
export type InfoView = { app: "progressor"; hub: number; version: string; build?: string; editor: string; pid?: number; background?: boolean };
export type RoadmapView = ReturnType<DashboardApi["roadmap"]>;
export type GoalView = NonNullable<ReturnType<DashboardApi["goal"]>>;
export type GoalSummary = GoalView["goal"];
export type OverviewView = ReturnType<Hub["overview"]>;
export type ServersView = ReturnType<Hub["servers"]>;
export type SearchView = ReturnType<Hub["search"]>;
export type StatsView = ReturnType<DashboardApi["stats"]>;
export type AllStatsView = ReturnType<Hub["allStats"]>;
export type AllMilestonesView = ReturnType<Hub["allMilestones"]>;
