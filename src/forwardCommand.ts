// `progressor-mcp` started on stdio by an app without HTTP MCP: forwards to the shared process
// (forward.ts), starting the background dashboard when it isn't running. Kept apart from the
// dashboard's code so this process loads only node:http and a few small files.
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { hubServesMcp, runForwarder } from "./forward.js";
import { unsafeRoot } from "./root.js";

const DEFAULT_PORT = 4747;

/** The folder to send: PROGRESSOR_ROOT, CLAUDE_PROJECT_DIR or the start folder; none when that is the home folder or the like (the shared process asks the app). */
export function forwardRoot(env: Record<string, string | undefined>, cwd: string, platform: NodeJS.Platform = process.platform): string | undefined {
  const folder = env.PROGRESSOR_ROOT || env.CLAUDE_PROJECT_DIR || cwd;
  if (env.PROGRESSOR_ROOT) return folder;
  return unsafeRoot(folder, { home: homedir(), systemRoot: env.SystemRoot, platform }) ? undefined : folder;
}

/** Starts the background dashboard (`progressor-mcp daemon start`) and waits until it serves chats. */
async function startHub(port: number): Promise<boolean> {
  const cli = fileURLToPath(new URL("./cli.js", import.meta.url));
  await new Promise<void>((done) => {
    const child = spawn(process.execPath, [cli, "daemon", "start"], { stdio: "ignore", windowsHide: true });
    child.on("exit", () => done());
    child.on("error", () => done());
  });
  for (let i = 0; i < 40; i++) {
    if (await hubServesMcp(port)) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

export async function forwardFromStdio(): Promise<"ended" | "no hub"> {
  const port = process.env.PROGRESSOR_PORT ? Number(process.env.PROGRESSOR_PORT) : DEFAULT_PORT;
  return runForwarder({
    input: process.stdin,
    output: process.stdout,
    port,
    root: forwardRoot(process.env, process.cwd()),
    startHub: () => startHub(port),
  });
}
