// Kilo: its messages are the same rows OpenCode keeps, in ~/.local/share/kilo/kilo.db (ccusage's Kilo reader, MIT).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { rootsFrom } from "./files.js";
import { scanMessageDb } from "./opencode.js";
import type { UsageApp } from "./types.js";

export const kilo: UsageApp = {
  id: "kilo",
  async scan(ctx) {
    for (const root of rootsFrom(ctx.env.KILO_DATA_DIR, [join(ctx.home, ".local", "share", "kilo")])) {
      const db = join(root, "kilo.db");
      if (existsSync(db)) await scanMessageDb(ctx, db, false);
    }
  },
};
