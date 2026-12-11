// A project's Board: its goals in four columns (Planned, Under way, Inbox, Done), the first page a
// project opens on. It follows the same browser choices as the sidebar (goalList.ts): hidden goals stay
// off it, finished goals not looked at yet stay first in Done while finished goals wait for a look, and
// Done is in the order chosen for finished goals. Pure, so it is tested; BoardPage.tsx lays it out.

import { type Finished, type FinishedSort, type Seen, groupGoals, sortFinished } from "./goalList.js";
import { needsWhy } from "./home.js";

export const BOARD_COLUMNS = ["planned", "underway", "needs", "done"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

export const COLUMN_TITLE: Record<BoardColumn, string> = { planned: "Planned", underway: "Under way", needs: "Inbox", done: "Done" };

/** What each column holds, in a line under its title. */
export const COLUMN_HINT: Record<BoardColumn, string> = {
  planned: "Not started yet, or waiting on another goal",
  underway: "Your AI is working on these, or was",
  needs: "A question, a task to check or manual tests wait on you",
  done: "Finished",
};

/** How many finished goals Done shows before Show all. */
export const DONE_SHOWN = 5;

export interface BoardGoal {
  id: string;
  title: string;
  status: string;
  done: number;
  total: number;
  waitingOnYou: boolean;
  openQuestions?: number;
  untriedTests?: number;
  waitingSteps?: number;
  currentStep?: string;
  /** What to check, which the AI wrote when it finished the goal (roadmap.ts GOAL_CHECK). */
  check?: string[];
  blocked?: boolean;
  waiting?: { raw: string; state: string; title?: string }[];
  updated?: { at: string };
  added?: { at: string };
}

/** The column a goal belongs in, after the manual tests the Developer put off; undefined for a cancelled goal. */
export function columnOf(g: BoardGoal, putOff?: number): BoardColumn | undefined {
  if (g.status === "dropped") return undefined;
  if (g.status === "done") return "done";
  if (g.status === "testing" || needsWhy({ ...g }, putOff).why) return "needs";
  if (g.status === "active") return "underway";
  if (g.status === "paused" && (g.done > 0 || g.currentStep)) return "underway";
  return "planned";
}

export interface BoardOptions {
  finished: Finished;
  seen: Seen;
  hidden: string[];
  /** Put-off manual tests, by goal ID (home.ts PutOff). */
  putOff: Record<string, number>;
  sort: FinishedSort;
}

/** The goals in their columns, plan order kept in the open ones; Done in the chosen order with fresh ones first. */
export function boardColumns<G extends BoardGoal>(goals: G[], o: BoardOptions): Record<BoardColumn, G[]> & { fresh: Set<string> } {
  const grouped = groupGoals(goals, { finished: o.finished, seen: o.seen, hidden: o.hidden });
  const board: Record<BoardColumn, G[]> = { planned: [], underway: [], needs: [], done: [] };
  for (const g of grouped.open) {
    const column = grouped.fresh.has(g.id) ? undefined : columnOf(g, o.putOff[g.id]);
    if (column) board[column].push(g);
  }
  const finished = (list: G[]) => sortFinished(list.filter((g) => g.status === "done"), o.sort);
  board.done = [...finished(grouped.open.filter((g) => grouped.fresh.has(g.id))), ...finished(grouped.done)];
  return { ...board, fresh: grouped.fresh };
}

/** The latest few of Done, or every one after Show all, and how many more there are. */
export function doneList<G>(done: G[], all: boolean): { shown: G[]; more: number } {
  if (all || done.length <= DONE_SHOWN) return { shown: done, more: 0 };
  return { shown: done.slice(0, DONE_SHOWN), more: done.length - DONE_SHOWN };
}

/** What waits, in a few words on the card; empty when nothing does. */
export function cardWaits(g: BoardGoal, putOff?: number): string {
  if (g.status === "done" || g.status === "dropped") return "";
  if (g.status === "testing" && !needsWhy({ ...g }, putOff).why) return "Waiting on your tests";
  const why = needsWhy({ ...g }, putOff).why;
  if (why) return why;
  const on = g.blocked ? g.waiting?.find((w) => w.state === "open") : undefined;
  if (on) return `Waits on ${on.title ?? on.raw}`;
  if (g.status === "paused" && (g.done > 0 || g.currentStep)) return "Paused";
  return "";
}
