// OpenCode (and Kilo, which keeps the same rows in its own kilo.db). Follows ccusage's OpenCode reader
// (https://github.com/ryoppippi/ccusage, MIT): messages live in opencode.db (tables `message`, and `session_message` of the
// newer OpenCode, whose compactions count too), or as storage/message/<session>/<message>.json files of an older OpenCode; a
// message in both is counted once, by its id; a fork's copied rows are not counted again.
// Only the fields a reply needs are taken out of each row by SQL, so the big text of the conversation is never read.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { count, readDir, rootsFrom, walkFiles } from "./files.js";
import { type Db, columnsOf, hasTable, openDb } from "./sqlite.js";
import type { AppContext, FilePlace, UsageApp } from "./types.js";
import type { Usage } from "../cost.js";

const PAGE = 100;

interface Fields {
  model?: unknown;
  provider?: unknown;
  created?: unknown;
  cost?: unknown;
  input?: unknown;
  output?: unknown;
  reasoning?: unknown;
  cacheRead?: unknown;
  cacheWrite?: unknown;
  total?: unknown;
  hasTokens: boolean;
}

/** A reply's tokens the way ccusage counts them: reasoning is output, anything the total holds beyond the parts is counted but not priced, and a recorded cost above zero is kept. */
export function messageUsage(f: Fields): Usage | undefined {
  if (!f.hasTokens) return undefined;
  const input = count(f.input);
  const reasoning = count(f.reasoning);
  const out = count(f.output);
  const cacheWrite = count(f.cacheWrite);
  const cacheRead = count(f.cacheRead);
  const extra = Math.max(0, count(f.total) - (input + out + reasoning + cacheWrite + cacheRead));
  const u: Usage = { input, output: out + reasoning, cacheWrite, cacheRead };
  if (extra > 0) u.extra = extra;
  const cost = typeof f.cost === "number" && f.cost > 0 ? f.cost : 0;
  if (cost > 0) u.paid = { cost, input, output: out + reasoning, cacheWrite, cacheRead };
  return u;
}

const TOKENS = `json_extract(data, '$.tokens.input') AS i, json_extract(data, '$.tokens.output') AS o, json_extract(data, '$.tokens.reasoning') AS r,
  json_extract(data, '$.tokens.cache.read') AS cr, json_extract(data, '$.tokens.cache.write') AS cw, json_extract(data, '$.tokens.total') AS t,
  json_extract(data, '$.tokens') IS NOT NULL AS has, json_extract(data, '$.cost') AS cost`;

const fieldsOf = (r: Record<string, unknown>): Fields => ({ input: r.i, output: r.o, reasoning: r.r, cacheRead: r.cr, cacheWrite: r.cw, total: r.t, cost: r.cost, hasTokens: r.has === 1 || r.has === 1n });

/** Walks a table's rows in the order of (time_updated, id) after the place's cursor, a page at a time, so a row changed later is read again then. */
async function eachPage(ctx: AppContext, db: Db, table: string, place: FilePlace, select: string, where: string, visit: (r: Record<string, unknown>) => void): Promise<void> {
  const cols = columnsOf(db, table);
  const orderTime = cols.has("time_updated") ? "time_updated" : "rowid";
  for (;;) {
    const t = Number(place.state?.t ?? -1);
    const id = String(place.state?.id ?? "");
    const rows = db.all(
      `SELECT id, ${orderTime} AS ord, ${select} FROM ${table} WHERE ${where} AND (${orderTime} > ? OR (${orderTime} = ? AND id > ?)) ORDER BY ${orderTime}, id LIMIT ${PAGE}`,
      t,
      t,
      id,
    );
    for (const r of rows) visit(r);
    if (rows.length === 0) return;
    const last = rows[rows.length - 1]!;
    place.state = { t: Number(last.ord), id: String(last.id) };
    await ctx.breathe();
    if (rows.length < PAGE) return;
  }
}

/** The folder of each session, from the session tables. */
function sessionFolders(db: Db): Map<string, string> {
  const folders = new Map<string, string>();
  for (const table of ["session", "session_v2"])
    if (hasTable(db, table) && columnsOf(db, table).has("directory"))
      for (const r of db.all(`SELECT id, directory FROM ${table} WHERE directory IS NOT NULL AND directory <> ''`)) folders.set(String(r.id), String(r.directory));
  return folders;
}

/** Of a forked session, the sequence number up to which its rows are copies of its parent's. */
function forkCutoffs(db: Db): Map<string, number> {
  const cutoffs = new Map<string, number>();
  if (!hasTable(db, "session_v2") || !hasTable(db, "session_message")) return cutoffs;
  const need = columnsOf(db, "session_v2");
  if (!need.has("fork_session_id") || !need.has("fork_boundary") || !columnsOf(db, "session_message").has("seq")) return cutoffs;
  for (const f of db.all("SELECT id, fork_session_id AS parent, fork_boundary AS boundary FROM session_v2 WHERE fork_session_id IS NOT NULL AND fork_boundary IS NOT NULL")) {
    try {
      const b = JSON.parse(String(f.boundary)) as { type?: string; messageID?: string };
      const row = db.all("SELECT seq FROM session_message WHERE session_id = ? AND id = ? LIMIT 1", String(f.parent), String(b.messageID))[0];
      if (!row || row.seq === null || row.seq === undefined) continue;
      const seq = Number(row.seq);
      if (b.type === "through") cutoffs.set(String(f.id), seq);
      else if (b.type === "before") {
        const prev = db.all("SELECT MAX(seq) AS s FROM session_message WHERE session_id = ? AND seq < ?", String(f.parent), seq)[0]?.s;
        if (prev !== null && prev !== undefined) cutoffs.set(String(f.id), Number(prev));
      }
    } catch {
      // a boundary that cannot be read: nothing is taken as a copy
    }
  }
  return cutoffs;
}

/** Reads a database of OpenCode's (or Kilo's) into the book. \`v2\`: the newer OpenCode's session_message table as well. */
export async function scanMessageDb(ctx: AppContext, path: string, v2: boolean): Promise<void> {
  const db = await openDb(path);
  if (!db) return;
  try {
    const folders = sessionFolders(db);
    if (hasTable(db, "message")) {
      const place = ctx.place(`${path}#message`);
      await eachPage(
        ctx,
        db,
        "message",
        place,
        `session_id, json_extract(data, '$.modelID') AS m, json_extract(data, '$.providerID') AS p, json_extract(data, '$.time.created') AS tc, json_extract(data, '$.time.completed') AS done, json_extract(data, '$.path.cwd') AS cwd, ${TOKENS}`,
        "json_valid(data) AND json_extract(data, '$.tokens') IS NOT NULL",
        (r) => {
          // a reply still being written is read again when it is finished (Kilo's rows have no such mark, and count when first seen)
          if (v2 && !r.done) return;
          const usage = messageUsage(fieldsOf(r));
          if (!usage || !r.m || (v2 && !r.p)) return;
          ctx.add({ id: String(r.id), time: Number(r.tc), model: String(r.m), usage, cwd: String(r.cwd ?? folders.get(String(r.session_id)) ?? "") || undefined });
        },
      );
    }
    if (v2 && hasTable(db, "session_message")) {
      const cutoffs = forkCutoffs(db);
      const place = ctx.place(`${path}#session_message`);
      const hasSeq = columnsOf(db, "session_message").has("seq");
      await eachPage(
        ctx,
        db,
        "session_message",
        place,
        `session_id, type, time_created, ${hasSeq ? "seq" : "NULL"} AS seq, json_extract(data, '$.status') AS status, json_extract(data, '$.time.created') AS tc, json_extract(data, '$.time.completed') AS done,
          COALESCE(json_extract(data, '$.model.id'), json_extract(data, '$.model.modelID'), json_extract(data, '$.modelID')) AS m,
          COALESCE(json_extract(data, '$.model.providerID'), json_extract(data, '$.providerID')) AS p, ${TOKENS}`,
        "type IN ('assistant', 'compaction') AND json_valid(data) AND json_extract(data, '$.tokens') IS NOT NULL",
        (r) => {
          const cut = cutoffs.get(String(r.session_id));
          if (cut !== undefined && r.seq !== null && Number(r.seq) <= cut) return;
          if (r.type === "compaction" ? r.status !== "completed" : !r.done) return;
          const usage = messageUsage(fieldsOf(r));
          const time = Number(r.tc ?? r.time_created);
          if (!usage || !r.m || !r.p || !(time > 0)) return;
          ctx.add({ id: String(r.id), time, model: String(r.m), usage, cwd: folders.get(String(r.session_id)) });
        },
      );
    }
  } finally {
    db.close();
  }
}

/** Where OpenCode keeps its data: OPENCODE_DATA_DIR (a list), else $XDG_DATA_HOME/opencode, else ~/.local/share/opencode. */
export function opencodeRoots(ctx: AppContext): string[] {
  const xdg = ctx.env.XDG_DATA_HOME;
  const base = xdg && (xdg.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(xdg)) ? xdg : join(ctx.home, ".local", "share");
  return rootsFrom(ctx.env.OPENCODE_DATA_DIR, [join(base, "opencode")]);
}

export function opencodeDb(root: string): string | undefined {
  const main = join(root, "opencode.db");
  if (existsSync(main)) return main;
  const channel = readDir(root)
    .filter((n) => /^opencode-[A-Za-z0-9_-]+\.db$/.test(n))
    .sort()[0];
  return channel ? join(root, channel) : undefined;
}

export const opencode: UsageApp = {
  id: "opencode",
  async scan(ctx) {
    for (const root of opencodeRoots(ctx)) {
      const db = opencodeDb(root);
      if (db) await scanMessageDb(ctx, db, true);
      // an older OpenCode: one JSON file per message
      const dir = join(root, "storage", "message");
      if (!existsSync(dir)) continue;
      for (const file of walkFiles(dir, (n) => n.endsWith(".json"), 2)) {
        const read = ctx.readJson(file, file);
        if (!read) continue;
        const m = read.value as { id?: string; sessionID?: string; modelID?: string; providerID?: string; time?: { created?: number }; tokens?: { input?: number; output?: number; reasoning?: number; total?: number; cache?: { read?: number; write?: number } }; cost?: number; path?: { cwd?: string } };
        if (!m || !m.tokens || !m.modelID || !m.providerID) continue;
        const usage = messageUsage({ input: m.tokens.input, output: m.tokens.output, reasoning: m.tokens.reasoning, cacheRead: m.tokens.cache?.read, cacheWrite: m.tokens.cache?.write, total: m.tokens.total, cost: m.cost, hasTokens: true });
        const time = m.time?.created;
        if (!usage || !time || time <= 0) continue;
        ctx.add({ id: m.id ?? file.replace(/^.*[\\/]/, "").replace(/\.json$/, ""), time, model: m.modelID, usage, cwd: m.path?.cwd });
      }
    }
  },
};


