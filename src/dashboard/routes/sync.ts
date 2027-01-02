// Plan sync on this computer (sync/): Settings › Connections › Sync.
//   GET  /api/sync       (?light=1: projects left empty) {enabled, repo, talk, state, all, projects}: whether it is on, with which repo, and how the last round went
//   POST /api/sync/now   runs one round now and answers the same
//   POST /api/sync/use   {id}: brings back what lost that clash (sync/clashes.ts), answers the view
//   POST /api/sync/folder {folder}: syncs through that folder from now on, runs one round and answers the view
//   POST /api/sync/off   turns it off on this computer (turning it on with GitHub needs `progressor-mcp sync connect`)
import { hostname } from "node:os";
import { readSettings, writeSettings } from "../../settings.js";
import { cloudFolders, type CloudFolder } from "../../sync/clouds.js";
import { connectFolder, defaultPlansDir } from "../../sync/connect.js";
import { isChosen } from "../../sync/choice.js";
import { shortId, usable, useOther } from "../../sync/clashes.js";
import { type ClashWay, computerName, readComputerId, readComputers } from "../../sync/computers.js";
import { projectFolders } from "../../sync/find.js";
import { defaultLinksFile, syncKey } from "../../sync/identity.js";
import { type StoredConflict, type SyncState, readSyncState, syncOnce, syncStateFileFor, workDir } from "../../sync/run.js";
import { globalFileFor } from "../../globalRules.js";
import type { FeatureRoute, RouteContext } from "../routes.js";
import { registerProject } from "../registry.js";
import { allProjects } from "../workspace.js";

export interface SyncView {
  enabled: boolean;
  repo: string;
  /** The shared folder used in place of the repo; "" for none. */
  folder: string;
  /** Folders of cloud apps found on this computer; empty with light. */
  places: CloudFolder[];
  talk: boolean;
  /** Each clash also has its short ID and whether the other version can be brought back. */
  state: Omit<SyncState, "conflicts"> & { conflicts: (StoredConflict & { short: string; usable: boolean })[] };
  /** How two changes to one thing are settled, and the main computer's ID ("" for none). */
  clash: ClashWay;
  main: string;
  /** The computers that sync; empty with light. */
  computers: { id: string; name: string; here: boolean }[];
  /** True when every project syncs (no choice made). */
  all: boolean;
  /** Every project on the dashboard, once per plan, and whether it syncs. */
  projects: { name: string; key: string; chosen: boolean }[];
  /** A round is running right now (only known to the server that runs the background sync). */
  syncing?: boolean;
}

/** What GET /api/sync answers; with light, what the `sync` event carries around each background round (projects left empty). */
export function syncView(settingsFile: string, registryFile: string, syncing?: boolean, light = false): SyncView {
  const { enabled, repo, folder, talk, projects: list, clash, main } = readSettings(settingsFile).sync;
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
  const state = readSyncState(syncStateFileFor(settingsFile));
  const conflicts = state.conflicts.map((c) => ({ ...c, short: shortId(c), usable: usable(c) }));
  return { enabled, repo, folder, places: light ? [] : cloudFolders(), talk, state: { ...state, conflicts }, clash, main, computers: light ? [] : computersOf(settingsFile, registryFile), all: list.length === 0, projects, ...(syncing ? { syncing } : {}) };
}

function computersOf(settingsFile: string, registryFile: string): SyncView["computers"] {
  const all = readComputers(workDir(defaultPlansDir(registryFile), readSettings(settingsFile).sync.folder));
  const here = readComputerId(settingsFile);
  if (here && !all.has(here)) all.set(here, computerName(hostname()));
  return [...all].map(([id, name]) => ({ id, name, here: id === here }));
}

function view(ctx: RouteContext): SyncView {
  return syncView(ctx.settingsFile, ctx.registryFile);
}

/** One round now; the page then shows how it went. */
async function round(ctx: RouteContext): Promise<void> {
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
      if (!readSettings(ctx.settingsFile).sync.enabled) throw new Error("Plan sync is off on this computer. Choose a folder in Settings › Connections › Sync, or ask your AI to turn it on.");
      await round(ctx);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/sync\/folder$/,
    header: "sync",
    async handle(ctx) {
      const body = await ctx.body();
      if (!body) return;
      connectFolder(String(body.folder ?? ""), { settingsFile: ctx.settingsFile });
      await round(ctx);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/sync\/use$/,
    header: "sync",
    async handle(ctx) {
      const body = await ctx.body();
      if (!body) return;
      useOther(String(body.id), {
        stateFile: syncStateFileFor(ctx.settingsFile),
        settingsFile: ctx.settingsFile,
        globalFile: globalFileFor(ctx.registryFile),
        linksFile: defaultLinksFile(ctx.registryFile),
        projects: allProjects(ctx.registryFile).map((p) => p.root),
      });
      ctx.syncSoon?.();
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
