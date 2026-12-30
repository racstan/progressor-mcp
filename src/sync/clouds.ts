// The folders on this computer that a cloud app keeps the same elsewhere, to offer for plan sync.
// Only looks at whether they are there; Progressor talks to none of these apps.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { FOLDER_NAME, isPlansFolder } from "./folder.js";

export interface CloudFolder {
  /** The app, such as "Dropbox". */
  name: string;
  path: string;
  /** It already holds a plans folder, made here or on another computer. */
  used: boolean;
}

const isDir = (dir: string): boolean => {
  try {
    return statSync(dir).isDirectory();
  } catch {
    return false;
  }
};
const inside = (dir: string): string[] => {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
};

/** Where Dropbox says its folders are. */
function dropbox(file: string): string[] {
  try {
    const info = JSON.parse(readFileSync(file, "utf8")) as Record<string, { path?: unknown } | null>;
    return Object.values(info).flatMap((a) => (typeof a?.path === "string" ? [a.path] : []));
  } catch {
    return [];
  }
}

export function cloudFolders(home = homedir(), env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): CloudFolder[] {
  const found: [string, string][] = [];
  const add = (name: string, ...paths: (string | undefined)[]) => paths.forEach((p) => p && found.push([name, p]));
  add("Dropbox", ...[join(home, ".dropbox"), ...[env.APPDATA, env.LOCALAPPDATA].flatMap((d) => (d ? [join(d, "Dropbox")] : []))].flatMap((d) => dropbox(join(d, "info.json"))), join(home, "Dropbox"));
  add("OneDrive", env.OneDriveConsumer, env.OneDriveCommercial, env.OneDrive, join(home, "OneDrive"));
  add("MEGA", join(home, "MEGA"), join(home, "MEGAsync"), join(home, "Documents", "MEGA"));
  add("Proton Drive", ...inside(join(home, "Proton Drive")).map((account) => join(home, "Proton Drive", account, "My files")));
  add("Google Drive", join(home, "Google Drive", "My Drive"), join(home, "My Drive"), ...(platform === "win32" && home === homedir() ? ["G:\\My Drive"] : []));
  add("Nextcloud", join(home, "Nextcloud"));
  add("Syncthing", join(home, "Sync"));
  add("iCloud Drive", join(home, "iCloudDrive"), join(home, "Library", "Mobile Documents", "com~apple~CloudDocs"));
  const mac = join(home, "Library", "CloudStorage");
  for (const dir of platform === "darwin" ? inside(mac) : []) {
    if (dir.startsWith("GoogleDrive")) add("Google Drive", join(mac, dir, "My Drive"));
    else if (dir.startsWith("ProtonDrive")) add("Proton Drive", join(mac, dir));
    else if (/^(Dropbox|OneDrive)/.test(dir)) add(dir.startsWith("D") ? "Dropbox" : "OneDrive", join(mac, dir));
  }
  const seen = new Set<string>();
  const out: CloudFolder[] = [];
  for (const [name, p] of found) {
    const path = resolve(p);
    const id = platform === "win32" ? path.toLowerCase() : path;
    if (seen.has(id) || !isDir(path)) continue;
    seen.add(id);
    out.push({ name, path, used: isPlansFolder(join(path, FOLDER_NAME)) });
  }
  return out;
}
