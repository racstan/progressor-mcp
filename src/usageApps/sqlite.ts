// Reading an app's SQLite database (OpenCode and Kilo keep theirs in one), read only, a page of rows at a time, with
// Node's own sqlite (no outside code). Not available on an old Node: the app then adds nothing.
export interface Db {
  all(sql: string, ...params: (string | number)[]): Record<string, unknown>[];
  close(): void;
}

export async function openDb(path: string): Promise<Db | undefined> {
  try {
    // the module prints a one-time "experimental" warning on stderr in some Node 22 releases: it is not wanted in the shared process's log
    const warn = process.emitWarning;
    process.emitWarning = (() => undefined) as typeof process.emitWarning;
    let mod: typeof import("node:sqlite");
    try {
      mod = await import("node:sqlite");
    } finally {
      process.emitWarning = warn;
    }
    const db = new mod.DatabaseSync(path, { readOnly: true });
    return {
      all: (sql, ...params) => db.prepare(sql).all(...params) as Record<string, unknown>[],
      close: () => db.close(),
    };
  } catch {
    return undefined;
  }
}

export const hasTable = (db: Db, name: string): boolean => db.all("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).length > 0;
export const columnsOf = (db: Db, table: string): Set<string> => new Set(db.all(`SELECT name FROM pragma_table_info('${table.replace(/[^a-z_0-9]/gi, "")}')`).map((r) => String(r.name)));
