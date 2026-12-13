// Search across every project on the dashboard: projects, Goals and Tasks. Each search reads
// the projects as they are now, so it never goes stale; a hit says where it lives so the page can
// open it.

export interface SearchableProject {
  id: string;
  name: string;
  root: string;
  goals: {
    id: string;
    title: string;
    status: string;
    outcome?: string | undefined;
    tasks: { id: string; title: string; status: string; summary?: string | undefined }[];
  }[];
}

/**
 * A copy of a string that holds no part of a bigger one. A piece cut from a Plan File's text can keep
 * the whole file alive in V8, and the kept search text would then hold every plan file in memory (rule s11).
 */
export function ownCopy(text: string | undefined): string | undefined {
  return text === undefined || text.length < 13 ? text : Buffer.from(text, "utf8").toString("utf8");
}

/** The searchable project with every string its own copy (ownCopy). */
export function compactProject(p: SearchableProject): SearchableProject {
  const own = (t: string) => ownCopy(t)!;
  return {
    id: own(p.id),
    name: own(p.name),
    root: own(p.root),
    goals: p.goals.map((g) => ({
      id: own(g.id),
      title: own(g.title),
      status: own(g.status),
      outcome: ownCopy(g.outcome),
      tasks: g.tasks.map((t) => ({ id: own(t.id), title: own(t.title), status: own(t.status), summary: ownCopy(t.summary) })),
    })),
  };
}

export type SearchKind = "project" | "goal" | "task";

export interface SearchHit {
  kind: SearchKind;
  project: { id: string; name: string };
  /** The Goal a Task belongs to. */
  goal?: { id: string; title: string };
  /** The Goal's or Task's ID. */
  id?: string;
  title: string;
  /** A second line: a project's folder, a Goal's Done when, or a Task's summary. */
  detail?: string;
  status?: string;
}

const KIND_WEIGHT: Record<SearchKind, number> = { project: 4, goal: 3, task: 2 };
const LIVE = new Set(["active", "paused", "testing", "in progress", "with a helper", "waiting on you", "checked"]);
const OVER = new Set(["done", "released", "dropped"]);

/**
 * The items containing every word of the query (in their title, details, Goal or project name),
 * best first: more words in the title, then projects before Goals before Tasks, work in
 * progress before work that is over.
 */
export function search(projects: SearchableProject[], query: string, limit = 30): SearchHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const scored: { hit: SearchHit; score: number }[] = [];
  const consider = (hit: SearchHit, ...context: (string | undefined)[]) => {
    const text = [hit.title, hit.detail, ...context].filter(Boolean).join("\n").toLowerCase();
    if (!words.every((w) => text.includes(w))) return;
    const title = hit.title.toLowerCase();
    const inTitle = words.filter((w) => title.includes(w)).length;
    const status = hit.status ?? "";
    const score = inTitle * 3 + KIND_WEIGHT[hit.kind] + (LIVE.has(status) ? 2 : OVER.has(status) ? -1 : 0);
    scored.push({ hit, score });
  };

  for (const p of projects) {
    const project = { id: p.id, name: p.name };
    consider({ kind: "project", project, title: p.name, detail: p.root });
    for (const g of p.goals) {
      consider({ kind: "goal", project, id: g.id, title: g.title, detail: g.outcome, status: g.status }, p.name);
      for (const t of g.tasks)
        consider({ kind: "task", project, goal: { id: g.id, title: g.title }, id: t.id, title: t.title, detail: t.summary, status: t.status }, g.title, p.name);
    }
  }
  return scored
    .sort((a, b) => b.score - a.score || a.hit.title.localeCompare(b.hit.title))
    .slice(0, limit)
    .map((s) => s.hit);
}

/**
 * Each project's searchable text, read once and kept until the file watcher reports a change to
 * that project's plan, so typing in the search box does not re-read every plan file. Kept no longer
 * than `maxAgeMs` either, in case a change was missed.
 */
export class SearchIndex {
  private readonly kept = new Map<string, { at: number; project: SearchableProject }>();

  constructor(
    private readonly maxAgeMs = 30_000,
    private readonly now: () => number = Date.now,
  ) {}

  get(id: string, build: () => SearchableProject): SearchableProject {
    const hit = this.kept.get(id);
    if (hit && this.now() - hit.at < this.maxAgeMs) return hit.project;
    const project = build();
    this.kept.set(id, { at: this.now(), project });
    return project;
  }

  /** Forget a project, so the next search reads it again. */
  drop(id: string): void {
    this.kept.delete(id);
  }

  /** Forget every project not in `ids`. */
  keepOnly(ids: string[]): void {
    const keep = new Set(ids);
    for (const id of this.kept.keys()) if (!keep.has(id)) this.kept.delete(id);
  }
}
