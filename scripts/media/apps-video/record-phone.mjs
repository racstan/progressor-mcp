// Records the phone app's clips for the apps video on the Android emulator, with no window on the desktop
// and no real mouse or keyboard: adb taps and types (Android's own circles show each tap), the debug build's
// WebView DevTools only say where things are, and the emulator's own screenrecord films the screen.
//   node scripts/media/apps-video/record-phone.mjs <clip> [--dry]
// Clips, in this order after prepare.mjs (the desktop clips may come first):
//   warm               install the app afresh; pair both computers once so their pages skip the tour,
//                      then forget Desk, so the pairing clip adds it as new
//   pairing            add Desk by its sign-in link and open its dashboard
//   phone-dashboard    the Desk dashboard; switch to Laptop; the AI moves on to the next Task there
//   phone-unreachable  Laptop goes to sleep: the can't-reach screen; it wakes and the phone reconnects
// Writes videos/working-files/apps-video/clips/<clip>.mp4 (1080 x 2400) and <clip>.events.json (seconds from the start).
// Needs: the debug APK (DEMO_APK, or the default debug build path), PLAYWRIGHT_CORE (see drive.mjs).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { computer, here, pause, repo, timeline } from "./demo.mjs";
import * as phone from "./phone.mjs";

const clip = process.argv[2];
const dry = process.argv.includes("--dry");
const out = join(repo, "videos", "working-files", "apps-video", "clips");
mkdirSync(out, { recursive: true });
const PORT = timeline.ports.phone_devtools;
const FFMPEG = process.env.FFMPEG || "C:/ffmpeg/bin/ffmpeg.exe";
const log = (...a) => console.log(`[${clip}${dry ? " dry" : ""}]`, ...a);
const node = (script, ...args) => execFileSync(process.execPath, [join(here, script), ...args], { stdio: "inherit" });
const link = async (name) => (await (await fetch(`http://localhost:${computer(name).port}/api/network`)).json()).link;

/** The page in the app now (its own list of computers, or a computer's dashboard). */
let browser;
async function page() {
  await browser?.close().catch(() => {});
  ({ browser } = await phone.phonePage(PORT));
  for (let i = 0; i < 40; i++) {
    const p = browser.contexts()[0]?.pages()[0];
    if (p) return p;
    await pause(250);
  }
  throw new Error("No page in the phone app.");
}
const waitForUrl = async (re, timeoutMs = 20_000) => {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const p = await page();
    if (re.test(p.url())) {
      await p.waitForLoadState("domcontentloaded");
      return p;
    }
    if (Date.now() > end) throw new Error(`The phone never opened ${re}`);
    await pause(500);
  }
};

/** Starts the screen recording (unless --dry); events are noted in seconds from its start. */
function recording() {
  const t0 = Date.now();
  const events = {};
  const rec = dry ? undefined : phone.record(clip, 170);
  return {
    t0,
    mark(name) {
      events[name] = +((Date.now() - t0) / 1000).toFixed(2);
      log(name, events[name]);
    },
    async stop() {
      const length = (Date.now() - t0) / 1000;
      if (rec) {
        // screenrecord writes frames only when the screen changes: made a steady 30 fps, as long as the take
        const raw = join(out, `${clip}.raw.mp4`);
        await rec.stop(raw);
        execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", raw, "-vf", `fps=30,tpad=stop_mode=clone:stop_duration=${length.toFixed(2)}`,
          "-t", length.toFixed(2), "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(out, `${clip}.mp4`)]);
      }
      writeFileSync(join(out, `${clip}.events.json`), JSON.stringify(events, null, 2));
    },
  };
}

/** Adds a computer from its sign-in link, as a person pastes it, and waits for its dashboard. */
async function addComputer(name, p) {
  await phone.tapOn(p, p.locator("#link"));
  phone.type(await link(name));
  await phone.tapOn(p, p.locator("#name"));
  phone.type(computer(name).name);
  phone.key("KEYCODE_BACK"); // the keyboard away, so Connect shows
  await pause(600);
  await phone.tapOn(p, p.locator("#add"));
}
async function skipTour() {
  const p = await page();
  const never = p.getByText(/show again/i);
  await never.first().waitFor({ timeout: 15_000 });
  await phone.tapOn(p, never);
  await pause(300);
  await phone.tapOn(p, p.getByRole("button", { name: /close/i }));
}
/** The app's list of computers, from a dashboard (the ⇄ button) or wherever it is. */
async function computersList() {
  const p = await page();
  const sw = p.locator("#progressor-computers");
  if (await sw.count()) await phone.tapOn(p, sw);
  return waitForUrl(/phone\.html/);
}

/** Forgets Desk on the phone (its page keeps its sign-in and "no tour"), so the pairing clip adds it as new. */
async function forgetDesk() {
  const p = await computersList();
  const card = p.locator(".card.row", { hasText: "Desk" });
  if (await card.count()) {
    await phone.tapOn(p, card.getByRole("button", { name: "Remove" }));
    await pause(300);
    await phone.tapOn(p, card.getByRole("button", { name: /Remove it/ }));
    await pause(500);
  }
  return p;
}

const clips = {
  async warm() {
    node("serve.mjs", "desk", "--background");
    node("serve.mjs", "laptop", "--background");
    phone.installApp({ fresh: true });
    phone.showTaps(true);
    phone.launch();
    for (const name of ["desk", "laptop"]) {
      await addComputer(name, await waitForUrl(/phone\.html/));
      await waitForUrl(new RegExp(`:${computer(name).port}/`));
      await skipTour();
      await computersList();
    }
    const p = await forgetDesk();
    log("phone ready:", await p.locator(".card.row .name").allTextContents());
  },

  async pairing() {
    const c = timeline.chapters.find((x) => x.id === "pairing")?.cues ?? {};
    const p = await forgetDesk();
    const rec = recording();
    await pause(1500);
    rec.mark("list");
    await addComputer("desk", p);
    rec.mark("connect");
    const desk = await waitForUrl(new RegExp(`:${computer("desk").port}/`));
    rec.mark("connected");
    // the first visit loads the whole page over the network: wait until Home shows what is there
    await desk.getByText("This week").first().waitFor({ timeout: 30_000 });
    rec.mark("loaded");
    await pause(3000);
    await rec.stop();
    log("timeline cue for connected:", c.connected);
  },

  async "phone-dashboard"() {
    let p = await waitForUrl(new RegExp(`:${computer("desk").port}/`));
    const rec = recording();
    await pause(2500);
    rec.mark("dashboard");
    // a look further down the Home page: what the AI is doing and this week
    phone.adb("shell", "input", "swipe", "540", "1700", "540", "1000", "700");
    await pause(2000);
    rec.mark("scroll");
    phone.adb("shell", "input", "swipe", "540", "1000", "540", "1700", "500");
    await pause(1500);
    await phone.tapOn(p, p.locator("#progressor-computers"));
    rec.mark("switch");
    p = await waitForUrl(/phone\.html/);
    await pause(1500);
    rec.mark("computers");
    await phone.tapOn(p, p.locator(".card.row", { hasText: "Laptop" }).getByRole("button", { name: "Open" }));
    await waitForUrl(new RegExp(`:${computer("laptop").port}/`));
    rec.mark("laptop");
    await pause(3000);
    node("act.mjs", "laptop", "progress");
    rec.mark("progress");
    await pause(4000);
    await rec.stop();
  },

  async "phone-unreachable"() {
    await waitForUrl(new RegExp(`:${computer("laptop").port}/`));
    const rec = recording();
    await pause(2000);
    node("act.mjs", "laptop", "stop");
    rec.mark("sleep");
    // the dashboard checks every 10 s; after three misses the app's own screen takes over
    const lost = Date.now() + 60_000;
    while (!/phone\.html/.test((await page()).url())) {
      if (Date.now() > lost) throw new Error("The phone never noticed the computer was gone.");
      await pause(500);
    }
    rec.mark("lost");
    await pause(7000);
    node("serve.mjs", "laptop", "--background");
    rec.mark("wake");
    await waitForUrl(new RegExp(`:${computer("laptop").port}/`), 30_000);
    rec.mark("back");
    await pause(4000);
    await rec.stop();
  },
};

if (!clips[clip]) throw new Error(`Clip: ${Object.keys(clips).join(", ")}`);
await clips[clip]();
await browser?.close().catch(() => {});
log("done");
process.exit(0);
