// Where Progressor's own files are. dist/cli.js is a bundle whose parts sit in dist/chunks/ (build-server.mjs),
// while the library and the tests run the files one by one (dist/ or src/), so paths are found from the
// package folder rather than from each file's own place.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The package folder: the nearest folder above this file with a package.json. */
export const PACKAGE_ROOT: string = (() => {
  const start = dirname(fileURLToPath(import.meta.url));
  for (let dir = start; ; ) {
    if (existsSync(join(dir, "package.json"))) return dir;
    const up = dirname(dir);
    if (up === dir) return dirname(start);
    dir = up;
  }
})();

/** This Progressor's version. */
export const VERSION: string = JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8")).version;

/** The command line program, which background processes are started with. */
export const CLI_PATH: string = join(PACKAGE_ROOT, "dist", "cli.js");

/** The built dashboard page. */
export const UI_DIR: string = join(PACKAGE_ROOT, "dist", "ui") + (process.platform === "win32" ? "\\" : "/");
