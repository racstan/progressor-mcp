import type { CSSProperties } from "react";
import { BUCKETS, type AllInsights, type Insights, type StatsRange } from "../statsInsights.js";
import { DAILY_SHOWS, type DailyShow, RANGE_LABEL, dailyValues, fitWords, hoursWords, levelOf, spanWords } from "./statsView.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "28 Oct" from "2026-10-28". */
const dayWords = (day: string) => {
  const [, m, d] = day.split("-").map(Number);
  return `${d} ${MONTHS[m! - 1]}`;
};
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** What every chart shows: the insights of one project, or added up over all of them. */
export type ShownInsights = Omit<Insights, "weekly" | "pace" | "daily"> & { weekly: Weekly[]; pace?: Insights["pace"]; /** Missing from a hub older than the Show picker. */ daily?: Insights["daily"] };
type Weekly = { weekStart: string; count?: number; total?: number; parts?: { id: string; name: string; count: number }[] };
export type { AllInsights, Insights };

/** The range picker: 7, 30, 90 days or all time; the choice is kept by the page that owns it. */
export function RangePicker({ range, onPick }: { range: StatsRange; onPick: (r: StatsRange) => void }) {
  return (
    <div className="range-pick" role="radiogroup" aria-label="Time range">
      <span className="quiet">Show</span>
      <div className="choice">
        {([7, 30, 90, "all"] as StatsRange[]).map((r) => (
          <button type="button" key={r} role="radio" aria-checked={range === r} onClick={() => onPick(r)}>{RANGE_LABEL[String(r)]}</button>
        ))}
      </div>
    </div>
  );
}

/** What the daily chart shows: the choice, kept in this browser. */
export function ShowPicker({ show, onPick }: { show: DailyShow; onPick: (s: DailyShow) => void }) {
  return (
    <div className="range-pick show-pick" role="radiogroup" aria-label="What the daily chart shows">
      <span className="quiet">Show</span>
      <div className="choice">
        {DAILY_SHOWS.map((s) => (
          <button type="button" key={s.id} role="radio" aria-checked={show === s.id} onClick={() => onPick(s.id)}>{s.label}</button>
        ))}
      </div>
    </div>
  );
}

/** A bar for each day of the range: tasks or goals finished, time worked, or tokens used. */
export function DailyChart({ days, show }: { days: NonNullable<ShownInsights["daily"]>; show: DailyShow }) {
  const values = dailyValues(days, show);
  const max = Math.max(1, ...values.map((d) => d.value));
  const busiest = values.reduce((b, d, i) => (d.value > values[b]!.value ? i : b), 0);
  const last = values.length - 1;
  const mid = Math.floor(last / 2);
  return (
    <div className="bars daily" style={{ "--bar-days": values.length } as CSSProperties} role="img" aria-label={values.map((d) => `${dayWords(d.day)}: ${d.words}`).join(", ")}>
      {values.map((d, i) => (
        <div key={d.day} className={`bar-col ${i === last ? "today" : ""}`} data-tip={`${i === last ? "Today" : dayWords(d.day)}: ${d.words}`}>
          <span className="n">{d.value > 0 && (i === busiest || i === last) ? d.short : ""}</span>
          <span className="track"><span className="bar" style={{ height: `${(100 * d.value) / max}%`, animationDelay: `${Math.min(i, 40) * 15}ms` }} data-empty={d.value === 0 || undefined} /></span>
          <span className="d">{i === last ? "Today" : i === 0 || i === mid ? dayWords(d.day) : ""}</span>
        </div>
      ))}
    </div>
  );
}

/** A line saying what a chart shows. */
const Says = ({ children }: { children: string }) => <p className="chart-says">{children}</p>;

/** The biggest projects get their own shade; the rest share "Other". */
const SERIES = 4;
export function seriesOf(weeks: Weekly[]): { id: string; name: string }[] {
  const totals = new Map<string, { id: string; name: string; n: number }>();
  for (const w of weeks) for (const p of w.parts ?? []) totals.set(p.id, { id: p.id, name: p.name, n: (totals.get(p.id)?.n ?? 0) + p.count });
  const ranked = [...totals.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  return ranked.length > SERIES + 1 ? ranked.slice(0, SERIES) : ranked.slice(0, SERIES + 1);
}

/** Tasks finished each week for 12 weeks; on the all-projects page each column is stacked by project. */
export function WeeklyChart({ weeks, stacked }: { weeks: Weekly[]; stacked: boolean }) {
  const rows = weeks.map((w) => ({ weekStart: w.weekStart, total: w.total ?? w.count ?? 0, parts: w.parts ?? [] }));
  const max = Math.max(1, ...rows.map((r) => r.total));
  const series = stacked ? seriesOf(weeks) : [];
  const shade = (id: string) => {
    const i = series.findIndex((s) => s.id === id);
    return i < 0 ? SERIES + 1 : i + 1;
  };
  const sum = rows.reduce((n, r) => n + r.total, 0);
  const last = rows.length - 1;
  return (
    <>
      <div className="bars weekly" style={{ "--bar-days": rows.length } as CSSProperties} role="img" aria-label={rows.map((r) => `Week of ${dayWords(r.weekStart)}: ${r.total}`).join(", ")}>
        {rows.map((r, i) => {
          const words = `Week of ${dayWords(r.weekStart)}: ${plural(r.total, "task")} finished${stacked && r.parts.length ? ` (${r.parts.map((p) => `${p.name} ${p.count}`).join(", ")})` : ""}`;
          const other = stacked ? r.parts.filter((p) => shade(p.id) > SERIES).reduce((n, p) => n + p.count, 0) : 0;
          const segs = stacked
            ? [...series.map((s, k) => ({ k: k + 1, n: r.parts.find((p) => p.id === s.id)?.count ?? 0 })), { k: SERIES + 1, n: other }].filter((s) => s.n > 0)
            : [{ k: 0, n: r.total }];
          return (
            <div key={r.weekStart} className={`bar-col ${i === last ? "today" : ""}`} data-tip={words}>
              <span className="n">{r.total > 0 ? r.total : ""}</span>
              <span className="track">
                <span className="stack" style={{ height: `${(100 * r.total) / max}%`, animationDelay: `${i * 25}ms` }} data-empty={r.total === 0 || undefined}>
                  {segs.map((s) => (
                    <i key={s.k} className={s.k ? `ch ch${s.k}` : "ch solo"} style={{ flexGrow: s.n }} />
                  ))}
                </span>
              </span>
              <span className="d">{i === 0 || i === Math.floor(last / 2) || i === last ? dayWords(r.weekStart) : ""}</span>
            </div>
          );
        })}
      </div>
      {stacked && series.length > 0 && (
        <ul className="chart-legend">
          {series.map((s, k) => (
            <li key={s.id}><i className={`ch ch${k + 1}`} />{s.name}</li>
          ))}
          {rows.some((r) => r.parts.some((p) => shade(p.id) > SERIES)) && <li><i className={`ch ch${SERIES + 1}`} />Other projects</li>}
        </ul>
      )}
      <Says>{sum === 0 ? "No tasks were finished in these 12 weeks." : `Each column is a week (starting Monday); its height is the tasks finished that week${stacked ? ", and its shades are the projects" : ""}. The last column is this week so far.`}</Says>
    </>
  );
}

/** A square for each day of the last 25 weeks, darker the longer work was going on. */
export function CalendarChart({ days }: { days: ShownInsights["calendar"] }) {
  const busiest = Math.max(1, ...days.map((d) => d.minutes));
  const weeks = Math.ceil(days.length / 7);
  const active = days.filter((d) => d.minutes > 0 || d.steps > 0).length;
  const today = days.length - 1;
  const months = Array.from({ length: weeks }, (_, w) => {
    const first = days[w * 7];
    return first && Number(first.day.slice(8)) <= 7 ? MONTHS[Number(first.day.slice(5, 7)) - 1] : "";
  });
  return (
    <>
      <div className="act-wrap">
        <div className="act-months" style={{ "--weeks": weeks } as CSSProperties} aria-hidden="true">
          {months.map((m, i) => (
            <span key={i}>{m}</span>
          ))}
        </div>
        <div className="act" style={{ "--weeks": weeks } as CSSProperties} role="img" aria-label={`${plural(active, "day")} with work in the last ${weeks} weeks`}>
          {days.map((d, i) => {
            const lvl = levelOf(d.minutes, d.steps, busiest);
            const words = `${i === today ? "Today" : dayWords(d.day)}: ${lvl === 0 ? "no work" : d.minutes ? `${spanWords(d.minutes)} of work` : "work"}${d.steps ? `, ${plural(d.steps, "task")} finished` : ""}`;
            return <span key={d.day} className={`act-cell lv${lvl}${i === today ? " today" : ""}`} title={words} />;
          })}
        </div>
      </div>
      <div className="act-key" aria-hidden="true">
        <span>Less</span>
        {[0, 1, 2, 3, 4].map((l) => (
          <i key={l} className={`act-cell lv${l}`} />
        ))}
        <span>More</span>
      </div>
      <Says>{`${plural(active, "day")} with work in the last ${weeks} weeks. Each square is a day, Monday at the top; the darker it is, the longer work was going on. The square with a bold edge is today.`}</Says>
    </>
  );
}

/** Minutes of work in each hour of the day. */
export function HoursChart({ hours }: { hours: number[] }) {
  const max = Math.max(1, ...hours);
  const busiest = hours.indexOf(Math.max(...hours));
  const label = (h: number) => (h === 0 ? "12 am" : h === 12 ? "12 pm" : h < 12 ? `${h} am` : `${h - 12} pm`);
  return (
    <>
      <div className="bars hours" style={{ "--bar-days": 24 } as CSSProperties} role="img" aria-label={hours.map((m, h) => `${label(h)}: ${spanWords(m)}`).join(", ")}>
        {hours.map((m, h) => (
          <div key={h} className="bar-col" data-tip={`${label(h)} to ${label((h + 1) % 24)}: ${m ? spanWords(m) : "no"} work`}>
            <span className="n">{m > 0 && h === busiest ? spanWords(m) : ""}</span>
            <span className="track"><span className="bar" style={{ height: `${(100 * m) / max}%`, animationDelay: `${h * 15}ms` }} data-empty={m === 0 || undefined} /></span>
            <span className="d">{h % 6 === 0 ? label(h) : ""}</span>
          </div>
        ))}
      </div>
      <Says>{`${hoursWords(hours)} Each bar is an hour of the day, added up over the range picked.`}</Says>
    </>
  );
}

/** How finished tasks came out against their estimates: five buckets, and how the typical factor moved week by week. */
export function EstimateChart({ fit }: { fit: ShownInsights["estimateFit"] }) {
  const max = Math.max(1, ...fit.buckets.map((b) => b.count));
  const points = fit.weekly;
  const known = points.filter((p) => p.factor !== undefined);
  const top = Math.max(1.5, 1.2 * Math.max(0, ...known.map((p) => p.factor!)));
  const x = (i: number) => 14 + (i * 272) / Math.max(1, points.length - 1);
  const y = (f: number) => 8 + (1 - f / top) * 74;
  let path = "";
  points.forEach((p, i) => {
    if (p.factor !== undefined) path += `${path && points[i - 1]?.factor !== undefined ? "L" : "M"}${x(i).toFixed(1)} ${y(p.factor).toFixed(1)} `;
  });
  return (
    <>
      <ul className="fit" aria-label="Tasks by how they came out against their estimates">
        {fit.buckets.map((b) => (
          <li key={b.id} title={`${plural(b.count, "task")} finished ${b.id === "about right" ? "about right" : `${b.id} than estimated`}`}>
            <span className="l">{b.id[0]!.toUpperCase() + b.id.slice(1)}</span>
            <span className="t"><i className={`fit-bar k${BUCKETS.indexOf(b.id)}`} style={{ width: `${(100 * b.count) / max}%` }} data-empty={b.count === 0 || undefined} /></span>
            <span className="v">{b.count}</span>
          </li>
        ))}
      </ul>
      <Says>{`${fitWords(fit.buckets)} "About right" means within a quarter either way; "much" means off by half again or more.`}</Says>
      {known.length > 0 ? (
        <>
          <svg className="line-chart" viewBox="0 0 300 100" role="img" aria-label={`How far off the estimates were, week by week: ${known.map((p) => `${dayWords(p.weekStart)} ${p.factor!.toFixed(1)}×`).join(", ")}`}>
            <line x1="14" x2="286" y1={y(1)} y2={y(1)} className="ref" />
            <text x="286" y={y(1) - 3} textAnchor="end" className="ref-l">as estimated</text>
            <path d={path} className="ln" />
            {points.map((p, i) =>
              p.factor === undefined ? null : (
                <circle key={p.weekStart} cx={x(i)} cy={y(p.factor)} r="3.5" className="pt">
                  <title>{`Week of ${dayWords(p.weekStart)}: tasks took ${p.factor.toFixed(1)}× their estimates (${plural(p.samples, "task")})`}</title>
                </circle>
              ),
            )}
            <text x="14" y="97" className="ax">{dayWords(points[0]!.weekStart)}</text>
            <text x="286" y="97" textAnchor="end" className="ax">{dayWords(points.at(-1)!.weekStart)}</text>
          </svg>
          <Says>Each dot is a week with at least 2 finished tasks: how long they took compared with their estimates. On the line means as estimated; above it, slower; below it, faster.</Says>
        </>
      ) : (
        <p className="quiet">The weekly trend needs weeks with at least 2 finished tasks that had estimates.</p>
      )}
    </>
  );
}

/** A tiny line of tasks finished per week, for a table row. */
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return <>–</>;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => `${(2 + (i * 76) / (values.length - 1)).toFixed(1)},${(20 - (v / max) * 17).toFixed(1)}`);
  const [lx, ly] = pts.at(-1)!.split(",");
  return (
    <svg className="spark" viewBox="0 0 80 22" role="img" aria-label={label}>
      <title>{label}</title>
      <polyline points={pts.join(" ")} />
      <circle cx={lx} cy={ly} r="2.5" />
    </svg>
  );
}
