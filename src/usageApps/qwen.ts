// Qwen Code. Follows ccusage's Qwen reader (https://github.com/ryoppippi/ccusage, MIT): chat logs are JSONL files under
// ~/.qwen/projects/<project>/chats (and chats/archive; QWEN_DATA_DIR, a list, changes the folder); an assistant line's
// `usageMetadata` holds the prompt tokens (cached ones included), the reply's tokens and its thinking tokens.
import { join } from "node:path";
import { count, rootsFrom, timeOf, walkFiles } from "./files.js";
import { parseLine, str } from "./common.js";
import type { Usage } from "../cost.js";
import type { UsageApp } from "./types.js";

export const qwen: UsageApp = {
  id: "qwen",
  async scan(ctx) {
    for (const root of rootsFrom(ctx.env.QWEN_DATA_DIR, [join(ctx.home, ".qwen")])) {
      for (const file of walkFiles(join(root, "projects"), (n) => n.endsWith(".jsonl"), 4)) {
        await ctx.readLines(
          file,
          file,
          (line) => {
            const o = parseLine(line);
            const meta = o?.usageMetadata as Record<string, unknown> | undefined;
            if (!o || o.type !== "assistant" || !meta) return;
            const hasPrompt = typeof meta.promptTokenCount === "number";
            const prompt = count(meta.promptTokenCount);
            const total = count(meta.totalTokenCount);
            const cached = Math.min(count(meta.cachedContentTokenCount), prompt);
            const candidates = typeof meta.candidatesTokenCount === "number" ? count(meta.candidatesTokenCount) : undefined;
            const output = candidates !== undefined ? (total > prompt ? Math.min(candidates, total - prompt) : candidates) : hasPrompt ? Math.max(0, total - prompt) : 0;
            const input = prompt - cached;
            const remainder = Math.max(0, total - (input + output + cached));
            const thoughtsOnly = candidates === undefined && total === 0;
            const thoughts = count(meta.thoughtsTokenCount);
            const reasoning = thoughtsOnly ? thoughts : Math.min(thoughts, remainder);
            const extraTotal = thoughtsOnly ? reasoning : remainder;
            if (input === 0 && output === 0 && cached === 0 && extraTotal === 0) return;
            const time = timeOf(o.timestamp);
            if (!time) return;
            const usage: Usage = { input, output: output + reasoning, cacheWrite: 0, cacheRead: cached };
            if (extraTotal - reasoning > 0) usage.extra = extraTotal - reasoning;
            ctx.add({ id: `${o.sessionId ?? file}:${o.timestamp}:${input}:${output}:${cached}`, time, model: str(o.model) ?? "unknown", usage, cwd: str(o.cwd) });
          },
          ["usageMetadata"],
        );
      }
    }
  },
};
