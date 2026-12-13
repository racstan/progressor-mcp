import { useState } from "react";
import { GLOSSARY, KIND_TITLE, searchGlossary, type GlossaryKind } from "../glossary.js";
import { Icon } from "./Icon.js";
import { PAGE_TITLE } from "./route.js";
import { StepKey } from "./StepKey.js";

const ORDER: GlossaryKind[] = ["term", "button", "page", "settings", "setting", "feature", "word", "slash", "command", "tool"];

/**
 * The Glossary: a line or two of plain English for every word, button, page, setting, command and AI tool
 * (glossary.ts), searchable, and the marks a task can carry. It is for every project, reached from Help.
 */
export function GlossaryPage() {
  const [query, setQuery] = useState("");
  const hits = searchGlossary(query);
  const groups = ORDER.map((kind) => ({ kind, entries: hits.filter((e) => e.kind === kind) })).filter((g) => g.entries.length > 0);
  return (
    <div className="page glossary">
      <h1 className="page-title">{PAGE_TITLE.glossary}</h1>
      <p className="page-sub">What every button, page, setting, command and word in Progressor means, in plain English.</p>
      <input className="glossary-search" type="search" value={query} placeholder="Search, for example: detour, init, dot" aria-label="Search the glossary"
        onChange={(e) => setQuery(e.target.value)} />
      <p className="hint" role="status">{query.trim() ? `${hits.length} ${hits.length === 1 ? "match" : "matches"}` : `${GLOSSARY.length} entries`}</p>
      {!query.trim() && (
        <section className="section">
          <h2>Marks on a task</h2>
          <StepKey statuses={[]} all />
        </section>
      )}
      {groups.length === 0 && <p className="empty">Nothing matches that. Try one word, such as "goal" or "settings".</p>}
      {groups.map((g) => (
        <section className="section" key={g.kind}>
          <h2>{KIND_TITLE[g.kind]}</h2>
          <dl className="glossary-list">
            {g.entries.map((e) => (
              <div className="glossary-entry" key={e.id} id={e.id}>
                <dt>
                  {e.icon && <span className="glossary-pic"><Icon name={e.icon} size={18} /></span>}
                  <span className={g.kind === "tool" || g.kind === "slash" || g.kind === "command" ? "glossary-code" : undefined}>{e.name}</span>
                </dt>
                <dd>{e.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
