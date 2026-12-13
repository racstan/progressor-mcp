// Gemini CLI. Follows ccusage's Gemini reader (https://github.com/ryoppippi/ccusage, MIT): chats are JSON or JSONL files in
// ~/.gemini/tmp/<project>/chats (GEMINI_DATA_DIR, a list, changes the folder). A "gemini" message carries `tokens` (input
// that may include cached tokens, output, cached, thoughts, tool, total); cached tokens that are also in the input are moved
// to cache reads, tool tokens count as input, and thoughts are priced as output.
import { join } from "node:path";
import { rootsFrom, timeOf, walkFiles } from "./files.js";
import { parseLine, str } from "./common.js";
import type { Usage } from "../cost.js";
import type { AppContext, UsageApp } from "./types.js";

const first = (r: Record<string, unknown>, keys: string[]): number | undefined => {
  for (const k of keys) {
    const v = r[k];
    if (typeof v === "number" && Number.isFinite(v)) return Math.max(0, Math.trunc(v));
  }
  return undefined;
};

/** A message's `tokens` as a reply's usage. */
function geminiUsage(tokens: unknown, subtractCached: boolean): Usage | undefined {
  if (!tokens || typeof tokens !== "object") return undefined;
  const r = tokens as Record<string, unknown>;
  const input = first(r, ["input", "prompt", "input_tokens", "prompt_tokens"]) ?? 0;
  const output = first(r, ["output", "candidates", "output_tokens", "candidates_tokens"]) ?? 0;
  const cached = first(r, ["cached", "cached_tokens"]) ?? 0;
  const thoughts = first(r, ["thoughts", "reasoning", "thoughts_tokens", "reasoning_tokens"]) ?? 0;
  const tool = first(r, ["tool", "tool_tokens"]) ?? 0;
  const total = first(r, ["total", "total_tokens"]);
  // a session's input holds the cached tokens when its total shows it; a stats block's always does
  let inclusive = subtractCached;
  if (!inclusive && cached > 0) {
    const incl = input + output + thoughts + tool;
    inclusive = total === incl && total !== incl + cached;
  }
  const plainInput = (inclusive ? input - Math.min(input, cached) : input) + tool;
  const all = total ?? plainInput + output + cached + thoughts;
  if (plainInput === 0 && output === 0 && cached === 0 && thoughts === 0 && all === 0) return undefined;
  const extraTotal = Math.max(0, all - (plainInput + output + cached));
  const reasoning = Math.min(thoughts, extraTotal);
  const u: Usage = { input: plainInput, output: output + reasoning, cacheWrite: 0, cacheRead: cached };
  if (extraTotal - reasoning > 0) u.extra = extraTotal - reasoning;
  return u;
}

function addMessage(ctx: AppContext, m: Record<string, any>, session: string, hint: string | undefined, fallbackTime: number | undefined, index: number): void {
  const usage = geminiUsage(m.tokens, false);
  const model = str(m.model) ?? hint;
  const time = timeOf(m.timestamp) ?? timeOf(m.created_at) ?? fallbackTime;
  if (!usage || !model || !time) return;
  ctx.add({ id: `${session}:${m.id ?? index}`, time, model, usage });
}

export const gemini: UsageApp = {
  id: "gemini",
  async scan(ctx) {
    for (const root of rootsFrom(ctx.env.GEMINI_DATA_DIR, [join(ctx.home, ".gemini", "tmp")])) {
      for (const file of walkFiles(root, (n) => (n.endsWith(".json") || n.endsWith(".jsonl")) && n !== "logs.json", 4)) {
        if (!/[\\/]chats[\\/][^\\/]+$/.test(file) && !file.endsWith(".jsonl")) continue;
        const stem = file.replace(/^.*[\\/]/, "").replace(/\.jsonl?$/, "");
        if (file.endsWith(".jsonl")) {
          await ctx.readLines(file, file, (line, place) => {
            const o = parseLine(line);
            if (!o) return;
            const s = (place.state ??= {});
            s.s = str(o.sessionId) ?? str(o.session_id) ?? s.s;
            s.m = str(o.model) ?? s.m;
            const session = (s.s as string | undefined) ?? stem;
            if (o.type === "gemini") addMessage(ctx, o, session, s.m as string | undefined, undefined, 0);
          }, ['"tokens"', '"model"', '"sessionId"']);
        } else {
          const read = ctx.readJson(file, file);
          const doc = read?.value as Record<string, any> | undefined;
          if (!doc || typeof doc !== "object" || Array.isArray(doc)) continue;
          const session = str(doc.sessionId) ?? str(doc.session_id) ?? stem;
          const fallback = timeOf(doc.startTime) ?? timeOf(doc.lastUpdated);
          if (Array.isArray(doc.messages)) doc.messages.forEach((m: Record<string, any>, i: number) => m?.type === "gemini" && addMessage(ctx, m, session, undefined, fallback, i));
          else if (doc.type === "gemini") addMessage(ctx, doc, session, undefined, fallback, 0);
        }
      }
    }
  },
};
