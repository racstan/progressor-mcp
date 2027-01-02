import { describe, expect, it } from "vitest";
import { presetSwitches } from "../src/features.js";
import { SETTINGS_GROUPS, groupSections, shownSections } from "../src/ui/settings/groups.js";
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
    expect(groups.find((g) => g.id === "notifications")!.sections.map((s) => s.id)).toEqual(["pop-ups", "phone", "webhooks", "updates"]);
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
    expect(ids).toEqual(["look", "features", "goals", "checks", "notifications", "connections", "advanced", SETTINGS_ABOUT.id]);
    expect(SETTINGS_SECTIONS.find((s) => s.id === "features")!.group).toBe("features");
  });

  it("keeps AI apps, phones, sync, GitHub and the team together on Connections", () => {
    expect(groupSections(SETTINGS_SECTIONS).find((p) => p.id === "connections")!.sections.map((s) => s.id).sort()).toEqual(["ai-apps", "github", "install", "network", "sharing", "sync"]);
    expect(SETTINGS_SECTIONS.find((s) => s.id === "install")!.resettable).toBe(false);
  });

  it("keeps every page short enough to scan", () => {
    for (const p of groupSections(SETTINGS_SECTIONS)) expect(p.sections.length, p.id).toBeLessThanOrEqual(8);
  });
});

describe("old Settings page addresses", () => {
  it("open the page, at the section, that now holds what they showed", async () => {
    const { settingsPageFor, settingsSectionFor, isSettingsPage } = await import("../src/ui/settings/groups.js");
    expect(settingsPageFor("plan")).toBe("goals");
    expect(settingsPageFor("nonsense")).toBeUndefined();
    expect(settingsSectionFor("nonsense")).toBeUndefined();
    expect(settingsSectionFor("look")).toBeUndefined();
    const old = ["apps", "webhooks", "network", "insights", "estimates", "github", "manual-tests", "sync", "sharing", "history", "memory", "devices", "records"];
    for (const id of old) {
      const section = SETTINGS_SECTIONS.find((s) => s.id === settingsSectionFor(id));
      expect(section?.group, id).toBe(settingsPageFor(id));
    }
    for (const id of ["look", "notifications", "plan", "features", "advanced", "about", ...old]) expect(isSettingsPage(settingsPageFor(id)!), id).toBe(true);
  });
});

describe("the settings of a switched-off feature", () => {
  const ids = (features: Record<string, boolean> | undefined) => shownSections(SETTINGS_SECTIONS, features).map((s) => s.id);

  it("are hidden while it is off and back when it is on", () => {
    for (const s of SETTINGS_SECTIONS.filter((x) => x.feature)) {
      expect(ids({ [s.feature!]: false }), s.id).not.toContain(s.id);
      expect(ids({ [s.feature!]: true }), s.id).toContain(s.id);
    }
  });

  it("covers every feature with settings of its own", () => {
    expect([...new Set(SETTINGS_SECTIONS.flatMap((s) => (s.feature ? [s.feature] : [])))].sort()).toEqual(
      ["alternatives", "archive", "autoTry", "checkup", "ci", "cost", "dependencies", "handoffs", "history", "insights", "network", "notifications", "routines", "setupHint", "sharing", "sync", "updates", "webhooks"]);
  });

  it("never hides the switches, and shows everything until the settings are known", () => {
    expect(ids(presetSwitches("lite"))).toContain("features");
    expect(ids(undefined)).toEqual(SETTINGS_SECTIONS.map((s) => s.id));
  });
});
