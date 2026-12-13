// GitHub Copilot CLI. Follows ccusage's Copilot reader (https://github.com/ryoppippi/ccusage, MIT): each chat's events are in
// ${COPILOT_HOME:-~/.copilot}/session-state/<session>/events.jsonl. A `session.usage_record` event is one model call (its input
// holds the cache tokens, which are moved to cache reads and writes; the AI credits Copilot billed for it, at $0.01 each, are
// its cost); a chat with no usage records is read from its `session.shutdown` totals, each as the change since the shutdown
// before it. The OpenTelemetry files Copilot can export are not read.
import { join } from "node:path";
import { count, rootsFrom, timeOf, walkFiles } from "./files.js";
import { parseLine, str, tokenUsage, withCost } from "./common.js";
import type { UsageApp } from "./types.js";

/** One AI credit is $0.01, and Copilot records them in billionths. */
const DOLLARS_PER_NANO_AIU = 0.01 / 1e9;

export const copilot: UsageApp = {
  id: "copilot",
  async scan(ctx) {
    for (const root of rootsFrom(ctx.env.COPILOT_HOME, [join(ctx.home, ".copilot")])) {
      for (const file of walkFiles(join(root, "session-state"), (n) => n === "events.jsonl", 3)) {
        const session = file.split(/[\\/]/).slice(-2)[0]!;
        await ctx.readLines(
          file,
          file,
          (line, place) => {
            const e = parseLine(line);
            const d = e?.data as Record<string, any> | undefined;
            const time = timeOf(e?.timestamp);
            if (!e || !d || !time) return;
            const s = (place.state ??= {});
            if (e.type === "session.usage_record" && d.usage) {
              s.rec = true;
              const u = d.usage as Record<string, any>;
              const model = str(u.model)?.replace(/-1m(-internal)?$/, "");
              const reads = count(u.cacheReadTokens);
              const writes = count(u.cacheWriteTokens);
              const usage0 = tokenUsage({ input: Math.max(0, count(u.inputTokens) - reads - writes), output: count(u.outputTokens), cacheRead: reads, cacheWrite: writes });
              const nano = u.copilotUsage?.totalNanoAiu;
              const usage = typeof nano === "number" && nano > 0 ? withCost(usage0, nano * DOLLARS_PER_NANO_AIU) : usage0;
              const a = u.accounting as Record<string, any> | undefined;
              const id = a && a.sequence > 0 ? `${str(a.sourceSessionId) ?? session}:${a.sequence}` : `${session}:${str(e.id) ?? line.length + ":" + e.timestamp}`;
              if (model) ctx.add({ id, time, model, usage });
            } else if (e.type === "session.shutdown" && d.modelMetrics && typeof d.modelMetrics === "object" && !s.rec) {
              const prev = (s.prev ??= {}) as Record<string, number[]>;
              for (const [name, k] of Object.entries<Record<string, any>>(d.modelMetrics)) {
                const u = k?.usage;
                if (!u) continue;
                const now = [count(u.inputTokens), count(u.outputTokens), count(u.cacheReadTokens), count(u.cacheWriteTokens)];
                const was = prev[name] ?? [0, 0, 0, 0];
                prev[name] = now;
                const [i, o, r, w] = now.map((v, j) => Math.max(0, v - was[j]!)) as [number, number, number, number];
                const model = name.replace(/-1m(-internal)?$/, "");
                if (i + o + r + w > 0) ctx.add({ id: `${session}:shutdown:${e.timestamp}:${name}`, time, model, usage: tokenUsage({ input: Math.max(0, i - r - w), output: o, cacheRead: r, cacheWrite: w }) });
              }
            }
          },
          ["session.usage_record", "session.shutdown"],
        );
      }
    }
  },
};
