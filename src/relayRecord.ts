// A chat's relay (forward.ts) reports in: a small record in `~/.progressor/servers/<pid>.json`, refreshed
// while it runs, so the dashboard and `status` can add its memory to the shared process's (HARD RULE s11:
// all of Progressor together). Only node's own file functions, so the relay stays small; the same record
// format as servers.ts, whose code (and the dashboard's) must not be loaded here.
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ServerRecord } from "./servers.js";

/** The servers folder beside the project list, the way servers.ts finds it. */
export const relayServersDir = (env: Record<string, string | undefined> = process.env): string =>
  join(env.PROGRESSOR_REGISTRY ? dirname(env.PROGRESSOR_REGISTRY) : join(homedir(), ".progressor"), "servers");

/** Writes this relay's record now and keeps it fresh until `close()`. Never throws: a relay works without it. */
export function announceRelay(options: { root: string | undefined; version?: string; dir?: string; pid?: number; beatMs?: number }): { close(): void } {
  const dir = options.dir ?? relayServersDir();
  const pid = options.pid ?? process.pid;
  const file = join(dir, `${pid}.json`);
  const startedAt = new Date().toISOString();
  const write = () => {
    const record: ServerRecord = {
      pid,
      kind: "relay",
      root: options.root ?? "",
      version: options.version ?? "",
      startedAt,
      beatAt: new Date().toISOString(),
      memory: process.memoryUsage.rss(),
    };
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify(record));
      renameSync(`${file}.tmp`, file);
    } catch {
      // only for the dashboard
    }
  };
  write();
  const beat = setInterval(write, options.beatMs ?? 15_000);
  beat.unref();
  return {
    close() {
      clearInterval(beat);
      rmSync(file, { force: true });
    },
  };
}
