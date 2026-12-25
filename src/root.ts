// Which folder is the project. An app that starts Progressor for every project (Claude Desktop, a
// user-wide Cursor or VS Code setting) may start it in the home folder or the app's own folder, so
// the start folder alone would put .progressor/ in the wrong place.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The project folder: the first folder the app reports as open (MCP roots), then CLAUDE_PROJECT_DIR
 * (Claude Code), then PROGRESSOR_ROOT, the folder pinned for when no project folder is open (Claude
 * Desktop's chats, a container), then the folder the server was started in.
 */
export function chooseRoot(input: {
  env: Record<string, string | undefined>;
  /** The URIs of the app's MCP roots, if it reported any. */
  roots: string[] | undefined;
  cwd: string;
  platform?: NodeJS.Platform;
  /** Whether an open folder can be the project (canBeProject); any can unless set. */
  usable?: (folder: string) => boolean;
}): string {
  const usable = input.usable ?? (() => true);
  const windows = (input.platform ?? process.platform) === "win32";
  for (const uri of input.roots ?? []) {
    if (!uri.startsWith("file:")) continue;
    try {
      const folder = fileURLToPath(uri, { windows });
      if (usable(folder)) return folder;
    } catch {
      // not a path on this computer; try the next one
    }
  }
  const claude = input.env.CLAUDE_PROJECT_DIR;
  if (claude && usable(claude)) return claude;
  return input.env.PROGRESSOR_ROOT || input.cwd;
}

/** Whether an open folder can be the project here: it exists (a container sees none of the app's own paths) and is no unsafeRoot. */
export const canBeProject = (folder: string): boolean =>
  existsSync(folder) && !unsafeRoot(folder, { home: homedir(), systemRoot: process.env.SystemRoot, platform: process.platform });

/**
 * Whether the app uses one connection for chats in different folders. Claude Desktop does for its Code
 * tab: it starts the server once, before any chat, and never says which folder a chat is in. So neither
 * PROGRESSOR_ROOT nor the start folder says anything about the chat, and it has to name the project.
 */
export const sharesOneConnection = (clientName: string | undefined): boolean => /^local-agent-mode-/i.test(clientName ?? "");

/**
 * One of the empty folders Claude keeps ready for a new chat (~/.claude/spares/spare-xxxx). A chat can
 * start there and move to its project a moment later, so it is never the project itself.
 */
export const isClaudeSpare = (root: string): boolean => /[\\/]\.claude[\\/]spares(?:[\\/]|$)/i.test(root);

/**
 * Why a folder is the wrong place to start a progress record, or undefined when it is fine: the
 * home folder, the top of a drive, the Windows folder or a folder Claude keeps ready for a new chat are where a server lands when the app did
 * not start it in the project.
 */
export function unsafeRoot(
  root: string,
  system: { home: string; systemRoot: string | undefined; platform: NodeJS.Platform },
): string | undefined {
  if (isClaudeSpare(root)) return "it is an empty folder Claude keeps ready for a new chat";
  const path = system.platform === "win32" ? win32 : posix;
  const key = (p: string) => {
    const r = path.resolve(p);
    const trimmed = r.length > path.parse(r).root.length ? r.replace(/[\\/]+$/, "") : r;
    return system.platform === "win32" ? trimmed.toLowerCase() : trimmed;
  };
  const r = key(root);
  if (r === key(path.parse(r).root)) return "it is the top of a drive";
  if (r === key(system.home)) return "it is your home folder";
  if (system.systemRoot) {
    const sys = key(system.systemRoot);
    if (r === sys || r.startsWith(sys + path.sep)) return "it is inside the Windows folder";
  }
  return undefined;
}
