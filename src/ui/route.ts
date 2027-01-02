// Which page the address shows: `#/goal/<id>` for a goal, or one hash per page. The project is in
// the address's ?project= part, so each page works on Home and in any project alike.

import type { IconName } from "./Icon.js";
import { settingsPageFor, settingsSectionFor } from "./settings/groups.js";
export type Page = "goal" | "board" | "context" | "talk" | "dashboard" | "wishlist" | "notes" | "risks" | "milestones" | "readiness" | "backlog" | "hotfix" | "history" | "handoffs" | "calendar" | "settings" | "rules" | "computer" | "me" | "statistics" | "stuck" | "usage" | "glossary";

/** The hash of every page other than a goal's. */
export const PAGE_HASH: Record<Exclude<Page, "goal">, string> = {
  board: "#/board",
  context: "#/context",
  talk: "#/talk",
  dashboard: "#/dashboard",
  wishlist: "#/ideas",
  notes: "#/notes",
  risks: "#/risks",
  milestones: "#/milestones",
  readiness: "#/release",
  backlog: "#/manual-tests",
  hotfix: "#/hotfix",
  history: "#/history",
  handoffs: "#/handoffs",
  calendar: "#/calendar",
  settings: "#/settings",
  rules: "#/global-rules",
  computer: "#/computer",
  me: "#/me",
  statistics: "#/statistics",
  stuck: "#/stuck",
  usage: "#/usage",
  glossary: "#/glossary",
};

/** What each page is called, in the page's title and the sidebar. */
export const PAGE_TITLE: Record<Exclude<Page, "goal">, string> = {
  board: "Board",
  context: "Project context",
  talk: "Message your AI",
  // a project's numbers; its address stays #/dashboard so links from when it was called Dashboard still work
  dashboard: "Statistics",
  wishlist: "Ideas",
  notes: "Notes",
  risks: "Risks",
  milestones: "Milestones",
  readiness: "Release checklist",
  backlog: "Manual tests",
  hotfix: "Hotfixes",
  history: "History",
  handoffs: "Handoffs",
  calendar: "Calendar",
  settings: "Settings",
  rules: "Global rules",
  computer: "About this computer",
  me: "About me and how I work",
  statistics: "Statistics",
  stuck: "What's stuck",
  usage: "AI usage",
  glossary: "Glossary",
};

/** The icon of each page, in the sidebar and the Glossary: one each, except a project's Statistics and the all-projects Statistics, which are the same page at two levels. */
export const PAGE_ICON: Record<Exclude<Page, "goal">, IconName> = {
  board: "board", context: "note", talk: "send", dashboard: "chart", wishlist: "star", notes: "tag", risks: "warning", milestones: "flag", readiness: "checklist", backlog: "check", hotfix: "bolt", history: "history",
  handoffs: "handoff", calendar: "calendar", settings: "settings", rules: "list", computer: "computer", me: "person", statistics: "chart", stuck: "inbox", usage: "coin", glossary: "help",
};

export interface Route {
  page: Page;
  /** Which Settings page (`#/settings/<id>`); without one, Settings opens on its first page. */
  settingsPage?: string;
  /** The section to scroll to on it, for the address of a page that became a section. */
  settingsSection?: string;
  /** The goal asked for by `#/goal/<id>`; without one the page picks a goal itself. */
  goal?: string;
}

/** Addresses pages had before, and where they are now: Statistics became Dashboard in 1.3.0 (and is Statistics again, still at #/dashboard), and the Wishlist, Ready to launch?, Things to try and Rules for everything pages were renamed Ideas, Release checklist, Manual tests and Global rules. */
const MOVED: Record<string, string> = {
  "#/stats": PAGE_HASH.dashboard,
  "#/wishlist": PAGE_HASH.wishlist,
  "#/ready": PAGE_HASH.readiness,
  "#/try": PAGE_HASH.backlog,
  "#/rules": PAGE_HASH.rules,
};

/** The address an old hash moved to, so the page can show the new one; undefined when it did not move. */
export const newHash = (hash: string): string | undefined => MOVED[hash];

/** The address of a Settings page; the first page, and any old link, is plain `#/settings`. */
export const settingsHash = (id: string | undefined) => (id ? `${PAGE_HASH.settings}/${id}` : PAGE_HASH.settings);

/** The Settings page `id` names, also for an old page's address; the first page when it names none. */
export function settingsRoute(id: string | undefined): Route {
  const settingsPage = id && settingsPageFor(id);
  const settingsSection = id && settingsSectionFor(id);
  return { page: "settings", ...(settingsPage ? { settingsPage } : {}), ...(settingsSection ? { settingsSection } : {}) };
}

export function routeFromHash(hash: string): Route {
  hash = newHash(hash) ?? hash;
  const sub = /^#\/settings\/([^/]+)$/.exec(hash);
  if (sub) {
    return settingsRoute(sub[1]!);
  }
  const goal = /^#\/goal\/(.+)$/.exec(hash);
  if (goal) return { page: "goal", goal: decodeURIComponent(goal[1]!) };
  for (const [page, h] of Object.entries(PAGE_HASH)) if (h === hash) return { page: page as Page };
  return { page: "goal" };
}

/**
 * The page a fresh address opens: the one its hash names, and for a link to a project with no hash
 * (the `?project=` link the AI gives) the project's Board, not a goal the page picks by itself.
 */
export function initialRoute(hash: string, project: string | undefined): Route {
  const route = routeFromHash(hash);
  const named = hash !== "" && (route.page === "settings" || newHash(hash) !== undefined || /^#\/goal\//.test(hash) || Object.values(PAGE_HASH).includes(hash));
  return project && !named && route.page === "goal" ? { page: "board" } : route;
}

/** Pages for every project at once (Settings, and the global rules and notes for everything): shown with or without a project picked. */
export const everyProjectPage = (page: Page): page is "settings" | "rules" | "computer" | "me" | "statistics" | "stuck" | "usage" | "glossary" =>
  page === "glossary" || page === "settings" || page === "rules" || page === "computer" || page === "me" || page === "statistics" || page === "stuck" || page === "usage";

/** Pages that belong to one project; on Home they make no sense, so Home is shown instead. */
export const projectPage = (page: Page) => !everyProjectPage(page);

/** One link of the breadcrumb trail at the top of every page; the last one, the page itself, has no `to`. */
export interface Crumb {
  label: string;
  to?: "home" | "project";
}

/** Home › project › page (or the goal's title): where the page is, each step back clickable. */
export function breadcrumbs(at: { page: Page; project?: string; workspace?: string; goal?: string }): Crumb[] {
  const here = at.page === "goal" ? at.goal : PAGE_TITLE[at.page];
  const trail: Crumb[] = [{ label: "Home", to: "home" }];
  if (at.project) trail.push({ label: at.project, to: "project" });
  else if (at.page === "goal" && at.workspace) trail.push({ label: at.workspace });
  if (at.page !== "goal" || (at.project && here)) trail.push({ label: here! });
  const last = trail.length - 1;
  return trail.map((c, i) => (i === last ? { label: c.label } : c));
}

/**
 * A page's heading, named after its project so it can't be taken for the whole app's: "Bindery
 * Dashboard", "Message your AI about Bindery". Settings is for every project, so it stays plain.
 */
export function pageHeading(page: Exclude<Page, "goal">, project?: string): string {
  if (!project || everyProjectPage(page)) return PAGE_TITLE[page];
  if (page === "talk") return `Message your AI about ${project}`;
  if (page === "context") return `${project} project context`;
  return `${project} ${PAGE_TITLE[page]}`;
}

/** The browser tab's title: the page (named after its project), or the goal and its project, then Progressor. */
export function tabTitle(at: { page: Page; project?: string; goal?: string; home?: string }): string {
  const parts = at.page === "goal" ? [at.goal, at.project, at.project ? undefined : at.home] : [pageHeading(at.page, at.project)];
  return [...parts, "Progressor"].filter(Boolean).join(" · ");
}
