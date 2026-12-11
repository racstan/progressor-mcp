import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FEATURE_IDS } from "../src/features.js";

const made: string[] = [];

/** A fresh folder in the system temp folder, removed after the test that made it (see setup.ts). */
export function tempDir(prefix = "progressor-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  made.push(dir);
  return dir;
}

export function removeTempDirs(): void {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}

/** A plan file's text without its `added` and `updated` lines, for tests that are about something else (see dates.test.ts). */
export function withoutDates(text: string): string {
  return text.replace(/^ {2}- (?:added|updated): .*\r?\n/gm, "");
}

/** A settings file with every feature switched on (the six that start off included), for tests about those features. */
export function allFeaturesSettings(prefix = "progressor-set-"): string {
  const file = join(tempDir(prefix), "settings.json");
  writeSettingsAllOn(file);
  return file;
}

/** Writes every feature on, at the current settings version, into `file`. */
export function writeSettingsAllOn(file: string): void {
  writeFileSync(file, JSON.stringify({ settingsVersion: 1, features: Object.fromEntries(FEATURE_IDS.map((id) => [id, true])) }));
}
