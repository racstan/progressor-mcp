// Droid (Factory). Follows ccusage's Droid reader (https://github.com/ryoppippi/ccusage, MIT): each chat has a
// *.settings.json file under ~/.factory/sessions (DROID_SESSIONS_DIR, a list, changes the folder) holding the chat's running
// `tokenUsage` (input, output, cache creation, cache reads, thinking, total) and its model, dated by providerLockTimestamp
// (else the file's time). The totals only grow, so each time the file changes only what is new is added.
import { statSync } from "node:fs";
import { join } from "node:path";
import { count, rootsFrom, timeOf, walkFiles } from "./files.js";
import { str } from "./common.js";
import type { Usage } from "../cost.js";
import type { UsageApp } from "./types.js";

const KEYS = ["input", "output", "cacheWrite", "cacheRead", "extra"] as const;

export const droid: UsageApp = {
  id: "droid",
  async scan(ctx) {
    for (const root of rootsFrom(ctx.env.DROID_SESSIONS_DIR, [join(ctx.home, ".factory", "sessions")])) {
      for (const file of walkFiles(root, (n) => n.endsWith(".settings.json"), 6)) {
        const read = ctx.readJson(file, file);
        const s = read?.value as Record<string, any> | undefined;
        const t = s?.tokenUsage;
        if (!read || !t || typeof t !== "object") continue;
        const input = count(t.inputTokens);
        const output = count(t.outputTokens);
        const cacheWrite = count(t.cacheCreationTokens);
        const cacheRead = count(t.cacheReadTokens);
        const thinking = count(t.thinkingTokens);
        const total = count(t.totalTokens);
        const now: Usage = { input, output: output + thinking, cacheWrite, cacheRead, extra: Math.max(0, total - (input + output + cacheWrite + cacheRead + thinking)) };
        const before = (read.place.state ??= {}) as Partial<Record<(typeof KEYS)[number], number>>;
        const add: Usage = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };
        let any = false;
        for (const k of KEYS) {
          const grew = Math.max(0, (now[k] ?? 0) - (before[k] ?? 0));
          if (grew > 0) {
            if (k === "extra") add.extra = grew;
            else add[k] = grew;
            any = true;
          }
          before[k] = Math.max(before[k] ?? 0, now[k] ?? 0);
        }
        if (!any) continue;
        let time = timeOf(s.providerLockTimestamp);
        if (!time)
          try {
            time = statSync(file).mtimeMs;
          } catch {
            continue;
          }
        const model = str(s.model) ?? "unknown";
        ctx.add({ time, model, usage: add });
      }
    }
  },
};
