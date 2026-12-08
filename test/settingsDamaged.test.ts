import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SETTINGS_DEFAULTS, readSettings, renewTopic, resetSettings, settingsProblem, writeSettings } from "../src/settings.js";
import { tempDir } from "./tmp.js";

const damaged = (text = '{"history": {"enabled": false},') => {
  const file = join(tempDir("progressor-settings-bad-"), "settings.json");
  writeFileSync(file, text);
  return file;
};

describe("a settings file that can't be read", () => {
  it("keeps a .broken copy and gives the defaults meanwhile", () => {
    const file = damaged();
    expect(readSettings(file).history).toEqual(SETTINGS_DEFAULTS.history);
    expect(readFileSync(`${file}.broken`, "utf8")).toBe('{"history": {"enabled": false},');
    expect(readFileSync(file, "utf8")).toBe('{"history": {"enabled": false},');
  });

  it("says what is wrong and where the copy is", () => {
    const file = damaged();
    const problem = settingsProblem(file);
    expect(problem?.backup).toBe(`${file}.broken`);
    expect(problem?.message).toMatch(/can't be read/);
    expect(existsSync(`${file}.broken`)).toBe(true);
  });

  it("treats JSON that is not a set of names and values as damaged too", () => {
    const file = damaged("[1, 2, 3]");
    expect(settingsProblem(file)).toBeDefined();
    expect(readFileSync(`${file}.broken`, "utf8")).toBe("[1, 2, 3]");
  });

  it("has no problem with a missing or empty file", () => {
    expect(settingsProblem(join(tempDir(), "settings.json"))).toBeUndefined();
    const empty = damaged("  \n");
    expect(settingsProblem(empty)).toBeUndefined();
    expect(existsSync(`${empty}.broken`)).toBe(false);
  });

  it("refuses to save a change over it", () => {
    const file = damaged();
    expect(() => writeSettings(file, "history", { enabled: false })).toThrow(/can't be read.*\.broken/s);
    expect(() => renewTopic(file)).toThrow(/can't be read/);
    expect(() => resetSettings(file, "history")).toThrow(/can't be read/);
    expect(readFileSync(file, "utf8")).toBe('{"history": {"enabled": false},');
  });

  it("lets a full reset replace it, keeping the copy", () => {
    const file = damaged();
    resetSettings(file);
    expect(settingsProblem(file)).toBeUndefined();
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({});
    expect(readFileSync(`${file}.broken`, "utf8")).toBe('{"history": {"enabled": false},');
    writeSettings(file, "history", { enabled: false });
    expect(readSettings(file).history.enabled).toBe(false);
  });

  it("never overwrites an earlier copy that differs", () => {
    const file = damaged("first {");
    readSettings(file);
    writeFileSync(file, "second {");
    expect(settingsProblem(file)?.backup).toBe(`${file}.broken-2`);
    expect(readFileSync(`${file}.broken`, "utf8")).toBe("first {");
    expect(readFileSync(`${file}.broken-2`, "utf8")).toBe("second {");
    readSettings(file);
    expect(existsSync(`${file}.broken-3`)).toBe(false);
  });
});
