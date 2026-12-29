// Plan sync on this computer (sync/): Settings › Sync.
//   GET  /api/sync       (?light=1: projects left empty) {enabled, repo, talk, state, all, projects}: whether it is on, with which repo, and how the last round went
//   POST /api/sync/now   runs one round now and answers the same
//   POST /api/sync/off   turns it off on this computer (turning it on needs `progressor-mcp sync connect`)
import { hostname } from "node:os";
import { readSettings, writeSettings } from "../../settings.js";
import { defaultPlansDir } from "../../sync/connect.js";
import { isChosen } from "../../sync/choice.js";
import { projectFolders } from "../../sync/find.js";
import { defaultLinksFile, syncKey } from "../../sync/identity.js";
import { type SyncState, readSyncState, syncOnce, syncStateFileFor } from "../../sync/run.js";
import { globalFileFor } from "../../globalRules.js";
import type { FeatureRoute, RouteContext } from "../routes.js";
import { registerProject } from "../registry.js";
import { allProjects } from "../workspace.js";

export interface SyncView {
  enabled: boolean;
  repo: string;
  talk: boolean;
  state: SyncState;
  /** True when every project syncs (no choice made). */
  all: boolean;
  /** Every project on the dashboard, once per plan, and whether it syncs. */
  projects: { name: string; key: string; chosen: boolean }[];
  /** A round is running right now (only known to the server that runs the background sync). */
  syncing?: boolean;
}

/** What GET /api/sync answers; with light, what the `sync` event carries around each background round (projects left empty). */
export function syncView(settingsFile: string, registryFile: string, syncing?: boolean, light = false): SyncView {
  const { enabled, repo, talk, projects: list } = readSettings(settingsFile).sync;
  const links = defaultLinksFile(registryFile);
  const seen = new Set<string>();
  const projects: SyncView["projects"] = [];
  // light (the event after each background round, for the badge): no project list, which asks git for every project's address
  for (const p of light ? [] : allProjects(registryFile)) {
    const key = syncKey(p.root, { links });
    if (seen.has(key)) continue;
    seen.add(key);
    projects.push({ name: p.name, key, chosen: isChosen(list, key) });
  }
  return { enabled, repo, talk, state: readSyncState(syncStateFileFor(settingsFile)), all: list.length === 0, projects, ...(syncing ? { syncing } : {}) };
}

function view(ctx: RouteContext): SyncView {
  return syncView(ctx.settingsFile, ctx.registryFile);
}

export const syncRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/sync$/,
    handle(ctx) {
      // ?light=1 (the top-bar badge): no project list
      ctx.json(200, ctx.url.searchParams.get("light") === "1" ? syncView(ctx.settingsFile, ctx.registryFile, false, true) : view(ctx));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/sync\/now$/,
    header: "sync",
    async handle(ctx) {
      if (!readSettings(ctx.settingsFile).sync.enabled) throw new Error("Plan sync is off on this computer. Ask your AI to turn it on.");
      await syncOnce({
        settingsFile: ctx.settingsFile,
        plansDir: defaultPlansDir(ctx.registryFile),
        linksFile: defaultLinksFile(ctx.registryFile),
        globalFile: globalFileFor(ctx.registryFile),
        projects: allProjects(ctx.registryFile).map((p) => p.root),
        host: hostname(),
        find: () => projectFolders(ctx.registryFile),
        onFound: (root) => void registerProject(root, ctx.registryFile),
      });
      const out = view(ctx);
      ctx.send("sync", out);
      ctx.json(200, out);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/sync\/off$/,
    header: "sync",
    handle(ctx) {
      writeSettings(ctx.settingsFile, "sync", { enabled: false });
      const out = view(ctx);
      ctx.send("sync", out);
      ctx.json(200, out);
    },
  },
];
