// pi-agent. Follows ccusage's pi reader (https://github.com/ryoppippi/ccusage, MIT): sessions are JSONL files under
// ~/.pi/agent/sessions (PI_AGENT_DIR, a comma-separated list of sessions folders, changes it); the first line names the folder
// the chat ran in, and each assistant message carries its usage and the cost pi worked out, which is used as it is. A chat forked
// from another repeats the parent's messages: a message counts once, by its time, model and tokens.
import { join } from "node:path";
import { count, rootsFrom, timeOf, walkFiles } from "./files.js";
import { parseLine, str, tokenUsage, withCost } from "./common.js";
import type { UsageApp } from "./types.js";

export const pi: UsageApp = {
  id: "pi",
  async scan(ctx) {
    for (const root of rootsFrom(ctx.env.PI_AGENT_DIR, [join(ctx.home, ".pi", "agent", "sessions")])) {
      for (const file of walkFiles(root, (n) => n.endsWith(".jsonl"), 3)) {
        await ctx.readLines(
          file,
          file,
          (line, place) => {
            const o = parseLine(line);
            if (!o) return;
            const s = (place.state ??= {});
            if (o.type === "session") {
              s.c = str(o.cwd) ?? s.c;
              return;
            }
            const m = o.message as Record<string, any> | undefined;
            if ((o.type !== undefined && o.type !== "message") || m?.role !== "assistant" || !m.usage || typeof m.usage !== "object") return;
            const u = m.usage as Record<string, any>;
            const input = count(u.input);
            const output = count(u.output);
            const cacheRead = count(u.cacheRead);
            const cacheWrite = count(u.cacheWrite);
            let usage = tokenUsage({ input, output, cacheRead, cacheWrite, total: count(u.totalTokens) });
            if (usage.input + usage.output + usage.cacheRead + usage.cacheWrite + (usage.extra ?? 0) === 0) return;
            const time = timeOf(o.timestamp);
            const model = str(m.model);
            if (!time || !model) return;
            const cost = u.cost?.total;
            if (typeof cost === "number" && Number.isFinite(cost) && cost >= 0) usage = withCost(usage, cost);
            ctx.add({ id: `${o.timestamp}:${model}:${input}:${output}:${cacheRead}:${cacheWrite}`, time, model, usage, cwd: s.c as string | undefined });
          },
          ['"usage"', '"type":"session"'],
        );
      }
    }
  },
};
