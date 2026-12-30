// `progressor-mcp` started on stdio by an app without HTTP MCP: the fallback relay. Apps connect to
// the shared process by address (http://localhost:<port>/mcp); one that can only start a program gets
// this small process per chat, which forwards to it (forward.ts) and starts it when it isn't running. Kept apart from the
// dashboard's code so this process loads only node:http and a few small files.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { hubServesMcp, runForwarder } from "./forward.js";
import { unsafeRoot } from "./root.js";
import { CLI_PATH } from "./paths.js";
import { portsIn } from "./addresses.js";
import { chosenPort } from "./port.js";
import { announceRelay } from "./relayRecord.js";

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
  const port = chosenPort();
  process.stderr.write(relayNotice(port));
  const { root, pin } = forwardRoot(process.env, process.cwd());
  // reports in, so the dashboard and `status` can count this process's memory with the rest of Progressor (relayRecord.ts)
  const report = announceRelay({ root: root ?? pin });
  try {
    return await runForwarder({ input: process.stdin, output: process.stdout, port: () => chosenPort(), root, pin, startHub: () => startHub(chosenPort()) });
  } finally {
    report.close();
  }
}

/** The ports a project's shared settings connect to Progressor on. */
function names(folder: string): number[] {
  return [join(folder, ".mcp.json"), join(folder, ".claude", "settings.json")].flatMap((file) => {
    try {
      return portsIn(readFileSync(file, "utf8"));
    } catch {
      return [];
    }
  });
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
  const port = chosenPort(env);
  // set up on a computer with another port (git carries .mcp.json): once the project is on the list,
  // the shared process answers there too (addresses.ts)
  if (existsSync(join(folder, ".progressor")) && names(folder).some((p) => p !== port)) {
    const { registerProject } = await import("./dashboard/registry.js");
    registerProject(folder);
  }
  if (await hubServesMcp(port, undefined, 500)) return;
  spawn(process.execPath, [CLI(), "daemon", "start"], { stdio: "ignore", windowsHide: true, detached: true }).unref();
}
