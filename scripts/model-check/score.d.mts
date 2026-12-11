export type RunEvent =
  | { type: "tool"; server: string; name: string; args: Record<string, unknown> }
  | { type: "change"; path: string }
  | { type: "shell"; command: string };
export interface PlanFacts {
  goalDone: boolean;
  tasks: Record<string, string>;
  handTests: number;
  detours: number;
}
export interface Expect {
  goal: string;
  tasks: string[];
  offPlanFile: string;
  codeDirs: string[];
}
export interface Point {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}
export interface Scored {
  points: Point[];
  score: number;
  max: number;
}
export interface Row {
  app: string;
  model: string;
  runs: number;
  average: number;
  max: number;
  passes: Record<string, number>;
}
export const POINTS: { key: string; label: string }[];
export function relativePath(path: string, root: string): string;
export function shellChanges(command: string): string[];
export function claudeEvents(text: string, root: string): RunEvent[];
export function codexEvents(text: string, root: string): RunEvent[];
export function planFacts(o: { roadmap: string; goalFile: string | undefined; goal: string }): PlanFacts;
export function scoreRun(o: { events: RunEvent[]; plan: PlanFacts; expect: Expect }): Scored;
export function summarize(runs: (Scored & { app: string; model: string })[]): Row[];
export function resultsTable(rows: Row[]): string;
