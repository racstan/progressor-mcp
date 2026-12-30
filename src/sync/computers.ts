// What all computers in a plans repo must agree on (plan sync): who each one is, and how a clash is
// settled. Both live in the repo's .global folder. Everything read from there is someone else's text,
// so it is checked before use: a computer's ID becomes part of a path.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { readSettings, writeSettings } from "../settings.js";

export const COMPUTER_ID = /^[a-f0-9]{8,32}$/;
export const CLASH_WAYS = ["newest", "main", "both"] as const;
export type ClashWay = (typeof CLASH_WAYS)[number];

export interface ClashChoice {
  clash: ClashWay;
  /** The main computer's ID, or "". */
  main: string;
  /** When it was chosen: the later choice wins. */
  at: string;
}

const computerIdFile = (settingsFile: string) => join(dirname(settingsFile), "computer-id");
const computersDir = (plansDir: string) => join(plansDir, ".global", "computers");
const choiceFile = (plansDir: string) => join(plansDir, ".global", "clashes.json");

/** This computer's ID, or undefined before its first round. */
export function readComputerId(settingsFile: string): string | undefined {
  try {
    const id = readFileSync(computerIdFile(settingsFile), "utf8").trim();
    return COMPUTER_ID.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

/** This computer's ID, made the first time. */
export function computerId(settingsFile: string): string {
  const had = readComputerId(settingsFile);
  if (had) return had;
  const file = computerIdFile(settingsFile);
  const id = randomBytes(8).toString("hex");
  mkdirSync(dirname(file), { recursive: true });
  try {
    writeFileSync(file, `${id}\n`, { flag: existsSync(file) ? "w" : "wx" });
  } catch {
    return readComputerId(settingsFile) ?? id; // another process made it just now
  }
  return id;
}

/** A new ID in place of the one another computer turned out to use too. */
export function newComputerId(settingsFile: string): string {
  writeFileSync(computerIdFile(settingsFile), `${randomBytes(8).toString("hex")}\n`);
  return computerId(settingsFile);
}

/** A name from anywhere, fit to stand in a plan's line. */
const clean = (name: string) => name.replace(/[\^[\]\p{Cc}]/gu, "").trim().slice(0, 80);

/** Two systems on one PC can share a host name, so the system is part of the name. */
export function computerName(host: string, platform: string = process.platform): string {
  return `${clean(host) || "computer"} (${platform === "win32" ? "Windows" : platform === "darwin" ? "macOS" : "Linux"})`;
}

function readJson(file: string): Record<string, unknown> {
  try {
    const d = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return d && typeof d === "object" ? (d as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Writes only when the text differs, so a round with nothing new commits nothing. */
function put(file: string, value: unknown): void {
  const text = `${JSON.stringify(value)}\n`;
  if (existsSync(file) && readFileSync(file, "utf8") === text) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** The computers that have synced with this repo, by ID. */
export function readComputers(plansDir: string): Map<string, string> {
  const all = new Map<string, string>();
  let files: string[] = [];
  try {
    files = readdirSync(computersDir(plansDir));
  } catch {
    return all;
  }
  for (const f of files.sort()) {
    const id = f.replace(/\.json$/, "");
    if (!f.endsWith(".json") || !COMPUTER_ID.test(id)) continue;
    const { name } = readJson(join(computersDir(plansDir), f));
    if (typeof name === "string" && clean(name)) all.set(id, clean(name));
  }
  return all;
}

export const writeComputer = (plansDir: string, id: string, name: string): void => put(join(computersDir(plansDir), `${id}.json`), { name });

/** The choice the repo holds; a time well in the future would win for ever, so it is not believed. */
export function readRepoChoice(plansDir: string, now: number): ClashChoice | undefined {
  const { clash, main, at } = readJson(choiceFile(plansDir));
  if (!CLASH_WAYS.includes(clash as ClashWay) || typeof at !== "string" || typeof main !== "string") return undefined;
  if (main !== "" && !COMPUTER_ID.test(main)) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/.test(at) || !(Date.parse(at) <= now + 86_400_000)) return undefined;
  return { clash: clash as ClashWay, main, at };
}

const later = (a: string, b: string | undefined) => a !== "" && (b === undefined || Date.parse(a) > Date.parse(b));

/** Takes the repo's choice when it was made after this computer's, and says which now holds. */
export function takeChoice(settingsFile: string, plansDir: string, now: number): ClashChoice {
  const { clash, main, clashAt } = readSettings(settingsFile).sync;
  const repo = readRepoChoice(plansDir, now);
  if (!repo || !later(repo.at, clashAt || undefined)) return { clash, main, at: clashAt };
  writeSettings(settingsFile, "sync", { clash: repo.clash, main: repo.main, clashAt: repo.at });
  return repo;
}

/** Puts this computer's choice into the clone when it was made after the repo's. */
export function giveChoice(plansDir: string, choice: ClashChoice, now: number): void {
  if (later(choice.at, readRepoChoice(plansDir, now)?.at)) put(choiceFile(plansDir), { clash: choice.clash, main: choice.main, at: choice.at });
}
