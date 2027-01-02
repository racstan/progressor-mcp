import { describe, expect, it } from "vitest";
import { PAGE_HASH, PAGE_ICON, PAGE_TITLE, breadcrumbs, everyProjectPage, newHash, pageHeading, projectPage, routeFromHash, tabTitle } from "../src/ui/route.js";

describe("the page in the address", () => {
  it("is a goal's page for #/goal/<id>, and the default goal's page with no hash", () => {
    expect(routeFromHash("#/goal/ship%20it")).toEqual({ page: "goal", goal: "ship it" });
    expect(routeFromHash("")).toEqual({ page: "goal" });
    expect(routeFromHash("#/nowhere")).toEqual({ page: "goal" });
  });

  it("names every other page by its own hash", () => {
    for (const [page, hash] of Object.entries(PAGE_HASH)) expect(routeFromHash(hash)).toEqual({ page });
    expect(routeFromHash("#/settings")).toEqual({ page: "settings" });
  });

  it("gives every page a title in plain words", () => {
    expect(PAGE_TITLE.settings).toBe("Settings");
    for (const page of Object.keys(PAGE_HASH)) expect(PAGE_TITLE[page as keyof typeof PAGE_TITLE]).toMatch(/^[A-Z]/);
  });
});

describe("the breadcrumb trail", () => {
  it("is just Home on Home", () => {
    expect(breadcrumbs({ page: "goal" })).toEqual([{ label: "Home" }]);
  });

  it("names the Workspace shown on Home, with Home to go back", () => {
    expect(breadcrumbs({ page: "goal", workspace: "Clients" })).toEqual([{ label: "Home", to: "home" }, { label: "Clients" }]);
  });

  it("is Home › Settings for Settings opened from Home", () => {
    expect(breadcrumbs({ page: "settings" })).toEqual([{ label: "Home", to: "home" }, { label: "Settings" }]);
  });

  it("is Home › project › page in a project, with Home and the project to click", () => {
    expect(breadcrumbs({ page: "calendar", project: "Bindery" })).toEqual([
      { label: "Home", to: "home" },
      { label: "Bindery", to: "project" },
      { label: "Calendar" },
    ]);
    expect(breadcrumbs({ page: "settings", project: "Bindery" }).map((c) => c.label)).toEqual(["Home", "Bindery", "Settings"]);
  });

  it("ends with the goal's title on a goal's page, or at the project while it loads", () => {
    expect(breadcrumbs({ page: "goal", project: "Bindery", goal: "Ship OAuth login" }).map((c) => c.label)).toEqual(["Home", "Bindery", "Ship OAuth login"]);
    expect(breadcrumbs({ page: "goal", project: "Bindery" })).toEqual([{ label: "Home", to: "home" }, { label: "Bindery" }]);
  });
});

describe("a project's Statistics page (once called Dashboard, and Statistics before that)", () => {
  it("is called Statistics and keeps its #/dashboard address, so old links still work", () => {
    expect(routeFromHash("#/dashboard")).toEqual({ page: "dashboard" });
    expect(PAGE_TITLE.dashboard).toBe("Statistics");
    expect(breadcrumbs({ page: "dashboard", project: "Bindery" }).map((c) => c.label)).toEqual(["Home", "Bindery", "Statistics"]);
  });

  it("still opens from the old #/stats address, which moves to the new one", () => {
    expect(routeFromHash("#/stats")).toEqual({ page: "dashboard" });
    expect(newHash("#/stats")).toBe("#/dashboard");
    expect(newHash("#/dashboard")).toBeUndefined();
    expect(newHash("#/goal/stats")).toBeUndefined();
  });
});

describe("a project's Board", () => {
  it("lives at #/board, belongs to one project and is called Board", () => {
    expect(routeFromHash("#/board")).toEqual({ page: "board" });
    expect(PAGE_TITLE.board).toBe("Board");
    expect(everyProjectPage("board")).toBe(false);
    expect(pageHeading("board", "Bindery")).toBe("Bindery Board");
  });
});

describe("a page's heading", () => {
  it("names the project on every page that belongs to one", () => {
    const p = "Bindery";
    expect(pageHeading("dashboard", p)).toBe("Bindery Statistics");
    expect(pageHeading("wishlist", p)).toBe("Bindery Ideas");
    expect(pageHeading("hotfix", p)).toBe("Bindery Hotfixes");
    expect(pageHeading("risks", p)).toBe("Bindery Risks");
    expect(pageHeading("calendar", p)).toBe("Bindery Calendar");
    expect(pageHeading("history", p)).toBe("Bindery History");
    expect(pageHeading("handoffs", p)).toBe("Bindery Handoffs");
    expect(pageHeading("context", p)).toBe("Bindery project context");
    expect(pageHeading("talk", p)).toBe("Message your AI about Bindery");
  });

  it("keeps Settings plain, since it is for every project", () => {
    expect(pageHeading("settings", "Bindery")).toBe("Settings");
    expect(pageHeading("settings")).toBe("Settings");
  });

  it("is the page's plain name when there is no project", () => {
    expect(pageHeading("dashboard")).toBe("Statistics");
    expect(pageHeading("talk")).toBe("Message your AI");
  });
});

describe("the browser tab's title", () => {
  it("leads with the page named after its project", () => {
    expect(tabTitle({ page: "board", project: "Bindery" })).toBe("Bindery Board · Progressor");
    expect(tabTitle({ page: "goal", project: "Bindery", goal: "Ship it" })).toBe("Ship it · Bindery · Progressor");
    expect(tabTitle({ page: "settings", project: "Bindery" })).toBe("Settings · Progressor");
    expect(tabTitle({ page: "goal", home: "Home" })).toBe("Home · Progressor");
  });
});

describe("the pages for every project (moved off Home)", () => {
  it("has its own address and title for the rules, this computer, and about me", () => {
    expect(routeFromHash("#/rules")).toEqual({ page: "rules" });
    expect(routeFromHash("#/computer")).toEqual({ page: "computer" });
    expect(routeFromHash("#/me")).toEqual({ page: "me" });
    expect(PAGE_TITLE.rules).toBe("Global rules");
    expect(PAGE_TITLE.computer).toBe("About this computer");
    expect(PAGE_TITLE.me).toBe("About me and how I work");
  });

  it("belongs to no one project, like Settings, so its heading stays plain", () => {
    for (const page of ["settings", "rules", "computer", "me"] as const) {
      expect(everyProjectPage(page)).toBe(true);
      expect(projectPage(page)).toBe(false);
      expect(pageHeading(page, "Bindery")).toBe(PAGE_TITLE[page]);
    }
    expect(everyProjectPage("dashboard")).toBe(false);
    expect(everyProjectPage("goal")).toBe(false);
    expect(breadcrumbs({ page: "rules" })).toEqual([{ label: "Home", to: "home" }, { label: "Global rules" }]);
    expect(tabTitle({ page: "me", project: "Bindery" })).toBe("About me and how I work · Progressor");
  });
});

import { initialRoute } from "../src/ui/route.js";

describe("the Statistics page for every project", () => {
  it("has its own address and title, and belongs to no one project", () => {
    expect(routeFromHash("#/stuck")).toEqual({ page: "stuck" });
    expect(PAGE_TITLE.stuck).toBe("What's stuck");
    expect(everyProjectPage("stuck")).toBe(true);
    expect(routeFromHash("#/statistics")).toEqual({ page: "statistics" });
    expect(PAGE_TITLE.statistics).toBe("Statistics");
    expect(everyProjectPage("statistics")).toBe(true);
    expect(projectPage("statistics")).toBe(false);
    expect(pageHeading("statistics", "Bindery")).toBe("Statistics");
    expect(breadcrumbs({ page: "statistics" })).toEqual([{ label: "Home", to: "home" }, { label: "Statistics" }]);
  });
});

describe("the page a link opens", () => {
  it("is the project's Board for a link to a project with no hash, not a goal picked by itself", () => {
    expect(initialRoute("", "progressor-8a0c1b")).toEqual({ page: "board" });
    expect(initialRoute("#/nowhere", "progressor-8a0c1b")).toEqual({ page: "board" });
  });

  it("keeps the page or goal a hash names", () => {
    expect(initialRoute("#/goal/ship", "p")).toEqual({ page: "goal", goal: "ship" });
    expect(initialRoute("#/risks", "p")).toEqual({ page: "risks" });
    expect(initialRoute("#/stats", "p")).toEqual({ page: "dashboard" });
    expect(initialRoute("#/dashboard", "p")).toEqual({ page: "dashboard" });
  });

  it("is Home's usual page when no project is named", () => {
    expect(initialRoute("", undefined)).toEqual({ page: "goal" });
  });
});

describe("Settings sub pages", async () => {
  const { routeFromHash, initialRoute, settingsHash } = await import("../src/ui/route.js");
  it("reads #/settings/<page> and keeps the old #/settings link on the first page", () => {
    expect(routeFromHash("#/settings")).toEqual({ page: "settings" });
    expect(routeFromHash("#/settings/network")).toEqual({ page: "settings", settingsPage: "connections", settingsSection: "network" });
    expect(routeFromHash("#/settings/sync")).toEqual({ page: "settings", settingsPage: "connections", settingsSection: "sync" });
    expect(routeFromHash("#/settings/about")).toEqual({ page: "settings", settingsPage: "about" });
    expect(routeFromHash("#/settings/nonsense")).toEqual({ page: "settings" });
  });
  it("writes the address for a sub page", () => {
    expect(settingsHash("look")).toBe("#/settings/look");
    expect(settingsHash(undefined)).toBe("#/settings");
  });
  it("opens a project link to a Settings sub page as that page", () => {
    expect(initialRoute("#/settings/goals", "p")).toEqual({ page: "settings", settingsPage: "goals" });
  });
  it("opens the old Settings pages' addresses on the pages that hold them now", () => {
    expect(routeFromHash("#/settings/devices")).toEqual({ page: "settings", settingsPage: "connections", settingsSection: "network" });
    expect(routeFromHash("#/settings/plan")).toEqual({ page: "settings", settingsPage: "goals" });
    expect(routeFromHash("#/settings/records")).toEqual({ page: "settings", settingsPage: "checks", settingsSection: "history" });
    expect(initialRoute("#/settings/plan", "p")).toEqual({ page: "settings", settingsPage: "goals" });
  });
});

describe("the AI usage page", () => {
  it("has its own address and title, and belongs to no one project", () => {
    expect(routeFromHash("#/usage")).toEqual({ page: "usage" });
    expect(PAGE_TITLE.usage).toBe("AI usage");
    expect(everyProjectPage("usage")).toBe(true);
  });
});

describe("the Glossary page", () => {
  it("has its own address and title, and belongs to no one project", () => {
    expect(routeFromHash("#/glossary")).toEqual({ page: "glossary" });
    expect(PAGE_TITLE.glossary).toBe("Glossary");
    expect(everyProjectPage("glossary")).toBe(true);
    expect(pageHeading("glossary", "Bindery")).toBe("Glossary");
  });
});

describe("pages renamed to the community's terms", () => {
  const renamed = [
    ["#/wishlist", "#/ideas", "wishlist", "Ideas"],
    ["#/ready", "#/release", "readiness", "Release checklist"],
    ["#/try", "#/manual-tests", "backlog", "Manual tests"],
    ["#/rules", "#/global-rules", "rules", "Global rules"],
  ] as const;

  it("gives each page its new address and title", () => {
    for (const [, hash, page, title] of renamed) {
      expect(PAGE_HASH[page]).toBe(hash);
      expect(PAGE_TITLE[page]).toBe(title);
      expect(routeFromHash(hash)).toEqual({ page });
    }
    expect(PAGE_HASH.context).toBe("#/context");
    expect(PAGE_TITLE.context).toBe("Project context");
  });

  it("still opens each old address, which moves to the new one", () => {
    for (const [old, hash, page] of renamed) {
      expect(newHash(old)).toBe(hash);
      expect(routeFromHash(old)).toEqual({ page });
    }
  });

  it("treats an old address as a named page, so a project link does not fall back to the Dashboard", () => {
    for (const [old, , page] of renamed) expect(initialRoute(old, "p")).toEqual({ page });
  });

  it("names the project on the Project context page", () => {
    expect(pageHeading("context", "Bindery")).toBe("Bindery project context");
  });
});

describe("the icon of each page", () => {
  it("is its own: no two pages share one, but a project's Statistics and the all-projects Statistics, which are one page at two levels", () => {
    const { dashboard, ...rest } = PAGE_ICON;
    expect(dashboard).toBe(PAGE_ICON.statistics);
    const icons = Object.values(rest);
    expect(new Set(icons).size).toBe(icons.length);
  });
});
