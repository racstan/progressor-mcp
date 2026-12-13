// Cline (the editor extension and its CLI). Follows ccusage's Cline reader (https://github.com/ryoppippi/ccusage, MIT): the
// extension keeps each task's messages in <globalStorage>/saoudrizwan.claude-dev/tasks/<id>/ui_messages.json (for VS Code,
// VS Code Insiders, Cursor, Windsurf and VSCodium); the CLI keeps ~/.cline/data/tasks/<id>/ui_messages.json (older) and
// ~/.cline/data/sessions/<id>/<id>.messages.json (CLINE_DATA_DIR, a list, replaces these places). A finished API request holds
// its tokens in and out and its cache reads and writes, and the cost Cline worked out, which is used as it is.
import { join } from "node:path";
import { count, rootsFrom, timeOf, walkFiles } from "./files.js";
import { str, tokenUsage, withCost } from "./common.js";
import type { AppContext, UsageApp } from "./types.js";

const EDITORS = ["Code", "Code - Insiders", "Cursor", "Windsurf", "VSCodium"];

function defaultRoots(ctx: AppContext): string[] {
  const roots = [join(ctx.home, ".cline")];
  const configs = [
    ctx.env.APPDATA || join(ctx.home, "AppData", "Roaming"),
    join(ctx.home, "Library", "Application Support"),
    ctx.env.XDG_CONFIG_HOME || join(ctx.home, ".config"),
  ];
  for (const base of configs) for (const e of EDITORS) roots.push(join(base, e, "User", "globalStorage", "saoudrizwan.claude-dev"));
  return roots;
}

const validModel = (m: unknown): string | undefined => {
  const s = str(m)?.trim();
  return s && s.toLowerCase() !== "unknown" ? s : undefined;
};

function addUsage(ctx: AppContext, task: string, index: number, id: unknown, time: number | undefined, model: string | undefined, u: { input: number; output: number; cacheRead: number; cacheWrite: number }, cost: unknown): void {
  if (!time || !model || u.input + u.output + u.cacheRead + u.cacheWrite === 0) return;
  let usage = tokenUsage(u);
  if (typeof cost === "number" && cost > 0) usage = withCost(usage, cost);
  ctx.add({ id: `${task}:${str(id) ?? index}`, time, model, usage });
}

export const cline: UsageApp = {
  id: "cline",
  async scan(ctx) {
    for (const root of rootsFrom(ctx.env.CLINE_DATA_DIR, defaultRoots(ctx))) {
      for (const file of walkFiles(root, (n) => n === "ui_messages.json" || n.endsWith(".messages.json"), 4)) {
        const read = ctx.readJson(file, file);
        if (!read) continue;
        const parts = file.split(/[\\/]/);
        if (file.endsWith("ui_messages.json")) {
          const task = `task:${parts[parts.length - 2]}`;
          const messages = read.value;
          if (!Array.isArray(messages)) continue;
          messages.forEach((m: Record<string, any>, i) => {
            if (m?.type !== "say" || m.say !== "api_req_started" || m.partial === true || typeof m.text !== "string") return;
            let p: Record<string, any>;
            try {
              p = JSON.parse(m.text) as Record<string, any>;
            } catch {
              return;
            }
            if (!p || typeof p !== "object" || [p.tokensIn, p.tokensOut, p.cacheWrites, p.cacheReads].some((v) => typeof v !== "number" || v < 0)) return;
            addUsage(ctx, task, i, p.requestId ?? p.id ?? m.requestId ?? m.id, typeof m.ts === "number" ? m.ts : undefined, validModel(m.modelInfo?.modelId), { input: p.tokensIn, output: p.tokensOut, cacheWrite: p.cacheWrites, cacheRead: p.cacheReads }, p.cost);
          });
        } else {
          const task = `cli:${parts[parts.length - 2]}`;
          const messages = (read.value as { messages?: unknown })?.messages;
          if (!Array.isArray(messages)) continue;
          messages.forEach((m: Record<string, any>, i) => {
            const k = m?.metrics;
            if (m?.role !== "assistant" || !k || typeof k !== "object") return;
            const reads = count(k.cacheReadTokens);
            const writes = count(k.cacheWriteTokens);
            if (count(k.inputTokens) < reads + writes) return;
            addUsage(ctx, task, i, m.requestId ?? m.id ?? m.messageId, timeOf(m.ts ?? m.timestamp), validModel(m.modelInfo?.id), { input: count(k.inputTokens) - reads - writes, output: count(k.outputTokens), cacheRead: reads, cacheWrite: writes }, k.cost);
          });
        }
      }
    }
  },
};
