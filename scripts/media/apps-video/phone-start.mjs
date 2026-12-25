// Starts the demo dashboards and the Android emulator (no window) with the Desk QR code as its camera's
// poster, and installs the phone app's debug build.
//   node scripts/media/apps-video/phone-start.mjs
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { here } from "./demo.mjs";
import { installApp, makePoster, showTaps, startEmulator } from "./phone.mjs";

for (const c of ["desk", "laptop"]) execFileSync(process.execPath, [join(here, "serve.mjs"), c, "--background"], { stdio: "inherit" });
await makePoster();
await startEmulator();
installApp({ fresh: true });
showTaps(true);
console.log("Emulator ready with the phone app.");
