// The groups the Settings page shows its sections in, each with a link in the page's own menu.

import { type FeatureSwitches, type FeatureId, featureOn } from "../../features.js";

export type SettingsGroupId = "look" | "features" | "goals" | "checks" | "notifications" | "connections" | "advanced";

export const SETTINGS_GROUPS: { id: SettingsGroupId; title: string; blurb: string }[] = [
  { id: "look", title: "Look", blurb: "How this page looks, kept in this browser." },
  { id: "features", title: "Features", blurb: "Switch whole features on or off, or pick Lite, Standard or Full. A feature that is off shows nowhere else." },
  { id: "goals", title: "Goals", blurb: "How your AI plans goals, how long they take and what they cost." },
  { id: "checks", title: "Checks & history", blurb: "Commits, tests and the Health check, undoing changes to the plan, and finished goals and releases." },
  { id: "notifications", title: "Notifications", blurb: "Being told when something happens, on this computer, your phone or in another app." },
  { id: "connections", title: "Connections", blurb: "Your AI apps, your phone and other computers, plan sync, GitHub and your team." },
  { id: "advanced", title: "Advanced", blurb: "Memory, where Progressor runs, and settings for people who look at the code." },
];

/** Addresses of pages from before they were merged, each with the page, and the section on it, that holds what it showed. */
const OLD_PAGES: Record<string, { page: SettingsGroupId; section?: string }> = {
  apps: { page: "connections", section: "ai-apps" },
  network: { page: "connections", section: "network" },
  devices: { page: "connections", section: "network" },
  github: { page: "connections", section: "github" },
  sync: { page: "connections", section: "sync" },
  sharing: { page: "connections", section: "sharing" },
  webhooks: { page: "notifications", section: "webhooks" },
  insights: { page: "advanced", section: "insights" },
  memory: { page: "advanced", section: "memory" },
  estimates: { page: "goals", section: "estimates" },
  plan: { page: "goals" },
  "manual-tests": { page: "checks", section: "hand-tests" },
  history: { page: "checks", section: "history" },
  records: { page: "checks", section: "history" },
};

/** The sections to show: those of a switched-off feature are left out, so only its switch in Features remains. */
export const shownSections = <S extends { feature?: FeatureId }>(sections: S[], features: Partial<FeatureSwitches> | undefined): S[] =>
  sections.filter((s) => !s.feature || featureOn(features, s.feature));

/** The groups that have sections, in order, each with its sections in the order given. */
export function groupSections<S extends { id: string; group: SettingsGroupId }>(sections: S[]) {
  return SETTINGS_GROUPS.map((g) => ({ ...g, sections: sections.filter((s) => s.group === g.id) })).filter((g) => g.sections.length > 0);
}

/** The last Settings page: support, starting over and the free notice. It holds no sections. */
export const SETTINGS_ABOUT = { id: "about", title: "About", blurb: "Supporting Progressor, starting over, and the licence." };

/** Every Settings page, in order: the groups that have sections, then About. Each has its own address (#/settings/<id>). */
export function settingsPages<S extends { id: string; group: SettingsGroupId }>(sections: S[]) {
  return [...groupSections(sections), { ...SETTINGS_ABOUT, sections: [] as S[] }];
}

/** Whether `id` names a Settings page. */
export const isSettingsPage = (id: string) => id === SETTINGS_ABOUT.id || SETTINGS_GROUPS.some((g) => g.id === id);

/** The Settings page `id` names today, also for an old page's address; undefined when it names none. */
export const settingsPageFor = (id: string): string | undefined => (isSettingsPage(id) ? id : OLD_PAGES[id]?.page);

/** For an old page's address, the section to open its new page at. */
export const settingsSectionFor = (id: string): string | undefined => (isSettingsPage(id) ? undefined : OLD_PAGES[id]?.section);
