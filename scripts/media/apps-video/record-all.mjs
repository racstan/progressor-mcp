// Records every clip of the apps video in order, from a fresh throwaway set-up. Sends no real mouse or
// keyboard input: the demo desktop app is driven over its DevTools port and only its window is recorded;
// the phone is the Android emulator with no window, driven with adb.
//   npm run build && node scripts/media/apps-video/record-all.mjs [--dry] [--from <step>]
// Needs the demo app (build-app.mjs), the debug APK (see phone.mjs), PLAYWRIGHT_CORE (see drive.mjs).
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { here } from "./demo.mjs";

const dry = process.argv.includes("--dry") ? ["--dry"] : [];
const from = process.argv.includes("--from") ? process.argv[process.argv.indexOf("--from") + 1] : undefined;
const steps = [
  ["prepare", "prepare.mjs"],
  ["poster", "phone-start.mjs"],
  ["warm-desktop", "record-desktop.mjs", "warm"],
  ["warm-phone", "record-phone.mjs", "warm"],
  ["desktop-open", "record-desktop.mjs", "desktop-open", ...dry],
  ["desktop-tray", "record-desktop.mjs", "desktop-tray", ...dry],
  ["pairing-desktop", "record-desktop.mjs", "pairing-desktop", ...dry],
  ["pairing", "record-phone.mjs", "pairing", ...dry],
  ["phone-dashboard", "record-phone.mjs", "phone-dashboard", ...dry],
  ["phone-unreachable", "record-phone.mjs", "phone-unreachable", ...dry],
];
let on = !from;
for (const [name, script, ...args] of steps) {
  on ||= name === from;
  if (!on) continue;
  console.log(`\n=== ${name}`);
  execFileSync(process.execPath, [join(here, script), ...args], { stdio: "inherit" });
}
console.log("\nAll clips recorded in videos/working-files/apps-video/clips.");
