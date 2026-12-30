// The groups the Settings page shows its sections in, each with a link in the page's own menu.

export type SettingsGroupId =
  | "look" | "apps" | "notifications" | "webhooks" | "network" | "features" | "insights" | "goals" | "estimates" | "checks"
  | "github" | "manual-tests" | "sync" | "sharing" | "history" | "memory" | "advanced";

// Small pages, each quick to scan: a feature with settings of its own (Sync, Sharing, Manual tests,
// Usage insights) gets a page to itself.
export const SETTINGS_GROUPS: { id: SettingsGroupId; title: string; blurb: string }[] = [
  { id: "look", title: "Look", blurb: "How this page looks, kept in this browser." },
  { id: "apps", title: "AI apps", blurb: "Which AI apps on this computer are connected to Progressor for this project." },
  { id: "notifications", title: "Notifications", blurb: "Being told when something happens, on this computer or your phone." },
  { id: "webhooks", title: "Webhooks", blurb: "A signed message to Slack, n8n, Zapier or your own script when something happens." },
  { id: "network", title: "Phone and network", blurb: "Opening this dashboard on your phone, tablet or another computer on your network." },
  { id: "features", title: "Features", blurb: "Switch whole features on or off, or pick Lite or Full." },
  { id: "insights", title: "Usage insights", blurb: "An anonymous weekly count that helps make Progressor better; off until you turn it on." },
  { id: "goals", title: "Goals", blurb: "How your AI plans goals: ones that wait or come back, alternatives, handoffs and other projects." },
  { id: "estimates", title: "Estimates & cost", blurb: "How long tasks take against their estimates, and what goals cost." },
  { id: "checks", title: "Checks", blurb: "Commits and tests on finished tasks, the Health check, and pull requests." },
  { id: "github", title: "GitHub", blurb: "Whether Progressor can reach your GitHub, and how to connect it. Optional." },
  { id: "manual-tests", title: "Manual tests", blurb: "Your AI tries the manual tests itself; only what truly needs you waits for you." },
  { id: "sync", title: "Sync", blurb: "Keeping the plan the same on your computers, through a folder such as Dropbox or a private GitHub repository." },
  { id: "sharing", title: "Sharing", blurb: "Putting the plan in git so everyone working on the project sees it." },
  { id: "history", title: "History & releases", blurb: "Undoing changes to the plan, finished goals, and turning them into releases." },
  { id: "memory", title: "Memory", blurb: "How much memory Progressor uses on this computer, and what is running." },
  { id: "advanced", title: "Advanced", blurb: "For people who look at the code." },
];

/** Old Settings page addresses (before the pages were split), each with the page that holds what it showed. */
const OLD_PAGES: Record<string, SettingsGroupId> = { devices: "network", plan: "goals", records: "history" };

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
export const settingsPageFor = (id: string): string | undefined => (isSettingsPage(id) ? id : OLD_PAGES[id]);
