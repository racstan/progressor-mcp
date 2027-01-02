// Settings › Advanced: how much memory Progressor uses, against its budget (memoryWords.ts), and the
// processes behind the number.
import { Loading } from "../Loading.js";
import { ServersPanel } from "../Servers.js";
import { MEMORY_BUDGET_MB, MEMORY_LIMIT_MB, memoryFigures, memorySentence, wholeMb } from "../../memoryWords.js";
import type { SettingsContext, SettingsSection } from "./types.js";

function MemoryUse({ ctx }: { ctx: SettingsContext }) {
  if (ctx.servers === "unsupported") return <p className="hint">This page is served by an older Progressor, which cannot say how much memory it uses.</p>;
  if (!ctx.servers) return <Loading size="inline" label="Measuring" />;
  const f = memoryFigures(ctx.servers.servers);
  const mb = wholeMb(f.core);
  return (
    <div className="memory-use" data-level={f.level}>
      <p className="memory-now"><b>{mb} MB</b> <span>{memorySentence(f)}</span></p>
      <div className="memory-bar" role="meter" aria-label="Memory Progressor uses" aria-valuemin={0} aria-valuemax={MEMORY_LIMIT_MB} aria-valuenow={Math.min(mb, MEMORY_LIMIT_MB)} aria-valuetext={`${mb} MB, ${memorySentence(f)}`}>
        <i style={{ width: `${Math.min(100, (mb / MEMORY_LIMIT_MB) * 100)}%` }} />
        <span className="memory-mark" style={{ left: `${(MEMORY_BUDGET_MB / MEMORY_LIMIT_MB) * 100}%` }} />
      </div>
      <div className="memory-scale" aria-hidden="true"><span>0</span><span>{MEMORY_BUDGET_MB} MB budget</span><span>{MEMORY_LIMIT_MB} MB limit</span></div>
      <p className="hint">The dashboard and every AI chat share this one process. It uses more for a moment while it works and gives it back when things go quiet.</p>
      {f.relayCount > 0 && (
        <p className="hint">
          <b>{f.relayCount} app {f.relayCount === 1 ? "connector" : "connectors"}: {wholeMb(f.relays)} MB more,</b> {wholeMb(f.total)} MB in all. Apps that cannot
          connect to Progressor by its address, such as Claude Desktop, start one for each connection. They are counted separately.
        </p>
      )}
    </div>
  );
}

export const memorySection: SettingsSection = {
  id: "memory",
  group: "advanced",
  title: "Memory in use",
  Component: MemoryUse,
  // nothing is kept here: it only shows what is running
  reset: () => undefined,
  resettable: false,
};

export const serversSection: SettingsSection = {
  id: "servers",
  group: "advanced",
  title: "Running now",
  Component: ({ ctx }) => <ServersPanel servers={ctx.servers} hub={ctx.info} reload={ctx.reloadServers} toast={ctx.toast} />,
  reset: () => undefined,
  resettable: false,
};
