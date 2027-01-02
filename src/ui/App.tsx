import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BACKLOG_BIG } from "../backlog.js";
import { DEFAULT_EDITOR, editorUrl } from "../dashboard/editor.js";
import type { GoalSchedule } from "../schedule.js";
import { memoryFigures, memorySentence, wholeMb } from "../memoryWords.js";
import { type ProjectEntry, type RoadmapView, removeProjectFromDashboard, showInFolder, useDashboard, useOverview, useSearch, useProjectLayout, useServers, usePageStaleness, useSettings, useStored, useStoredJson, renewPhoneTopic, resetComputerSettings, saveSettings } from "./data.js";
import { HotfixPage } from "./HotfixPage.js";
import { LiveSessions } from "./LiveSessions.js";
import { RisksPage } from "./RisksPage.js";
import { NotesPage } from "./NotesPage.js";
import { TagsShown } from "./Tags.js";
import { MilestonesPage } from "./MilestonesPage.js";
import { BacklogPage } from "./BacklogPage.js";
import { ReadinessPage } from "./ReadinessPage.js";
import { WhatsNew, changelog } from "./WhatsNew.js";
import { ContextPage } from "./ContextPage.js";
import { WishlistPage } from "./WishlistPage.js";
import { StatsPage } from "./StatsPage.js";
import { BoardPage } from "./BoardPage.js";
import { ImportPlan } from "./ImportPlan.js";
import { HistoryPage } from "./HistoryPage.js";
import { HandoffsPage } from "./HandoffsPage.js";
import { CalendarPage } from "./CalendarPage.js";
import { GlossaryPage } from "./GlossaryPage.js";
import { PAGE_HASH, PAGE_ICON, settingsHash, settingsRoute, PAGE_TITLE, type Page, type Route, breadcrumbs, everyProjectPage, initialRoute, newHash, pageHeading, routeFromHash, tabTitle } from "./route.js";
import { EverywherePage } from "./EverywherePage.js";
import { AllStatsPage } from "./AllStatsPage.js";
import { Breadcrumbs } from "./Breadcrumbs.js";
import { ErrorBoundary } from "./ErrorBoundary.js";
import { describeSystem, REPO_URL, issueUrl } from "./feedback.js";
import { CoffeeButton } from "./Coffee.js";
import { SyncBadge } from "./SyncBadge.js";
import { type Finished, type FinishedSort, type GroupBy, type Seen, FINISHED_SORT_DEFAULT, FINISHED_SORT_KEY, FINISHED_SORT_WORDS, GROUP_BY_DEFAULT, GROUP_BY_KEY, GROUP_BY_WORDS, addedOf, dayGroups, doneMark, finishedOf, groupGoals, groupOpen, hideAll, isFinishedSort, isGroupBy, seenOnFirstVisit, sortFinished } from "./goalList.js";
import { GoalPage } from "./GoalPage.js";
import { Home } from "./HomePage.js";
import { type PutOff, RISK_WHY, homeSections, needsWhy, projectInitials, sidebarFacts, sidebarSections } from "./home.js";
import { Icon, Ring } from "./Icon.js";
import { Choice, GoalMenu } from "./Menus.js";

import { PROJECTS_OPENED_KEY, PROJECT_ORDER_KEY, type ProjectOrder, layoutFor, orderNow, orderProjects } from "./projectList.js";
import { SideProjects } from "./SideProjects.js";
import { SetupHint, useSetupNeeds } from "./SetupNeeds.js";
import { TryOneByOne, Walkthrough, type WalkGoal } from "./TryOneByOne.js";
import { type SearchHit, SearchBox } from "./Search.js";
import { Conversation } from "./Talk.js";
import { latestReply, unreadReplies } from "./talkView.js";
import { type Snapshot, finishedNote, newlyFinished, snapshot } from "./notify.js";
import { Settings } from "./Settings.js";
import { SETTINGS_SECTIONS } from "./settings/index.js";
import { settingsPages } from "./settings/groups.js";
import { SettingsNotice } from "./SettingsNotice.js";
import { UpdateNotice } from "./UpdateNotice.js";
import { InstallPrompt } from "./InstallPrompt.js";
import { featureOn, pageShown } from "../features.js";
import { StuckPage } from "./StuckPage.js";
import { UsagePage } from "./UsagePage.js";
import { canPopUp, editorName } from "./settings/Look.js";
import type { SettingsContext, Theme } from "./settings/index.js";
import { resolveTheme, savedTheme } from "./theme.js";
import { Tour, type TourEnd } from "./Tour.js";
import { SAMPLE_GOALS, SAMPLE_ID, setSample, useSample } from "./sample.js";
import type { TourShow } from "./tourSteps.js";
import { onOpen, setTourOnOpen, setWhatsNewAuto, tourClosed, tourOnOpen, whatsNewAuto } from "./firstLook.js";
import type { FileLink } from "./Steps.js";
import { goalState, resourceWords } from "./words.js";
import { Loading, busyClass } from "./Loading.js";

/** The Settings pages the gear's menu lists by name; the rest are one click away under All settings. */
const QUICK_SETTINGS = ["features", "notifications", "connections"];

type Goal = RoadmapView["goals"][number];

/** The Goal shown first: one waiting on the Developer, else one being worked on, else a paused one, else the next planned one. */
function defaultGoal(goals: Goal[]): string | undefined {
  const waiting = goals.find((g) => g.waitingOnYou && (g.status === "active" || g.status === "paused" || g.status === "testing"));
  if (waiting) return waiting.id;
  for (const status of ["active", "paused", "planned", "done"])
    for (const g of goals) if (g.status === status) return g.id;
  return goals[0]?.id;
}

/** The talk with the whole project, in the dashboard's API: the goal routes with this ID (project.ts). */
const PROJECT_TALK = "_project";
/** The browser's storage keys as they were when the page loaded, before it wrote any: tells someone updating from a brand-new browser (firstLook.ts). */
/** Whether the page was opened by a link to a project or a goal, which the tour must not hide behind the sample. */
const linkedAtLoad = new URLSearchParams(location.search).has("project") || location.hash.startsWith("#/goal/");
const KEYS_AT_LOAD: string[] = (() => {
  try {
    return Object.keys(localStorage);
  } catch {
    return [];
  }
})();

function useToast() {
  const [message, setMessage] = useState<string>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((m: string) => {
    setMessage(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(undefined), 2400);
  }, []);
  const node = (
    <div className={`toast ${message ? "show" : ""}`} role="status" aria-live="polite">
      {message}
    </div>
  );
  return [show, node] as const;
}

const projectFromUrl = () => new URLSearchParams(location.search).get("project") ?? undefined;
const workspaceFromUrl = () => new URLSearchParams(location.search).get("workspace") ?? undefined;

/** Changes some of the address's parameters (project, workspace), keeping the others and the Goal in the hash. */
function setParams(changes: Record<string, string | undefined>, how: "push" | "replace" = "replace") {
  const params = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(changes)) {
    if (v === undefined) params.delete(k);
    else params.set(k, v);
  }
  const query = params.toString();
  const url = `${query ? `?${query}` : location.pathname}${how === "push" ? "" : location.hash}`;
  if (how === "push") history.pushState(null, "", url);
  else history.replaceState(null, "", url);
}

const isPhone = () => matchMedia("(max-width: 900px)").matches;

export function App() {
  const [pickedProject, setPickedProject] = useState<string | undefined>(projectFromUrl);
  const [pickedWorkspace, setPickedWorkspace] = useState<string | undefined>(workspaceFromUrl);
  // The page shown, from the address's hash (route.ts): a goal's, or one of the other pages.
  const [route, setRoute] = useState<Route>(() => initialRoute(location.hash, projectFromUrl()));
  // An old address (#/stats) opens its page under the new one (#/dashboard).
  useEffect(() => {
    const moved = () => {
      const to = newHash(location.hash);
      if (to) history.replaceState(null, "", `${location.pathname}${location.search}${to}`);
    };
    moved();
    addEventListener("hashchange", moved);
    return () => removeEventListener("hashchange", moved);
  }, []);
  const { page, goal: picked } = route;
  // The top bar's Settings menu, listing the Settings pages.
  const [settingsMenu, setSettingsMenu] = useState(false);
  const [storedTheme, setTheme] = useStored<Theme>("progressor.theme", undefined);
  const theme = savedTheme(storedTheme);
  const [finished, setFinished] = useStored<Finished>("progressor.finished", undefined);
  const [showHidden, setShowHidden] = useStored<"1">("progressor.show-hidden", undefined);
  // How the Finished list is ordered and grouped (goalList.ts); a stored value that is not one of the choices counts as the default.
  const [storedSort, setFinishedSort] = useStored<FinishedSort>(FINISHED_SORT_KEY, undefined);
  const [storedGroup, setGroupBy] = useStored<GroupBy>(GROUP_BY_KEY, undefined);
  const finishedSort = isFinishedSort(storedSort) ? storedSort : FINISHED_SORT_DEFAULT;
  const groupBy = isGroupBy(storedGroup) ? storedGroup : GROUP_BY_DEFAULT;
  const [sortOpen, setSortOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useStored<"1">("progressor.done-open", undefined);
  /** The finished goal on screen when the Developer closed Finished, so it stays closed for that goal. */
  const [doneClosedFor, setDoneClosedFor] = useStored<string>("progressor.done-closed-for", undefined);
  const [putOff, setPutOff] = useStoredJson<PutOff>("progressor.put-off", {});
  // "Try them one by one" from the sidebar: the goals it was opened over.
  const [sideWalk, setSideWalk] = useState<WalkGoal[]>();
  const [editorChoice, setEditorChoice] = useStored<string>("progressor.editor", undefined);
  const [panel, setPanel] = useState<"help">();
  const [showChanges, setShowChanges] = useState(false);
  const [seenChanges, setSeenChanges] = useStored<string>("progressor.seenChanges", undefined);
  const [drawer, setDrawer] = useState(false);
  // On a wide window the sidebar can be folded away; on a narrow one it is a drawer instead.
  const [collapsed, setCollapsed] = useStored<"1">("progressor.sidebar-collapsed", undefined);
  const toggleSidebar = () => (isPhone() ? setDrawer(!drawer) : setCollapsed(collapsed ? undefined : "1"));
  // On a phone the drawer covers the page: whatever opens another page or project closes it.
  useEffect(() => {
    if (isPhone()) setDrawer(false);
  }, [page, picked, pickedProject, pickedWorkspace]);
  const [servers, reloadServers] = useServers();
  const memory = servers && servers !== "unsupported" && servers.servers.length > 0 ? memoryFigures(servers.servers) : undefined;
  const [query, setQuery] = useState("");
  const hits = useSearch(query);
  const [goalMenu, setGoalMenu] = useState<{ id: string; at: { x: number; y: number } }>();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [toast, toastNode] = useToast();
  // The first-run tour: on a brand-new browser, never when the browser can't remember it (firstLook.ts), and again from Help or Settings.
  const [touring, setTouring] = useState(false);
  const browserStore = () => {
    try {
      return localStorage;
    } catch {
      const none = () => {
        throw new Error("no storage");
      };
      return { getItem: none, setItem: none, removeItem: none };
    }
  };
  // Whether the tour opens by itself when the page opens (Settings › Look).
  const [tourAuto, setTourAutoState] = useState(() => tourOnOpen(browserStore()));
  const setTourAuto = (on: boolean) => {
    setTourOnOpen(browserStore(), on);
    setTourAutoState(tourOnOpen(browserStore()));
  };
  // Whether What's new opens by itself on new versions (Don't show again turns it off).
  const [autoNew, setAutoNewState] = useState(() => whatsNewAuto(browserStore()));
  const setAutoNew = (on: boolean) => {
    setAutoNewState(on);
    setWhatsNewAuto(browserStore(), on);
  };

  // Without a project in the address, the page is Home: every project, or one Workspace's.
  const onHome = !pickedProject;
  const [goalId, setGoalId] = useState<string | undefined>(picked);
  const { info, projects, workspaces, roadmap, goal: shownView, connection, error, refresh } = useDashboard(pickedProject, goalId);
  const stale = usePageStaleness(info, connection);
  const project = projects?.find((p) => p.id === pickedProject);
  // While the tour runs, the page shows the sample project instead of the person's (sample.ts).
  const sample = useSample();
  const overview = useOverview(true);
  const [layout, saveLayout] = useProjectLayout();
  const [pickedOrder, setPickedOrder] = useStored<ProjectOrder>(PROJECT_ORDER_KEY, undefined);
  const [opened, setOpened] = useStoredJson<Record<string, number>>(PROJECTS_OPENED_KEY, {});
  const order = orderNow(pickedOrder, layout);
  const inOrder = <P extends { id: string; name: string; root: string }>(list: P[]): P[] => {
    const goals = new Map((overview ?? []).map((p) => [p.id, p.goals]));
    return orderProjects(list.map((p) => ({ ...p, goals: goals.get(p.id) ?? [] })), order, opened, layout);
  };
  const homeOverview = useMemo(() => overview && orderProjects(overview, order, opened, layout), [overview, order, opened, layout]);
  const { needs: setupNeeds, reload: reloadSetup } = useSetupNeeds();
  // The sidebar's counts and working marks, from the same overview Home uses.
  const sideFacts = overview ? sidebarFacts(overview, homeSections(overview, putOff, Date.now())) : undefined;
  const [popUps, setPopUps] = useStored<"on">("progressor.pop-ups", undefined);
  const lastLook = useRef<Snapshot | undefined>(undefined);

  const goals = roadmap?.goals ?? [];
  // Hidden and seen Goals are this browser's view of one project.
  const projectId = pickedProject;
  // the sample keeps nothing in this browser
  const kept = projectId !== SAMPLE_ID ? projectId : undefined;
  const [hidden, setHidden] = useStoredJson<string[]>(kept && `progressor.hidden.${kept}`, []);
  const [seen, setSeen, visited] = useStoredJson<Seen>(kept && `progressor.seen.${kept}`, {});
  // When this browser last read the AI's replies to messages about the whole project (talkView.ts).
  const [readReplies, setReadReplies, readBefore] = useStoredJson<string>(kept && `progressor.read-replies.${kept}`, "");
  const roadmapIsProjects = !!roadmap && roadmap.root === project?.root;
  useEffect(() => {
    if (roadmapIsProjects && !visited) setSeen(seenOnFirstVisit(goals));
  }, [roadmapIsProjects, visited, goals, setSeen]);
  const grouped = groupGoals(goals, { finished: finished ?? "auto", seen: visited ? seen : seenOnFirstVisit(goals), hidden });
  // Without a pick, the Goal on screen stays on screen as the plan changes; the default is chosen once per project.
  const shownBefore = useRef<{ project: string | undefined; goal: string | undefined }>({ project: undefined, goal: undefined });
  const keptGoal = shownBefore.current.project === projectId ? shownBefore.current.goal : undefined;
  const effectiveGoal = page !== "goal"
    ? undefined
    : picked && goals.some((g) => g.id === picked)
      ? picked
      : keptGoal && goals.some((g) => g.id === keptGoal)
        ? keptGoal
        : defaultGoal([...grouped.open, ...grouped.done]) ?? goals[0]?.id;
  if (roadmapIsProjects && effectiveGoal) shownBefore.current = { project: projectId, goal: effectiveGoal };
  useEffect(() => setGoalId(effectiveGoal), [effectiveGoal]);
  const hideGoal = (id: string, hide: boolean) => {
    setHidden(hide ? [...hidden.filter((h) => h !== id), id] : hidden.filter((h) => h !== id));
    setGoalMenu(undefined);
    if (hide) toast("Hidden from this list; the plan is unchanged. Find it under Hidden.");
  };
  const markSeen = (g: Goal) => {
    if (seen[g.id] !== doneMark(g)) setSeen({ ...seen, [g.id]: doneMark(g) });
  };
  // This project's put-off manual tests, by goal ID, for the sidebar.
  const putOffHere: PutOff = Object.fromEntries(
    Object.entries(putOff).flatMap(([k, v]) => (projectId && k.startsWith(`${projectId}/`) ? [[k.slice(projectId.length + 1), v]] : [])),
  );
  const onPutOff = (key: string, untried: number) => {
    setPutOff({ ...putOff, [key]: untried });
    toast("Put off. It comes back when your AI adds something new to try.");
  };

  // Every untried manual test in this project, for the sidebar's Manual tests link.
  const untriedTotal = goals.reduce((n, g) => n + (g.status === "dropped" ? 0 : (g.untriedTests ?? 0)), 0);
  const editor = editorChoice ?? info?.editor ?? DEFAULT_EDITOR;
  const shownGoal = shownView && shownView.goal.id === effectiveGoal ? shownView : undefined;
  // Looking at a finished Goal is what the green dot asks for; after that it moves to Finished.
  const shownListed = goals.find((g) => g.id === shownGoal?.goal.id);
  useEffect(() => {
    if (shownListed?.status === "done" && visited) markSeen(shownListed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownListed?.id, shownListed?.status, shownListed?.done, shownListed?.total, visited]);

  useEffect(() => {
    const onNavigate = () => {
      setPickedProject(projectFromUrl());
      setPickedWorkspace(workspaceFromUrl());
      setRoute(routeFromHash(location.hash));
    };
    addEventListener("hashchange", onNavigate);
    addEventListener("popstate", onNavigate);
    return () => {
      removeEventListener("hashchange", onNavigate);
      removeEventListener("popstate", onNavigate);
    };
  }, []);
  const closeAll = () => {
    setSwitcherOpen(false);
    setSettingsMenu(false);
    setPanel(undefined);
    if (isPhone()) setDrawer(false);
  };
  /** Shows a page of the project (or Home, for Settings), keeping the project in the address. */
  const show = (r: Route) => {
    const hash = r.page === "goal" ? (r.goal ? `#/goal/${encodeURIComponent(r.goal)}` : "") : r.page === "settings" ? settingsHash(r.settingsPage) : PAGE_HASH[r.page];
    history.replaceState(null, "", `${location.pathname}${location.search}${hash}`);
    setRoute(r);
    closeAll();
  };
  const pickGoal = (id: string) => show({ page: "goal", goal: id });
  const openPage = (p: Exclude<Page, "goal">) => show({ page: p });
  /** Opens one Settings page (the first when none is named), also by an old page's ID such as "sync". */
  const openSettings = (id?: string) => show(settingsRoute(id));
  useEffect(() => {
    if (pickedProject && !sample) setOpened({ ...opened, [pickedProject]: Date.now() });
    // only when another project is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedProject, sample]);
  const pickProject = (id: string, goalId?: string) => {
    setParams({ project: id, workspace: undefined }, "push");
    if (goalId) history.replaceState(null, "", `${location.search}#/goal/${encodeURIComponent(goalId)}`);
    setPickedProject(id);
    setRoute({ page: "goal", ...(goalId ? { goal: goalId } : {}) });
    closeAll();
    scrollMainToTop();
  };
  // A desktop pop-up for each goal that finished since the last look at every project (notify.ts).
  useEffect(() => {
    // the sample's finished goals are not news, and the last look at the real ones stays as it was
    if (!overview || sample) return;
    const finished = newlyFinished(lastLook.current, overview);
    lastLook.current = snapshot(overview);
    if (popUps !== "on" || canPopUp() !== "granted") return;
    for (const f of finished) {
      const { title, body, tag } = finishedNote(f);
      const pop = new Notification(title, { body, tag });
      pop.onclick = () => {
        window.focus();
        pickProject(f.project.id, f.goal.id);
        pop.close();
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overview]);
  const switchPopUps = async (on: boolean) => {
    if (!on) return setPopUps(undefined);
    if (canPopUp() === "unsupported") return toast("This browser can't show desktop pop-ups.");
    const answer = await Notification.requestPermission();
    if (answer !== "granted") return toast("Your browser didn't allow pop-ups. Allow notifications for this site in the browser's settings, then try again.");
    setPopUps("on");
    new Notification("Pop-ups are on", { body: "You'll get one like this when a goal is finished.", tag: "progressor-pop-ups-on" });
  };
  // The settings for how Progressor works, kept on this computer, as they are for the project shown.
  const [computer, setComputer] = useSettings(projectId);
  /** Whether a page may be shown: not when its feature is switched off in Settings (features.ts). */
  const shown = (name: string) => pageShown(computer?.settings.features, name);
  // With the Board switched off, a project opens on its Statistics (or its goals, with those off too).
  const boardOff = page === "board" && !!computer && !shown("board");
  useEffect(() => {
    if (boardOff) show({ page: shown("dashboard") ? "dashboard" : "goal" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardOff]);
  const settingsContext: SettingsContext = {
    theme, setTheme, popUps, switchPopUps, setPopUps, finished, setFinished,
    editor, info, setEditorChoice, putOff, setPutOff,
    servers, reloadServers: reloadServers, toast,
    tourOnOpen: tourAuto, setTourOnOpen: setTourAuto, takeTour: () => startTour(),
    computer, projectId,
    save: async (section, values, forProject) => setComputer(await saveSettings(section, values, forProject ? projectId : undefined)),
    resetComputer: async (section) => setComputer(await resetComputerSettings(section)),
    renewTopic: async () => setComputer(await renewPhoneTopic()),
  };
  const goHome = () => {
    setParams({ project: undefined, workspace: undefined }, "push");
    setPickedProject(undefined);
    setPickedWorkspace(undefined);
    setRoute({ page: "goal" });
    closeAll();
  };

  const openHit = (hit: SearchHit) => {
    if (hit.kind === "project") return pickProject(hit.project.id);
    if (hit.kind === "goal") return pickProject(hit.project.id, hit.id);
    if (hit.kind === "task" && hit.goal) return pickProject(hit.project.id, hit.goal.id);
    pickProject(hit.project.id);
  };

  useLayoutEffect(() => {
    const apply = () => {
      // Light is the default; an old saved "vibrant" or "light" is Light too (see theme.ts)
      document.documentElement.dataset.theme = resolveTheme(theme, matchMedia("(prefers-color-scheme: dark)").matches);
    };
    apply();
    if (theme !== "system") return;
    const system = matchMedia("(prefers-color-scheme: dark)");
    system.addEventListener("change", apply);
    return () => system.removeEventListener("change", apply);
  }, [theme]);

  useEffect(() => {
    const where = onHome ? (workspaces?.find((w) => w.id === pickedWorkspace)?.name ?? "Home") : undefined;
    document.title = tabTitle({ page: onHome && !everyProjectPage(page) ? "goal" : page, ...(project ? { project: project.name } : {}), ...(shownGoal ? { goal: shownGoal.goal.title } : {}), ...(where ? { home: where } : {}) });
  }, [shownGoal, project, onHome, page, workspaces, pickedWorkspace]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.("input, textarea, select, [contenteditable]")) return;
      if (e.key === "Escape") {
        setPanel(undefined);
        setGoalMenu(undefined);
        setSwitcherOpen(false);
        setDrawer(false);
      }
      if (e.key === "[" && !e.ctrlKey && !e.metaKey && !e.altKey) toggleSidebar();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  // "Open in file" is a real link to the editor's URL, so hovering shows where it goes.
  const fileLink: FileLink = (path, line) => ({
    href: roadmap ? editorUrl({ editor, root: roadmap.root, path, line }) : undefined,
    onClick: () => toast(`Opening ${path}${line ? `:${line}` : ""} in ${editorName(editor)}…`),
  });
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    toast("Copied. Paste it into your AI chat.");
  };

  // The chat working on a Goal, if one holds it: whether it is still open says if the AI stopped.
  const sessionChips = roadmap?.sessions ?? [];
  const stateOf = (g: Pick<Goal, "id" | "status" | "updatedAt" | "waitingOnYou" | "counts" | "fromElsewhere"> & { blocked?: boolean }) => {
    const s = sessionChips.find((x) => x.goal === g.id);
    return {
      status: g.status,
      updatedAt: g.updatedAt,
      running: s?.running,
      waitingOnYou: g.waitingOnYou,
      helpers: g.counts["with a helper"],
      fromElsewhere: g.fromElsewhere,
      blocked: g.blocked,
    };
  };
  // "updated 2 min ago" moves on by itself.
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  const scheduleOf = (id: string): GoalSchedule | undefined => roadmap?.schedule?.goals.find((x) => x.id === id);

  const goalRow = (g: Goal, why?: string) => {
    const fresh = grouped.fresh.has(g.id);
    const working = !why && goalState(stateOf(g)).state === "working";
    return (
      <button key={g.id} className={`goal-row ${g.status} ${why ? "you" : ""} ${working ? "working" : ""}`} aria-current={page === "goal" && g.id === effectiveGoal}
        title={[g.title, why, "Right-click to hide it from this list."].filter(Boolean).join("\n")}
        onClick={() => pickGoal(g.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          setGoalMenu({ id: g.id, at: { x: e.clientX, y: e.clientY } });
        }}>
        <Ring done={g.done} total={g.total} finished={g.status === "done"} />
        <span className="t">{g.hotfix && g.status !== "done" && <span className="hotfix-tag" title="A bug to fix before anything else">Hotfix</span>}{g.title}{fresh && <span className="fresh" role="img" aria-label="finished, not looked at yet" />}</span>
        <span className="n">{g.total ? `${g.done}/${g.total}` : ""}</span>
        {why && <span className="why">{why}</span>}
      </button>
    );
  };
  /** A serious risk nothing is reducing: a small line in Inbox that opens the Risks page. */
  const riskRow = (r: { id: string; title: string }) => (
    <button key={`risk-${r.id}`} className="goal-row you risk-row" title={`${r.title}\n${RISK_WHY}. Open the Risks page.`} onClick={() => openPage("risks")}>
      <Icon name="warning" />
      <span className="t">{r.title}</span>
      <span className="n" />
      <span className="why">{RISK_WHY}</span>
    </button>
  );
  const seriousRisks = shown("risks") ? roadmap?.seriousRisks ?? [] : [];
  const menuGoal = goalMenu && goals.find((g) => g.id === goalMenu.id);
  const latest = changelog.releases[0];
  /** A release this browser has not opened What's new for yet. */
  const unseen = !!latest && seenChanges !== latest.title;
  const openChanges = () => {
    setPanel(undefined);
    setShowChanges(true);
    if (latest) setSeenChanges(latest.title);
  };
  const closeChanges = useCallback(() => setShowChanges(false), []);
  // The tour shows the sample project, and the page goes back to exactly where it was when it ends.
  const beforeTour = useRef<string | undefined>(undefined);
  const startTour = () => {
    beforeTour.current ??= `${location.pathname}${location.search}${location.hash}`;
    setPanel(undefined);
    setSample(true);
    setTouring(true);
  };
  /** Goes to an address without a history entry, as the page would on opening it. */
  const goTo = (url: string) => {
    history.replaceState(null, "", url);
    setPickedProject(projectFromUrl());
    setPickedWorkspace(workspaceFromUrl());
    setRoute(initialRoute(location.hash, projectFromUrl()));
  };
  const showSample = useCallback((show: TourShow) => {
    const at = `${location.pathname}?project=${SAMPLE_ID}`;
    if (show === "home") goTo(location.pathname);
    else if (show === "apps") {
      // AI apps is about a real folder: show the project open before the walkthrough, if there was one
      const before = new URL(beforeTour.current ?? "", location.href).searchParams.get("project");
      goTo(`${location.pathname}${before && before !== SAMPLE_ID ? `?project=${encodeURIComponent(before)}` : ""}${settingsHash("apps")}`);
    }
    else if (show === "goal" || show === "needs") goTo(`${at}#/goal/${encodeURIComponent(SAMPLE_GOALS[show === "goal" ? "active" : "needs"])}`);
    else goTo(`${at}${PAGE_HASH[show]}`);
    closeAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Finishing it or Don't show again stops it for good; Skip and × let it come back once (firstLook.ts).
  const closeTour = useCallback((how: TourEnd) => {
    setTouring(false);
    setSample(false);
    if (beforeTour.current !== undefined) goTo(beforeTour.current);
    beforeTour.current = undefined;
    tourClosed(browserStore(), how);
    setTourAutoState(tourOnOpen(browserStore()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Once the page has something on it: the tour on a first visit (What's new then counts as seen), or
  // What's new the first time after the version changes (firstLook.ts).
  const loaded = projects !== undefined;
  useEffect(() => {
    if (!loaded) return;
    const opens = onOpen(browserStore(), latest?.title, KEYS_AT_LOAD, linkedAtLoad);
    setTourAutoState(tourOnOpen(browserStore()));
    if (opens.tour) {
      startTour();
      if (latest) setSeenChanges(latest.title);
    } else if (opens.whatsNew) openChanges();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);
  const openPanel = (which: "help") => setPanel(panel === which ? undefined : which);
  // The Settings page lists the running servers; look again each time it opens.
  useEffect(() => {
    if (page === "settings") reloadServers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);
  const projectMessages = roadmapIsProjects ? (roadmap?.projectTalk?.messages ?? []) : [];
  const newestReply = latestReply(projectMessages);
  // Reading the page reads every reply; a browser opening the project for the first time starts with none unread.
  useEffect(() => {
    if (!roadmapIsProjects) return;
    if ((page === "talk" || !readBefore) && (newestReply ?? "1970-01-01T00:00:00.000Z") > readReplies) setReadReplies(newestReply ?? "1970-01-01T00:00:00.000Z");
  }, [roadmapIsProjects, page, readBefore, newestReply, readReplies, setReadReplies]);
  const unread = page === "talk" ? 0 : unreadReplies(projectMessages, readReplies || undefined);
  const clearFinished = (list: Goal[]) => {
    setHidden(hideAll(hidden, list.map((g) => g.id)));
    toast(`Cleared ${list.length} finished ${list.length === 1 ? "goal" : "goals"}. The plan keeps them; find them under Hidden.`);
  };
  const freshGoals = grouped.open.filter((g) => grouped.fresh.has(g.id));
  // The Finished list in the chosen order, under day headings when sorted by a date or grouped by the day added.
  const finishedLists = (() => {
    const sorted = sortFinished(grouped.done, finishedSort);
    const byAdded = groupBy === "added" || finishedSort === "added-new";
    if (finishedSort === "name" && !byAdded) return [{ key: "all", heading: "", goals: sorted }];
    const when = byAdded ? addedOf : finishedOf;
    const order = finishedSort === "finished-old" && !byAdded ? "oldest" : "newest";
    return dayGroups(sorted, when, order).map((x) => ({ key: x.key, heading: x.heading, goals: x.items }));
  })();
  const doneShown = groupOpen({ pinned: !!doneOpen, closedFor: doneClosedFor, holdsShown: grouped.done.some((g) => g.id === effectiveGoal), shown: effectiveGoal });

  // The page's heading, named after its project: "Bindery Dashboard".
  const heading = page === "goal" ? "" : pageHeading(page, project?.name);
  const main = page === "settings" ? (
    <Settings ctx={settingsContext} page={route.settingsPage} section={route.settingsSection} onPage={openSettings} />
  ) : page !== "goal" && !shown(page) ? (
    <div className="placeholder">
      <h2>This feature is switched off</h2>
      You can switch it back on under Settings, Features. Nothing was deleted.
      <div><button className="btn ghost" onClick={() => openSettings("features")}>Open Settings</button></div>
    </div>
  ) : page === "statistics" ? (
    <AllStatsPage onOpenProject={(id) => { pickProject(id); openPage("dashboard"); }} onOpenGoal={(id, goal) => pickProject(id, goal)} version={overview} />
  ) : page === "stuck" ? (
    <StuckPage overview={overview} questions={shown("talk")} onOpen={pickProject} />
  ) : page === "glossary" ? (
    <GlossaryPage />
  ) : page === "usage" ? (
    <UsagePage version={overview} onOpenSettings={() => openSettings("estimates")} />
  ) : page === "rules" || page === "computer" || page === "me" ? (
    <EverywherePage page={page} />
  ) : error && !projects ? (
    <div className="placeholder">
      <h2>Can't reach Progressor</h2>
      Progressor runs while your AI chat is open, so it has most likely closed. Open your AI chat again and this page comes back by itself.
      <small className="detail">{error}</small>
    </div>
  ) : !projects ? (
    <Loading size="page" />
  ) : projects.length === 0 ? (
    <div className="placeholder">
      <h2>Nothing here yet</h2>
      Tell your AI what you want to build. Your project shows up here as soon as it plans the first goal, and this page follows along by itself.
    </div>
  ) : onHome ? (
    <Home overview={homeOverview} layout={layoutFor(layout, order)} workspaces={workspaces ?? []} only={pickedWorkspace} query={query} hits={hits}
      putOff={putOff} onPutOff={onPutOff} onOpen={pickProject} onOpenStats={shown("statistics") ? (id) => { pickProject(id); openPage("dashboard"); } : undefined} onOpenRisks={(id) => { pickProject(id); openPage("risks"); }} onOpenMilestones={(id) => { pickProject(id); openPage("milestones"); }} onShowAll={goHome} />
  ) : roadmap === null || (roadmap === undefined && !project) ? (
    <div className="placeholder">
      <h2>Nothing planned here yet</h2>
      Tell your AI what you want to build in this project. Its plan shows up here by itself.
      <div><button className="btn ghost" onClick={goHome}>Back to Home</button></div>
    </div>
  ) : !roadmap ? (
    <Loading size="page" />
  ) : page === "board" && projectId ? (
    <BoardPage heading={heading} goals={goals} working={(g) => goalState(stateOf(g)).state === "working"} onOpenGoal={pickGoal}
      extra={featureOn(computer?.settings.features, "importPlans") ? <ImportPlan projectId={projectId} toast={toast} /> : undefined}
      options={{ finished: finished ?? "auto", seen: visited ? seen : seenOnFirstVisit(goals), hidden, putOff: putOffHere, sort: finishedSort }} />
  ) : page === "dashboard" && projectId ? (
    <StatsPage heading={heading} projectId={projectId} roadmap={roadmap} onOpenGoal={pickGoal} checkup={featureOn(computer?.settings.features, "checkup")} />
  ) : page === "history" && projectId ? (
    <HistoryPage heading={heading} projectId={projectId} roadmap={roadmap} toast={toast} />
  ) : page === "handoffs" && projectId ? (
    <HandoffsPage heading={heading} projectId={projectId} roadmap={roadmap} toast={toast} />
  ) : page === "calendar" && projectId ? (
    <CalendarPage heading={heading} projectId={projectId} roadmap={roadmap} onOpenGoal={pickGoal} />
  ) : page === "hotfix" && projectId ? (
    <HotfixPage heading={heading} projectId={projectId} goals={roadmap.goals} onOpen={pickGoal} onAdded={(id) => { refresh(); pickGoal(id); toast("Hotfix added. Your AI takes it as soon as it finishes the task it is on."); }} />
  ) : page === "wishlist" && projectId ? (
    <WishlistPage heading={heading} projectId={projectId} wishes={roadmap.wishes} onChanged={refresh} />
  ) : page === "notes" && projectId && shown("notes") ? (
    <NotesPage key={projectId} heading={heading} projectId={projectId} roadmap={roadmap} onOpenGoal={pickGoal} />
  ) : page === "milestones" && projectId ? (
    <MilestonesPage heading={heading} projectId={projectId} roadmap={roadmap} onOpenGoal={pickGoal} />
  ) : page === "risks" && projectId ? (
    <RisksPage heading={heading} projectId={projectId} roadmap={roadmap} onOpenGoal={pickGoal} />
  ) : page === "backlog" && projectId ? (
    <BacklogPage heading={heading} projectId={projectId} roadmap={roadmap} onOpenGoal={pickGoal} onChanged={refresh} toast={toast} />
  ) : page === "readiness" && projectId ? (
    <ReadinessPage heading={heading} projectId={projectId} roadmap={roadmap} onOpenGoal={pickGoal} onOpenRisks={() => openPage("risks")} />
  ) : page === "context" && projectId ? (
    <ContextPage heading={heading} projectId={projectId} rules={roadmap.standingInstructions} context={roadmap.context} onChanged={refresh} version={roadmap} />
  ) : page === "talk" && projectId ? (
    <div className="page">
      <h1 className="page-title">{heading}</h1>
      <p className="page-sub">
        For anything about the whole project, such as "stop everything" or "start on the logo next". Any AI chat working in this project reads it at its
        next task, or as soon as you type in the chat, and answers here.
      </p>
      <div className="section">
        <Conversation projectId={projectId} goalId={PROJECT_TALK} onChanged={refresh}
          view={{ messages: roadmap.projectTalk?.messages ?? [], questions: [], graph: { nodes: [], edges: [] } }} />
      </div>
    </div>
  ) : goals.length === 0 ? (
    <div className="placeholder">
      <h2>No goals yet</h2>
      Tell your AI what you want to build. It plans the work as a goal with tasks, and this page follows along by itself.
    </div>
  ) : !shownGoal || !projectId ? (
    <Loading size="page" />
  ) : (
    <ErrorBoundary scope="goal" key={`${projectId}:${shownGoal.goal.id}`}>
      <GoalPage projectId={projectId} view={shownGoal} goals={goals} state={stateOf(shownGoal.goal)} schedule={scheduleOf(shownGoal.goal.id)}
        fileLink={fileLink} onCopy={copy} onChanged={refresh}
        onReveal={(path) =>
          void showInFolder(projectId, path).then(
            () => toast("Opened the folder in your file manager."),
            (e: Error) => toast(`Could not open the folder: ${e.message}`),
          )
        } />
    </ErrorBoundary>
  );

  // Home › project › page, at the top of every page; Home shows itself for a project's page opened without a project.
  const trail = breadcrumbs({
    page: onHome && !everyProjectPage(page) ? "goal" : page,
    ...(project ? { project: project.name } : {}),
    ...(onHome && pickedWorkspace ? { workspace: workspaces?.find((w) => w.id === pickedWorkspace)?.name ?? "Workspace" } : {}),
    ...(shownGoal ? { goal: shownGoal.goal.title } : {}),
  });

  return (
    <>
      <header className="topbar">
        <button className="iconbtn menu-btn-phone" aria-label={drawer ? "Close the menu" : "Open the menu"} aria-expanded={drawer} onClick={() => setDrawer(!drawer)}>
          <Icon name={drawer ? "close" : "menu"} size={18} />
        </button>
        <button className="iconbtn side-toggle" aria-label={collapsed ? "Show the sidebar" : "Hide the sidebar"} aria-expanded={!collapsed}
          title={`${collapsed ? "Show" : "Hide"} the sidebar (shortcut: [ )`} onClick={toggleSidebar}>
          <Icon name="menu" size={18} />
        </button>
        <button className="brand" onClick={goHome} title="Home: what needs you across every project">
          <img className="mark" src="/logo.png" alt="" aria-hidden="true" />
          <span className="word">Progressor</span>
        </button>
        {project && (
          <span className="crumb">
            <span className="sep" aria-hidden="true">/</span>
            <button className="project-btn" aria-haspopup="listbox" aria-expanded={switcherOpen} title={`${project.name}, in ${project.root}`}
              onClick={() => setSwitcherOpen(!switcherOpen)}>
              <span className="name">{project.name}</span>
              <Icon name="chevronDown" size={14} />
            </button>
          </span>
        )}
        {sample && (
          <span className="sample-tag" title="The walkthrough shows a sample project. Your own projects come back when it ends.">Sample</span>
        )}
        <span className="sp" />
        <SearchBox query={query} hits={hits} onChange={setQuery} onOpen={openHit} />
        {/* Green while live, red only once touch is lost; a quiet grey while the page first connects. */}
        <span className={`live ${connection === "live" ? "" : connection === "connecting" ? "connecting" : "off"}`} role="status"
          title={
            connection === "live" ? "Live: this page updates by itself as your AI works."
            : connection === "connecting" ? "Connecting to Progressor…"
            : "Lost touch with Progressor. It comes back by itself once your AI chat is open again."
          }
          aria-label={connection === "live" ? "Live" : connection === "connecting" ? "Connecting" : "Reconnecting"} />
        <SyncBadge onOpen={() => openSettings("sync")} />
        <CoffeeButton />
        <div className="settings-menu-wrap">
          <button className={`iconbtn menu-btn ${panel === "help" ? "on" : ""}`} aria-haspopup="menu" aria-expanded={panel === "help"}
            title={unseen ? "Help · What's new in this version" : "Help"} aria-label="Help" onClick={() => { setSettingsMenu(false); openPanel("help"); }}>
            <Icon name="help" size={18} />
            {unseen && <span className="new-dot" aria-hidden="true" />}
          </button>
          {panel === "help" && (
            <>
              <div className="settings-menu-shield" onClick={() => setPanel(undefined)} />
              {/* A short menu like most apps' Help: one line each, links that leave the page marked, the version last. */}
              <div className="settings-menu help-menu" role="menu" aria-label="Help" onKeyDown={(e) => e.key === "Escape" && setPanel(undefined)}
                onClick={(e) => (e.target as HTMLElement).closest("[role=menuitem]") && setPanel(undefined)}>
                <button role="menuitem" onClick={openChanges}>What's new{unseen && <span className="release-tag new">New</span>}</button>
                <button role="menuitem" onClick={() => openPage("glossary")}>Glossary</button>
                <button role="menuitem" onClick={startTour}>Take the walkthrough</button>
                <hr />
                <a role="menuitem" href={issueUrl("bug", { version: info?.version, system: describeSystem(navigator.userAgent) })} target="_blank" rel="noopener noreferrer"
                  title="A problem with Progressor itself, not your project. Opens a GitHub issue with your version and system filled in.">Report a problem<span aria-hidden="true">↗</span></a>
                <a role="menuitem" href={issueUrl("idea", { version: info?.version })} target="_blank" rel="noopener noreferrer">Suggest an idea<span aria-hidden="true">↗</span></a>
                <a role="menuitem" href={REPO_URL} target="_blank" rel="noopener noreferrer">Progressor on GitHub<span aria-hidden="true">↗</span></a>
                {info?.version && (<><hr /><span className="help-version">Progressor {info.version}</span></>)}
                {memory && (
                  <button role="menuitem" title={`Progressor is ${memorySentence(memory)}`} onClick={() => openSettings("memory")}>{wholeMb(memory.core)} MB of memory in use</button>
                )}
              </div>
            </>
          )}
        </div>
        <div className="settings-menu-wrap">
          <button data-tour="settings" className={`iconbtn ${page === "settings" ? "on" : ""}`} aria-current={page === "settings" ? "page" : undefined}
            aria-haspopup="menu" aria-expanded={settingsMenu}
            title="Settings" aria-label="Settings" onClick={() => { setPanel(undefined); setSettingsMenu(!settingsMenu); }}>
            <Icon name="settings" size={18} />
          </button>
          {settingsMenu && (
            <>
              <div className="settings-menu-shield" onClick={() => setSettingsMenu(false)} />
              {/* A short menu like Help: the theme switch right here, the pages used most, then every setting. */}
              <div className="settings-menu help-menu" role="menu" aria-label="Settings" onKeyDown={(e) => e.key === "Escape" && setSettingsMenu(false)}
                onClick={(e) => (e.target as HTMLElement).closest("[role=menuitem]") && setSettingsMenu(false)}>
                <div className="menu-theme">
                  <span>Theme</span>
                  <Choice value={theme ?? "light"} onChange={(t) => setTheme(t === "light" ? undefined : t)}
                    options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "System", hint: "Light or Dark, following your computer" }]} />
                </div>
                <hr />
                {QUICK_SETTINGS.map((id) => settingsPages(SETTINGS_SECTIONS).find((p) => p.id === id)).map((p) => p && (
                  <button key={p.id} role="menuitem" title={p.blurb} onClick={() => openSettings(p.id)}>{p.title}</button>
                ))}
                <hr />
                <button role="menuitem" onClick={() => openSettings()}>All settings</button>
              </div>
            </>
          )}
        </div>
      </header>
      {stale && (
        <div className={`stale-bar ${stale.kind}`} role="status">
          <Icon name="refresh" size={16} />
          <span>{stale.text}</span>
          <button className="btn small" onClick={() => (stale.kind === "updated" ? location.reload() : refresh())}>Refresh</button>
        </div>
      )}

      {switcherOpen && (
        <ProjectList current={projectId} projects={inOrder(projects ?? [])} onPick={(id) => pickProject(id)} onHome={goHome} onClose={() => setSwitcherOpen(false)} />
      )}


      {touring && <Tour onClose={closeTour} onShow={showSample} />}
      {showChanges && <WhatsNew version={info?.version} onClose={closeChanges} autoOpen={autoNew} onAutoOpen={setAutoNew} />}

      <div className={`shell ${drawer ? "side-open" : ""} ${collapsed ? "collapsed" : ""}`}>
        <aside className="sidebar" aria-label={onHome ? "Projects" : "Your goals"}>
          <button className="side-link" data-tour="home" aria-current={onHome && !everyProjectPage(page)} onClick={goHome}>
            <Icon name="home" /> Home
          </button>
          {onHome ? (
            <>
              <button className="side-link" aria-current={page === "settings"} onClick={() => openPage("settings")} title="How the page looks, notifications, and how your AI plans. All optional">
                <Icon name="settings" /> Settings
              </button>
              <div className="side-group everywhere-links">
                <h3>For every project</h3>
                <button className="side-link" aria-current={page === "rules"} onClick={() => openPage("rules")} title="Rules your AI follows in every project, before each project's own">
                  <Icon name={PAGE_ICON.rules} /> {PAGE_TITLE.rules}
                </button>
                <button className="side-link" aria-current={page === "stuck"} onClick={() => openPage("stuck")} title="Everything that waits across all your projects, oldest first">
                  <Icon name={PAGE_ICON.stuck} /> {PAGE_TITLE.stuck}
                </button>
                {shown("usage") && (
                  <button className="side-link" aria-current={page === "usage"} onClick={() => openPage("usage")} title="How much AI you use, by day, project and model, with the money it costs">
                    <Icon name={PAGE_ICON.usage} /> {PAGE_TITLE.usage}
                  </button>
                )}
                {shown("statistics") && (
                  <button className="side-link" aria-current={page === "statistics"} onClick={() => openPage("statistics")} title="Time worked, tasks per day, estimates and detours across all your projects">
                    <Icon name={PAGE_ICON.statistics} /> {PAGE_TITLE.statistics}
                  </button>
                )}
                <button className="side-link" aria-current={page === "computer"} onClick={() => openPage("computer")} title="Facts about your setup your AI should know everywhere">
                  <Icon name={PAGE_ICON.computer} /> {PAGE_TITLE.computer}
                </button>
                <button className="side-link" aria-current={page === "me"} onClick={() => openPage("me")} title="How you like to work, so your AI knows it everywhere">
                  <Icon name={PAGE_ICON.me} /> About me
                </button>
              </div>
              <SideProjects projects={inOrder(projects ?? [])} order={order} onOrder={setPickedOrder} facts={sideFacts} layout={layout} saveLayout={saveLayout} canRemove={!sample}
                onPick={pickProject} toast={toast}
                onRemoved={(p) => {
                  if (p.id === pickedProject) goHome();
                  refresh();
                  toast(`${p.name} is off the dashboard. Its plan is unchanged.`);
                }} />
            </>
          ) : (
            <>
              <div className="side-group project-links" data-tour="project">
                <h3 title={project?.root}>{project?.name ?? "This project"}</h3>
                {shown("board") && (
                  <button className="side-link" data-tour="board" aria-current={page === "board"} onClick={() => openPage("board")} title={`${project?.name ?? "This project"}'s goals by where they stand: Planned, Under way, Inbox and Done`}>
                    <Icon name={PAGE_ICON.board} /> Board
                  </button>
                )}
                {shown("dashboard") && (
                  <button className="side-link" data-tour="dashboard" aria-current={page === "dashboard"} onClick={() => openPage("dashboard")} title={`${project?.name ?? "This project"}: what happened lately, how long tasks take, how often work drifts, and what was finished each day`}>
                    <Icon name={PAGE_ICON.dashboard} /> Statistics
                  </button>
                )}
                {shown("hotfix") && (
                  <button className="side-link" aria-current={page === "hotfix"} onClick={() => openPage("hotfix")} title="Urgent bugs in this project, fixed before anything else: your AI finishes the task it is on, then fixes it, test first">
                    <Icon name={PAGE_ICON.hotfix} /> Hotfixes
                  </button>
                )}
                {shown("talk") && (
                  <button className="side-link" data-tour="talk" aria-current={page === "talk"} onClick={() => openPage("talk")} title="Write to your AI about the whole project, not one goal">
                    <Icon name={PAGE_ICON.talk} /> Message your AI
                    {unread > 0 && <span className="n" title="New replies from your AI you haven't read yet">{unread}</span>}
                  </button>
                )}
                <button className="side-link" aria-current={page === "context"} onClick={() => openPage("context")} title="The rules and background your AI keeps for this project">
                  <Icon name={PAGE_ICON.context} /> Project context
                </button>
                {shown("wishlist") && (
                  <button className="side-link" aria-current={page === "wishlist"} onClick={() => openPage("wishlist")} title="What you want from this project as a whole; your AI may suggest goals from it">
                    <Icon name={PAGE_ICON.wishlist} /> Ideas
                  </button>
                )}
                {shown("notes") && (
                  <button className="side-link" aria-current={page === "notes"} onClick={() => openPage("notes")} title="Important points about this project, under tags. Your AI keeps them, and you can add one too">
                    <Icon name={PAGE_ICON.notes} /> Notes
                  </button>
                )}
                {shown("milestones") && (
                  <button className="side-link" aria-current={page === "milestones"} onClick={() => openPage("milestones")} title="Where this project was meant to go beside where it went: each milestone as first planned and as it really happened. Your AI keeps them; you only read them">
                    <Icon name={PAGE_ICON.milestones} /> Milestones
                  </button>
                )}
                {shown("risks") && (
                  <button className="side-link" aria-current={page === "risks"} onClick={() => openPage("risks")} title="What could go wrong in this project, how likely and how bad, and what is being done about it. Your AI keeps the list, and you can add a risk too">
                    <Icon name={PAGE_ICON.risks} /> Risks
                  </button>
                )}
                {untriedTotal > 0 && (
                  <button className={`side-link ${untriedTotal >= BACKLOG_BIG ? "grown" : ""}`} aria-current={page === "backlog"} onClick={() => openPage("backlog")} title="Every untried manual test, across all goals, with Won't test and Close old to clear a pile. Your AI can try them itself">
                    <Icon name={PAGE_ICON.backlog} /> Manual tests <span className="n">{untriedTotal}</span>
                  </button>
                )}
                {shown("readiness") && (
                  <button className="side-link" data-tour="ready" aria-current={page === "readiness"} onClick={() => openPage("readiness")} title="Can this project ship? What still stands before its launch or next release, by who it waits on. Your AI keeps it filled">
                    <Icon name={PAGE_ICON.readiness} /> Release checklist
                  </button>
                )}
                {shown("calendar") && (
                  <button className="side-link" aria-current={page === "calendar"} onClick={() => openPage("calendar")} title="What your AI did and what comes next, by month, week or day">
                    <Icon name={PAGE_ICON.calendar} /> Calendar
                  </button>
                )}
                {shown("history") && (
                  <button className="side-link" aria-current={page === "history"} onClick={() => openPage("history")} title="Every change to the plan, by you or your AI, and going back to before any of them">
                    <Icon name={PAGE_ICON.history} /> History
                  </button>
                )}
                {shown("handoffs") && (
                  <button className="side-link" aria-current={page === "handoffs"} onClick={() => openPage("handoffs")} title="Write-ups of the work your AI did, for whoever picks it up next">
                    <Icon name={PAGE_ICON.handoffs} /> Handoffs
                  </button>
                )}
              </div>
              {projectId && !sample && <LiveSessions projectId={projectId} version={roadmap} onOpenGoal={pickGoal} />}
              <button className="side-link" aria-current={page === "settings"} onClick={() => openPage("settings")} title="How the page looks, notifications, and how your AI plans, for every project. All optional">
                <Icon name="settings" /> Settings
              </button>
              {roadmap && goals.length === 0 && <p className="empty">No goals yet. Tell your AI what you want to build.</p>}
              {sidebarSections(grouped.open.filter((g) => !grouped.fresh.has(g.id)), putOffHere).map((s) => (
                <div key={s.label} className={`side-group ${s.label === "Inbox" ? "needs" : ""}`}>
                  <h3>{s.label}</h3>
                  {s.label === "Inbox" && projectId && (() => {
                    const tryGoals = s.goals.filter((g) => needsWhy(g, putOffHere[g.id]).canPutOff);
                    return (
                      <TryOneByOne count={tryGoals.reduce((n, g) => n + (g.untriedTests ?? 0), 0)}
                        onClick={() => setSideWalk(tryGoals.map((g) => ({ projectId, projectName: project?.name ?? "", goalId: g.id, goalTitle: g.title })))} />
                    );
                  })()}
                  {s.label === "Inbox" ? (
                    // A fixed height that scrolls inside, so the rest of the sidebar stays close.
                    <div className="side-scroll" tabIndex={0} aria-label="Goals that need you; scroll for more">
                      {s.goals.map((g) => goalRow(g, needsWhy(g, putOffHere[g.id]).why))}
                      {seriousRisks.map(riskRow)}
                    </div>
                  ) : (
                    s.goals.map((g) => goalRow(g))
                  )}
                </div>
              ))}
              {seriousRisks.length > 0 && !sidebarSections(grouped.open.filter((g) => !grouped.fresh.has(g.id)), putOffHere).some((s) => s.label === "Inbox") && (
                <div className="side-group needs">
                  <h3>Inbox</h3>
                  {seriousRisks.map(riskRow)}
                </div>
              )}
              {freshGoals.length > 0 && (
                <div className="side-group">
                  <h3>Just finished <button className="linkbtn" title="Clears these from the list. The plan keeps them; find them under Hidden." onClick={() => clearFinished(freshGoals)}>Clear all</button></h3>
                  {freshGoals.map((g) => goalRow(g))}
                </div>
              )}
              {grouped.done.length > 0 && (
                <div className="side-group">
                  <div className="fold-row">
                    <button className="fold" aria-expanded={doneShown} onClick={() => {
                      setDoneOpen(doneShown ? undefined : "1");
                      setDoneClosedFor(doneShown ? effectiveGoal : undefined);
                    }}>
                      <Icon name={doneShown ? "chevronDown" : "chevronRight"} size={14} /> Finished <span className="n">{grouped.done.length}</span>
                    </button>
                    <button className="linkbtn" aria-expanded={sortOpen} title="Choose the order of finished goals and whether they sit under the day they were added" onClick={() => {
                      // the sort choices sit inside the fold, so opening them opens Finished too
                      if (!sortOpen && !doneShown) {
                        setDoneOpen("1");
                        setDoneClosedFor(undefined);
                      }
                      setSortOpen(!sortOpen);
                    }}>Sort</button>
                    <button className="linkbtn" title="Clears every finished goal from this list. The plan keeps them; find them under Hidden."
                      onClick={() => clearFinished(grouped.done)}>
                      Clear all
                    </button>
                  </div>
                  {doneShown && sortOpen && (
                    <div className="side-sort">
                      <label>Order
                        <select value={finishedSort} onChange={(e) => setFinishedSort(e.target.value === FINISHED_SORT_DEFAULT ? undefined : (e.target.value as FinishedSort))}>
                          {(Object.keys(FINISHED_SORT_WORDS) as FinishedSort[]).map((k) => <option key={k} value={k}>{FINISHED_SORT_WORDS[k]}</option>)}
                        </select>
                      </label>
                      <label>Group by
                        <select value={groupBy} onChange={(e) => setGroupBy(e.target.value === GROUP_BY_DEFAULT ? undefined : (e.target.value as GroupBy))}>
                          {(Object.keys(GROUP_BY_WORDS) as GroupBy[]).map((k) => <option key={k} value={k}>{GROUP_BY_WORDS[k]}</option>)}
                        </select>
                      </label>
                    </div>
                  )}
                  {doneShown && finishedLists.map((l) => (
                    <div key={l.key} className="day-group">
                      {l.heading && <h4>{l.heading}</h4>}
                      {l.goals.map((g) => goalRow(g))}
                    </div>
                  ))}
                </div>
              )}
              {grouped.hidden.length > 0 && (
                <div className="side-group">
                  <button className="fold" aria-expanded={!!showHidden} title="Goals you hid from this list; the plan still has them" onClick={() => setShowHidden(showHidden ? undefined : "1")}>
                    <Icon name={showHidden ? "chevronDown" : "chevronRight"} size={14} /> Hidden <span className="n">{grouped.hidden.length}</span>
                  </button>
                  {showHidden && grouped.hidden.map((g) => goalRow(g))}
                </div>
              )}
              {(roadmap?.resources ?? []).length > 0 && (
                <div className="side-foot" title="Something only one AI chat or subagent can use at a time. It is marked so the others wait.">
                  {roadmap!.resources!.map((l) => (
                    <span key={l.resource} className="line"><Icon name="lock" size={12} /> {resourceWords(l, new Date())}</span>
                  ))}
                </div>
              )}
            </>
          )}
        </aside>
        <div className="scrim" onClick={() => setDrawer(false)} />
        <main className="main" id="main">
          <InstallPrompt />
          <SettingsNotice />
          <UpdateNotice toast={toast} />
          <Breadcrumbs trail={trail} onHome={goHome} onProject={() => projectId && pickProject(projectId)} />
          <div key={`${onHome ? "home" : projectId}:${page}`} className="page-enter">
            {!sample && !onHome && (page === "board" || page === "goal") && featureOn(computer?.settings.features, "setupHint") && projectId && setupNeeds.has(projectId) && <SetupHint item={setupNeeds.get(projectId)!} onDone={reloadSetup} toast={toast} />}
            <TagsShown.Provider value={shown("notes")}>{main}</TagsShown.Provider>
          </div>
        </main>
      </div>

      {goalMenu && menuGoal && (
        <GoalMenu at={goalMenu.at} onClose={() => setGoalMenu(undefined)}>
          <button role="menuitem" onClick={() => {
            pickGoal(menuGoal.id);
            setGoalMenu(undefined);
          }}>Open</button>
          {grouped.fresh.has(menuGoal.id) && (
            <button role="menuitem" onClick={() => {
              markSeen(menuGoal);
              setGoalMenu(undefined);
            }}>Move to Finished</button>
          )}
          {hidden.includes(menuGoal.id) ? (
            <button role="menuitem" onClick={() => hideGoal(menuGoal.id, false)}>Show in the list again</button>
          ) : (
            <button role="menuitem" onClick={() => hideGoal(menuGoal.id, true)}>Hide from the list</button>
          )}
        </GoalMenu>
      )}
      {toastNode}
      {sideWalk && <Walkthrough showProject={false} goals={sideWalk} onClose={() => setSideWalk(undefined)} onChanged={refresh} />}
    </>
  );
}

const scrollMainToTop = () => document.getElementById("main")?.scrollTo({ top: 0 });

/** The project switcher under the project's name in the top bar. */
function ProjectList({ current, projects, onPick, onHome, onClose }: {
  current: string | undefined;
  projects: { id: string; name: string; root: string }[];
  onPick: (id: string) => void;
  onHome: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!t.closest(".project-list") && !t.closest(".project-btn")) onClose();
    };
    addEventListener("pointerdown", away);
    return () => removeEventListener("pointerdown", away);
  }, [onClose]);
  const at = document.querySelector(".project-btn")?.getBoundingClientRect();
  return (
    <div className="project-list" role="listbox" aria-label="Projects" style={{ left: Math.max(12, at?.left ?? 12) }}>
      <button className="project" role="option" aria-selected={false} onClick={onHome}>
        <span className="t">Home</span>
        <span className="path">Every project at a glance</span>
      </button>
      {projects.map((p) => (
        <button key={p.id} className="project" role="option" aria-selected={p.id === current} onClick={() => onPick(p.id)}>
          <span className="t">{p.name}</span>
          <span className="path">{p.root}</span>
        </button>
      ))}
    </div>
  );
}

