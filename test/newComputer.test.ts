import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { registerProject } from "../src/dashboard/registry.js";
import { STARTS_OFF_WHEN_NEW, currentPreset } from "../src/features.js";
import { keptPort } from "../src/port.js";
import { readSettings, resetSettings, writeSettings } from "../src/settings.js";
import { tempDir } from "./tmp.js";

const home = () => {
  const dir = tempDir("progressor-home-");
  return { dir, settings: join(dir, "settings.json"), registry: join(dir, "projects.json") };
};
const quiet = (file: string) => STARTS_OFF_WHEN_NEW.map((id) => readSettings(file).features[id]);

describe("features that start off for new users only", () => {
  it("are Ideas, Hotfixes and Release checklist", () => {
    expect([...STARTS_OFF_WHEN_NEW].sort()).toEqual(["hotfixes", "readiness", "wishlist"]);
  });

  it.each([
    ["a project is added", (h: ReturnType<typeof home>) => void registerProject(tempDir("progressor-p-"), h.registry)],
    ["the port is chosen", (h: ReturnType<typeof home>) => void keptPort(h.dir)],
    ["a setting is saved", (h: ReturnType<typeof home>) => void writeSettings(h.settings, "history", { keepDays: 9 })],
  ])("are off on a new computer, and stay off once %s", (_, first) => {
    const h = home();
    expect(quiet(h.settings)).toEqual([false, false, false]);
    expect(currentPreset(readSettings(h.settings).features)).toBe("standard");
    first(h);
    registerProject(tempDir("progressor-q-"), h.registry);
    writeSettings(h.settings, "history", { keepDays: 8 });
    expect(quiet(h.settings)).toEqual([false, false, false]);
  });

  it.each(["projects.json", "settings.json", "daemon.json", "port"])("stay on for a computer that already had Progressor (%s)", (name) => {
    const h = home();
    writeFileSync(join(h.dir, name), name === "projects.json" ? '{"projects":[]}' : name === "port" ? "23682\n" : '{"settingsVersion":1}');
    expect(quiet(h.settings)).toEqual([true, true, true]);
    registerProject(tempDir("progressor-p-"), h.registry);
    writeSettings(h.settings, "features", { risks: false });
    expect(quiet(h.settings)).toEqual([true, true, true]);
    resetSettings(h.settings);
    expect(quiet(h.settings)).toEqual([true, true, true]);
    expect(existsSync(join(h.dir, "new-computer"))).toBe(false);
  });

  it("follow the person's own choice either way", () => {
    const h = home();
    writeSettings(h.settings, "features", { wishlist: true });
    expect(readSettings(h.settings).features.wishlist).toBe(true);
    expect(readSettings(h.settings).features.hotfixes).toBe(false);
    resetSettings(h.settings, "features");
    expect(quiet(h.settings)).toEqual([false, false, false]);
  });
});
