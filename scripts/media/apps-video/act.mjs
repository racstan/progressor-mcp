// Asks a running demo computer (serve.mjs) for its next move: claude, codex, done, finish, progress or stop.
//   node scripts/media/apps-video/act.mjs desk finish
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { computer } from "./demo.mjs";

const [name, act] = process.argv.slice(2);
const c = computer(name);
if (!["claude", "codex", "done", "finish", "progress", "stop"].includes(act)) throw new Error("act: claude, codex, done, finish, progress or stop");
mkdirSync(c.actDir, { recursive: true });
writeFileSync(join(c.actDir, act), "");
