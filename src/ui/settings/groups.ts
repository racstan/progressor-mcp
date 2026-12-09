// The groups the Settings page shows its sections in, each with a link in the page's own menu.

export type SettingsGroupId = "look" | "notifications" | "devices" | "plan" | "features" | "records" | "advanced";

export const SETTINGS_GROUPS: { id: SettingsGroupId; title: string; blurb: string }[] = [
  { id: "look", title: "Look", blurb: "How this page looks, kept in this browser." },
  { id: "notifications", title: "Notifications", blurb: "Being told when something happens, on this computer or your phone." },
  { id: "devices", title: "Other devices", blurb: "Opening this dashboard on your phone, tablet or another computer on your network." },
  { id: "plan", title: "AI & plan", blurb: "How your AI plans and records the work, kept on this computer." },
  { id: "features", title: "Features", blurb: "Switch whole features on or off, or pick Lite, Standard or Full." },
  { id: "records", title: "History & releases", blurb: "Undoing changes to the plan and turning finished goals into releases." },
  { id: "advanced", title: "Advanced", blurb: "For people who look at the code." },
];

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
