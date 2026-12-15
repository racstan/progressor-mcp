import { FREE_NOTICE } from "./words.js";

// The first-run tour: a welcome, then a few short steps that point at the real dashboard, showing the
// sample project (sample.ts) so there is always something to point at. When it opens is decided in
// firstLook.ts; Tour.tsx draws it, skippable at any time. Nothing here is required.

export interface TourStep {
  title: string;
  body: string;
  /** Where to point, best first; the first one on the page is used, else the step shows on its own. */
  targets: string[];
  /** A sentence shown in bold in a note on the card: the free notice, on the welcome. */
  notice?: string;
  /** The page of the sample project shown for this step: Home, the goal being worked on, the one waiting on you, or a page (apps: Settings › AI apps). */
  show: TourShow;
}

export type TourShow = "home" | "goal" | "needs" | "talk" | "readiness" | "dashboard" | "board" | "apps";

export const TOUR_STEPS: TourStep[] = [
  {
    title: "Welcome to Progressor",
    body: "Your AI keeps its plan here, and this page follows along by itself. Here is a quick look around; skip it whenever you like.",
    targets: [],
    show: "home",
    // Someone has copied Progressor and sells it, so this comes before anything else.
    notice: FREE_NOTICE,
  },
  {
    title: "Connect your AI app",
    body: "Progressor works through your AI app (Claude Code, Codex, Cursor and others). AI apps lists the ones on this computer and connects them with one click. Already connected? Nothing to do.",
    targets: [".settings-section", ".settings-page"],
    show: "apps",
  },
  {
    title: "Home and your projects",
    body: "Home shows every project at once: what needs you and what your AI is working on. Pick a project in the sidebar to see its goals; under its links, Active sessions shows the AI chats on it right now.",
    targets: ['[data-tour="home"]', ".sidebar"],
    show: "home",
  },
  {
    title: "A goal and its tasks",
    body: "Each goal has a Done when and a list of tasks, with the one your AI is on highlighted, and any pull request with whether its checks passed. It all updates by itself as your AI works.",
    targets: [".goal-head", ".main .page", ".main"],
    show: "goal",
  },
  {
    title: "Inbox and manual tests",
    body: "Your AI tries what it builds itself. Only a question, or something that truly needs you, waits under Inbox, and you answer with a click. Manual tests lists what was tried. Only if you want to: your AI carries on meanwhile.",
    targets: [".needs-panel", ".side-group.needs", '[data-tour="project"]', ".sidebar"],
    show: "needs",
  },
  {
    title: "Message your AI",
    body: "Write to your AI about the whole project from Message your AI in a project's sidebar. It reads your message at its next task and answers there.",
    targets: ['[data-tour="talk"]', '[data-tour="project"]', ".sidebar"],
    show: "talk",
  },
  {
    title: "Board, Release checklist and Statistics",
    body: "A project opens on its Board: goals in Planned, Under way, Inbox and Done. Release checklist says whether it can ship and what stands in the way. Statistics and Calendar show time spent, estimates, What goals cost and what is next. Hotfixes and Ideas have their own pages.",
    targets: [".board", '[data-tour="board"]', '[data-tour="project"]', ".sidebar"],
    show: "board",
  },
  {
    title: "Settings, if you want them",
    body: "Settings has the theme, GitHub, Phone and network, and Install as an app, so the dashboard opens like any app, also on your phone. Everything there is optional. You can take this walkthrough again from Help.",
    targets: ['[data-tour="settings"]'],
    show: "board",
  },
];

/** The step after a press of Next, Back or Skip; undefined when the tour ends. */
export function tourMove(at: number, how: "next" | "back" | "skip", count: number): number | undefined {
  if (how === "skip") return undefined;
  if (how === "back") return Math.max(0, at - 1);
  return at + 1 < count ? at + 1 : undefined;
}

/** The first of `targets` that is on the page. */
export const firstTarget = (targets: string[], onPage: (selector: string) => boolean): string | undefined => targets.find(onPage);
