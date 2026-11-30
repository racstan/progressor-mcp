// The order of the Statistics page's table with a line per project: any column, either way.

export type ProjectSortKey = "name" | "done" | "open" | "spent" | "lastTwoWeeks" | "sideTrips" | "cost";
export interface ProjectSort {
  key: ProjectSortKey;
  dir: "asc" | "desc";
}

export const PROJECT_COLUMNS: { key: ProjectSortKey; label: string; hint: string }[] = [
  { key: "name", label: "Project", hint: "Sort by name" },
  { key: "done", label: "Steps done", hint: "Sort by finished steps" },
  { key: "open", label: "Steps to go", hint: "Sort by open steps" },
  { key: "spent", label: "Time worked", hint: "Sort by time worked" },
  { key: "lastTwoWeeks", label: "Last two weeks", hint: "Sort by steps finished in the last two weeks" },
  { key: "sideTrips", label: "Side trips", hint: "Sort by side trips" },
  { key: "cost", label: "AI tokens", hint: "Sort by the AI tokens counted" },
];

interface Row {
  name: string;
  done: number;
  open: number;
  spent: number;
  lastTwoWeeks: number;
  sideTrips: number;
  cost?: { tokens: number };
}

const value = (r: Row, key: Exclude<ProjectSortKey, "name">) => (key === "cost" ? (r.cost?.tokens ?? 0) : r[key]);
const byName = (a: Row, b: Row) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

/** A sorted copy of the rows; ties go A to Z. */
export function sortProjects<R extends Row>(rows: R[], { key, dir }: ProjectSort): R[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => (key === "name" ? sign * byName(a, b) : sign * (value(a, key) - value(b, key)) || byName(a, b)));
}

/** What picking a column does: the same column flips, another starts A to Z (the name) or biggest first (numbers). */
export function nextSort(now: ProjectSort, key: ProjectSortKey): ProjectSort {
  if (now.key === key) return { key, dir: now.dir === "asc" ? "desc" : "asc" };
  return { key, dir: key === "name" ? "asc" : "desc" };
}
