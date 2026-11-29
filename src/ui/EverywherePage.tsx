import { useState } from "react";
import { hardFirst } from "../roadmap.js";
import { About, type NotesApi, RuleForm, RuleRow } from "./ContextPage.js";
import { addGlobalRule, changeGlobalRule, removeGlobalRule, saveGlobalContext, useGlobal } from "./data.js";
import { Loading } from "./Loading.js";
import { PAGE_TITLE } from "./route.js";

const rulesApi = (saveContext: (text: string) => Promise<void>): NotesApi => ({ add: addGlobalRule, change: changeGlobalRule, remove: removeGlobalRule, saveContext });
const EVERYWHERE = rulesApi((text) => saveGlobalContext("me", text));
const COMPUTER = rulesApi((text) => saveGlobalContext("computer", text));
const TOLD_EVERYWHERE = "Your AI reads these everywhere, at its next status check.";

/**
 * The pages for everything (globalRules.ts), each in the sidebar under Home: the rules the AI follows
 * in all the person's projects and anywhere it uses Progressor on this computer, what it should know
 * about this computer, and about the person. The AI keeps them too, when told "in all my projects".
 */
export function EverywherePage({ page }: { page: "rules" | "computer" | "me" }) {
  const [view, reload] = useGlobal();
  const [adding, setAdding] = useState(false);
  return (
    <div className="page">
      <h1 className="page-title">{PAGE_TITLE[page]}</h1>
      {page === "rules" && (
        <p className="page-sub">These apply in every project, and anywhere your AI uses Progressor on this computer, before each project's own rules. Tell your AI "in all my projects…" in the chat, or add them here.</p>
      )}
      {page === "computer" && <p className="page-sub">Facts about your setup your AI should know in every project. {TOLD_EVERYWHERE}</p>}
      {page === "me" && <p className="page-sub">How you like to work, so your AI knows it in every project. {TOLD_EVERYWHERE}</p>}
      {view === undefined ? (
        <Loading size="card" />
      ) : view === null ? (
        <p className="empty">Nothing to show here right now: the tour's sample is open, or Progressor didn't answer. It comes back by itself.</p>
      ) : page === "rules" ? (
        <section className="section every-project">
          {view.rules.length === 0 && !adding && <p className="empty">No rules for everything yet.</p>}
          {view.rules.length > 0 && (
            <ol className="rules">
              {hardFirst(view.rules).map((r) => <RuleRow key={r.id} api={EVERYWHERE} rule={r} onChanged={reload} told={TOLD_EVERYWHERE} />)}
            </ol>
          )}
          {adding ? (
            <RuleForm submit="Add rule" told={TOLD_EVERYWHERE} onCancel={() => setAdding(false)}
              save={(text, hard) => addGlobalRule(text, hard)} onSaved={() => { setAdding(false); reload(); }} />
          ) : (
            <button className="btn ghost small add-rule" onClick={() => setAdding(true)}>+ Add a rule for everything</button>
          )}
        </section>
      ) : page === "computer" ? (
        <About api={COMPUTER} context={view.computer} onChanged={reload} title="What your AI knows about this computer" told={TOLD_EVERYWHERE}
          empty="Nothing here yet. Facts about your setup your AI should know everywhere: the operating system, the tools you use, where tests and CI run, the hardware. Press Edit to write it."
          placeholder="For example: Windows 11. Node 22 and Docker are installed. CI runs on the local Gitea. Start a line with - for a list." />
      ) : (
        <About api={EVERYWHERE} context={view.me} onChanged={reload} title="What your AI knows about you" told={TOLD_EVERYWHERE}
          empty="Nothing here yet. How you like to work, so your AI knows it everywhere: how to explain things, what to ask you first, what you care about. Press Edit to write it."
          placeholder="For example: I am not a programmer, so explain things in plain words. Ask me before anything that costs money." />
      )}
    </div>
  );
}
