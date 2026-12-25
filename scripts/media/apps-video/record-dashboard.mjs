// Records the dashboard chapters of the newcomer video from Desk's demo dashboard, in headless Chrome:
// no window opens on any monitor and no real mouse or keyboard is used (a drawn pointer shows the clicks).
//   node scripts/media/apps-video/record-dashboard.mjs <take|all> [--dry]
// Takes: chats (a new chat picks up the plan; then Codex carries on and finishes), proof, detour, home,
// inbox. --dry runs each take without recording and saves a still at each mark instead.
// Needs: prepare.mjs, then serve.mjs desk --background; PLAYWRIGHT_CORE (see drive.mjs); Chrome.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DEMO, computer, here, pause, repo } from "./demo.mjs";
import { SEEN, clickOn, moveTo, overlay } from "./drive.mjs";

const want = process.argv[2] ?? "all";
const dry = process.argv.includes("--dry");
const desk = computer("desk");
const base = `http://localhost:${desk.port}/`;
const FFMPEG = process.env.FFMPEG || "C:/ffmpeg/bin/ffmpeg.exe";
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const out = join(repo, "videos", "working-files", "apps-video", "clips");
mkdirSync(out, { recursive: true });
const pw = process.env.PLAYWRIGHT_CORE ? pathToFileURL(process.env.PLAYWRIGHT_CORE).href : "playwright-core";
const act = (a) => execFileSync(process.execPath, [join(here, "act.mjs"), "desk", a], { stdio: "inherit" });
const W = 1280, H = 720, DPR = 1.5; // 1920 x 1080 frames

const projects = await (await fetch(`${base}api/projects`)).json();
const pid = (name) => projects.find((p) => p.name === name).id;
const goalUrl = (project, goal) => `${base}?project=${pid(project)}#/goal/${goal}`;

/** Every painted frame of the page with its time (DevTools screencast), made into a 30 fps MP4 at the end. */
async function capture(ctx, page, name) {
  const marks = {};
  const t0 = Date.now();
  const mark = async (m) => {
    marks[m] = +((Date.now() - t0) / 1000).toFixed(2);
    console.log(`[${name}] ${m} ${marks[m]}`);
    if (dry) await page.screenshot({ path: join(out, `${name}.dry-${m}.png`) });
  };
  if (dry) return { mark, stop: async () => undefined };
  const cdp = await ctx.newCDPSession(page);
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
  await cdp.send("Page.startScreencast", { format: "png", maxWidth: W * DPR, maxHeight: H * DPR });
  return {
    mark,
    async stop() {
      const end = Date.now() / 1000;
      await cdp.send("Page.stopScreencast").catch(() => undefined);
      if (!frames.length) throw new Error(`No frames recorded for ${name}`);
      const lines = ["ffconcat version 1.0"];
      frames.forEach((f, i) => {
        const from = i === 0 ? t0 / 1000 : f.t;
        const to = i + 1 < frames.length ? frames[i + 1].t : end;
        lines.push(`file '${f.file.replace(/\\/g, "/")}'`, `duration ${Math.max(0.001, to - from).toFixed(4)}`);
      });
      lines.push(`file '${frames.at(-1).file.replace(/\\/g, "/")}'`);
      writeFileSync(join(dir, "frames.txt"), lines.join("\n") + "\n");
      const file = join(out, `${name}.mp4`);
      execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", join(dir, "frames.txt"),
        "-vf", `fps=30,scale=${W * DPR}:${H * DPR}:flags=lanczos,format=yuv420p`, "-c:v", "libx264", "-preset", "medium", "-crf", "14", "-movflags", "+faststart", file]);
      writeFileSync(join(out, `${name}.events.json`), JSON.stringify(marks, null, 2));
      console.log(`[${name}] wrote ${file} (${frames.length} frames)`);
    },
  };
}

const takes = {
  // A new chat picks up the Meal planner exactly where the last one stopped; then a chat in Codex
  // carries on with the same plan and finishes it.
  async chats(ctx, page) {
    await page.goto(goalUrl("recipe-box", "meal-planner"));
    await page.getByText("Print the shopping list").first().waitFor();
    await pause(800);
    const rec = await capture(ctx, page, "dash-chats");
    await rec.mark("start");
    await pause(1500);
    act("claude");
    await page.getByText("Claude Code").first().waitFor({ timeout: 15_000 });
    await rec.mark("claude");
    await pause(3500);
    act("codex");
    await page.getByText("Codex").first().waitFor({ timeout: 15_000 });
    await rec.mark("codex");
    await pause(3000);
    act("done");
    await page.getByText("Finished", { exact: true }).first().waitFor({ timeout: 15_000 });
    await rec.mark("done");
    await pause(2500);
    await rec.stop();
  },
  // A finished Goal with its proof: the pull request and its checks, and each Task's commit and test run.
  async proof(ctx, page) {
    await page.goto(goalUrl("recipe-box", "save-favourite-recipes"));
    await page.getByText("Favourites page").first().waitFor();
    await pause(800);
    const rec = await capture(ctx, page, "dash-proof");
    await rec.mark("start");
    await pause(1000);
    const chip = await page.getByText("Checks passed").first().boundingBox();
    await moveTo(page, chip.x + 30, chip.y + chip.height / 2, 900);
    await rec.mark("checks");
    await pause(1500);
    await clickOn(page, page.getByText("Favourites page").first());
    await rec.mark("task");
    await pause(4000);
    await rec.stop();
  },
  // A Detour: the AI said why it left the Task.
  async detour(ctx, page) {
    await page.goto(goalUrl("garden-planner", "sowing-calendar"));
    await page.getByText("On a detour").first().waitFor();
    await pause(800);
    const rec = await capture(ctx, page, "dash-detour");
    await rec.mark("start");
    await pause(1000);
    const box = await page.getByText("On a detour").first().boundingBox();
    await moveTo(page, box.x + 60, box.y + 10, 900);
    await rec.mark("detour");
    await pause(2500);
    const row = await page.getByText("Detour: Fix the crash").first().boundingBox();
    await moveTo(page, row.x + 80, row.y + row.height / 2, 900);
    await rec.mark("row");
    await pause(2500);
    await rec.stop();
  },
  // Every project on one page.
  async home(ctx, page) {
    await page.goto(base);
    await page.getByText("Projects").first().waitFor();
    await pause(800);
    const rec = await capture(ctx, page, "dash-home");
    await rec.mark("start");
    await pause(1200);
    await page.mouse.wheel(0, 420);
    await rec.mark("projects");
    await pause(2500);
    const card = await page.getByText("garden-planner").last().boundingBox();
    await moveTo(page, card.x + 40, card.y + 10, 900);
    await pause(2500);
    await rec.stop();
  },
  // Only what truly needs you: the Inbox, and the one question in it.
  async inbox(ctx, page) {
    await page.goto(base);
    await page.getByText("Inbox").first().waitFor();
    await pause(800);
    const rec = await capture(ctx, page, "dash-inbox");
    await rec.mark("start");
    await pause(1200);
    await clickOn(page, page.locator("main").getByText("Dark mode").first());
    await page.getByText("Follow the phone").first().waitFor({ timeout: 10_000 });
    await rec.mark("question");
    await pause(4000);
    await rec.stop();
  },
};

const { chromium } = await import(pw);
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
// chats last: it moves the Meal planner on (prepare.mjs again before another run)
const order = ["home", "inbox", "proof", "detour", "chats"];
for (const name of want === "all" ? order : [want]) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
  await ctx.addInitScript((seen) => {
    for (const [k, v] of Object.entries(seen)) localStorage.setItem(k, v);
  }, SEEN);
  await ctx.addInitScript(overlay);
  const page = await ctx.newPage();
  await takes[name](ctx, page);
  await ctx.close();
}
await browser.close();
