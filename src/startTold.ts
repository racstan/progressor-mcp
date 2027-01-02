// What Claude Code's session-start hook last gave a project's new chat: the rules and Important
// context, as a fingerprint, and when. A chat's first get_status then leaves them out instead of
// fetching the same status a second time (server.ts). Kept per project in ~/.progressor/start-told.json.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { defaultRegistryFile, pathKey } from "./dashboard/registry.js";
import type { GlobalNotes } from "./globalRules.js";

export const startToldFile = (registryFile?: string) => join(dirname(registryFile ?? defaultRegistryFile()), "start-told.json");

/** Projects whose hook ran longer ago than this are forgotten. */
const FORGET_MS = 7 * 24 * 3_600_000;

interface Rule {
  id?: string;
  text: string;
  hard: boolean;
  helpersAtOnce?: number;
  tags?: string[];
}

/** The rules and context, as the hook and get_status both read them, in a few characters. */
export function rulesFingerprint(rules: Rule[], context: string, global: GlobalNotes | undefined, topics = false): string {
  // with rules by topic, a rule's tags change what is shown
  const pick = (r: Rule) => [r.id, r.text, r.hard, r.helpersAtOnce ?? null, ...(topics && r.tags ? [r.tags] : [])];
  const data = JSON.stringify([rules.map(pick), context, (global?.rules ?? []).map(pick), global?.computer ?? "", global?.me ?? ""]);
  return createHash("sha256").update(data).digest("hex").slice(0, 16);
}

/** The project's key: its real folder, so a link or a short name finds the same project. */
function key(root: string): string {
  try {
    return pathKey(realpathSync(root));
  } catch {
    return pathKey(root);
  }
}

type Told = Record<string, { hash: string; at: string }>;

function read(file: string): Told {
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return data && typeof data === "object" && !Array.isArray(data) ? (data as Told) : {};
  } catch {
    return {};
  }
}

/** Remembers that the hook gave this project's chat the rules and context with this fingerprint. */
export function markStartTold(file: string, root: string, hash: string, now: Date): void {
  const data = read(file);
  data[key(root)] = { hash, at: now.toISOString() };
  for (const [k, v] of Object.entries(data)) if (!(now.getTime() - Date.parse(v?.at ?? "") < FORGET_MS)) delete data[k];
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
    renameSync(tmp, file);
  } catch {
    // only saves a repeat: at worst get_status sends the rules again
  }
}

/** Forgets it, when the hook could not give them in full. */
export function clearStartTold(file: string, root: string): void {
  const data = read(file);
  if (!(key(root) in data)) return;
  delete data[key(root)];
  try {
    writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  } catch {
    // nothing to lose
  }
}

/** Whether the hook gave this project's chat exactly these rules and context at or after `since`. */
export function startTold(file: string, root: string, hash: string, since: Date): boolean {
  const told = read(file)[key(root)];
  return !!told && told.hash === hash && Date.parse(told.at) >= since.getTime();
}
