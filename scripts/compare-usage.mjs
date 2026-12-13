#!/usr/bin/env node
// Compares the usage page's numbers (src/usage.ts, built to dist/) with ccusage's on the same logs, for each AI app and in all.
//   node scripts/compare-usage.mjs [--apps codex,opencode] [--logs <projects folder>] [--month 2026-12] [--limit 1]
//   node scripts/compare-usage.mjs --prices      check every model price against ccusage's bundled prices
// ccusage (https://github.com/ryoppippi/ccusage, MIT) is not a dependency of Progressor: point CCUSAGE at its binary (default:
// `ccusage` on the PATH). Each app is run as `ccusage <app> daily --json --offline`; an app with no logs on either side is not
// shown. With --logs (another Claude Code projects folder) only Claude Code is compared.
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
  // the other apps' models: replies of each through ccusage's OpenCode reader (it reports all four kinds of token), on one Saturday,
  // one session each, so no price that changes with the date or the hour is in play
  const others = ["gpt-6.1-sol","gpt-6.1-terra","gpt-6-astra","gpt-6-sol","gpt-6-luna","gpt-5.6-sol","gpt-5.6-terra","gpt-5.6-luna","gpt-5.5","gpt-5.4-mini","gpt-5.4","gpt-5.3-codex","gpt-5.2","gpt-5.1-codex-mini","gpt-5.1-codex","gpt-5.1","gpt-5-mini","gpt-5-nano","gpt-5","gpt-4.1-mini","gpt-4.1-nano","gpt-4.1","gpt-4o-mini","gpt-4o","o4-mini","o3-mini","o3","codex-mini-latest","gemini-3.5-flash","gemini-3.1-pro-preview","gemini-3-pro-preview","gemini-3-flash-preview","gemini-2.5-flash-lite","gemini-2.5-flash","gemini-2.5-pro","deepseek-v4.1-flash","deepseek-chat","deepseek-reasoner","kimi-k2.6","kimi-k2.5","kimi-k2-thinking","kimi-k2","glm-5","glm-4.7","glm-4.6","qwen3-coder-plus","qwen3-coder-flash","qwen3-coder-480b-a35b-instruct","qwen3-max","grok-code-fast-1","grok-4","grok-4-fast","minimax-m2","deepseek-v4-flash","deepseek-v4-pro"];
  const ocHome = mkdtempSync(join(tmpdir(), "compare-prices-opencode-"));
  const okinds = { input: { input: 1e5, output: 0, cache: { read: 0, write: 0 } }, output: { input: 0, output: 1e5, cache: { read: 0, write: 0 } }, cacheRead: { input: 0, output: 0, cache: { read: 1e5, write: 0 } }, cacheWrite: { input: 0, output: 0, cache: { read: 0, write: 1e5 } } };
  const at = {};
  let on = 0;
  for (const model of others)
    for (const [kind, tokens] of Object.entries(okinds)) {
      on++;
      const ses = `ses${on}`;
      at[ses] = [model, kind];
      mkdirSync(join(ocHome, "storage", "message", ses), { recursive: true });
      writeFileSync(join(ocHome, "storage", "message", ses, `m${on}.json`), JSON.stringify({ id: `m${on}`, sessionID: ses, role: "assistant", modelID: model, providerID: "openai", time: { created: Date.UTC(2026, 11, 12, 10) }, tokens: { ...tokens, reasoning: 0, total: 1e5 }, cost: 0 }));
    }
  const ocOut = JSON.parse(execFileSync(ccusageBin, ["opencode", "session", "--json", "--offline"], { env: { ...process.env, OPENCODE_DATA_DIR: ocHome }, maxBuffer: 1 << 29, encoding: "utf8" }));
  rmSync(ocHome, { recursive: true, force: true });
  const others2 = {};
  for (const d of ocOut.sessions) {
    const [model, kind] = at[d.sessionId];
    (others2[model] ??= {})[kind] = d.totalCost * 10;
  }
  let bad = 0;
  for (const model of others) {
    const ours = modelPrice(model);
    const them = others2[model];
    const priced = them && (them.input > 0 || them.output > 0);
    if (!priced || !ours) {
      console.log(`${model}: ${!ours ? "no price here" : "no price in ccusage"}`);
      continue;
    }
    const off = [["input", ours.input, them.input], ["output", ours.output, them.output], ["cache read", ours.cacheRead, them.cacheRead], ["cache write", ours.write5m, them.cacheWrite]].filter(([, a, b]) => Math.abs(a - b) > 1e-6);
    if (off.length) {
      bad++;
      console.log(`${model}: differs in ${off.map(([k, a, b]) => `${k} ${a} vs ccusage ${b}`).join(", ")}`);
    }
  }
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
const names = { claude: "Claude Code", codex: "Codex", opencode: "OpenCode", gemini: "Gemini CLI", copilot: "GitHub Copilot CLI", amp: "Amp", droid: "Droid", cline: "Cline", kilo: "Kilo", qwen: "Qwen", pi: "pi-agent" };
const wanted = (opt("--apps", "") || "").split(",").filter(Boolean);
const apps = Object.keys(names).filter((a) => (logs === defaultLogs || a === "claude") && (wanted.length === 0 || wanted.includes(a)));
const usage = await import(new URL("usage.js", dist).href);
const scratch = mkdtempSync(join(tmpdir(), "compare-usage-"));
const book = await usage.refreshUsage(join(scratch, "usage.json"), logs, true, logs === defaultLogs ? homedir() : null);
rmSync(scratch, { recursive: true, force: true });
const zero = () => ({ all: { tokens: 0, cost: 0 }, month: { tokens: 0, cost: 0 } });
const mine = {};
for (const [day, byApp] of Object.entries(book.days))
  for (const [app, byProject] of Object.entries(byApp))
    for (const byModel of Object.values(byProject))
      for (const [model, u] of Object.entries(byModel)) {
        const t = (mine[app] ??= zero());
        const tokens = u.input + u.output + u.cacheWrite + u.cacheRead + (u.extra ?? 0);
        const cost = usage.usageCost(u, model, { input: 0, output: 0 }) ?? usage.usageCostOf(u, model, { input: 0, output: 0 }).cost;
        for (const k of day.startsWith(month) ? ["all", "month"] : ["all"]) {
          t[k].tokens += tokens;
          t[k].cost += cost;
        }
      }
const theirs = {};
for (const app of apps) {
  let out;
  try {
    out = JSON.parse(execFileSync(ccusageBin, [app, "daily", "--json", "--offline"], { env: { ...process.env, ...(app === "claude" && logs !== defaultLogs ? { CLAUDE_CONFIG_DIR: join(logs, "..") } : {}) }, maxBuffer: 1 << 29, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } catch {
    continue; // ccusage could not read this app
  }
  const t = (theirs[app] = zero());
  for (const d of out.daily)
    for (const k of d.date.startsWith(month) ? ["all", "month"] : ["all"]) {
      t[k].tokens += d.totalTokens;
      t[k].cost += d.totalCost ?? d.costUSD ?? 0;
    }
}
let failed = false;
const row = (label, a, b) => {
  const t = pct(a.tokens, b.tokens);
  const c = pct(a.cost, b.cost);
  if (Math.abs(t) > limit || Math.abs(c) > limit) failed = true;
  console.log(
    `${label.padEnd(20)} Progressor ${a.tokens.toLocaleString("en-US").padStart(15)} tokens $${a.cost.toFixed(2).padStart(9)} | ccusage ${b.tokens.toLocaleString("en-US").padStart(15)} tokens $${b.cost.toFixed(2).padStart(9)} | ${t.toFixed(3)}% tokens, ${c.toFixed(3)}% dollars`,
  );
};
const sum = (list, k) => list.reduce((acc, x) => ({ tokens: acc.tokens + x[k].tokens, cost: acc.cost + x[k].cost }), { tokens: 0, cost: 0 });
const shown = apps.filter((a) => (mine[a]?.all.tokens ?? 0) > 0 || (theirs[a]?.all.tokens ?? 0) > 0);
for (const app of shown) {
  const a = mine[app] ?? zero();
  const b = theirs[app] ?? zero();
  console.log(`${names[app]}`);
  row("  " + month, a.month, b.month);
  row("  all time", a.all, b.all);
}
console.log("All apps together");
row("  " + month, sum(shown.map((a) => mine[a] ?? zero()), "month"), sum(shown.map((a) => theirs[a] ?? zero()), "month"));
row("  all time", sum(shown.map((a) => mine[a] ?? zero()), "all"), sum(shown.map((a) => theirs[a] ?? zero()), "all"));
console.log(failed ? `Over the ${limit}% limit.` : `Within ${limit}%.`);
process.exit(failed ? 1 : 0);
