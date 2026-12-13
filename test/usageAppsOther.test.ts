// The other AI apps' readers (Copilot, Amp, Droid, Cline, Qwen, pi-agent), on logs in the formats ccusage documents
// (https://github.com/ryoppippi/ccusage, MIT).
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { emptyUsageBook, folderKey, scanUsage, type UsageBook } from "../src/usage.js";
import { tempDir } from "./tmp.js";

const put = (home: string, rel: string, text: string) => {
  const p = join(home, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
  return p;
};
const lines = (...o: unknown[]) => o.map((x) => JSON.stringify(x)).join("\n") + "\n";

/** What the book holds for one app: tokens by model, and the folders it was filed under. */
function totals(book: UsageBook, app: string) {
  type Sums = { input: number; output: number; cacheWrite: number; cacheRead: number; extra: number; paid: number };
  const byModel: Record<string, Sums> = {};
  const folders = new Set<string>();
  const days = new Set<string>();
  for (const [day, apps] of Object.entries(book.days))
    for (const [key, models] of Object.entries(apps[app] ?? {})) {
      folders.add(key);
      days.add(day);
      for (const [model, u] of Object.entries(models)) {
        const t = (byModel[model] ??= { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, extra: 0, paid: 0 });
        t.input += u.input;
        t.output += u.output;
        t.cacheWrite += u.cacheWrite;
        t.cacheRead += u.cacheRead;
        t.extra += u.extra ?? 0;
        t.paid += u.paid?.cost ?? 0;
      }
    }
  return { byModel, folders: [...folders], days: [...days] };
}

async function scan(home: string, book = emptyUsageBook()) {
  const claude = tempDir("progressor-no-claude-");
  await scanUsage(book, claude, home);
  return book;
}

describe("pi-agent", () => {
  it("takes the folder from the header, the cost pi worked out, and counts a forked chat's repeated message once", async () => {
    const home = tempDir("progressor-home-");
    const header = { type: "session", id: "a", timestamp: "2026-12-01T10:00:00Z", cwd: "C:\\Code\\App" };
    const reply = { type: "message", id: "e1", timestamp: "2026-12-01T10:01:00.000Z", message: { role: "assistant", model: "kimi-k2.6", usage: { input: 100, output: 10, cacheRead: 20, cacheWrite: 0, totalTokens: 135, cost: { total: 0.002 } } } };
    put(home, ".pi/agent/sessions/--C--Code-App--/a.jsonl", lines(header, { type: "message", message: { role: "user" } }, reply));
    put(home, ".pi/agent/sessions/--C--Code-App--/b.jsonl", lines({ ...header, id: "b" }, reply));
    const t = totals(await scan(home), "pi");
    expect(t.byModel["kimi-k2.6"]).toMatchObject({ input: 100, output: 10, cacheRead: 20, extra: 5, paid: 0.002 });
    expect(t.folders).toEqual([folderKey("C:\\Code\\App")]);
  });
});

describe("Qwen", () => {
  it("takes cached tokens out of the prompt and keeps the thinking tokens", async () => {
    const home = tempDir("progressor-home-");
    const line = (o: object) => ({ type: "assistant", timestamp: "2026-12-01T10:00:00Z", sessionId: "q", model: "qwen3-coder-plus", ...o });
    put(home, ".qwen/projects/-code-app/chats/s.jsonl", lines(line({ usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, cachedContentTokenCount: 60, thoughtsTokenCount: 7, totalTokenCount: 127 } }), line({ type: "user" })));
    put(home, ".qwen/projects/-code-app/chats/archive/s.jsonl", lines(line({ usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, cachedContentTokenCount: 60, thoughtsTokenCount: 7, totalTokenCount: 127 } })));
    expect(totals(await scan(home), "qwen").byModel["qwen3-coder-plus"]).toMatchObject({ input: 40, cacheRead: 60, output: 27 });
  });
});

describe("Amp", () => {
  it("reads the usage ledger with the cache tokens of the message each call answered", async () => {
    const home = tempDir("progressor-home-");
    const thread = { id: "T-1", messages: [{ role: "assistant", messageId: 3, usage: { cacheCreationInputTokens: 11, cacheReadInputTokens: 22 } }], usageLedger: { events: [{ id: "e1", timestamp: "2026-12-01T10:00:00Z", model: "claude-sonnet-4-5", toMessageId: 3, tokens: { input: 100, output: 10, total: 110 }, credits: 1 }] } };
    const file = put(home, ".local/share/amp/threads/T-1.json", JSON.stringify(thread));
    const book = await scan(home);
    writeFileSync(file, JSON.stringify({ ...thread, extra: 1 })); // rewritten: the same call counts once
    await scan(home, book);
    expect(totals(book, "amp").byModel["claude-sonnet-4-5"]).toMatchObject({ input: 100, output: 10, cacheWrite: 11, cacheRead: 22 });
  });
});

describe("Droid", () => {
  it("adds only what grew in a chat's running totals", async () => {
    const home = tempDir("progressor-home-");
    const file = put(home, ".factory/sessions/proj/abc.settings.json", JSON.stringify({ model: "claude-sonnet-4-5", providerLockTimestamp: "2026-12-01T10:00:00Z", tokenUsage: { inputTokens: 100, outputTokens: 10, cacheCreationTokens: 5, cacheReadTokens: 50, thinkingTokens: 3, totalTokens: 168 } }));
    const book = await scan(home);
    writeFileSync(file, JSON.stringify({ model: "claude-sonnet-4-5", providerLockTimestamp: "2026-12-01T10:00:00Z", tokenUsage: { inputTokens: 150, outputTokens: 20, cacheCreationTokens: 5, cacheReadTokens: 80, thinkingTokens: 3, totalTokens: 258 } }));
    await scan(home, book);
    await scan(home, book);
    expect(totals(book, "droid").byModel["claude-sonnet-4-5"]).toMatchObject({ input: 150, output: 23, cacheWrite: 5, cacheRead: 80 });
  });
});

describe("Cline", () => {
  it("reads extension tasks and CLI sessions, with the cost Cline recorded", async () => {
    const home = tempDir("progressor-home-");
    const req = (o: object) => ({ type: "say", say: "api_req_started", ts: 1_785_000_000_000, modelInfo: { modelId: "claude-sonnet-4-5", providerId: "anthropic" }, text: JSON.stringify({ tokensIn: 10, tokensOut: 5, cacheWrites: 2, cacheReads: 30, cost: 0.01, ...o }) });
    put(home, ".cline/tasks/t1/ui_messages.json", JSON.stringify([req({}), { ...req({}), partial: true }, req({ tokensIn: 0, tokensOut: 0, cacheWrites: 0, cacheReads: 0 }), { type: "say", say: "text" }]));
    put(home, ".cline/data/sessions/s1/s1.messages.json", JSON.stringify({ messages: [{ role: "assistant", ts: 1_785_000_100_000, modelInfo: { id: "gpt-5", provider: "openai" }, metrics: { inputTokens: 100, outputTokens: 7, cacheReadTokens: 40, cacheWriteTokens: 10, cost: 0 } }] }));
    const t = totals(await scan(home), "cline");
    expect(t.byModel["claude-sonnet-4-5"]).toMatchObject({ input: 10, output: 5, cacheWrite: 2, cacheRead: 30, paid: 0.01 });
    expect(t.byModel["gpt-5"]).toMatchObject({ input: 50, output: 7, cacheRead: 40, cacheWrite: 10 });
  });
});

describe("GitHub Copilot CLI", () => {
  it("counts a model call once, with its credits as dollars, and falls back to shutdown totals", async () => {
    const home = tempDir("progressor-home-");
    const rec = (seq: number) => ({ type: "session.usage_record", id: `e${seq}`, timestamp: "2026-12-01T10:00:00Z", data: { usage: { model: "claude-opus-4.7", inputTokens: 100, outputTokens: 50, cacheReadTokens: 10, cacheWriteTokens: 20, accounting: { sourceSessionId: "S", sequence: seq }, copilotUsage: { totalNanoAiu: 2e9 } } } });
    put(home, ".copilot/session-state/S/events.jsonl", lines(rec(1), rec(1), rec(2)));
    const shut = (n: number, ts: string) => ({ type: "session.shutdown", timestamp: ts, data: { modelMetrics: { "gpt-5": { usage: { inputTokens: n, outputTokens: n / 10, cacheReadTokens: 0, cacheWriteTokens: 0 } } } } });
    put(home, ".copilot/session-state/T/events.jsonl", lines(shut(100, "2026-12-01T10:00:00Z"), shut(250, "2026-12-02T10:00:00Z")));
    const t = totals(await scan(home), "copilot");
    expect(t.byModel["claude-opus-4.7"]).toMatchObject({ input: 70 * 2, output: 100, cacheRead: 20, cacheWrite: 40 });
    expect(t.byModel["claude-opus-4.7"]!.paid).toBeCloseTo(0.04);
    expect(t.byModel["gpt-5"]).toMatchObject({ input: 250, output: 25 });
    expect(t.days.sort()).toEqual(["2026-12-01", "2026-12-02"]);
  });
});
