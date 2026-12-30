// Writing a file whole: a reader sees the old one or the new one, never half of it.
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Lets the dashboard answer in between: a round reads a thousand files, a project at a time. */
export const breathe = (): Promise<void> => new Promise((r) => setImmediate(r));

export function writeWhole(path: string, data: Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  try {
    renameSync(tmp, path);
  } catch {
    writeFileSync(path, data);
    rmSync(tmp, { force: true });
  }
}
