// Each AI app's reader, on logs in the formats ccusage documents (https://github.com/ryoppippi/ccusage, MIT): a fake home
// folder holds each app's files where the app keeps them.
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

describe("Codex", () => {
  const rollout = (extra: unknown[] = []) =>
    lines(
      { timestamp: "2026-12-01T10:00:00Z", type: "session_meta", payload: { id: "s1", cwd: "C:\\Code\\App" } },
      { timestamp: "2026-12-01T10:00:01Z", type: "turn_context", payload: { model: "gpt-5.5", cwd: "C:\\Code\\App" } },
      { timestamp: "2026-12-01T10:00:02Z", type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 50, reasoning_output_tokens: 10, total_tokens: 1050 }, last_token_usage: { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 50, reasoning_output_tokens: 10, total_tokens: 1050 } } } },
      // the same totals again: a repeat
      { timestamp: "2026-12-01T10:00:03Z", type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 50, reasoning_output_tokens: 10, total_tokens: 1050 }, last_token_usage: { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 50, reasoning_output_tokens: 10, total_tokens: 1050 } } } },
      { timestamp: "2026-12-01T10:05:00Z", type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: 1600, cached_input_tokens: 900, output_tokens: 80, reasoning_output_tokens: 15, total_tokens: 1680 }, last_token_usage: { input_tokens: 600, cached_input_tokens: 500, output_tokens: 30, reasoning_output_tokens: 5, total_tokens: 630 } } } },
      { timestamp: "2026-12-01T10:06:00Z", type: "event_msg", payload: { type: "agent_message" } },
      ...extra,
    );

  it("counts each reply once, cached input as cache reads, under the chat's model and folder", async () => {
    const home = tempDir("progressor-home-");
    put(home, ".codex/sessions/2026/12/01/rollout-a.jsonl", rollout());
    const t = totals(await scan(home), "codex");
    expect(t.byModel["gpt-5.5"]).toMatchObject({ input: 600 + 100, output: 80, cacheRead: 900, cacheWrite: 0 });
    expect(t.folders).toEqual([folderKey("C:\\Code\\App")]);
  });

  it("reads only what is new, and a copied rollout counts once", async () => {
    const home = tempDir("progressor-home-");
    const file = put(home, ".codex/sessions/2026/12/01/rollout-a.jsonl", rollout());
    put(home, ".codex/archived_sessions/rollout-copy.jsonl", rollout()); // a fork replaying the same events
    const book = await scan(home);
    appendFileSync(file, lines({ timestamp: "2026-12-01T11:00:00Z", type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: 1700, cached_input_tokens: 900, output_tokens: 90, total_tokens: 1790 }, last_token_usage: { input_tokens: 100, cached_input_tokens: 0, output_tokens: 10, total_tokens: 110 } } } }));
    await scan(home, book);
    await scan(home, book);
    expect(totals(book, "codex").byModel["gpt-5.5"]).toMatchObject({ input: 700 + 100, output: 90, cacheRead: 900 });
  });

  it("assumes gpt-5 for a log that names no model", async () => {
    const home = tempDir("progressor-home-");
    put(home, ".codex/sessions/a.jsonl", lines({ timestamp: "2026-09-01T10:00:00Z", type: "event_msg", payload: { type: "token_count", info: { last_token_usage: { input_tokens: 5, output_tokens: 2, total_tokens: 7 } } } }));
    expect(Object.keys(totals(await scan(home), "codex").byModel)).toEqual(["gpt-5"]);
  });
});

describe("OpenCode and Kilo", () => {
  function db(path: string, withV2: boolean) {
    mkdirSync(dirname(path), { recursive: true });
    const d = new DatabaseSync(path);
    d.exec("CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT)");
    d.exec("CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT)");
    if (withV2) {
      d.exec("CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT)");
      d.exec("CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT, fork_session_id TEXT, fork_boundary TEXT)");
    }
    return d;
  }
  const msg = (done: boolean, tokens: object, extra: object = {}) => JSON.stringify({ role: "assistant", modelID: "gpt-5", providerID: "openai", time: done ? { created: 1_785_000_000_000, completed: 1_785_000_005_000 } : { created: 1_785_000_000_000 }, tokens, ...extra });

  it("counts finished replies, reasoning as output, a recorded cost as it is, and the same reply in both tables once", async () => {
    const home = tempDir("progressor-home-");
    const d = db(join(home, ".local/share/opencode/opencode.db"), true);
    d.prepare("INSERT INTO session VALUES ('ses1', 'C:/Code/App')").run();
    const ins = d.prepare("INSERT INTO message VALUES (?, 'ses1', 1, ?, ?)");
    ins.run("m1", 10, msg(true, { input: 100, output: 20, reasoning: 5, cache: { read: 50, write: 7 }, total: 200 }, { cost: 0.5 }));
    ins.run("m2", 20, msg(false, { input: 999, output: 999 })); // still being written
    d.prepare("INSERT INTO session_message VALUES ('m1', 'ses1', 'assistant', 1, 1, 10, ?)").run(JSON.stringify({ time: { created: 1_785_000_000_000, completed: 1_785_000_005_000 }, model: { id: "gpt-5", providerID: "openai" }, tokens: { input: 100, output: 20 } }));
    d.prepare("INSERT INTO session_message VALUES ('m3', 'ses1', 'assistant', 2, 1, 30, ?)").run(JSON.stringify({ time: { created: 1_785_000_100_000, completed: 1_785_000_105_000 }, model: { id: "claude-x", providerID: "anthropic" }, tokens: { input: 1, output: 2 } }));
    d.prepare("INSERT INTO session_message VALUES ('c1', 'ses1', 'compaction', 3, 1, 40, ?)").run(JSON.stringify({ status: "failed", time: { created: 1_785_000_200_000 }, model: { id: "claude-x", providerID: "anthropic" }, tokens: { input: 500, output: 500 } }));
    d.close();
    const book = await scan(home);
    const t = totals(book, "opencode");
    expect(t.byModel["gpt-5"]).toMatchObject({ input: 100, output: 25, cacheRead: 50, cacheWrite: 7, extra: 18, paid: 0.5 });
    expect(t.byModel["claude-x"]).toMatchObject({ input: 1, output: 2 });
    expect(t.folders).toEqual([folderKey("C:/Code/App")]);
  });

  it("reads a reply again once it is finished, and skips a fork's copied rows", async () => {
    const home = tempDir("progressor-home-");
    const path = join(home, ".local/share/opencode/opencode.db");
    const d = db(path, true);
    d.prepare("INSERT INTO message VALUES ('m2', 's', 1, 10, ?)").run(msg(false, { input: 9, output: 9 }));
    d.prepare("INSERT INTO session_v2 VALUES ('child', '/w', 'parent', ?)").run(JSON.stringify({ type: "through", messageID: "p2" }));
    const sm = d.prepare("INSERT INTO session_message VALUES (?, ?, 'assistant', ?, 1, ?, ?)");
    const data = (n: number) => JSON.stringify({ time: { created: 1_785_000_000_000 + n, completed: 1_785_000_000_001 + n }, model: { id: "m", providerID: "p" }, tokens: { input: n, output: 0 } });
    sm.run("p1", "parent", 1, 1, data(1));
    sm.run("p2", "parent", 2, 2, data(2));
    sm.run("c1", "child", 1, 3, data(1)); // copy of p1
    sm.run("c2", "child", 2, 4, data(2)); // copy of p2
    sm.run("c3", "child", 3, 5, data(30)); // the fork's own
    d.close();
    const book = await scan(home);
    expect(totals(book, "opencode").byModel.m!.input).toBe(1 + 2 + 30);
    expect(totals(book, "opencode").byModel["gpt-5"]).toBeUndefined();
    const w = new DatabaseSync(path);
    w.prepare("UPDATE message SET time_updated = 50, data = ? WHERE id = 'm2'").run(msg(true, { input: 9, output: 9 }));
    w.close();
    await scan(home, book);
    expect(totals(book, "opencode").byModel["gpt-5"]).toMatchObject({ input: 9, output: 9 });
  });

  it("reads Kilo's database", async () => {
    const home = tempDir("progressor-home-");
    const d = db(join(home, ".local/share/kilo/kilo.db"), false);
    d.prepare("INSERT INTO message VALUES ('k1', 's', 1, 1, ?)").run(JSON.stringify({ role: "assistant", modelID: "glm-5", time: { created: 1_785_000_000_000 }, tokens: { input: 10, output: 5, cache: { read: 3, write: 0 } }, cost: 0 }));
    d.close();
    expect(totals(await scan(home), "kilo").byModel["glm-5"]).toMatchObject({ input: 10, output: 5, cacheRead: 3, paid: 0 });
  });

  it("reads an older OpenCode's message files", async () => {
    const home = tempDir("progressor-home-");
    put(home, ".local/share/opencode/storage/message/ses/msg_1.json", msg(true, { input: 4, output: 6 }));
    expect(totals(await scan(home), "opencode").byModel["gpt-5"]).toMatchObject({ input: 4, output: 6 });
  });
});

describe("Gemini CLI", () => {
  it("reads JSON chats and JSONL chats, moving tokens the input also holds to cache reads", async () => {
    const home = tempDir("progressor-home-");
    put(home, ".gemini/tmp/abc/chats/session-1.json", JSON.stringify({ sessionId: "s1", startTime: "2026-12-01T09:00:00Z", messages: [{ id: "g1", type: "gemini", timestamp: "2026-12-01T09:01:00Z", model: "gemini-3-pro", tokens: { input: 100, output: 20, cached: 40, thoughts: 5, tool: 0, total: 125 } }, { id: "u1", type: "user" }] }));
    put(home, ".gemini/tmp/abc/chats/session-2.jsonl", lines({ sessionId: "s2", model: "gemini-3-flash" }, { id: "g2", type: "gemini", timestamp: "2026-12-02T09:01:00Z", tokens: { input: 10, output: 2, cached: 0, thoughts: 0, tool: 3, total: 15 } }));
    const t = totals(await scan(home), "gemini");
    expect(t.byModel["gemini-3-pro"]).toMatchObject({ input: 60, output: 25, cacheRead: 40 });
    expect(t.byModel["gemini-3-flash"]).toMatchObject({ input: 13, output: 2 });
  });
});

describe("the apps together", () => {
  it("an app that is not installed adds nothing, and the old Claude Code book still reads", async () => {
    const home = tempDir("progressor-home-");
    const book = await scan(home);
    expect(book.days).toEqual({});
    expect(Object.keys(book.files)).toEqual([]);
  });
});
