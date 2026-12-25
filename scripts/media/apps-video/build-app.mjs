// Builds a demo copy of the desktop app for the apps video, so the Developer's real dashboard on 4747 is
// never stopped or shown. The shipped code is not changed: apps/desktop is copied to the throwaway set-up
// (%TEMP%\progressor-demo\app-src) and the copy is patched to
//   - open the Desk demo dashboard's port instead of 4747 (lib.rs, start.rs, notify.js, capabilities),
//   - start that dashboard with serve.mjs when it does not answer (the "starts by itself" moment),
//   - use its own identifier (com.racstan.progressor.demo), so its window size and data stay apart,
//   - open hidden and unfocused, with no remembered size or place (win.ps1 show places it on the small monitor),
//   - build as progressor-desktop-demo.exe, next to the real build's files in the same Cargo target folder
//     (so the dependencies are not compiled again).
//   node scripts/media/apps-video/build-app.mjs
// Prints the path of the built program.
import { execFileSync } from "node:child_process";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEMO, here, repo, timeline } from "./demo.mjs";

const from = join(repo, "apps", "desktop");
const to = join(DEMO, "app-src");
const port = String(timeline.ports.desk);
rmSync(to, { recursive: true, force: true });
cpSync(join(from, "ui"), join(to, "ui"), { recursive: true });
cpSync(join(from, "src-tauri"), join(to, "src-tauri"), {
  recursive: true,
  filter: (p) => !/[\\/]src-tauri[\\/](target|gen)([\\/]|$)/.test(p),
});

const src = join(to, "src-tauri");
function patch(file, pairs) {
  const path = join(src, file);
  let text = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  for (const [a, b] of pairs) {
    if (!text.includes(a)) throw new Error(`${file}: "${a}" not found; the desktop app changed, update build-app.mjs`);
    text = text.split(a).join(b);
  }
  writeFileSync(path, text);
}

const serve = join(here, "serve.mjs").replace(/\\/g, "\\\\");
patch("Cargo.toml", [
  ['name = "progressor-desktop"', 'name = "progressor-desktop-demo"'],
  ['name = "progressor_desktop_lib"', 'name = "progressor_desktop_demo_lib"'],
]);
patch("src/main.rs", [["progressor_desktop_lib", "progressor_desktop_demo_lib"]]);
patch("src/lib.rs", [
  ['"http://localhost:4747"', `"http://localhost:${port}"`],
  // no remembered size or place: every take opens the same. The window starts hidden and unfocused
  // (tauri.conf.json below); win.ps1 show puts it on the small recording monitor without activating it.
  [".plugin(tauri_plugin_window_state::Builder::default().build())", ""],
]);
patch("capabilities/dashboard.json", [
  ["http://localhost:4747/*", `http://localhost:${port}/*`],
  ["http://127.0.0.1:4747/*", `http://127.0.0.1:${port}/*`],
]);
patch("src/notify.js", [['"http://localhost:4747"', `"http://localhost:${port}"`]]);
patch("src/start.rs", [
  ["pub const PORT: u16 = 4747;", `pub const PORT: u16 = ${port};`],
  [
    'vec![\n        vec!["progressor-mcp", "start", "--background"],\n        vec!["npx", "-y", "progressor-mcp", "start", "--background"],\n    ]',
    `vec![vec!["node", "${serve}", "desk", "--background"]]`,
  ],
]);
const version = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")).version;
patch("tauri.conf.json", [
  ['"version": "../../../package.json"', `"version": "${version}"`],
  ['"identifier": "com.racstan.progressor"', '"identifier": "com.racstan.progressor.demo"'],
  // 1280 x 720 at the 125 % display scale is 1600 x 900 captured pixels, the footage size in the video
  ['"height": 820', '"height": 720,\n        "visible": false,\n        "focus": false'],
]);

const target = join(from, "src-tauri", "target");
execFileSync("cargo", ["build", "--features", "tauri/custom-protocol", "--manifest-path", join(src, "Cargo.toml")], {
  stdio: "inherit",
  env: { ...process.env, CARGO_TARGET_DIR: target },
});
console.log(join(target, "debug", "progressor-desktop-demo.exe"));
