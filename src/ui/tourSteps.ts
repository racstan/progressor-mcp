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
  /** The page of the sample project shown for this step: Home, the goal being worked on, the one waiting on you, or a page. */
  show: TourShow;
}

export type TourShow = "home" | "goal" | "needs" | "talk" | "readiness" | "dashboard" | "board";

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
    title: "Home and your projects",
    body: "Home shows every project at once: what needs you and what your AI is working on. Pick a project in the sidebar to see its goals; under its links, Active sessions shows the AI chats on it right now.",
    targets: ['[data-tour="home"]', ".sidebar"],
    show: "home",
  },
  {
    title: "A goal and its tasks",
    body: "Each goal lists its tasks, with the one your AI is on highlighted, the tokens it used, and any pull request with whether its checks passed. It all updates by itself as your AI works.",
    targets: [".goal-head", ".main .page", ".main"],
    show: "goal",
  },
  {
    title: "Inbox",
    body: "When your AI has a question or something for you to try by hand, it waits under Inbox, and you answer with a click; Try them one by one takes you through each manual test. Only if you want to: your AI carries on with other tasks meanwhile.",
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
    title: "Release checklist",
    body: "Release checklist says whether the project can ship, and what still stands in the way: for you, for your AI, and tasks waiting on someone else. Risks lists what could go wrong. Your AI keeps both filled.",
    targets: [".readiness .ready-verdict", '[data-tour="ready"]', '[data-tour="project"]', ".sidebar"],
    show: "readiness",
  },
  {
    title: "Board, Statistics and Calendar",
    body: "Each project opens on its Board: its goals in Planned, Under way, Needs you and Done, with the task your AI is on highlighted. Its Statistics page starts with Since you last looked, then the numbers: time spent, estimates, detours and What goals cost. Its Calendar shows what was done and what comes next.",
    targets: [".board", '[data-tour="board"]', '[data-tour="project"]', ".sidebar"],
    show: "board",
  },
  {
    title: "Settings, if you want them",
    body: "Settings has the theme, phone notifications and how your AI works. Everything there is optional. You can take this walkthrough again from Help.",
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
