// The Android emulator for the apps video, driven with adb only (no real mouse or keyboard): start it with
// no window and the Desk QR code as a poster in its camera's virtual room, install the phone app, tap by
// the text on screen (uiautomator), type, and record the screen with the emulator's own screenrecord.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DEMO, computer, pause, repo } from "./demo.mjs";

const SDK = process.env.ANDROID_HOME || join(homedir(), "AppData", "Local", "Android", "Sdk");
const ADB = join(SDK, "platform-tools", "adb");
const EMULATOR = join(SDK, "emulator", "emulator");
export const AVD = process.env.DEMO_AVD || "Medium_Phone_API_37.0";
export const APP = "com.racstan.progressor";
/** The debug build (its WebView can be inspected): npx tauri android build --debug --apk --target x86_64 in apps/desktop. */
export const apk = () =>
  process.env.DEMO_APK || join(repo, "apps", "desktop", "src-tauri", "gen", "android", "app", "build", "outputs", "apk", "universal", "debug", "app-universal-debug.apk");
export const POSTER = join(DEMO, "desk-qr.png");

export const adb = (...args) => execFileSync(ADB, args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });

/** Draws the Desk dashboard's own sign-in QR code (from its /api/network) as a PNG for the camera poster. */
export async function makePoster() {
  const desk = computer("desk");
  const view = await (await fetch(`http://localhost:${desk.port}/api/network`)).json();
  if (!view.qr) throw new Error("The Desk dashboard shows no QR code: is it on the network (prepare.mjs) and serving?");
  const pw = process.env.PLAYWRIGHT_CORE ? pathToFileURL(process.env.PLAYWRIGHT_CORE).href : "playwright-core";
  const { chromium } = await import(pw);
  const browser = await chromium.launch({ executablePath: process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe" });
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  await page.setContent(`<body style="margin:0;background:#fff;display:grid;place-items:center;height:100vh"><div style="width:760px">${view.qr}</div></body>`);
  await page.screenshot({ path: POSTER });
  await browser.close();
  return view.link;
}

/** Starts the emulator with no window (unless one is running), and waits until it has booted. */
export async function startEmulator() {
  if (!adb("devices").includes("emulator-")) {
    if (!existsSync(POSTER)) throw new Error("Make the poster first (makePoster).");
    const child = spawn(
      EMULATOR,
      ["-avd", AVD, "-no-window", "-no-audio", "-no-boot-anim", "-no-snapshot-save", "-camera-back", "virtualscene", "-virtualscene-poster", `wall=${POSTER}`],
      { detached: true, stdio: "ignore", windowsHide: true },
    );
    child.unref();
  }
  adb("wait-for-device");
  for (let i = 0; i < 240; i++) {
    if (adb("shell", "getprop", "sys.boot_completed").trim() === "1") return;
    await pause(1000);
  }
  throw new Error("The emulator did not boot.");
}

/** Installs the phone app afresh (no computers remembered) and lets it reach the home network. */
export function installApp({ fresh = true } = {}) {
  if (fresh) {
    try {
      adb("uninstall", APP);
    } catch {
      // not installed yet
    }
  }
  adb("install", "-r", "-g", apk());
}

export const launch = () => adb("shell", "monkey", "-p", APP, "-c", "android.intent.category.LAUNCHER", "1");

/** The screen's elements (uiautomator), as { text, desc, id, x, y } with the centre of each. */
export function elements() {
  adb("shell", "uiautomator", "dump", "/sdcard/ui.xml");
  const xml = adb("shell", "cat", "/sdcard/ui.xml");
  return [...xml.matchAll(/<node [^>]*>/g)].map(([n]) => {
    const a = (k) => (n.match(new RegExp(`${k}="([^"]*)"`)) ?? [])[1] ?? "";
    const [x1, y1, x2, y2] = a("bounds").match(/\d+/g)?.map(Number) ?? [0, 0, 0, 0];
    return { text: a("text"), desc: a("content-desc"), id: a("resource-id"), cls: a("class"), x: (x1 + x2) >> 1, y: (y1 + y2) >> 1, left: x1, top: y1 };
  });
}

/** Waits for something with this text (or description, or "#id" for its element id) on screen, and returns it. */
export async function find(text, { timeoutMs = 20_000, exact = false } = {}) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const hit = elements().find((e) => (text.startsWith("#") ? e.id === text.slice(1) : false) || [e.text, e.desc].some((t) => (exact ? t === text : t.includes(text))));
    if (hit) return hit;
    if (Date.now() > end) throw new Error(`Not on the phone's screen: "${text}"`);
    await pause(400);
  }
}

export const tapAt = (x, y) => adb("shell", "input", "tap", String(x), String(y));
export async function tap(text, options) {
  const e = await find(text, options);
  tapAt(e.x, e.y);
  return e;
}
/** Types text into the focused field (spaces as %s, as adb wants). */
export const type = (text) => adb("shell", "input", "text", text.replace(/ /g, "%s").replace(/([&?;()<>|$'"])/g, "\\$1"));
export const key = (name) => adb("shell", "input", "keyevent", name);

/** Starts the emulator's own screen recording; stop() ends it and pulls the file. */
export function record(name, seconds = 60) {
  const remote = `/sdcard/${name}.mp4`;
  const child = spawn(ADB, ["shell", "screenrecord", "--bit-rate", "12000000", "--time-limit", String(seconds), remote], { stdio: "ignore" });
  return {
    async stop(to) {
      adb("shell", "pkill", "-INT", "screenrecord");
      await new Promise((r) => child.on("exit", r));
      await pause(800);
      adb("pull", remote, to);
      adb("shell", "rm", remote);
    },
  };
}

export const screenshot = (to) => writeFileSync(to, execFileSync(ADB, ["exec-out", "screencap", "-p"], { maxBuffer: 64 * 1024 * 1024 }));

/**
 * The page in the phone app's WebView (the debug build's DevTools, forwarded over adb to a port of this
 * computer), for finding where things are; taps still go through adb, so they look like a finger's.
 */
export async function phonePage(port, { timeoutMs = 20_000 } = {}) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const socket = (adb("shell", "cat", "/proc/net/unix").match(/webview_devtools_remote_\d+/) ?? [])[0];
    if (socket) {
      adb("forward", `tcp:${port}`, `localabstract:${socket}`);
      try {
        const pw = process.env.PLAYWRIGHT_CORE ? pathToFileURL(process.env.PLAYWRIGHT_CORE).href : "playwright-core";
        const { chromium } = await import(pw);
        const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
        const page = () => browser.contexts()[0].pages()[0];
        return { browser, page };
      } catch (e) {
        if (Date.now() > end) throw e;
      }
    }
    if (Date.now() > end) throw new Error("The phone app's WebView is not there (is the debug build installed and open?)");
    await pause(500);
  }
}

/** Taps an element of the phone's page (a Playwright locator) with adb, at its centre on the screen. */
export async function tapOn(page, locator, { dy = 0 } = {}) {
  await locator.first().waitFor({ timeout: 15_000 });
  await locator.first().scrollIntoViewIfNeeded();
  const box = await locator.first().boundingBox();
  const dpr = await page.evaluate(() => devicePixelRatio);
  const view = webViewOrigin();
  tapAt(view.left + Math.round((box.x + box.width / 2) * dpr), view.top + Math.round((box.y + box.height / 2 + dy) * dpr));
}

/** Where the WebView starts on the screen (below the status bar), read once. */
let origin;
export function webViewOrigin() {
  origin ??= elements().find((e) => e.cls === "android.webkit.WebView") ?? { left: 0, top: 0 };
  return origin;
}

/** Android's own circles where the screen is touched, so adb's taps show in the recording. */
export const showTaps = (on = true) => adb("shell", "settings", "put", "system", "show_touches", on ? "1" : "0");
