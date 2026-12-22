import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { IdSet } from "../src/idSet.js";
import { emptyUsageBook, projectName, priceOf, refreshUsage, scanUsage, usageSoon, usageCost, usageView } from "../src/usage.js";
import { tempDir } from "./tmp.js";

const reply = (id: string, at: string, model: string, u: Partial<Record<string, number>> = {}) =>
  JSON.stringify({ type: "assistant", timestamp: at, message: { id, model, usage: { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 5, cache_read_input_tokens: 100, ...u } } }) + "\n";

function logs() {
  const root = tempDir("progressor-usage-");
  mkdirSync(join(root, "C--Code-App"), { recursive: true });
  return { root, file: join(root, "C--Code-App", "a.jsonl") };
}

describe("reading AI logs", () => {
  it("adds tokens per day, project and model, a split reply once", async () => {
    const { root, file } = logs();
    writeFileSync(file, reply("m1", "2026-12-01T10:00:00Z", "claude-sonnet-4-5") + reply("m1", "2026-12-01T10:00:01Z", "claude-sonnet-4-5") + reply("m2", "2026-12-01T11:00:00Z", "claude-opus-4-5") + "not json\n" + JSON.stringify({ type: "user" }) + "\n");
    const book = emptyUsageBook();
    await scanUsage(book, root);
    const day = Object.values(book.days)[0]!.claude!;
    const project = day["C--Code-App"]!;
    expect(project["claude-sonnet-4-5"]).toEqual({ input: 10, output: 20, cacheWrite: 5, cacheRead: 100 });
    expect(project["claude-opus-4-5"]!.output).toBe(20);
  });

  it("reads only what is new on the next scan, and never half a line", async () => {
    const { root, file } = logs();
    writeFileSync(file, reply("m1", "2026-12-01T10:00:00Z", "claude-sonnet-4-5"));
    const book = emptyUsageBook();
    await scanUsage(book, root);
    appendFileSync(file, reply("m2", "2026-12-01T10:05:00Z", "claude-sonnet-4-5").slice(0, 30)); // half written
    await scanUsage(book, root);
    appendFileSync(file, reply("m2", "2026-12-01T10:05:00Z", "claude-sonnet-4-5").slice(30));
    await scanUsage(book, root);
    await scanUsage(book, root);
    const u = Object.values(Object.values(book.days)[0]!.claude!["C--Code-App"]!)[0]!;
    expect(u.output).toBe(40);
  });

  it("reads sub-agent logs too and folds worktree folders into their project", async () => {
    const { root } = logs();
    mkdirSync(join(root, "C--Code-App--claude-worktrees-x", "s1", "subagents"), { recursive: true });
    writeFileSync(join(root, "C--Code-App--claude-worktrees-x", "s1", "subagents", "agent-1.jsonl"), reply("m9", "2026-12-02T10:00:00Z", "claude-haiku-4-5"));
    const book = emptyUsageBook();
    await scanUsage(book, root);
    expect(Object.keys(Object.values(book.days)[0]!.claude!)).toEqual(["C--Code-App"]);
  });

  it("skips synthetic replies and copes with a missing folder", async () => {
    const { root, file } = logs();
    writeFileSync(file, reply("m1", "2026-12-01T10:00:00Z", "<synthetic>"));
    const book = emptyUsageBook();
    await scanUsage(book, root);
    await scanUsage(book, join(root, "nowhere"));
    expect(book.days).toEqual({});
  });

  it("names a project from its folder", () => {
    expect(projectName("C--Programming-CompStack-Progressor")).toBe("Progressor");
    expect(projectName("-home-me-code-shop")).toBe("shop");
  });
});

describe("what usage costs", () => {
  const u = { input: 1_000_000, output: 1_000_000, cacheWrite: 1_000_000, cacheRead: 1_000_000 };
  it("prices known models, and falls back to the Settings prices for others", () => {
    expect(priceOf("claude-sonnet-4-5")).toMatchObject({ input: 3, output: 15 });
    expect(usageCost(u, "claude-sonnet-4-5", { input: 0, output: 0 })).toBeCloseTo(3 + 15 + 3.75 + 0.3);
    expect(usageCost(u, "mystery", { input: 0, output: 0 })).toBeUndefined();
    expect(usageCost(u, "mystery", { input: 2, output: 10 })).toBeCloseTo(2 + 10 + 2.5 + 0.2);
  });
});

describe("the usage summary", () => {
  it("adds up today, this week and this month, by day, project and model, and warns near the limit", () => {
    const book = emptyUsageBook();
    const s = { input: 1_000_000, output: 0, cacheWrite: 0, cacheRead: 0 }; // $3 on Sonnet
    book.days["2026-12-09"] = { claude: { "C--Code-App": { "claude-sonnet-4-5": s } } };
    book.days["2026-12-03"] = { claude: { "C--Code-Shop": { "claude-sonnet-4-5": s } } };
    book.days["2026-11-20"] = { claude: { "C--Code-App": { "claude-sonnet-4-5": s } } };
    const v = usageView(book, { now: new Date(2026, 11, 9, 12).getTime(), prices: { input: 0, output: 0 }, monthlyLimit: 7 });
    expect(v.today.cost).toBeCloseTo(3);
    expect(v.month.cost).toBeCloseTo(6);
    expect(v.month.tokens).toBe(2_000_000); // Nov 20 is last month
    expect(v.byFolder.month.map((p) => p.name)).toEqual(["App", "Shop"]);
    expect(v.byFolder.month[0]!.tokens).toBe(1_000_000);
    expect(v.byModel.month[0]!.model).toBe("claude-sonnet-4-5");
    expect(v.byDay).toHaveLength(30);
    expect(v.limit).toEqual({ amount: 7, spent: 6, percent: 86, state: "near" });
  });

  it("totals folders and models for this month, the last 30 days and all time", () => {
    const book = emptyUsageBook();
    const s = { input: 1_000_000, output: 0, cacheWrite: 0, cacheRead: 0 };
    book.days["2026-12-09"] = { claude: { "C--Code-App": { "claude-sonnet-4-5": s } } };
    book.days["2026-11-20"] = { claude: { "C--Code-App": { "claude-sonnet-4-5": s }, "C--Code-Shop": { "claude-opus-4-5": s } } }; // 19 days back
    book.days["2026-06-01"] = { claude: { "C--Code-Old": { "claude-sonnet-4-5": s } } };
    book.paths = { "C--Code-App": String.raw`C:\Code\App` };
    const v = usageView(book, { now: new Date(2026, 11, 9, 12).getTime(), prices: { input: 0, output: 0 }, monthlyLimit: 0 });
    expect(v.byFolder.month.map((p) => p.name)).toEqual(["App"]);
    expect(v.byFolder.days30.map((p) => p.name)).toEqual(["App", "Shop"]);
    expect(v.byFolder.days30[0]!.tokens).toBe(2_000_000);
    expect(v.byFolder.all.map((p) => p.name)).toEqual(["App", "Shop", "Old"]);
    expect(v.byFolder.all[0]!.path).toBe(String.raw`C:\Code\App`);
    expect(v.byFolder.all[1]!.path).toBe("C--Code-Shop"); // no folder seen yet: the log folder's name
    expect(v.byModel.days30.map((m) => m.model).sort()).toEqual(["claude-opus-4-5", "claude-sonnet-4-5"]);
    expect(v.byModel.month).toHaveLength(1);
  });

  it("totals every AI app, for each period, with the folders and models of all of them together", () => {
    const book = emptyUsageBook();
    const s = { input: 1_000_000, output: 0, cacheWrite: 0, cacheRead: 0 };
    book.days["2026-12-09"] = { claude: { "C--Code-App": { "claude-sonnet-4-5": s } }, codex: { "C--Code-App": { "gpt-5": s } } };
    book.days["2026-06-01"] = { opencode: { "app:opencode": { "big-pickle": s } } };
    book.names["app:opencode"] = "OpenCode (no folder)";
    const v = usageView(book, { now: new Date(2026, 11, 9, 12).getTime(), prices: { input: 0, output: 0 }, monthlyLimit: 0 });
    expect(v.byApp.month.map((a) => [a.app, a.name])).toEqual([["claude", "Claude Code"], ["codex", "Codex"]]);
    expect(v.byApp.all.map((a) => a.app).sort()).toEqual(["claude", "codex", "opencode"]);
    expect(v.byApp.month[0]!.cost).toBeCloseTo(3);
    expect(v.byApp.month[1]!.cost).toBeCloseTo(1.25);
    expect(v.byApp.all.find((a) => a.app === "opencode")).toMatchObject({ tokens: 1_000_000, unpriced: true, cost: 0 });
    expect(v.byFolder.month.map((f) => [f.name, f.tokens])).toEqual([["App", 2_000_000]]); // one project, two apps
    expect(v.byModel.month.map((m) => m.model).sort()).toEqual(["claude-sonnet-4-5", "gpt-5"]);
    expect(v.month.tokens).toBe(2_000_000);
  });

  it("adds a recorded cost to the priced rest, and shows a model with no price as unpriced only when tokens were left over", () => {
    const book = emptyUsageBook();
    const paid = { cost: 0.5, input: 100, output: 0, cacheWrite: 0, cacheRead: 0 };
    book.days["2026-12-09"] = { opencode: { x: { mystery: { input: 100, output: 0, cacheWrite: 0, cacheRead: 0, paid }, other: { input: 150, output: 0, cacheWrite: 0, cacheRead: 0, paid } } } };
    const v = usageView(book, { now: new Date(2026, 11, 9, 12).getTime(), prices: { input: 0, output: 0 }, monthlyLimit: 0 });
    expect(v.month).toMatchObject({ tokens: 250, unpriced: true });
    expect(v.month.cost).toBeCloseTo(1);
    expect(usageCost({ input: 100, output: 0, cacheWrite: 0, cacheRead: 0, paid }, "mystery", { input: 0, output: 0 })).toBeCloseTo(0.5);
  });

  it("says over when the limit is passed and has no limit warning when none is set", () => {
    const book = emptyUsageBook();
    book.days["2026-12-09"] = { claude: { x: { "claude-sonnet-4-5": { input: 1_000_000, output: 0, cacheWrite: 0, cacheRead: 0 } } } };
    const now = new Date(2026, 11, 9, 12).getTime();
    expect(usageView(book, { now, prices: { input: 0, output: 0 }, monthlyLimit: 2 }).limit?.state).toBe("over");
    expect(usageView(book, { now, prices: { input: 0, output: 0 }, monthlyLimit: 0 }).limit).toBeUndefined();
  });
});

describe("project names from the folder a chat ran in", () => {
  it("names a project after itself, not after a helper's worktree inside it", async () => {
    const { root, file } = logs();
    const at = (cwd: string, id: string) =>
      JSON.stringify({ type: "assistant", cwd, timestamp: "2026-12-01T10:00:00Z", message: { id, model: "claude-sonnet-4-5", usage: { input_tokens: 1, output_tokens: 1 } } }) + "\n";
    writeFileSync(file, at(String.raw`C:\Code\App\.claude\worktrees\agent-abed82c609b9247b4`, "m1") + at(String.raw`C:\Code\App`, "m2"));
    const book = emptyUsageBook();
    await scanUsage(book, root);
    expect(book.names["C--Code-App"]).toBe("App");
    expect(book.paths["C--Code-App"]).toBe(String.raw`C:\Code\App`);
    const posix = logs();
    writeFileSync(posix.file, at("/home/me/App/.claude/worktrees/agent-x1", "m3"));
    const other = emptyUsageBook();
    await scanUsage(other, posix.root);
    expect(other.names["C--Code-App"]).toBe("App");
  });
});

describe("long log lines", () => {
  /** An AI reply whose content is `size` bytes long, with the usage after it and the time at the end, as the real logs have them. */
  const longReply = (id: string, size: number, at = "2026-12-01T10:00:00Z") =>
    `{"type":"assistant","cwd":"C:\\\\Code\\\\App","message":{"id":"${id}","model":"claude-sonnet-4-5","content":[{"type":"text","text":"${"x".repeat(size)}"}],"usage":{"input_tokens":7,"output_tokens":9,"cache_creation_input_tokens":1,"cache_read_input_tokens":2}},"timestamp":"${at}"}\n`;

  it("counts a reply of several megabytes, wherever the pieces it is read in end", async () => {
    for (const size of [3_000, 262_000, 262_144, 262_500, 300_001, 524_000, 1_100_000, 1_300_001, 2_000_000, 3_145_700, 5_000_123]) {
      const { root, file } = logs();
      writeFileSync(file, reply("m0", "2026-12-01T09:00:00Z", "claude-sonnet-4-5") + longReply("m1", size) + reply("m2", "2026-12-01T11:00:00Z", "claude-sonnet-4-5"));
      const book = emptyUsageBook();
      await scanUsage(book, root);
      const u = Object.values(Object.values(book.days)[0]!.claude!["C--Code-App"]!)[0]!;
      expect(u.output, `size ${size}`).toBe(20 + 9 + 20);
      expect(u.input, `size ${size}`).toBe(10 + 7 + 10);
    }
  });

  it("skips a long line that is not a reply, and counts the next one", async () => {
    const { root, file } = logs();
    writeFileSync(file, `{"type":"user","message":{"content":"${"y".repeat(4_000_000)}"}}\n` + reply("m1", "2026-12-01T10:00:00Z", "claude-sonnet-4-5"));
    const book = emptyUsageBook();
    await scanUsage(book, root);
    expect(Object.values(Object.values(book.days)[0]!.claude!["C--Code-App"]!)[0]!.output).toBe(20);
  });

  it("reads a long reply still being written from its start next time", async () => {
    const { root, file } = logs();
    const line = longReply("m1", 3_000_000);
    writeFileSync(file, line.slice(0, 2_500_000));
    const book = emptyUsageBook();
    await scanUsage(book, root);
    expect(book.days).toEqual({});
    appendFileSync(file, line.slice(2_500_000));
    await scanUsage(book, root);
    expect(Object.values(Object.values(book.days)[0]!.claude!["C--Code-App"]!)[0]!.output).toBe(9);
  });
});

describe("each reply counts once, like ccusage", () => {
  const withReq = (id: string, req: string | undefined, u: Record<string, unknown>, at = "2026-12-01T10:00:00Z") =>
    JSON.stringify({ type: "assistant", timestamp: at, ...(req ? { requestId: req } : {}), message: { id, model: "claude-opus-5-5", usage: u } }) + "\n";
  const total = (book: ReturnType<typeof emptyUsageBook>) => {
    let output = 0;
    let input = 0;
    for (const d of Object.values(book.days)) for (const a of Object.values(d)) for (const p of Object.values(a)) for (const u of Object.values(p)) (output += u.output), (input += u.input);
    return { input, output };
  };

  it("drops a reply copied into another chat file or another folder, by message id and request id", async () => {
    const { root, file } = logs();
    mkdirSync(join(root, "C--Code-Other"), { recursive: true });
    const line = withReq("m1", "r1", { input_tokens: 3, output_tokens: 4 });
    writeFileSync(file, line + withReq("m2", "r2", { input_tokens: 1, output_tokens: 1 }) + line); // copied again after a compaction
    writeFileSync(join(root, "C--Code-App", "b.jsonl"), line); // a resumed chat's copy
    writeFileSync(join(root, "C--Code-Other", "c.jsonl"), line);
    const book = emptyUsageBook();
    await scanUsage(book, root);
    expect(total(book)).toEqual({ input: 4, output: 5 });
  });

  it("keeps the dropped ones dropped on a later scan, after the book is saved and read back", async () => {
    const { root, file } = logs();
    const line = withReq("m1", "r1", { output_tokens: 4 });
    writeFileSync(file, line);
    const book = emptyUsageBook();
    await scanUsage(book, root);
    writeFileSync(join(root, "C--Code-App", "b.jsonl"), line);
    await scanUsage(book, root);
    expect(total(book).output).toBe(4);
  });

  it("still reads a book kept before the apps were counted (Claude Code only), and adds to it", async () => {
    const { root, file } = logs();
    const store = join(tempDir("progressor-usage-store-"), "usage.json");
    const old = { version: 2, files: {}, names: { "C--Code-App": "App" }, paths: {}, days: { "2026-12-01": { "C--Code-App": { "claude-sonnet-4-5": { input: 7, output: 8, cacheWrite: 0, cacheRead: 0 } } } } };
    writeFileSync(store, JSON.stringify(old));
    writeFileSync(file, withReq("m1", "r1", { output_tokens: 4 }));
    const book = await refreshUsage(store, root, true);
    expect(book.version).toBe(3);
    expect(book.days["2026-12-01"]!.claude!["C--Code-App"]!["claude-sonnet-4-5"]).toMatchObject({ input: 7, output: 8 });
    expect(total(book).output).toBe(8 + 4);
  });

  it("remembers the replies between runs, through usage.json and usage.ids", async () => {
    const { root, file } = logs();
    const line = withReq("m1", "r1", { output_tokens: 4 });
    writeFileSync(file, line);
    const store = join(tempDir("progressor-usage-store-"), "usage.json");
    await refreshUsage(store, root, true);
    writeFileSync(join(root, "C--Code-App", "b.jsonl"), line + withReq("m2", "r2", { output_tokens: 1 }));
    const book = await refreshUsage(store, root, true);
    expect(total(book).output).toBe(5);
  });

  it("counts the same message id under another request id, and replies with no request id", async () => {
    const { root, file } = logs();
    writeFileSync(file, withReq("m1", "r1", { output_tokens: 4 }) + withReq("m1", "r2", { output_tokens: 4 }, "2026-12-01T10:01:00Z") + withReq("m3", undefined, { output_tokens: 1 }) + withReq("m3", undefined, { output_tokens: 1 }, "2026-12-01T10:02:00Z") + withReq("m5", "r9", { output_tokens: 2 }, "2026-12-01T10:03:00Z"));
    const book = emptyUsageBook();
    await scanUsage(book, root);
    expect(total(book).output).toBe(4 + 4 + 1 + 2); // the two with no request id: a reply split over lines counts once
  });

  it("keeps the last line's numbers of a reply split over several lines", async () => {
    const { root, file } = logs();
    writeFileSync(file, withReq("m1", "r1", { input_tokens: 5, output_tokens: 2 }) + withReq("m1", "r1", { input_tokens: 5, output_tokens: 40 }));
    const book = emptyUsageBook();
    await scanUsage(book, root);
    expect(total(book)).toEqual({ input: 5, output: 40 });
  });

  it("reads a usage object with a nested cache_creation, wherever output_tokens comes, and the 1-hour writes", async () => {
    const { root, file } = logs();
    writeFileSync(
      file,
      withReq("m1", "r1", { input_tokens: 1, cache_creation_input_tokens: 30, cache_read_input_tokens: 5, cache_creation: { ephemeral_5m_input_tokens: 10, ephemeral_1h_input_tokens: 20 }, output_tokens: 7, service_tier: "standard" }),
    );
    const book = emptyUsageBook();
    await scanUsage(book, root);
    const u = Object.values(Object.values(book.days)[0]!.claude!["C--Code-App"]!)[0]!;
    expect(u).toEqual({ input: 1, output: 7, cacheWrite: 30, cacheRead: 5, cacheWrite1h: 20 });
  });
});

describe("the set of replies seen", () => {
  it("says whether a key is new, grows past its first size, and is saved and read back", () => {
    const set = new IdSet();
    const keys = Array.from({ length: 20_000 }, (_, i) => `msg_${i}:req_${i * 7}`);
    for (const k of keys) expect(set.add(k)).toBe(true);
    for (const k of keys) expect(set.add(k)).toBe(false);
    expect(set.size).toBe(20_000);
    const file = join(tempDir("progressor-ids-"), "usage.ids");
    set.save(file);
    const back = new IdSet(file);
    expect(back.add(keys[5]!)).toBe(false);
    expect(back.add("msg_new:req_new")).toBe(true);
    expect(new IdSet(join(tempDir("progressor-ids-"), "none")).add("x")).toBe(true); // a missing file is an empty set
  });
});

describe("usageSoon", () => {
  const line = (id: string) => JSON.stringify({ type: "assistant", timestamp: new Date().toISOString(), requestId: `r${id}`, message: { id, model: "claude-sonnet-4-5", usage: { input_tokens: 10, output_tokens: 0 } } }) + "\n";
  it("gives what is counted so far when the logs take long, says so, and the whole count later", async () => {
    const root = tempDir("progressor-soon-");
    mkdirSync(join(root, "C--Code-App"));
    for (let i = 0; i < 40; i++) writeFileSync(join(root, "C--Code-App", `${i}.jsonl`), line(`m${i}`));
    const store = join(tempDir("progressor-soon-store-"), "usage.json");
    const total = (book: { days: Record<string, any> }) => usageView(book as any, { now: Date.now(), prices: { input: 0, output: 0 }, monthlyLimit: 0 }).today.tokens;
    const first = await usageSoon(store, 0, root);
    expect(first.updating).toBe(true);
    expect(total(first.book)).toBeLessThan(400);
    const later = await usageSoon(store, 20_000, root);
    expect(later.updating).toBe(false);
    expect(total(later.book)).toBe(400);
  });
});
