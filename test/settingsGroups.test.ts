import { describe, expect, it } from "vitest";
import { SETTINGS_GROUPS, groupSections } from "../src/ui/settings/groups.js";
import { SETTINGS_SECTIONS } from "../src/ui/settings/index.js";

describe("the Settings page's sections", () => {
  it("puts every setting in exactly one group, in the groups' order", () => {
    const groups = groupSections(SETTINGS_SECTIONS);
    const ids = groups.flatMap((g) => g.sections.map((s) => s.id));
    expect(ids.sort()).toEqual(SETTINGS_SECTIONS.map((s) => s.id).sort());
    expect(groups.map((g) => g.id)).toEqual(SETTINGS_GROUPS.map((g) => g.id).filter((id) => groups.some((x) => x.id === id)));
  });

  it("starts with how the page looks and keeps Advanced for last among the settings", () => {
    const groups = groupSections(SETTINGS_SECTIONS);
    expect(groups[0]!.title).toBe("Look");
    expect(groups[0]!.sections.map((s) => s.id)).toContain("theme");
    expect(groups.find((g) => g.id === "notifications")!.sections.map((s) => s.id)).toEqual(["pop-ups", "phone", "updates"]);
    expect(groups.at(-1)!.id).toBe("advanced");
  });

  it("leaves out a group with no settings in it", () => {
    expect(groupSections([{ id: "a", group: "look" }]).map((g) => g.id)).toEqual(["look"]);
  });
});

describe("one Settings page per group", () => {
  it("has a Features page and an About page after the groups, each with its own address", async () => {
    const { settingsPages, SETTINGS_ABOUT } = await import("../src/ui/settings/groups.js");
    const ids = settingsPages(SETTINGS_SECTIONS).map((p) => p.id);
    expect(ids).toEqual(["look", "apps", "notifications", "webhooks", "network", "features", "insights", "goals", "estimates", "checks", "github", "manual-tests", "sync", "sharing", "history", "memory", "advanced", SETTINGS_ABOUT.id]);
    expect(SETTINGS_SECTIONS.find((s) => s.id === "features")!.group).toBe("features");
  });

  it("gives Sync, Sharing, Manual tests and Usage insights a page each", () => {
    const pages = groupSections(SETTINGS_SECTIONS);
    for (const [page, section] of [["sync", "sync"], ["sharing", "sharing"], ["manual-tests", "hand-tests"], ["insights", "insights"]] as const)
      expect(pages.find((p) => p.id === page)!.sections.map((s) => s.id), page).toEqual([section]);
  });

  it("tells people on Phone and network that the dashboard installs as an app", () => {
    expect(groupSections(SETTINGS_SECTIONS).find((p) => p.id === "network")!.sections.map((s) => s.id)).toEqual(["network", "install"]);
    expect(SETTINGS_SECTIONS.find((s) => s.id === "install")!.resettable).toBe(false);
  });

  it("keeps every page short enough to scan", () => {
    for (const p of groupSections(SETTINGS_SECTIONS)) expect(p.sections.length, p.id).toBeLessThanOrEqual(6);
  });
});

describe("old Settings page addresses", () => {
  it("open the page that now holds what they showed", async () => {
    const { settingsPageFor, isSettingsPage } = await import("../src/ui/settings/groups.js");
    expect(settingsPageFor("devices")).toBe("network");
    expect(settingsPageFor("plan")).toBe("goals");
    expect(settingsPageFor("records")).toBe("history");
    expect(settingsPageFor("sync")).toBe("sync");
    expect(settingsPageFor("nonsense")).toBeUndefined();
    for (const old of ["look", "notifications", "devices", "plan", "features", "records", "advanced", "about"]) expect(isSettingsPage(settingsPageFor(old)!), old).toBe(true);
  });
});
