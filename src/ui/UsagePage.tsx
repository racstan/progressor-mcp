import { useEffect, useState } from "react";
import { moneyWords, tokenWords } from "../costWords.js";
import type { Period, UsageTotal, UsageView } from "../usage.js";
import { getJson } from "./data.js";
import { Loading } from "./Loading.js";

type Shown = UsageView | { off: true };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayWords = (day: string) => `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;

/** "$3.40 · 1.2M tokens", with "+" when some of it could not be priced. */
function totalWords(t: UsageTotal): string {
  const money = t.cost > 0 ? `${moneyWords(t.cost)}${t.unpriced ? "+" : ""}` : t.unpriced ? "no price known" : "$0.00";
  return `${money} · ${tokenWords(t.tokens)}`;
}

const PERIOD_WORDS: Record<Period, string> = { month: "This month", days30: "Last 30 days", all: "All time" };

/** What the limit warning says, in plain words; none when no limit is set. */
export function limitWords(limit: NonNullable<UsageView["limit"]>): string {
  const of = `${moneyWords(limit.spent)} of your ${moneyWords(limit.amount)} monthly limit`;
  return limit.state === "over" ? `Over the limit: you have used ${of}.` : limit.state === "near" ? `Getting close: you have used ${of} (${limit.percent}%).` : `Within the limit: ${of} (${limit.percent}%).`;
}

/**
 * How much AI you use, across every project and AI app on this computer: today, this week and this month, spend, and by app, folder and model. Read from your AI apps' own logs on
 * this computer (usage.ts); the money is an estimate from published prices. Read only.
 */
export function UsagePage({ version, onOpenSettings }: { version: unknown; onOpenSettings: () => void }) {
  const [view, setView] = useState<Shown | null>();
  const [period, setPeriod] = useState<Period>("month");
  useEffect(() => {
    let alive = true;
    let again: number | undefined;
    const load = () =>
      getJson<Shown>("/api/usage")
        .then((v) => {
          if (!alive) return;
          setView(v ?? null);
          if (v && !("off" in v) && v.updating) again = window.setTimeout(load, 3000); // still counting: show more as it comes
        })
        .catch(() => alive && setView(null));
    void load();
    return () => {
      alive = false;
      window.clearTimeout(again);
    };
  }, [version]);
  const money = view && !("off" in view) ? Math.max(1e-9, ...view.byDay.map((d) => d.cost)) : 1;
  return (
    <div className="page stats usage">
      <h1 className="page-title">AI usage</h1>
      <p className="page-sub">How much AI you use, by day, app, folder and model, read from your AI apps' own logs on this computer: Claude Code, Codex, OpenCode, Gemini CLI, GitHub Copilot CLI, Amp, Droid, Cline, Kilo, Qwen and pi-agent. Nothing leaves it, and nothing needs setting up. Money is an estimate from published prices, counted the way ccusage counts.</p>
      {view === undefined ? (
        <Loading size="card" />
      ) : view === null ? (
        <p className="quiet">The usage could not be loaded. Try Refresh.</p>
      ) : "off" in view ? (
        <p className="empty">AI usage is switched off. You can switch it back on under Settings, Features.</p>
      ) : view.since === undefined && view.updating ? (
        <p className="quiet" role="status">Reading your AI apps' logs for the first time. The numbers appear here as they are counted.</p>
      ) : view.since === undefined ? (
        <p className="empty">No AI usage found yet. It appears here once one of your AI apps has logs on this computer.</p>
      ) : (
        <>
          {view.updating && <p className="quiet" role="status">Still reading the newest logs: the numbers go up as they are counted.</p>}
          {view.limit ? (
            <p className={`usage-limit ${view.limit.state}`} role="status">
              {limitWords(view.limit)}
              <span className="progress"><span className="bar"><i style={{ width: `${Math.min(100, view.limit.percent)}%` }} /></span></span>
            </p>
          ) : (
            <p className="quiet">
              Want a warning before a month gets expensive? <button className="link" onClick={onOpenSettings}>Set a monthly limit in Settings</button>.
            </p>
          )}
          <div className="stat-tiles">
            {([["Today", view.today], ["Last 7 days", view.week], ["This month", view.month]] as const).map(([label, t]) => (
              <div key={label} className="stat-tile"><div className="v">{t.cost > 0 ? moneyWords(t.cost) : tokenWords(t.tokens)}</div><div className="l">{label}</div><div className="s">{t.cost > 0 ? `${tokenWords(t.tokens)}${t.unpriced ? ", some with no price known" : ""}` : totalWords(t)}</div></div>
            ))}
          </div>
          <section className="section">
            <h2>Last 30 days</h2>
            <div className="bars" style={{ "--bar-days": 30 } as React.CSSProperties}>
              {view.byDay.map((d, i) => (
                <div key={d.day} className={`bar-col ${i === view.byDay.length - 1 ? "today" : ""}`} data-tip={`${i === view.byDay.length - 1 ? "Today" : dayWords(d.day)}: ${totalWords(d)}`}>
                  <div className="track"><div className="bar" data-empty={d.tokens === 0 ? "" : undefined} style={{ height: `${Math.max(2, ((d.cost > 0 ? d.cost : d.tokens ? 0.02 : 0) / money) * 100)}%` }} /></div>
                </div>
              ))}
            </div>
          </section>
          <div className="range-pick" role="radiogroup" aria-label="Period">
            <span className="quiet">Show</span>
            <div className="choice">
              {(Object.keys(PERIOD_WORDS) as Period[]).map((p) => (
                <button type="button" key={p} role="radio" aria-checked={period === p} onClick={() => setPeriod(p)}>{PERIOD_WORDS[p]}</button>
              ))}
            </div>
          </div>
          <section className="section">
            <h2>By app</h2>
            <ul className="list">{view.byApp[period].map((a) => <li key={a.app}><div className="list-row static"><span className="t">{a.name}</span><span className="end">{totalWords(a)}</span></div></li>)}</ul>
          </section>
          <section className="section">
            <h2>By folder</h2>
            <ul className="list">{view.byFolder[period].map((f) => <li key={f.key}><div className="list-row static" title={f.path}><span className="t">{f.name}</span><span className="end">{totalWords(f)}</span></div></li>)}</ul>
          </section>
          <section className="section">
            <h2>By model</h2>
            <ul className="list">{view.byModel[period].map((m) => <li key={m.model}><div className="list-row static"><span className="t">{m.model}</span><span className="end">{totalWords(m)}</span></div></li>)}</ul>
          </section>
          <p className="quiet">Counting from {dayWords(view.since)}. Each goal's own tokens, Claude Code only, are on the goal's page. A model Progressor has no price for (a free one, say) uses the prices under Settings, What goals cost; without them it shows tokens only (a + after money means some was left out).</p>
        </>
      )}
    </div>
  );
}
