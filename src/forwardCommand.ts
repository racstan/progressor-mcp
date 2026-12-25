// `progressor-mcp` started on stdio by an app without HTTP MCP: the fallback relay. Apps connect to
// the shared process by address (http://localhost:4747/mcp); one that can only start a program gets
// this small process per chat, which forwards to it (forward.ts) and starts it when it isn't running. Kept apart from the
// dashboard's code so this process loads only node:http and a few small files.
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { hubServesMcp, runForwarder } from "./forward.js";
import { unsafeRoot } from "./root.js";
import { CLI_PATH } from "./paths.js";
import { announceRelay } from "./relayRecord.js";

const DEFAULT_PORT = 4747;

/**
 * The folder to send. `root` is the project: CLAUDE_PROJECT_DIR, else the start folder, and none when that is
 * the home folder or the like (the shared process asks the app). `pin` is PROGRESSOR_ROOT, for when the app has
 * no project folder open; with it the start folder says nothing.
 */
export function forwardRoot(
  env: Record<string, string | undefined>,
  cwd: string,
  platform: NodeJS.Platform = process.platform,
): { root?: string; pin?: string } {
  const pin = env.PROGRESSOR_ROOT;
  const folder = env.CLAUDE_PROJECT_DIR || (pin ? undefined : cwd);
  if (folder && !unsafeRoot(folder, { home: homedir(), systemRoot: env.SystemRoot, platform })) return { root: folder };
  return pin ? { pin } : {};
}

const CLI = () => CLI_PATH;

/** Starts the background dashboard (`progressor-mcp daemon start`) and waits until it serves chats. */
async function startHub(port: number): Promise<boolean> {
  await new Promise<void>((done) => {
    const child = spawn(process.execPath, [CLI(), "daemon", "start"], { stdio: "ignore", windowsHide: true });
    child.on("exit", () => done());
    child.on("error", () => done());
  });
  for (let i = 0; i < 40; i++) {
    if (await hubServesMcp(port)) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

/** One line for the app's log: the address this relay passes the chat to, which the app could use itself. */
export const relayNotice = (port: number) =>
  `progressor: relaying this chat to http://localhost:${port}/mcp. Apps that can connect to an address should use it directly; it saves a process per chat.\n`;

export async function forwardFromStdio(): Promise<"ended" | "no hub"> {
  const port = process.env.PROGRESSOR_PORT ? Number(process.env.PROGRESSOR_PORT) : DEFAULT_PORT;
  process.stderr.write(relayNotice(port));
  const { root, pin } = forwardRoot(process.env, process.cwd());
  // reports in, so the dashboard and `status` can count this process's memory with the rest of Progressor (relayRecord.ts)
  const report = announceRelay({ root: root ?? pin });
  try {
    return await runForwarder({ input: process.stdin, output: process.stdout, port, root, pin, startHub: () => startHub(port) });
  } finally {
    report.close();
  }
}

/**
 * At the start of a chat (the SessionStart hook, which Claude Code runs only as a command): when the
 * project uses the shared process and none answers, starts it in the background, so the chat's MCP
 * connection (which Claude Code retries) and the http hooks find it. Never waits for it.
 */
export async function ensureHubFor(folder: string | undefined, env: Record<string, string | undefined>): Promise<void> {
  if (!folder || env.PROGRESSOR_DASHBOARD === "off" || env.PROGRESSOR_CONTAINER) return;
  const { usesSharedProcess } = await import("./init.js");
  if (!usesSharedProcess(folder, homedir())) return;
  const port = env.PROGRESSOR_PORT ? Number(env.PROGRESSOR_PORT) : DEFAULT_PORT;
  if (await hubServesMcp(port, undefined, 500)) return;
  spawn(process.execPath, [CLI(), "daemon", "start"], { stdio: "ignore", windowsHide: true, detached: true }).unref();
}
