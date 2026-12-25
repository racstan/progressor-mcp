// Two short takes of the demo dashboard on a phone-sized and a tablet-sized screen ("The dashboard on your phone" and "any screen at
// home" scenes of the long video), written as videos/working-files/long-video/phone.mp4 and tablet.mp4. Headless, made-up data.
//   node scripts/media/long-video/record-small.mjs        (the demo Desk dashboard must be running: serve.mjs desk --background)
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { encodeFrames, framesShown } from "./frames.mjs";
import { SEEN, overlay } from "../apps-video/drive.mjs";
import { MEDIA, computer, pause } from "../apps-video/demo.mjs";

const desk = computer("desk");
const out = join(MEDIA, "long-video");
const pw = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(process.env.PLAYWRIGHT_CORE).href : "playwright-core");
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";

async function take(name, view, dsf, steps) {
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: [`--force-device-scale-factor=${dsf}`] });
  const ctx = await browser.newContext({ viewport: view, isMobile: view.width < 600, hasTouch: view.width < 900 });
  await ctx.addInitScript((seen) => {
    for (const [k, v] of Object.entries(seen)) localStorage.setItem(k, v);
  }, SEEN);
  await ctx.addInitScript(overlay);
  const page = await ctx.newPage();
  const dir = join(out, `frames-${name}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const frames = [];
  let done = false;
  const cdp = await ctx.newCDPSession(page);
  cdp.on("Page.screencastFrame", ({ data, sessionId }) => {
    if (done) return; // a late one, after the take
    const file = join(dir, `${String(frames.length).padStart(5, "0")}.jpg`);
    frames.push({ t: Date.now() / 1000, file });
    writeFileSync(file, Buffer.from(data, "base64"));
    void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
  });
  await page.goto(`http://localhost:${desk.port}/`);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 88, maxWidth: Math.round(view.width * dsf), maxHeight: Math.round(view.height * dsf), everyNthFrame: 1 });
  await steps(page);
  await cdp.send("Page.stopScreencast");
  done = true;
  // the last picture stays: the scenes these are in last 8 seconds
  await encodeFrames(framesShown(frames, frames[0].t, frames.at(-1).t + 4), join(out, `${name}.mp4`), { crf: 18 });
  rmSync(dir, { recursive: true, force: true });
  await browser.close();
  console.log(`${name}.mp4: ${frames.length} frames`);
}

await take("phone", { width: 390, height: 844 }, 2, async (page) => {
  await page.getByText("Inbox").first().waitFor();
  await pause(1500);
  await page.mouse.wheel(0, 420);
  await pause(1800);
  await page.mouse.wheel(0, 420);
  await pause(1800);
  await page.mouse.wheel(0, -900);
  await pause(1200);
});
await take("tablet", { width: 1024, height: 724 }, 1.5, async (page) => {
  await page.getByText("Inbox").first().waitFor();
  await pause(1800);
  await page.mouse.wheel(0, 360);
  await pause(2200);
  await page.mouse.wheel(0, -360);
  await pause(1500);
});
process.exit(0);
