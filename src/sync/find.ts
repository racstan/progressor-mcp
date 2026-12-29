// The project folders on this computer, with a plan or not (plan sync): a plan that comes from another
// computer goes into the folder with the same git address, though Progressor was never used in it here.
// Looked in: the registered projects and the folders Claude Code was used in, the folders beside them,
// and the Workspaces. Only reads the disk; a folder counts when it is a git repo's main checkout.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { defaultRegistryFile, hiddenProjectIds, isOwnFolder, listWorkspaces, pathKey, projectEntry, registeredRoots } from "../dashboard/registry.js";
import { isClaudeSpare } from "../root.js";

/** How many folders to look at at most, so a folder with thousands beside each other stays quick. */
const MAX_FOLDERS = 5_000;

/** The folders Claude Code keeps a record for in its own settings file. */
function claudeFolders(file: string): string[] {
  try {
    const { projects } = JSON.parse(readFileSync(file, "utf8")) as { projects?: unknown };
    return projects && typeof projects === "object" ? Object.keys(projects).filter((p) => isAbsolute(p)) : [];
  } catch {
    return [];
  }
}

function inside(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules").map((e) => join(dir, e.name));
  } catch {
    return [];
  }
}

const isRepo = (dir: string): boolean => statSync(join(dir, ".git"), { throwIfNoEntry: false })?.isDirectory() === true;

/** Every git project folder found, without the ones the Developer removed from the dashboard. */
export function projectFolders(registryFile = defaultRegistryFile(), claudeFile = join(homedir(), ".claude.json")): string[] {
  const known = [...registeredRoots(registryFile), ...claudeFolders(claudeFile)].map((p) => resolve(p)).filter((p) => !isClaudeSpare(p) && existsSync(p));
  const parents = new Map<string, string>();
  for (const dir of [...known.map((p) => dirname(p)), ...listWorkspaces(registryFile).flatMap((w) => [w.root, ...inside(w.root)])]) {
    if (dirname(dir) !== dir) parents.set(pathKey(dir), dir); // never a whole drive
  }
  const all = new Map<string, string>();
  for (const dir of [...known, ...[...parents.values()].flatMap(inside)]) {
    if (all.size >= MAX_FOLDERS) break;
    all.set(pathKey(dir), dir);
  }
  const hidden = hiddenProjectIds(registryFile);
  return [...all.values()].filter((dir) => isRepo(dir) && !isOwnFolder(dir, registryFile) && !hidden.has(projectEntry(dir).id));
}
