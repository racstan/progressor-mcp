// Amp. Follows ccusage's Amp reader (https://github.com/ryoppippi/ccusage, MIT): each thread is a JSON file under
// ~/.local/share/amp/threads (AMP_DATA_DIR, a list, changes the folder). Its usage ledger lists the model calls with their
// input and output tokens (cache tokens come from the assistant message the call answered); a thread with no ledger is read
// from its assistant messages' usage.
import { join } from "node:path";
import { count, rootsFrom, timeOf, walkFiles } from "./files.js";
import { str, tokenUsage } from "./common.js";
import type { UsageApp } from "./types.js";

export const amp: UsageApp = {
  id: "amp",
  async scan(ctx) {
    for (const root of rootsFrom(ctx.env.AMP_DATA_DIR, [join(ctx.home, ".local", "share", "amp")])) {
      for (const file of walkFiles(join(root, "threads"), (n) => n.endsWith(".json"), 4)) {
        const read = ctx.readJson(file, file);
        const t = read?.value as Record<string, any> | undefined;
        const thread = str(t?.id);
        if (!t || !thread) continue;
        const messages: Record<string, any>[] = Array.isArray(t.messages) ? t.messages : [];
        const isAssistant = (m: Record<string, any>) => m?.role === "assistant";
        const events = t.usageLedger?.events;
        if (Array.isArray(events)) {
          const cache = new Map<number, [number, number]>();
          for (const m of messages) if (isAssistant(m) && typeof m.messageId === "number") cache.set(m.messageId, [count(m.usage?.cacheCreationInputTokens), count(m.usage?.cacheReadInputTokens)]);
          events.forEach((e: Record<string, any>, i: number) => {
            if (!e?.tokens) return;
            const [cacheWrite, cacheRead] = (typeof e.toMessageId === "number" ? cache.get(e.toMessageId) : undefined) ?? [0, 0];
            const usage = tokenUsage({ input: count(e.tokens.input), output: count(e.tokens.output), cacheWrite, cacheRead, total: count(e.tokens.total) });
            const time = timeOf(e.timestamp);
            const model = str(e.model);
            if (model && time && usage.input + usage.output + usage.cacheWrite + usage.cacheRead + (usage.extra ?? 0) > 0) ctx.add({ id: `${thread}:${e.id ?? i}`, time, model, usage });
          });
        } else {
          messages.forEach((m, i) => {
            const u = m?.usage;
            if (!isAssistant(m) || !u) return;
            const usage = tokenUsage({ input: count(u.inputTokens), output: count(u.outputTokens), cacheWrite: count(u.cacheCreationInputTokens), cacheRead: count(u.cacheReadInputTokens), total: count(u.totalTokens) });
            const time = timeOf(u.timestamp) ?? timeOf(m.timestamp);
            const model = str(u.model) ?? str(m.model);
            if (model && time && usage.input + usage.output + usage.cacheWrite + usage.cacheRead + (usage.extra ?? 0) > 0) ctx.add({ id: `${thread}:${m.messageId ?? i}`, time, model, usage });
          });
        }
      }
    }
  },
};
