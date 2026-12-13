// Codex (OpenAI's coding CLI). Follows ccusage's Codex reader (https://github.com/ryoppippi/ccusage, MIT): the rollouts in
// ~/.codex/sessions and ~/.codex/archived_sessions (CODEX_HOME, a comma-separated list, changes the folder) hold `token_count`
// events with the running totals and the last reply's tokens; a reply's tokens are the event's last-reply numbers (or the change
// in the totals), the model is the last `turn_context`'s, and an event whose totals did not move is a repeat. Cached input is
// part of Codex's input, so it is counted as cache reads, not twice. A rollout copied into a forked chat counts once (by the
// event's time and tokens). Compressed (.zst) rollouts and speed tiers are not read.
import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { count, rootsFrom, timeOf, walkFiles } from "./files.js";
import { parseLine, str, tokenUsage } from "./common.js";
import type { UsageApp } from "./types.js";

type Raw = [number, number, number, number, number, number]; // input, cached, cache written, output, reasoning, total

const rawOf = (u: Record<string, unknown> | undefined): Raw | undefined =>
  u && typeof u === "object"
    ? [count(u.input_tokens), count(u.cached_input_tokens), count(u.cache_write_input_tokens ?? u.cache_creation_input_tokens), count(u.output_tokens), count(u.reasoning_output_tokens), count(u.total_tokens)]
    : undefined;

const same = (a: Raw, b: Raw | undefined): boolean => !!b && a.every((v, i) => v === b[i]);
const minus = (a: Raw, b: Raw | undefined): Raw => a.map((v, i) => Math.max(0, v - (b?.[i] ?? 0))) as Raw;

/** Codex's older logs name no model: ccusage assumes gpt-5 for them. */
const FALLBACK_MODEL = "gpt-5";

export const codex: UsageApp = {
  id: "codex",
  async scan(ctx) {
    for (const home of rootsFrom(ctx.env.CODEX_HOME, [join(ctx.home, ".codex")])) {
      const sessions = join(home, "sessions");
      const archived = join(home, "archived_sessions");
      const dirs = [sessions, archived].filter((d) => existsSync(d));
      const files = new Map<string, string>(); // a rollout in both folders counts once: the active one
      for (const dir of dirs.length > 0 ? dirs : [home]) for (const f of walkFiles(dir, (n) => n.endsWith(".jsonl"), 6)) if (!files.has(relative(dir, f))) files.set(relative(dir, f), f);
      for (const file of files.values()) {
        await ctx.readLines(
          file,
          file,
          (line, place) => {
            const o = parseLine(line);
            if (!o) return;
            const s = (place.state ??= {});
            const p = o.payload as Record<string, any> | undefined;
            if (o.type === "session_meta" && p) {
              s.c = str(p.cwd) ?? s.c;
            } else if (o.type === "turn_context" && p) {
              s.m = str(p.model) ?? s.m;
              s.c = str(p.cwd) ?? s.c;
            } else if (o.type === "event_msg" && p?.type === "token_count") {
              const info = p.info as Record<string, any> | undefined;
              const total = rawOf(info?.total_token_usage);
              const advanced = !total || !same(total, s.p as Raw | undefined);
              const last = rawOf(info?.last_token_usage);
              const raw = last && advanced ? last : total ? minus(total, s.p as Raw | undefined) : undefined;
              if (total) s.p = total;
              const time = timeOf(o.timestamp);
              if (!raw || !time) return;
              const [input, cachedRaw, writtenRaw, output, , all] = raw;
              if (input === 0 && output === 0 && cachedRaw === 0 && writtenRaw === 0 && all === 0) return;
              const cached = Math.min(cachedRaw, input);
              const written = Math.min(writtenRaw, input - cached);
              ctx.add({
                id: `${o.timestamp}:${all}:${raw[3]}:${total?.[5] ?? 0}`,
                time,
                model: (s.m as string | undefined) ?? FALLBACK_MODEL,
                usage: tokenUsage({ input: input - cached - written, output, cacheWrite: written, cacheRead: cached }),
                cwd: s.c as string | undefined,
              });
            }
          },
          ["token_count", "turn_context", "session_meta"],
        );
      }
    }
  },
};
