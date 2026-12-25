// Records the desktop app's clips for the apps video. No real mouse or keyboard is used: the demo app
// (build-app.mjs) is driven through WebView2's DevTools port (drive.mjs), its window is closed with a
// window message, and ffmpeg records that one window only (Windows Graphics Capture, gfxcapture), so
// nothing else on the screen and no real pointer is ever in the picture.
//   node scripts/media/apps-video/record-desktop.mjs <clip> [--dry]
// Clips: warm (once after prepare: the demo profile skips the tour, uses Light, has pop-ups on),
// desktop-open, desktop-tray, pairing-desktop. --dry runs every action without recording.
// Needs: npm run build, prepare.mjs, build-app.mjs, PLAYWRIGHT_CORE (see drive.mjs). Writes
// videos/working-files/apps-video/clips/<clip>.mp4 (1600 x 900, 30 fps).
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";
import { DEMO, computer, here, pause, repo, timeline } from "./demo.mjs";
import { SEEN, clickOn, connect, dashboardPage } from "./drive.mjs";

const clip = process.argv[2];
const dry = process.argv.includes("--dry");
const desk = computer("desk");
const chapter = timeline.chapters.find((c) => c.clip === clip) ?? {};
const EXE = join(repo, "apps", "desktop", "src-tauri", "target", "debug", "progressor-desktop-demo.exe");
const FFMPEG = process.env.FFMPEG || "C:/ffmpeg/bin/ffmpeg.exe";
const out = join(repo, "videos", "working-files", "apps-video", "clips");
mkdirSync(out, { recursive: true });

const answers = (port) =>
  new Promise((r) => {
    const s = createConnection({ host: "127.0.0.1", port }, () => (s.end(), r(true)));
    s.on("error", () => r(false));
  });
const node = (script, ...args) => execFileSync(process.execPath, [join(here, script), ...args], { stdio: "inherit" });
const win = (what, pid) =>
  execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(here, "win.ps1"), what, String(pid)], { encoding: "utf8" }).trim();
const log = (...a) => console.log(`[${clip}${dry ? " dry" : ""}]`, ...a);

/** Starts the demo app with its own WebView2 profile and DevTools port: both only in its own environment. */
async function launchApp() {
  // the size and place it was left at last time are forgotten, so every take starts the same
  for (const dir of [process.env.APPDATA, process.env.LOCALAPPDATA]) rmSync(join(dir, "com.racstan.progressor.demo", ".window-state.json"), { force: true });
  const app = spawn(EXE, [], {
    detached: true,
    stdio: "ignore",
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${timeline.ports.devtools}`,
      WEBVIEW2_USER_DATA_FOLDER: join(DEMO, "app-profile"),
    },
  });
  app.unref();
  for (let i = 0; i < 100; i++) {
    // made hidden and unfocused; shown only on the small monitor, never activated
    const hwnd = win("show", app.pid);
    if (hwnd !== "0") return { pid: app.pid, hwnd };
    await pause(100);
  }
  throw new Error("The demo app's window did not show.");
}
/** Quits the demo app: every copy of the demo build (its own exe name, never the real app). */
function quitApp(app) {
  try {
    process.kill(app.pid);
  } catch {
    // already gone
  }
  try {
    execFileSync("taskkill", ["/IM", "progressor-desktop-demo.exe", "/F"], { stdio: "ignore" });
  } catch {
    // none left
  }
}

/**
 * Records what the app's window shows: its page, through DevTools' screencast, laid out at 1280 x 720 and
 * drawn at 1.25 (1600 x 900), every painted frame with its time. The window itself may open on any
 * monitor at any size; the picture is the same. (The window frame is drawn in the video.)
 */
async function capture(context, page, name) {
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1.25, mobile: false });
  if (dry) return { t0: Date.now(), stop: async () => log("(no capture)") };
  const dir = join(DEMO, `frames-${name}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const frames = [];
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const file = join(dir, `${String(frames.length).padStart(6, "0")}.png`);
    writeFileSync(file, Buffer.from(data, "base64"));
    frames.push({ file, t: metadata.timestamp });
    void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
  });
  await cdp.send("Page.startScreencast", { format: "png", maxWidth: 1600, maxHeight: 900 });
  const t0 = Date.now();
  return {
    t0,
    async stop() {
      const end = Date.now();
      await cdp.send("Page.stopScreencast").catch(() => undefined);
      if (!frames.length) throw new Error(`No frames recorded for ${name}`);
      // each frame lasts until the next; the first starts at t0, the last runs to the end
      const first = t0 / 1000;
      const lines = ["ffconcat version 1.0"];
      frames.forEach((f, i) => {
        const from = i === 0 ? first : f.t;
        const to = i + 1 < frames.length ? frames[i + 1].t : end / 1000;
        lines.push(`file '${f.file.replace(/\\/g, "/")}'`, `duration ${Math.max(0.001, to - from).toFixed(4)}`);
      });
      lines.push(`file '${frames.at(-1).file.replace(/\\/g, "/")}'`);
      writeFileSync(join(dir, "frames.txt"), lines.join("\n") + "\n");
      const file = join(out, `${name}.mp4`);
      execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", join(dir, "frames.txt"),
        "-vf", "fps=30,scale=1600:900:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "14", "-movflags", "+faststart", file]);
      writeFileSync(join(out, `${name}.events.json`), JSON.stringify(marks, null, 2));
      log("wrote", file, `(${frames.length} frames)`);
    },
  };
}
const marks = {};
const mark = (rec, name) => {
  marks[name] = +((Date.now() - rec.t0) / 1000).toFixed(2);
  log(name, marks[name]);
};

/** Waits until a cue's time (seconds from t0). */
const cue = async (t0, s) => {
  const wait = t0 + s * 1000 - Date.now();
  if (wait > 0) await pause(wait);
};

async function stopDesk() {
  if (!(await answers(desk.port))) return;
  node("act.mjs", "desk", "stop");
  for (let i = 0; i < 50 && (await answers(desk.port)); i++) await pause(200);
}
async function startDesk() {
  node("serve.mjs", "desk", "--background");
}

const clips = {
  // Once after prepare: the demo profile's dashboard page skips the tour and What's new, uses Light and has pop-ups on.
  async warm() {
    await startDesk();
    const app = await launchApp();
    const ctx = await connect(timeline.ports.devtools);
    const page = await dashboardPage(ctx);
    await page.evaluate((seen) => Object.entries(seen).forEach(([k, v]) => localStorage.setItem(k, v)), SEEN);
    await page.reload();
    await pause(1500);
    log("demo profile ready:", await page.title());
    await ctx.browser.close();
    quitApp(app);
  },

  // Open Progressor: the app starts the dashboard by itself, then the Recipe box project is opened.
  async "desktop-open"() {
    const c = chapter.cues ?? { open_project: 5.5 };
    await stopDesk();
    const app = await launchApp();
    const ctx = await connect(timeline.ports.devtools);
    while (!ctx.context.pages().length) await pause(50);
    const rec = await capture(ctx.context, ctx.context.pages()[0], clip);
    mark(rec, "launch");
    const page = await dashboardPage(ctx);
    mark(rec, "dashboard");
    await cue(rec.t0, c.open_project - 1);
    await clickOn(page, page.locator(".project-card", { hasText: "recipe-box" }));
    mark(rec, "open_project");
    await cue(rec.t0, chapter.length ?? 9);
    await rec.stop();
    await ctx.browser.close();
    quitApp(app);
  },

  // Close the window: it hides, the app stays in the tray; then the AI finishes a Goal (the pop-up is
  // drawn in the video, as Windows names an app that is not installed "Windows PowerShell").
  async "desktop-tray"() {
    const c = chapter.cues ?? { close: 3 };
    await startDesk();
    const app = await launchApp();
    const ctx = await connect(timeline.ports.devtools);
    const page = await dashboardPage(ctx);
    const rec = await capture(ctx.context, page, clip);
    await page.locator(".project-card", { hasText: "recipe-box" }).first().click();
    await pause(1500);
    mark(rec, "project");
    await cue(rec.t0, c.close + 1.5);
    mark(rec, "close");
    win("close", app.pid);
    await pause(500);
    if (win("find", app.pid) !== "0") throw new Error("The window did not hide when closed.");
    log("window hidden, app still running:", !!(await page.title()));
    await rec.stop();
    // the notification: the AI finishes the Meal planner Goal; the page in the hidden window makes the pop-up
    await page.evaluate(() => {
      window.__demoNotes = [];
      // recorded, not sent: a real Windows pop-up would show on the main monitor (the video draws it)
      window.Notification = class {
        static permission = "granted";
        static requestPermission() {
          return Promise.resolve("granted");
        }
        constructor(title, options) {
          window.__demoNotes.push({ title, body: options?.body });
        }
        close() {}
        addEventListener() {}
        removeEventListener() {}
      };
    });
    node("act.mjs", "desk", "finish");
    await page.waitForFunction(() => window.__demoNotes.length > 0, null, { timeout: 15_000 });
    log("pop-up sent:", JSON.stringify(await page.evaluate(() => window.__demoNotes)));
    await ctx.browser.close();
    quitApp(app);
  },

  // Settings › Phone and network on the computer: the QR code the phone scans.
  async "pairing-desktop"() {
    await startDesk();
    const app = await launchApp();
    const ctx = await connect(timeline.ports.devtools);
    const page = await dashboardPage(ctx);
    const rec = await capture(ctx.context, page, clip);
    await pause(1000);
    mark(rec, "home");
    await clickOn(page, page.locator(".side-link", { hasText: "Settings" }));
    mark(rec, "settings");
    await pause(1200);
    await clickOn(page, page.getByRole("button", { name: /Phone and network/ }).or(page.getByRole("link", { name: /Phone and network/ })));
    await page.locator(".network-qr").first().waitFor({ timeout: 10_000 });
    mark(rec, "qr");
    await cue(rec.t0, 10);
    await rec.stop();
    await ctx.browser.close();
    quitApp(app);
  },
};

if (!clips[clip]) throw new Error(`Clip: ${Object.keys(clips).join(", ")}`);
rmSync(join(out, `${clip}.check.png`), { force: true });
await clips[clip]();
log("done");
process.exit(0);
