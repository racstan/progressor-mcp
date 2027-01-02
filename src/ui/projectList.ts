// The order of the projects in Home's sidebar, on Home and in the switcher: recently used first, unless
// another order is picked at the top of the sidebar's list.
import { type ProjectLayout, arrange, moveProject } from "../projectLayout.js";

interface Entry {
  id: string;
  name: string;
  root: string;
  goals?: { status: string; waitingOnYou?: boolean; updatedAt?: number | undefined }[];
}

const busy = (p: Entry) => (p.goals ?? []).some((g) => g.status === "active" || g.status === "paused");

const needsYou = (p: Entry) => (p.goals ?? []).some((g) => g.waitingOnYou && (g.status === "active" || g.status === "paused" || g.status === "testing"));

/** Projects with a task waiting on the Developer first, then those with a Goal in progress, then the others; each part by name, ignoring case. */
export function sortProjects<P extends Entry>(projects: P[]): P[] {
  return [...projects].sort(
    (a, b) => Number(needsYou(b)) - Number(needsYou(a)) || Number(busy(b)) - Number(busy(a)) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.root.localeCompare(b.root),
  );
}

export const PROJECT_ORDERS = [
  { id: "recent", label: "Recently used" },
  { id: "name", label: "Name (A to Z)" },
  { id: "needs", label: "Needs you first" },
  { id: "own", label: "My own order" },
] as const;
export type ProjectOrder = (typeof PROJECT_ORDERS)[number]["id"];
/** Where this browser keeps the order picked. */
export const PROJECT_ORDER_KEY = "progressor.projects-order";
/** Where this browser keeps when each project was last opened here. */
export const PROJECTS_OPENED_KEY = "progressor.projects-opened";

/** The order to show: the one picked, else a dragged order where there is one, else recently used. */
export const orderNow = (picked: string | undefined, layout: ProjectLayout): ProjectOrder =>
  PROJECT_ORDERS.find((o) => o.id === picked)?.id ?? (layout.order.length > 0 ? "own" : "recent");

/** When a project was last used: its plan changed, or it was opened here; 0 when neither is known. */
export const lastUsed = (p: Entry, opened: Record<string, number>): number => Math.max(0, opened[p.id] ?? 0, ...(p.goals ?? []).map((g) => g.updatedAt ?? 0));

/** The layout with only its groups, unless the dragged order is the one shown. */
export const layoutFor = (layout: ProjectLayout, order: ProjectOrder): ProjectLayout => (order === "own" ? layout : { ...layout, order: [] });

const byName = (a: Entry, b: Entry) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.root.localeCompare(b.root);

export function orderProjects<P extends Entry>(projects: P[], order: ProjectOrder, opened: Record<string, number>, layout: ProjectLayout): P[] {
  if (order === "name") return [...projects].sort(byName);
  if (order === "needs") return sortProjects(projects);
  const recent = projects.map((p) => ({ p, at: lastUsed(p, opened) })).sort((a, b) => b.at - a.at || byName(a.p, b.p)).map((x) => x.p);
  return order === "own" ? arrange(recent, layout).flatMap((s) => s.projects) : recent;
}

/**
 * Moves a project in the list as it is shown. Dropped before another project, the list becomes the
 * person's own order; dropped on a group's name, it only changes group and the order picked stays.
 */
export function movedProject<P extends Entry>(layout: ProjectLayout, order: ProjectOrder, shown: P[], id: string, group: string | undefined, before: string | undefined): { layout: ProjectLayout; order: ProjectOrder } {
  const next = moveProject(layoutFor(layout, order), shown, id, group, before);
  if (order !== "own" && before === undefined) return { layout: { ...next, order: layout.order }, order };
  return { layout: next, order: "own" };
}
