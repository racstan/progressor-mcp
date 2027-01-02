// The one port Progressor answers on: the dashboard, every AI app's connection and the hooks. It is
// kept as a plain number in ~/.progressor/port, which every part reads: the background process, the
// relay (forwardCommand.ts), `init`, and the desktop app (apps/desktop). PROGRESSOR_PORT wins over it.
// A computer that had Progressor before the port could be changed stays on 4747, which its AI apps
// connect to; a new one gets NEW_PORT. Loads only node's own small modules: the relay and hooks use it.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { noteNewComputer } from "./newComputer.js";

/** The port every Progressor used up to 1.6. */
export const OLD_PORT = 4747;
/** The port of a computer that is new to Progressor: one no well-known program uses. */
export const DEFAULT_PORT = 23682;

type Env = Record<string, string | undefined>;

/** Ports browsers refuse to open pages on (the Fetch standard's "bad ports" from 1024 up). */
const BLOCKED = new Set([1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080]);

/** Why a port can't be used, in words; undefined when it can. */
export function portProblem(port: unknown): string | undefined {
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1024 || port > 65535) return "A port is a whole number from 1024 to 65535.";
  return BLOCKED.has(port) ? `Browsers don't open pages on port ${port}. Pick another.` : undefined;
}

const valid = (text: string | undefined): number | undefined => {
  const port = Number(text?.trim() || NaN);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : undefined;
};

/** The folder of the project list, where the port is kept too. */
export const portDir = (env: Env = process.env): string => (env.PROGRESSOR_REGISTRY ? dirname(env.PROGRESSOR_REGISTRY) : join(homedir(), ".progressor"));

/**
 * The port PROGRESSOR_PORT asks for. The background process's launcher also sets it, from the saved
 * port, for older versions it may start; it then says so in PROGRESSOR_PORT_SAVED, and it doesn't count.
 */
export const forcedPort = (env: Env = process.env): number | undefined => (env.PROGRESSOR_PORT_SAVED ? undefined : valid(env.PROGRESSOR_PORT));

const read = (path: string): string | undefined => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
};

/** The port kept in `dir`, or undefined when none is yet. */
export const savedPort = (dir: string): number | undefined => valid(read(join(dir, "port")));

export function savePort(dir: string, port: number): void {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "port");
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${port}\n`);
  renameSync(tmp, file);
}

/**
 * The saved port, chosen and saved the first time: the one an older Progressor was set up on, 4747
 * where one has run, else DEFAULT_PORT. Saved at once, since a new computer looks like an old one
 * as soon as it has a project. A folder that can't be written still gets an answer.
 */
export function keptPort(dir: string): number {
  const saved = savedPort(dir);
  if (saved) return saved;
  let old: number | undefined;
  try {
    old = valid(String((JSON.parse(read(join(dir, "daemon.json")) ?? "{}") as { port?: unknown }).port ?? ""));
  } catch {
    // a broken daemon.json: an older Progressor all the same
  }
  const port = old ?? (["daemon.json", "projects.json", "settings.json"].some((f) => existsSync(join(dir, f))) ? OLD_PORT : DEFAULT_PORT);
  noteNewComputer(dir);
  try {
    mkdirSync(dir, { recursive: true });
    // never over one another process has just chosen
    writeFileSync(join(dir, "port"), `${port}\n`, { flag: "wx" });
  } catch {
    return savedPort(dir) ?? port;
  }
  return port;
}

/** The port to use: PROGRESSOR_PORT's, else the one kept on this computer. */
export const chosenPort = (env: Env = process.env, dir = portDir(env)): number => forcedPort(env) ?? keptPort(dir);
