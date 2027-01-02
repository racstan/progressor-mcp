import { REMOVE_TIMED_OUT } from "./words.js";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StatsRange } from "../statsInsights.js";
import type { AllMilestonesView, AllStatsView, GoalView, InfoView, OverviewView, RoadmapView, SearchView, ServersView, StatsView } from "../dashboard/http.js";
import type { CalendarEvent } from "../calendar.js";
import type { FeedItem } from "../feed.js";
import type { ProjectEntry, WorkspaceEntry } from "../dashboard/registry.js";
import type { SettingsView } from "../dashboard/routes/settings.js";
import type { NetworkView } from "../dashboard/routes/network.js";
import type { RiskView } from "../dashboard/routes/risks.js";
import type { NotesView } from "../dashboard/routes/projectNotes.js";
import type { BacklogView } from "../dashboard/routes/backlog.js";
import { backlogFromHub } from "./backlogView.js";
import type { MilestoneView } from "../dashboard/routes/milestones.js";
import type { Readiness } from "../readiness.js";
import { EMPTY_LAYOUT, type ProjectLayout, cleanLayout } from "../projectLayout.js";
import type { CostView } from "../dashboard/routes/cost.js";
import type { DiffLine, FileChange, HistoryItem } from "../history.js";
import { newestOnly, sharedEvents } from "./liveEvents.js";
import { lookNow, movedAddress } from "./carryLook.js";
import type { PortView } from "../dashboard/routes/port.js";
import { type Staleness, pageStaleness } from "./stale.js";
import { PASS, onSampleSwitch, sampleAnswer, sampleOn } from "./sample.js";

export type { NetworkView, PortView, SettingsView };
export type { GithubView } from "../githubStatus.js";
/** Looks at gh and the project's git remote now (Settings › Connections › GitHub). */
export async function checkGithub(project: string | undefined): Promise<import("../githubStatus.js").GithubView> {
  const res = await fetch("/api/github/check", { method: "POST", headers: { "x-progressor": "github", "content-type": "application/json" }, body: JSON.stringify({ project }) });
  const answer = (await res.json().catch(() => ({}))) as import("../githubStatus.js").GithubView & { error?: string };
  if (!res.ok) throw new Error(answer.error ?? "GitHub could not be checked.");
  return answer;
}

/** A new sign-in code for the dashboard on the network, which signs every other device out. */
export async function newNetworkCode(): Promise<NetworkView> {
  const res = await fetch("/api/network/new-key", { method: "POST", headers: { "x-progressor": "network" } });
  const answer = (await res.json().catch(() => ({}))) as NetworkView & { error?: string };
  if (!res.ok) throw new Error(answer.error ?? "A new code could not be made.");
  return answer;
}

/** Moves the dashboard to another port and opens this page there, looking the same. */
export async function changePort(port: number): Promise<void> {
  const res = await fetch("/api/port", {
    method: "POST",
    headers: { "x-progressor": "port", "content-type": "application/json" },
    body: JSON.stringify({ port, look: lookNow(localStorage) }),
  });
  const answer = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(answer.error ?? "The port could not be changed.");
  location.href = movedAddress(location.href, port);
}

/** Puts the new port in the settings of the AI apps and projects that still name another. */
export async function movePortUses(): Promise<{ moved: number; failed: string[]; view: PortView }> {
  const res = await fetch("/api/port/move", { method: "POST", headers: { "x-progressor": "port" } });
  const answer = (await res.json().catch(() => ({}))) as { moved: number; failed: string[]; view: PortView; error?: string };
  if (!res.ok) throw new Error(answer.error ?? "They could not be moved.");
  return answer;
}
export type { AllMilestonesView, AllStatsView, GoalView, InfoView, OverviewView, ProjectEntry, RoadmapView, SearchView, ServersView, StatsView, WorkspaceEntry };
export type Connection = "connecting" | "live" | "reconnecting";

/** The page's one live connection to the server (liveEvents.ts). */
export const live = sharedEvents("/api/events");
// A tab in the background lets go of its connection, so many open tabs cannot use up the browser's
// few connections to the dashboard; shown again, it reconnects and catches up.
if (typeof document !== "undefined")
  document.addEventListener("visibilitychange", () => (document.visibilityState === "hidden" ? live.pause() : live.resume()));
/** How often the plan is looked at again while the tab is shown, for what no change notice reports. */
const POLL_MS = 15_000;
/** How often the page asks which build is served, to notice a newer Progressor. */
const INFO_MS = 60_000;

export async function getJson<T>(path: string): Promise<T | undefined> {
  // While the tour's sample shows, it answers the reads about projects itself (sample.ts).
  if (sampleOn()) {
    const answer = sampleAnswer(path);
    if (answer !== PASS) return answer as T | undefined;
  }
  const res = await fetch(path, { cache: "no-store" });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return (await res.json()) as T;
}

/**
 * What the page shows: the registered projects, and for the selected project its Roadmap and the
 * selected Goal's map. Everything is fetched again when the server reports a change: to the list
 * of projects, or to a file under the selected project's .progressor/.
 */
export function useDashboard(projectId: string | undefined, goalId: string | undefined) {
  const [info, setInfo] = useState<InfoView>();
  const [projects, setProjects] = useState<ProjectEntry[]>();
  const [workspaces, setWorkspaces] = useState<WorkspaceEntry[]>();
  const [roadmap, setRoadmap] = useState<RoadmapView | null>();
  const [goal, setGoal] = useState<GoalView | null>();
  const [connection, setConnection] = useState<Connection>("connecting");
  const [error, setError] = useState<string>();
  const selection = useRef({ projectId, goalId });
  selection.current = { projectId, goalId };
  // Loads overlap (a change notice, the timer, a click); an older answer arriving late is dropped.
  const projectsLoad = useRef(newestOnly()).current;
  const projectLoad = useRef(newestOnly()).current;

  const loadProjects = useCallback(async () => {
    const newest = projectsLoad();
    try {
      const [i, p, w] = await Promise.all([
        getJson<InfoView>("/api/info"),
        getJson<ProjectEntry[]>("/api/projects"),
        getJson<WorkspaceEntry[]>("/api/workspaces"),
      ]);
      if (!newest()) return;
      setInfo(i);
      setProjects(p ?? []);
      setWorkspaces(w ?? []);
      setError(undefined);
    } catch (e) {
      if (newest()) setError((e as Error).message);
    }
  }, [projectsLoad]);

  const loadProject = useCallback(async () => {
    const { projectId: id, goalId: goal } = selection.current;
    if (!id) return;
    const newest = projectLoad();
    try {
      const base = `/api/projects/${encodeURIComponent(id)}`;
      // Both are fetched before either is shown, so the roadmap and the goal never come from different moments.
      const [r, g] = await Promise.all([
        getJson<RoadmapView>(`${base}/roadmap`),
        goal ? getJson<GoalView>(`${base}/goals/${encodeURIComponent(goal)}`) : undefined,
      ]);
      // a newer load started meanwhile, or the person picked another project or goal
      if (!newest() || selection.current.projectId !== id || selection.current.goalId !== goal) return;
      setRoadmap(r ?? null);
      setGoal(r && g ? g : null);
      setError(undefined);
    } catch (e) {
      if (newest()) setError((e as Error).message);
    }
  }, [projectLoad]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  // The tour's sample shown or put away: everything comes from somewhere else now.
  useEffect(
    () =>
      onSampleSwitch(() => {
        setRoadmap(undefined);
        setGoal(undefined);
        void loadProjects();
        void loadProject();
      }),
    [loadProjects, loadProject],
  );

  useEffect(() => {
    setRoadmap(undefined);
    setGoal(undefined);
  }, [projectId]);

  useEffect(() => {
    void loadProject();
  }, [loadProject, projectId, goalId]);

  useEffect(
    () =>
      live.on({
        open: () => {
          setConnection("live");
          // catch up on anything missed while disconnected
          void loadProjects();
          void loadProject();
        },
        error: () => setConnection("reconnecting"),
        projects: () => void loadProjects(),
        change: (e) => {
          let project: string | undefined;
          try {
            project = (JSON.parse(e.data) as { project?: string }).project;
          } catch {
            return; // a notice that cannot be read changes nothing
          }
          if (project === selection.current.projectId) void loadProject();
        },
      }),
    [loadProjects, loadProject],
  );

  // Locks on shared resources are kept outside .progressor/ (so no change event says they moved), and
  // their times run on: look again every so often while the tab is shown (shown again, it catches up
  // as it reconnects).
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void loadProject();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [loadProject]);

  // A newer Progressor may serve the page with no change notice (a rebuild, or a newer hub taking over).
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void loadProjects();
    }, INFO_MS);
    return () => clearInterval(timer);
  }, [loadProjects]);

  // The Refresh button: load everything again now, instead of waiting for the next change.
  const refresh = useCallback(() => {
    void loadProjects();
    void loadProject();
  }, [loadProjects, loadProject]);

  return { info, projects, workspaces, roadmap, goal, connection, error, refresh };
}

/** Every project's Goals for the overview page, fetched again whenever any project changes. */
export function useOverview(enabled: boolean): OverviewView | undefined {
  const [overview, setOverview] = useState<OverviewView>();
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () => {
      const sample = sampleOn();
      // an answer from before the sample was shown or put away is dropped
      return getJson<OverviewView>("/api/overview")
        .then((o) => alive && sample === sampleOn() && setOverview(o ?? []))
        .catch(() => undefined);
    };
    void load();
    // "ci": a background refresh of pull requests and checks found something new (ci.ts).
    const stop = live.on({ projects: () => void load(), change: () => void load(), ci: () => void load() });
    const unSample = onSampleSwitch(() => void load());
    return () => {
      alive = false;
      stop();
      unSample();
    };
  }, [enabled]);
  return overview;
}

export const readJson = <T,>(key: string | undefined): T | undefined => {
  try {
    const text = key ? localStorage.getItem(key) : null;
    return text ? (JSON.parse(text) as T) : undefined;
  } catch {
    return undefined;
  }
};

/**
 * A JSON value kept in localStorage under a key that can change (one per project), such as the
 * Goals this browser hid. Also says whether anything was stored yet.
 */
export function useStoredJson<T>(key: string | undefined, fallback: T): [T, (v: T) => void, boolean] {
  const [state, setState] = useState(() => ({ key, value: readJson<T>(key) }));
  const value = state.key === key ? state.value : readJson<T>(key);
  if (state.key !== key) setState({ key, value });
  const set = useCallback(
    (v: T) => {
      setState({ key, value: v });
      try {
        if (key) localStorage.setItem(key, JSON.stringify(v));
      } catch {
        // storage can be unavailable (private windows); the choice then lasts for this page only
      }
    },
    [key],
  );
  return [value ?? fallback, set, value !== undefined];
}

/** Sent on the page when a stored choice changes, so every part showing it (the sidebar, Settings) follows. */
const STORED_EVENT = "progressor-stored";

/** Forgets a stored choice (back to the usual), telling every part of the page that shows it. */
export function clearStored(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // nothing stored
  }
  window.dispatchEvent(new CustomEvent(STORED_EVENT, { detail: { key, value: undefined } }));
}

/** A value kept in localStorage, for per-browser conveniences (theme, sidebar, editor). */
export function useStored<T extends string>(key: string, initial: T | undefined): [T | undefined, (v: T | undefined) => void] {
  const [value, setValue] = useState<T | undefined>(() => {
    try {
      return (localStorage.getItem(key) as T | null) ?? initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    const follow = (e: Event) => {
      const d = (e as CustomEvent<{ key: string; value: string | undefined }>).detail;
      if (d?.key === key) setValue((d.value as T | undefined) ?? initial);
    };
    window.addEventListener(STORED_EVENT, follow);
    return () => window.removeEventListener(STORED_EVENT, follow);
  }, [key, initial]);
  const set = useCallback(
    (v: T | undefined) => {
      setValue(v);
      try {
        if (v === undefined) localStorage.removeItem(key);
        else localStorage.setItem(key, v);
      } catch {
        // storage can be unavailable (private windows); the choice then lasts for this page only
      }
      window.dispatchEvent(new CustomEvent(STORED_EVENT, { detail: { key, value: v } }));
    },
    [key],
  );
  return [value, set];
}

/**
 * The running Progressor processes, polled every few seconds while something shows them (`shown`) and the
 * tab is in view, never with a request still waiting, and right away on `reload`.
 * "unsupported" when the process serving the dashboard is a Progressor from before the list existed.
 */
export function useServers(shown: boolean): [ServersView | "unsupported" | undefined, () => void] {
  const [servers, setServers] = useState<ServersView | "unsupported">();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!shown) return;
    let alive = true;
    let waiting = false;
    const load = () => {
      if (waiting || document.visibilityState === "hidden") return;
      waiting = true;
      void getJson<ServersView>("/api/servers")
        .then((s) => alive && setServers(s ?? "unsupported"))
        .catch(() => undefined)
        .finally(() => (waiting = false));
    };
    load();
    const timer = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [tick, shown]);
  return [servers, useCallback(() => setTick((t) => t + 1), [])];
}

/** Asks a running server to stop. The header tells the dashboard the request comes from its own page. */
export async function stopServer(pid: number): Promise<void> {
  const res = await fetch(`/api/servers/${pid}/stop`, { method: "POST", headers: { "x-progressor": "stop" } });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `${res.status}`);
}

/** One goal's page data, for views that read goals other than the one shown (the walkthrough). */
export const loadGoalView = (projectId: string, goalId: string): Promise<GoalView | undefined> =>
  getJson<GoalView>(`/api/projects/${encodeURIComponent(projectId)}/goals/${encodeURIComponent(goalId)}`);

/** What the Developer can mark a manual test as; "clear" undoes the mark. */
export type HandMark = "works" | "doesn't work" | "won't test" | "clear";

/**
 * Marks a manual test. The header tells the server the request comes from the dashboard's
 * own page. Says what went wrong in words when the server refuses.
 */
export async function markHandTest(projectId: string, goalId: string, itemId: string, mark: HandMark, note?: string): Promise<void> {
  const path = `/api/projects/${encodeURIComponent(projectId)}/goals/${encodeURIComponent(goalId)}/hand-tests/${encodeURIComponent(itemId)}`;
  const res = await fetch(path, {
    method: "POST",
    headers: { "x-progressor": "mark", "content-type": "application/json" },
    body: JSON.stringify({ mark, ...(note ? { note } : {}) }),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The server answered ${res.status}.`);
}

/** Sets a manual test's priority and/or its "try now" highlight; what is left out stays. */
export async function rankHandTest(projectId: string, goalId: string, itemId: string, rank: { priority?: "high" | "normal" | "low"; tryNow?: boolean }): Promise<void> {
  const path = `/api/projects/${encodeURIComponent(projectId)}/goals/${encodeURIComponent(goalId)}/hand-tests/${encodeURIComponent(itemId)}`;
  const res = await fetch(path, { method: "POST", headers: { "x-progressor": "mark", "content-type": "application/json" }, body: JSON.stringify(rank) });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The server answered ${res.status}.`);
}

/** Adds a screenshot (picked or pasted) to a manual test; the AI is told where it is. */
export async function uploadHandTestPicture(projectId: string, goalId: string, testId: string, file: File): Promise<void> {
  const path = `/api/projects/${encodeURIComponent(projectId)}/goals/${encodeURIComponent(goalId)}/hand-tests/${encodeURIComponent(testId)}/pictures`;
  const res = await fetch(path, {
    method: "POST",
    headers: { "x-progressor": "mark", "x-file-name": encodeURIComponent(file.name), "content-type": "application/octet-stream" },
    body: file,
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The server answered ${res.status}.`);
}

/** Opens the system's file manager at a file of the project (a plan file, or one a task changed). */
export async function showInFolder(projectId: string, path: string): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/reveal`, {
    method: "POST",
    headers: { "x-progressor": "reveal", "content-type": "application/json" },
    body: JSON.stringify({ path }),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The server answered ${res.status}.`);
}

/** Sends one of the person's changes about talking with their AI; says what went wrong in words when refused. */
async function postTalk(projectId: string, goalId: string, path: string, body: unknown): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/goals/${encodeURIComponent(goalId)}/${path}`, {
    method: "POST",
    headers: { "x-progressor": "talk", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The server answered ${res.status}.`);
}

/** A message to the AI working on a goal. */
export const sendMessage = (projectId: string, goalId: string, text: string) => postTalk(projectId, goalId, "messages", { text });

/** Takes back a message the AI has not read yet. */
export const takeBackMessage = (projectId: string, goalId: string, id: string) =>
  postTalk(projectId, goalId, `messages/${encodeURIComponent(id)}/delete`, {});

/** Removes a message (read or not, with its answer) or an answered question; the AI is not told. */
export const removeTalkItem = (projectId: string, goalId: string, kind: "messages" | "questions", id: string) =>
  postTalk(projectId, goalId, `${kind}/${encodeURIComponent(id)}/remove`, {});

/** Removes every finished message and answered question from a conversation. */
export const clearFinishedTalk = (projectId: string, goalId: string) => postTalk(projectId, goalId, "clear", {});

/** Changes a goal's note or decision (goalNotes.ts routes); the AI is told. */
async function postGoalNote(projectId: string, goalId: string, path: string, body: unknown): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/goals/${encodeURIComponent(goalId)}/${path}`, {
    method: "POST",
    headers: { "x-progressor": "notes", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The server answered ${res.status}.`);
}

export const changeNote = (projectId: string, goalId: string, id: string, changes: { text?: string; resolved?: boolean }) =>
  postGoalNote(projectId, goalId, `notes/${encodeURIComponent(id)}`, changes);
export const deleteNote = (projectId: string, goalId: string, id: string) => postGoalNote(projectId, goalId, `notes/${encodeURIComponent(id)}/delete`, {});
export const changeDecision = (projectId: string, goalId: string, id: string, text: string) =>
  postGoalNote(projectId, goalId, `decisions/${encodeURIComponent(id)}`, { text });
export const deleteDecision = (projectId: string, goalId: string, id: string) => postGoalNote(projectId, goalId, `decisions/${encodeURIComponent(id)}/delete`, {});

/** Answers one of the AI's questions: a choice, or the person's own words. */
export const answerQuestion = (projectId: string, goalId: string, id: string, answer: string) =>
  postTalk(projectId, goalId, `questions/${encodeURIComponent(id)}/answer`, { answer });
/** Asks the AI for other options than the alternatives it offered. */
export const requestMoreAlternatives = (projectId: string, goalId: string, id: string) =>
  postTalk(projectId, goalId, `questions/${encodeURIComponent(id)}/more`, {});

/** Sends one of the person's changes to the project context; says what went wrong in words when refused. */
async function postNotes(projectId: string, path: string, body: unknown): Promise<void> {
  await postNotesAnswer(projectId, path, body);
}

/** Like postNotes, and gives what the server answered. */
async function postNotesAnswer(projectId: string, path: string, body: unknown): Promise<unknown> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/${path}`, {
    method: "POST",
    headers: { "x-progressor": "notes", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const answer: unknown = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((answer as { error?: string }).error ?? `The server answered ${res.status}.`);
  return answer;
}

/** Adds a rule for the AI; a hard one must never be broken. */
export const addRule = (projectId: string, text: string, hard: boolean) => postNotes(projectId, "rules", { text, hard });

/** Rewords a rule or changes whether it must never be broken. */
export const changeRule = (projectId: string, id: string, text: string, hard: boolean) =>
  postNotes(projectId, `rules/${encodeURIComponent(id)}`, { text, hard });

/** Removes a rule. */
export const removeRule = (projectId: string, id: string) => postNotes(projectId, `rules/${encodeURIComponent(id)}/delete`, {});

/** Adds a hotfix: a bug report the AI fixes before any other work. */
export const addHotfix = async (projectId: string, report: string, title?: string) =>
  (await postNotesAnswer(projectId, "hotfixes", { text: report, ...(title?.trim() ? { title } : {}) })) as { id: string };

/** Replaces the Project context text. */
export const saveContext = (projectId: string, text: string) => postNotes(projectId, "context", { text });

/** Adds an idea to the project's ideas. */
export const addWish = async (projectId: string, text: string) => (await postNotesAnswer(projectId, "wishes", { text })) as { id: string };

/** Rewords an idea, or ticks it off (granted) or back. */
export const changeWish = async (projectId: string, id: string, change: { text?: string; granted?: boolean }): Promise<void> => {
  await postNotes(projectId, `wishes/${encodeURIComponent(id)}`, change);
};

/** Removes an idea, with the files attached to it. */
export const removeWish = async (projectId: string, id: string): Promise<void> => {
  await postNotes(projectId, `wishes/${encodeURIComponent(id)}/delete`, {});
};

/** Attaches a file (an image, a PDF, anything) to an idea; the server keeps it and tells the AI only where it is. */
export async function attachFile(projectId: string, wishId: string, file: File): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/wishes/${encodeURIComponent(wishId)}/attachments`, {
    method: "POST",
    headers: { "x-progressor": "notes", "x-file-name": encodeURIComponent(file.name), "content-type": "application/octet-stream" },
    body: file,
  });
  if (!res.ok) throw new Error(`${file.name}: ${((await res.json().catch(() => ({}))) as { error?: string }).error ?? `the server answered ${res.status}.`}`);
}

/** Takes a file off an idea. */
export const removeAttachment = async (projectId: string, wishId: string, file: string): Promise<void> => {
  await postNotes(projectId, `wishes/${encodeURIComponent(wishId)}/attachments/${encodeURIComponent(file)}/delete`, {});
};

/** Where an idea's attached file is shown or downloaded from. */
export const attachmentUrl = (projectId: string, wishId: string, file: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/wishes/${encodeURIComponent(wishId)}/attachments/${encodeURIComponent(file)}`;

/**
 * Search results for what is typed, fetched once typing pauses (150ms); a request for something no
 * longer typed is cancelled. Undefined while searching.
 */
export function useSearch(query: string): SearchView | undefined {
  const [hits, setHits] = useState<{ query: string; hits: SearchView }>();
  const q = query.trim();
  useEffect(() => {
    if (!q) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}`, { cache: "no-store", signal: stop.signal })
        .then((res) => (res.ok ? (res.json() as Promise<SearchView>) : []))
        .then((h) => setHits({ query: q, hits: h ?? [] }))
        .catch(() => !stop.signal.aborted && setHits({ query: q, hits: [] }));
    }, 150);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [q]);
  return hits?.query === q ? hits.hits : undefined;
}

/**
 * Whether the page may be out of date (stale.ts): the build it was opened with against the one served
 * now, and since when it has been out of touch while shown.
 */
export function usePageStaleness(info: InfoView | undefined, connection: Connection): Staleness | undefined {
  const opened = useRef<string | undefined>(undefined);
  if (!opened.current && info?.build) opened.current = info.build;
  const [lostSince, setLostSince] = useState<number>();
  useEffect(() => {
    if (connection === "reconnecting") setLostSince((t) => t ?? Date.now());
    else setLostSince(undefined);
  }, [connection]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return pageStaleness({ openedWith: opened.current, serverBuild: info?.build, lostSince, now });
}

/**
 * A project's statistics, fetched again whenever `version` changes (the page passes the roadmap it
 * shows, which is loaded again on every change); undefined while loading, null when it failed.
 */
export function useStats(projectId: string, version: unknown, range?: StatsRange): StatsView | null | undefined {
  return useStatsAt<StatsView>(`/api/projects/${encodeURIComponent(projectId)}/stats${range === undefined ? "" : `?range=${range}`}`, version);
}

/** What happened in a project, newest first (feed.ts); fetched again whenever `version` changes. undefined while loading, null when it failed. */
export function useFeed(projectId: string, version: unknown): FeedItem[] | null | undefined {
  const answer = useStatsAt<{ items: FeedItem[] }>(`/api/projects/${encodeURIComponent(projectId)}/feed`, version);
  return answer === undefined ? undefined : answer === null ? null : (answer.items ?? []);
}

/** Every project's statistics added up, for Home; fetched again whenever `version` (the overview Home shows) changes. */
export function useAllStats(version: unknown, range?: StatsRange): AllStatsView | null | undefined {
  return useStatsAt<AllStatsView>(range === undefined ? "/api/stats" : `/api/stats?range=${range}`, version);
}

/** Every project's milestones, for Home's Coming up; fetched again whenever `version` (the overview Home shows) changes. */
export function useAllMilestones(version: unknown): AllMilestonesView | null | undefined {
  return useStatsAt<AllMilestonesView>("/api/milestones", version);
}

function useStatsAt<T>(path: string, version: unknown): T | null | undefined {
  const [stats, setStats] = useState<{ path: string; stats: T | null }>();
  useEffect(() => {
    let alive = true;
    getJson<T>(path)
      .then((s) => alive && setStats({ path, stats: s ?? null }))
      .catch(() => alive && setStats({ path, stats: null }));
    return () => {
      alive = false;
    };
  }, [path, version]);
  return stats?.path === path ? stats.stats : undefined;
}

/** Sends a change to the settings for how Progressor works; says what went wrong in words when refused. */
async function postSettings(path: string, body: unknown): Promise<SettingsView> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "x-progressor": "settings", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const answer = (await res.json().catch(() => ({}))) as SettingsView & { error?: string };
  if (!res.ok) throw new Error(answer.error ?? `The server answered ${res.status}.`);
  return answer;
}

/** Changes one section of the settings, for every project or, with projectId, for that project only. */
export const saveSettings = (section: string, values: Record<string, unknown>, projectId?: string) =>
  postSettings("/api/settings", { section, values, project: projectId });

/** Gives phone notifications a new private topic, for every project. */
export async function renewPhoneTopic(): Promise<SettingsView> {
  const res = await fetch("/api/settings/ntfy/new-topic", { method: "POST", headers: { "x-progressor": "ntfy" } });
  const answer = (await res.json().catch(() => ({}))) as SettingsView & { error?: string };
  if (!res.ok) throw new Error(answer.error ?? `The server answered ${res.status}.`);
  return answer;
}

/** Puts one section, or every section when none is named, back to its defaults. */
export const resetComputerSettings = (section?: string, projectId?: string) => postSettings("/api/settings/reset", { section, project: projectId });

/**
 * The settings for how Progressor works (settings.ts), as they are for the project shown, fetched
 * again when any page changes them. Undefined until loaded, and null when the hub is older and has none.
 */
export function useSettings(projectId: string | undefined): [SettingsView | null | undefined, (view: SettingsView) => void] {
  const [view, setView] = useState<SettingsView | null>();
  useEffect(() => {
    let alive = true;
    const load = () =>
      getJson<SettingsView>(`/api/settings${projectId ? `?project=${encodeURIComponent(projectId)}` : ""}`)
        .then((v) => alive && setView(v ?? null))
        .catch(() => undefined);
    void load();
    const stop = live.on({ settings: () => void load() });
    return () => {
      alive = false;
      stop();
    };
  }, [projectId]);
  return [view, setView];
}

// --- rules and context for everything ---

/** The rules and context for everything (globalRules.ts), as GET /api/global answers. */
export interface GlobalView {
  rules: { id: string; text: string; hard: boolean }[];
  /** About this computer: setup facts. */
  computer: string;
  /** About me and how I work: the person's preferences. */
  me: string;
}

/**
 * The rules and context for every project, fetched again when they change (the "global" event).
 * Undefined while loading; null when the hub is older and has none, or while the tour's sample shows.
 */
export function useGlobal(): [GlobalView | null | undefined, () => void] {
  const [view, setView] = useState<GlobalView | null>();
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (sampleOn()) return void setView(null);
      getJson<GlobalView>("/api/global")
        .then((v) => alive && setView(v ?? null))
        .catch(() => alive && setView(null));
    };
    load();
    const stop = live.on({ global: () => load() });
    const unswitch = onSampleSwitch(load);
    return () => {
      alive = false;
      stop();
      unswitch();
    };
  }, [asked]);
  return [view, () => setAsked((n) => n + 1)];
}

async function postGlobal(path: string, body: unknown): Promise<void> {
  const res = await fetch(`/api/global/${path}`, {
    method: "POST",
    headers: { "x-progressor": "global", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The server answered ${res.status}.`);
}

export const addGlobalRule = (text: string, hard: boolean) => postGlobal("rules", { text, hard });
export const changeGlobalRule = (id: string, text: string, hard: boolean) => postGlobal(`rules/${encodeURIComponent(id)}`, { text, hard });
export const removeGlobalRule = (id: string) => postGlobal(`rules/${encodeURIComponent(id)}/delete`, {});
export const saveGlobalContext = (part: "computer" | "me", text: string) => postGlobal("context", { part, text });

/** Takes a project off the dashboard; its folder and plan are not touched (registry.ts). */
/** How long a remove may take before the page says the dashboard is busy and offers Try again. */
export const REMOVE_TIMEOUT_MS = 20_000;

export async function removeProjectFromDashboard(projectId: string, timeoutMs = REMOVE_TIMEOUT_MS): Promise<void> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/remove`, {
      method: "POST",
      headers: { "x-progressor": "remove-project", "content-type": "application/json" },
      body: "{}",
      signal: stop.signal,
    });
  } catch (e) {
    throw stop.signal.aborted ? new Error(REMOVE_TIMED_OUT) : e;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The server answered ${res.status}.`);
}

// --- history ---

/** The plan's history as GET /api/projects/:id/history answers it: newest first. */
export interface HistoryView {
  enabled: boolean;
  entries: HistoryItem[];
}
export type { DiffLine, FileChange, HistoryItem };

/**
 * A project's history, fetched again whenever `version` changes (the page passes the roadmap it
 * shows, loaded again on every change) or a setting changes; undefined while loading, null when it failed.
 */
export function useHistory(projectId: string, version: unknown): [HistoryView | null | undefined, () => void] {
  const path = `/api/projects/${encodeURIComponent(projectId)}/history`;
  const [view, setView] = useState<{ path: string; view: HistoryView | null }>();
  const [asked, setAsked] = useState(0);
  useEffect(() => live.on({ settings: () => setAsked((n) => n + 1) }), []);
  useEffect(() => {
    let alive = true;
    getJson<HistoryView>(path)
      .then((v) => alive && setView({ path, view: v ?? null }))
      .catch(() => alive && setView({ path, view: null }));
    return () => {
      alive = false;
    };
  }, [path, version, asked]);
  return [view?.path === path ? view.view : undefined, () => setAsked((n) => n + 1)];
}

export type { RiskView };
export type { MilestoneView };

/** A project's milestones, planned beside actual (GET /api/projects/:id/milestones); undefined while loading, null when it failed. */
export function useMilestones(projectId: string, version: unknown): MilestoneView[] | null | undefined {
  const path = `/api/projects/${encodeURIComponent(projectId)}/milestones`;
  const [state, setState] = useState<{ path: string; milestones: MilestoneView[] | null }>();
  useEffect(() => {
    let alive = true;
    getJson<{ milestones: MilestoneView[] }>(path)
      // the tour's sample has no milestones: they show as none
      .then((v) => alive && setState({ path, milestones: v?.milestones ?? [] }))
      .catch(() => alive && setState({ path, milestones: null }));
    return () => {
      alive = false;
    };
  }, [path, version]);
  return state?.path === path ? state.milestones : undefined;
}

/**
 * A project's risks (GET /api/projects/:id/risks), fetched again whenever `version` changes (the page
 * passes the roadmap it shows); undefined while loading, null when it failed.
 */
/** Adds a risk from the Risks page; the server also tells the AI. */
export async function addRisk(projectId: string, risk: { title: string; likelihood: string; impact: string; mitigation?: string }): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/risks`, {
    method: "POST",
    headers: { "x-progressor": "risks", "content-type": "application/json" },
    body: JSON.stringify(risk),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The server answered ${res.status}.`);
}

/** One change to the tagged notes from the Notes page; the server also tells the AI. */
async function postNote(projectId: string, path: string, body: unknown): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/notes${path}`, {
    method: "POST",
    headers: { "x-progressor": "project-notes", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The server answered ${res.status}.`);
}

type NoteFields = { text: string; tags: string[]; words: string; goal: string };
export const addProjectNote = (projectId: string, note: NoteFields): Promise<void> => postNote(projectId, "", note);
export const changeProjectNote = (projectId: string, id: string, note: NoteFields): Promise<void> => postNote(projectId, `/${encodeURIComponent(id)}`, note);
export const removeProjectNote = (projectId: string, id: string): Promise<void> => postNote(projectId, `/${encodeURIComponent(id)}/delete`, {});

/** The project's tagged notes; undefined while loading, null when they could not be loaded. */
export function useNotes(projectId: string, version: unknown, again = 0): NotesView | null | undefined {
  const path = `/api/projects/${encodeURIComponent(projectId)}/notes`;
  const [state, setState] = useState<{ path: string; view: NotesView | null }>();
  useEffect(() => {
    let alive = true;
    getJson<NotesView>(path)
      // the tour's sample has no notes: it shows as an empty list
      .then((v) => alive && setState({ path, view: v ?? { notes: [], tags: [], tagged: [] } }))
      .catch(() => alive && setState({ path, view: null }));
    return () => {
      alive = false;
    };
  }, [path, version, again]);
  return state?.path === path ? state.view : undefined;
}

/** `again` reads the list again when it changes, such as after adding a risk. */
export function useRisks(projectId: string, version: unknown, again = 0): RiskView[] | null | undefined {
  const path = `/api/projects/${encodeURIComponent(projectId)}/risks`;
  const [state, setState] = useState<{ path: string; risks: RiskView[] | null }>();
  useEffect(() => {
    let alive = true;
    getJson<{ risks: RiskView[] }>(path)
      // the tour's sample has no risks list: it shows as an empty one
      .then((v) => alive && setState({ path, risks: v?.risks ?? [] }))
      .catch(() => alive && setState({ path, risks: null }));
    return () => {
      alive = false;
    };
  }, [path, version, again]);
  return state?.path === path ? state.risks : undefined;
}

/** How many tokens each goal and task used (cost.ts); undefined while loading or when it could not be loaded. */
export function useCost(projectId: string, version: unknown): CostView | undefined {
  const path = `/api/projects/${encodeURIComponent(projectId)}/cost`;
  const [state, setState] = useState<{ path: string; cost: CostView | undefined }>();
  useEffect(() => {
    let alive = true;
    getJson<CostView>(path)
      .then((v) => alive && setState({ path, cost: v && typeof v === "object" && "goals" in v ? v : undefined }))
      .catch(() => alive && setState({ path, cost: undefined }));
    return () => {
      alive = false;
    };
  }, [path, version]);
  return state?.path === path ? state.cost : undefined;
}

/** What still stands before a launch (readiness.ts); null when it could not be loaded. */
export function useReadiness(projectId: string, version: unknown): Readiness | null | undefined {
  const path = `/api/projects/${encodeURIComponent(projectId)}/readiness`;
  const [state, setState] = useState<{ path: string; r: Readiness | null }>();
  useEffect(() => {
    let alive = true;
    getJson<{ readiness: Readiness }>(path)
      .then((v) => alive && setState({ path, r: v?.readiness ?? null }))
      .catch(() => alive && setState({ path, r: null }));
    return () => {
      alive = false;
    };
  }, [path, version]);
  return state?.path === path ? state.r : undefined;
}

/** A pull request with its checks, as GET /api/projects/:id/goals/:goal/ci sends it (ci.ts). */
export type CiPullRequest = { number: number; title: string; url: string; state: "open" | "merged" | "closed"; checks?: "passed" | "failed" | "running" };
export type StepCiView = { prs: CiPullRequest[]; checks?: "passed" | "failed" | "running" };
export type GoalCiView = StepCiView & { steps: Record<string, StepCiView> };
const NO_CI: GoalCiView = { prs: [], steps: {} };

/**
 * A goal's pull requests and CI checks, fetched again whenever `version` changes and when the server
 * says its background refresh found something new. Empty while loading, when the server is too old,
 * or when nothing is known: the page then just shows no badges.
 */
export function useCi(projectId: string, goalId: string, version: unknown): GoalCiView {
  const path = `/api/projects/${encodeURIComponent(projectId)}/goals/${encodeURIComponent(goalId)}/ci`;
  const [state, setState] = useState<{ path: string; ci: GoalCiView }>();
  const [asked, setAsked] = useState(0);
  useEffect(
    () =>
      live.on({
        ci: (e) => {
          try {
            if ((JSON.parse(e.data) as { project?: string }).project === projectId) setAsked((n) => n + 1);
          } catch {
            // a notice that cannot be read changes nothing
          }
        },
      }),
    [projectId],
  );
  useEffect(() => {
    let alive = true;
    getJson<GoalCiView>(path)
      .then((v) => alive && setState({ path, ci: v && Array.isArray(v.prs) ? v : NO_CI }))
      .catch(() => alive && setState({ path, ci: NO_CI }));
    return () => {
      alive = false;
    };
  }, [path, version, asked]);
  return state?.path === path ? state.ci : NO_CI;
}

/** The last health check (checkup.ts); null when none ran yet. */
export type CheckupView = { at: string; findings: { kind: string; file: string; text: string; fixed: boolean }[] };
export const getCheckup = async (projectId: string) =>
  (await getJson<{ last: CheckupView | null }>(`/api/projects/${encodeURIComponent(projectId)}/checkup`))?.last ?? null;
/** Runs the health check now; says what went wrong in words when refused. */
export async function runCheckup(projectId: string): Promise<CheckupView> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/checkup`, {
    method: "POST",
    headers: { "x-progressor": "checkup", "content-type": "application/json" },
    body: "{}",
  });
  const answer = (await res.json().catch(() => ({}))) as { last?: CheckupView; error?: string };
  if (!res.ok || !answer.last) throw new Error(answer.error ?? `The server answered ${res.status}.`);
  return answer.last;
}

/** How many goals are in the archive (archive.ts); undefined when the server is too old. */
export const getArchiveCount = async (projectId: string) =>
  (await getJson<{ archived: number }>(`/api/projects/${encodeURIComponent(projectId)}/archive`))?.archived;
/** Whether a project's plan is private or shared with the team through git (routes/sharing.ts); undefined when the server is older. */
export const getSharing = (projectId: string) =>
  getJson<{ sharing: "private" | "shared"; on: boolean }>(`/api/projects/${encodeURIComponent(projectId)}/sharing`);
/** Shares the plan through git, or keeps it on this computer; says what went wrong in words when refused. */
export async function setSharing(projectId: string, shared: boolean): Promise<{ sharing: "private" | "shared"; on: boolean }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/sharing`, {
    method: "POST",
    headers: { "x-progressor": "sharing", "content-type": "application/json" },
    body: JSON.stringify({ shared }),
  });
  const answer = (await res.json().catch(() => ({}))) as { sharing?: "private" | "shared"; on?: boolean; error?: string };
  if (!res.ok || !answer.sharing) throw new Error(answer.error ?? `The server answered ${res.status}.`);
  return { sharing: answer.sharing, on: answer.on !== false };
}
/** Moves finished goals into the archive now; says what went wrong in words when refused. */
export async function archiveNow(projectId: string): Promise<{ moved: number; archived: number }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/archive`, {
    method: "POST",
    headers: { "x-progressor": "archive", "content-type": "application/json" },
    body: "{}",
  });
  const answer = (await res.json().catch(() => ({}))) as { moved?: number; archived?: number; error?: string };
  if (!res.ok || answer.moved === undefined) throw new Error(answer.error ?? `The server answered ${res.status}.`);
  return { moved: answer.moved, archived: answer.archived ?? 0 };
}

/** A routine that brings a goal back (routines.ts), with its pace in words. */
export type RoutineView = { id: string; title: string; every: string; words: string; next?: string; outcome?: string; steps: string[]; lastGoal?: string; paused: boolean };
/** A project's routines, fetched again whenever `version` changes; undefined while loading or when the server is too old. */
export function useRoutines(projectId: string, version: unknown): [RoutineView[] | undefined, () => void] {
  const [list, setList] = useState<RoutineView[]>();
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let live = true;
    getJson<{ routines: RoutineView[] }>(`/api/projects/${encodeURIComponent(projectId)}/routines`)
      .then((r) => live && setList(r?.routines))
      .catch(() => live && setList(undefined));
    return () => {
      live = false;
    };
  }, [projectId, version, asked]);
  return [list, () => setAsked((n) => n + 1)];
}
/** Pauses, resumes or stops a routine; says what went wrong in words when refused. */
export async function changeRoutine(projectId: string, id: string, action: "pause" | "resume" | "stop"): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/routines/${encodeURIComponent(id)}/${action}`, {
    method: "POST",
    headers: { "x-progressor": "routines", "content-type": "application/json" },
    body: "{}",
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The server answered ${res.status}.`);
}

/** What one change did, file by file. */
export const historyChanges = (projectId: string, id: string) =>
  getJson<{ item: HistoryItem; files: FileChange[] }>(`/api/projects/${encodeURIComponent(projectId)}/history/${encodeURIComponent(id)}`);

/** Goes back to before a change; says what went wrong in words when refused. */
export async function goBackInHistory(projectId: string, id: string): Promise<{ files: string[] }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/history/${encodeURIComponent(id)}/restore`, {
    method: "POST",
    headers: { "x-progressor": "history", "content-type": "application/json" },
    body: "{}",
  });
  const answer = (await res.json().catch(() => ({}))) as { files?: string[]; error?: string };
  if (!res.ok) throw new Error(answer.error ?? `The server answered ${res.status}.`);
  return { files: answer.files ?? [] };
}

// --- handoffs ---
// Handoffs (handoff.ts): write-ups your AI saves for whoever picks the work up next.

/** One saved handoff as GET /api/projects/:id/handoffs lists it. */
export interface HandoffSummary {
  file: string;
  title: string;
  range?: string;
  commits?: number;
  written?: string;
}

/** A project's handoffs, newest first, fetched again whenever `version` changes. */
export function useHandoffs(projectId: string, version: unknown): HandoffSummary[] | null | undefined {
  const path = `/api/projects/${encodeURIComponent(projectId)}/handoffs`;
  const [view, setView] = useState<{ path: string; list: HandoffSummary[] | null }>();
  useEffect(() => {
    let alive = true;
    getJson<HandoffSummary[]>(path)
      .then((list) => alive && setView({ path, list: list ?? null }))
      .catch(() => alive && setView({ path, list: null }));
    return () => {
      alive = false;
    };
  }, [path, version]);
  return view?.path === path ? view.list : undefined;
}

/** One handoff's markdown. */
export const getHandoff = async (projectId: string, file: string) =>
  (await getJson<{ text: string }>(`/api/projects/${encodeURIComponent(projectId)}/handoffs/${encodeURIComponent(file)}`))?.text;

/** Asks your AI for a handoff of some dates or the last commits; says what went wrong in words when refused. */
export async function askForHandoff(projectId: string, range: { since?: string; until?: string; last?: number }): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/handoffs/request`, {
    method: "POST",
    headers: { "x-progressor": "handoffs", "content-type": "application/json" },
    body: JSON.stringify(range),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The server answered ${res.status}.`);
}

/** A write-up attached to a task (reports.ts). */
export interface ReportItem {
  id: string;
  goal: string;
  task: string;
  title: string;
  written: string;
  session: string;
  bytes: number;
}

/** A goal's reports, in the order written; empty until known or when there are none. Reloads when `version` changes. */
export function useReports(projectId: string, goalId: string, version: unknown): ReportItem[] {
  const path = `/api/projects/${encodeURIComponent(projectId)}/goals/${encodeURIComponent(goalId)}/reports`;
  const [state, setState] = useState<{ path: string; list: ReportItem[] }>();
  useEffect(() => {
    let alive = true;
    getJson<ReportItem[]>(path)
      .then((list) => alive && setState({ path, list: Array.isArray(list) ? list : [] }))
      .catch(() => alive && setState({ path, list: [] }));
    return () => {
      alive = false;
    };
  }, [path, version]);
  return state?.path === path ? state.list : [];
}

/** One report's text (markdown); undefined when it cannot be read. */
export const getReport = async (projectId: string, goalId: string, id: string) =>
  (await getJson<{ text: string }>(`/api/projects/${encodeURIComponent(projectId)}/goals/${encodeURIComponent(goalId)}/reports/${encodeURIComponent(id)}`))?.text;

/** The project's calendar (calendar.ts): every dated thing in its plan. Reloads when `version` changes. */
export function useCalendar(projectId: string, version: unknown): { now: string; events: CalendarEvent[] } | null | undefined {
  const path = `/api/projects/${encodeURIComponent(projectId)}/calendar`;
  const [view, setView] = useState<{ path: string; data: { now: string; events: CalendarEvent[] } | null }>();
  useEffect(() => {
    let alive = true;
    getJson<{ now: string; events: CalendarEvent[] }>(path)
      .then((data) => alive && setView({ path, data: data ?? null }))
      .catch(() => alive && setView({ path, data: null }));
    return () => {
      alive = false;
    };
  }, [path, version]);
  return view?.path === path ? view.data : undefined;
}

// --- how the projects are arranged: groups and a dragged order (projectLayout.ts) ---

/** The saved layout, followed live ("layout" event); empty while loading or on an older hub. */
export function useProjectLayout(): [ProjectLayout, (next: ProjectLayout) => Promise<void>] {
  const [layout, setLayout] = useState<ProjectLayout>(EMPTY_LAYOUT);
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (sampleOn()) return void setLayout(EMPTY_LAYOUT);
      getJson<ProjectLayout>("/api/project-layout")
        .then((v) => alive && setLayout(v ? cleanLayout(v) : EMPTY_LAYOUT))
        .catch(() => undefined);
    };
    load();
    const stop = live.on({ layout: () => load() });
    const unswitch = onSampleSwitch(load);
    return () => {
      alive = false;
      stop();
      unswitch();
    };
  }, []);
  const save = async (next: ProjectLayout) => {
    const before = layout;
    setLayout(next); // shown at once; put back if the server says no
    const res = await fetch("/api/project-layout", {
      method: "POST",
      headers: { "x-progressor": "layout", "content-type": "application/json" },
      body: JSON.stringify({ layout: next }),
    });
    if (!res.ok) {
      setLayout(before);
      throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The server answered ${res.status}.`);
    }
  };
  return [layout, save];
}

export type { BacklogView };

/** A project's untried manual tests, by goal (GET /api/projects/:id/backlog); undefined while loading, null when it failed. */
export function useBacklog(projectId: string, version: unknown): [BacklogView | null | undefined, () => void] {
  const path = `/api/projects/${encodeURIComponent(projectId)}/backlog`;
  const [state, setState] = useState<{ path: string; view: BacklogView | null }>();
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let alive = true;
    getJson<BacklogView>(path)
      .then((v) => alive && setState({ path, view: v ? backlogFromHub(v) : null }))
      .catch(() => alive && setState({ path, view: null }));
    return () => {
      alive = false;
    };
  }, [path, version, asked]);
  return [state?.path === path ? state.view : undefined, () => setAsked((n) => n + 1)];
}

/** Marks untried things "won't test" in bulk: every one in `goals`, and/or every one untried for more than `olderThanDays`. */
export async function closeBacklog(projectId: string, what: { goals?: string[]; olderThanDays?: number }): Promise<{ closed: number; closedGoals: number }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/backlog/close`, {
    method: "POST",
    headers: { "x-progressor": "mark", "content-type": "application/json" },
    body: JSON.stringify(what),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string; closed?: number; closedGoals?: number };
  if (!res.ok) throw new Error(body.error ?? `The server answered ${res.status}.`);
  return { closed: body.closed ?? 0, closedGoals: body.closedGoals ?? 0 };
}
