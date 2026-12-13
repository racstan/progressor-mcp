#!/usr/bin/env node
// Compares the usage page's numbers (src/usage.ts, built to dist/) with ccusage's on the same Claude Code logs.
//   node scripts/compare-usage.mjs [--logs <projects folder>] [--month 2026-12] [--limit 1]
//   node scripts/compare-usage.mjs --prices      check every model price against ccusage's bundled prices
// ccusage is not a dependency of Progressor: point CCUSAGE at its binary (default: `ccusage` on the PATH), or
// install it somewhere as a devDependency. It is run with `claude daily --json --offline`, so only Claude Code's logs count.
// Exits 1 when a difference is above --limit percent (default 1), in tokens or in dollars.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const ccusageBin = process.env.CCUSAGE || "ccusage";
const dist = new URL("../dist/", import.meta.url);
const defaultLogs = join(homedir(), ".claude", "projects");

const runCcusage = (env = {}) =>
  JSON.parse(execFileSync(ccusageBin, ["claude", "daily", "--json", "--breakdown", "--offline"], { env: { ...process.env, ...env }, maxBuffer: 1 << 29, encoding: "utf8" }));
const pct = (a, b) => (b === 0 ? (a === 0 ? 0 : 100) : ((a - b) / b) * 100);

if (args.includes("--prices")) {
  const { MODEL_PRICES, modelPrice } = await import(new URL("costWords.js", dist).href);
  const probes = ["claude-fable-5-2", "claude-fable-5-1", "claude-fable-5", "claude-opus-5-5", "claude-opus-5", "claude-opus-4-8", "claude-opus-4-7", "claude-opus-4-5", "claude-opus-4-1", "claude-opus-4", "claude-sonnet-5-5", "claude-sonnet-5", "claude-sonnet-4-6", "claude-sonnet-4-5", "claude-sonnet-4", "claude-3-7-sonnet", "claude-haiku-5-5", "claude-haiku-4-5", "claude-3-5-haiku", "claude-3-haiku"];
  const kinds = ["input", "output", "read", "w5", "w1"];
  const cfg = mkdtempSync(join(tmpdir(), "compare-prices-"));
  mkdirSync(join(cfg, "projects", "p"), { recursive: true });
  // one reply of 100,000 tokens of one kind per model and per day, so each cost in ccusage's answer is one price
  const lines = [];
  let n = 0;
  for (const model of probes)
    kinds.forEach((kind, i) => {
      const N = 100_000;
      const usage = {
        input_tokens: kind === "input" ? N : 0,
        output_tokens: kind === "output" ? N : 0,
        cache_read_input_tokens: kind === "read" ? N : 0,
        cache_creation_input_tokens: kind === "w5" || kind === "w1" ? N : 0,
        cache_creation: { ephemeral_5m_input_tokens: kind === "w5" ? N : 0, ephemeral_1h_input_tokens: kind === "w1" ? N : 0 },
      };
      n++;
      lines.push(JSON.stringify({ type: "assistant", timestamp: `2026-01-0${i + 1}T10:00:00.000Z`, sessionId: "s", requestId: `r${n}`, message: { id: `m${n}`, model, role: "assistant", usage } }));
    });
  writeFileSync(join(cfg, "projects", "p", "a.jsonl"), lines.join("\n") + "\n");
  const theirs = {};
  for (const d of runCcusage({ CLAUDE_CONFIG_DIR: cfg }).daily) for (const b of d.modelBreakdowns) (theirs[b.modelName] ??= {})[kinds[Number(d.date.slice(-2)) - 1]] = b.cost * 10; // dollars per million
  rmSync(cfg, { recursive: true, force: true });
  let bad = 0;
  for (const model of probes) {
    const ours = modelPrice(model);
    const them = theirs[model];
    if (!ours || !them) {
      console.log(`${model}: ${!ours ? "no price here" : "no price in ccusage"}`);
      if (ours && them) bad++;
      continue;
    }
    const mine = { input: ours.input, output: ours.output, read: ours.cacheRead, w5: ours.write5m, w1: ours.write1h };
    const off = kinds.filter((k) => Math.abs(mine[k] - them[k]) > 1e-6);
    if (off.length) {
      bad++;
      console.log(`${model}: differs in ${off.map((k) => `${k} ${mine[k]} vs ccusage ${them[k]}`).join(", ")}`);
    }
  }
  console.log(bad ? `${bad} model(s) differ (${MODEL_PRICES.length} price rows)` : `no model differs from ccusage's prices (${MODEL_PRICES.length} price rows)`);
  process.exit(bad ? 1 : 0);
}

const logs = opt("--logs", defaultLogs);
const month = opt("--month", new Date().toISOString().slice(0, 7));
const limit = Number(opt("--limit", "1"));
const usage = await import(new URL("usage.js", dist).href);
const scratch = mkdtempSync(join(tmpdir(), "compare-usage-"));
const book = await usage.refreshUsage(join(scratch, "usage.json"), logs, true);
const mine = { all: { tokens: 0, cost: 0 }, month: { tokens: 0, cost: 0 } };
for (const [day, byProject] of Object.entries(book.days))
  for (const byModel of Object.values(byProject))
    for (const [model, u] of Object.entries(byModel)) {
      const tokens = u.input + u.output + u.cacheWrite + u.cacheRead;
      const cost = usage.usageCost(u, model, { input: 0, output: 0 }) ?? 0;
      for (const k of day.startsWith(month) ? ["all", "month"] : ["all"]) {
        mine[k].tokens += tokens;
        mine[k].cost += cost;
      }
    }
rmSync(scratch, { recursive: true, force: true });
const out = runCcusage(logs === defaultLogs ? {} : { CLAUDE_CONFIG_DIR: join(logs, "..") });
const theirs = { all: { tokens: 0, cost: 0 }, month: { tokens: 0, cost: 0 } };
for (const d of out.daily)
  for (const k of d.date.startsWith(month) ? ["all", "month"] : ["all"]) {
    theirs[k].tokens += d.totalTokens;
    theirs[k].cost += d.totalCost;
  }
let failed = false;
const row = (label, a, b) => {
  const t = pct(a.tokens, b.tokens);
  const c = pct(a.cost, b.cost);
  if (Math.abs(t) > limit || Math.abs(c) > limit) failed = true;
  console.log(
    `${label.padEnd(9)} Progressor ${a.tokens.toLocaleString("en-US").padStart(15)} tokens $${a.cost.toFixed(2).padStart(9)} | ccusage ${b.tokens.toLocaleString("en-US").padStart(15)} tokens $${b.cost.toFixed(2).padStart(9)} | ${t.toFixed(3)}% tokens, ${c.toFixed(3)}% dollars`,
  );
};
row(month, mine.month, theirs.month);
row("all time", mine.all, theirs.all);
console.log(failed ? `Over the ${limit}% limit.` : `Within ${limit}%.`);
process.exit(failed ? 1 : 0);
