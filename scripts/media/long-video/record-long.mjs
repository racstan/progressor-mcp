// Records the long video's dashboard parts in ONE take, on the demo Desk computer (made-up projects only).
//   node scripts/media/long-video/record-long.mjs --dry     headless: one screenshot per part into videos/working-files/long-video/dry/
//   node scripts/media/long-video/record-long.mjs --live    a real Chrome window, full screen on the main monitor, for Recordly to record
// Needs: prepare.mjs, then serve.mjs desk --background (with PROGRESSOR_USAGE_LOGS, see run-long.md); the dashboard runs on
// the demo port (never 4747). The page is driven over DevTools: a drawn pointer glides to each thing before it is
// clicked, so nothing uses the real mouse. It writes parts.json: each part's start and end (seconds after the sync
// flash) and the box to zoom to, which make-long.mjs uses to cut the one recording into parts and frame them.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { encodeFrames, framesShown, writeList } from "./frames.mjs";
import { clickOn, moveTo, overlay, SEEN } from "../apps-video/drive.mjs";
import { MEDIA, computer, pause, repo } from "../apps-video/demo.mjs";

const nameArg = process.argv.indexOf("--name");
const take = nameArg > 0 ? process.argv[nameArg + 1] : "";
const live = process.argv.includes("--live");
const capture = process.argv.includes("--capture"); // headless, with the page screencast written as footage.mp4 (the fallback to Recordly)
const onlyArg = process.argv.indexOf("--only");
const only = onlyArg > 0 ? new Set(process.argv[onlyArg + 1].split(",")) : undefined;
const desk = computer("desk");
// An ID ends in a hash of the project's path, so it differs wherever the set-up is made: read from its own project list.
const demoIds = [...readFileSync(desk.registryFile, "utf8").matchAll(/"id":\s*"([^"]+)"/g)].map((m) => m[1]);
const idOf = (name) => demoIds.find((id) => id.replace(/-[0-9a-f]+$/, "") === name) ?? (() => { throw new Error(`No ${name} in ${desk.registryFile}: run prepare.mjs first.`); })();
const PROJECT = idOf("recipe-box");
const GARDEN = idOf("garden-planner");
const base = `http://localhost:${desk.port}`;
const out = join(MEDIA, "long-video");
mkdirSync(join(out, "dry"), { recursive: true });

// --- the AI side: this process plays the AI, in the demo Desk's home folder ------------------------------
const realHome = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME };
const demoEnv = () => ((process.env.USERPROFILE = process.env.HOME = desk.home), (process.env.PROGRESSOR_REGISTRY = desk.registryFile));
demoEnv();
const dist = (p) => import(pathToFileURL(join(repo, "dist", p)).href);
const { Project } = await dist("project.js");
const ai = (folder) => new Project({ root: join(desk.projectsDir, folder), session: { id: `rec-${folder}`, pid: process.pid, host: "desk" } });

const pw = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(process.env.PLAYWRIGHT_CORE).href : "playwright-core");
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const DSF = 1.6;
Object.assign(process.env, realHome); // Chrome must see the real profile folders
const browser = live
  ? await pw.chromium.launch({ executablePath: CHROME, headless: false, args: ["--kiosk", "--window-position=0,0", "--window-size=1920,1080", `--force-device-scale-factor=${DSF}`, "--disable-infobars", "--no-first-run", "--noerrdialogs", "--disable-features=Translate"] })
  : await pw.chromium.launch({ executablePath: CHROME, headless: true, args: capture ? [`--force-device-scale-factor=${DSF}`] : [] });
demoEnv();
const ctx = await browser.newContext(live ? { viewport: null } : capture ? { viewport: { width: 1200, height: 675 } } : { viewport: { width: 1200, height: 675 }, deviceScaleFactor: DSF });
await ctx.addInitScript((seen) => {
  for (const [k, v] of Object.entries(seen)) localStorage.setItem(k, v);
}, SEEN);
await ctx.addInitScript(overlay);
const page = await ctx.newPage();
page.setDefaultTimeout(6000);
page.on("dialog", (d) => void d.accept());

// Made-up answers for the two pages that would otherwise look at this real computer (its AI apps, its GitHub sign-in).
const connected = new Set();
const APPS = [
  ["claude-code", "Claude Code"],
  ["codex", "Codex"],
  ["cursor", "Cursor"],
  ["vscode", "VS Code"],
  ["windsurf", "Windsurf"],
];
await ctx.route(/\/api\/projects\/[^/]+\/apps(\/.*)?$/, async (route) => {
  const req = route.request();
  const m = /\/apps\/([^/]+)\/connect$/.exec(req.url());
  if (m && req.method() === "POST") {
    connected.add(m[1]);
    return route.fulfill({ json: { ok: true } });
  }
  return route.fulfill({ json: { apps: APPS.map(([app, name]) => ({ app, name, state: connected.has(app) ? "connected" : "not connected", canConnect: true })) } });
});
await ctx.route(/\/api\/github\/check$/, (route) =>
  route.fulfill({ json: { installed: true, version: "2.93.0", signedIn: true, account: "demo-user", remote: { state: "github", repo: "example/recipe-box" }, ready: true, install: [], login: "gh auth login" } }),
);

// --- helpers --------------------------------------------------------------------------------------------
const side = (name) => page.getByRole("button", { name: new RegExp(`^${name}\\b`) }).first();
const nav = (name, opts) => clickOn(page, side(name), opts);
const sync = async () => (await page.evaluate(() => document.body.style.setProperty("--x", "1")), Date.now());
const parts = [];
let t0 = 0;
const failed = [];
/** Runs one part: at least `min` ms long; `p.focus(locator)` says what to zoom to (a box in the page, in 0..1 of the window). */
async function part(title, fn, { min = 8200 } = {}) {
  const id = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (only && !only.has(id)) return;
  const start = Date.now();
  const rec = { id, title, start: (start - t0) / 1000, focus: undefined };
  const p = {
    focus: async (loc, pad = 24) => {
      const el = typeof loc === "string" ? page.locator(loc).first() : loc;
      const b = await el.boundingBox().catch(() => null);
      const vp = page.viewportSize() ?? (await page.evaluate(() => ({ width: innerWidth, height: innerHeight })));
      if (b) rec.focus = { x: Math.max(0, b.x - pad) / vp.width, y: Math.max(0, b.y - pad) / vp.height, w: Math.min(vp.width, b.width + 2 * pad) / vp.width, h: Math.min(vp.height, b.height + 2 * pad) / vp.height };
    },
  };
  try {
    await fn(p);
  } catch (e) {
    failed.push(`${title}: ${String(e.message).split("\n")[0]}`);
    console.warn(`PART FAILED ${title}: ${String(e.message).split("\n")[0]}`);
  }
  const left = min - (Date.now() - start);
  if (left > 0) await pause(left);
  rec.end = (Date.now() - t0) / 1000;
  parts.push(rec);
  await page.screenshot({ path: join(out, "dry", `${id}.png`) }).catch(() => undefined);
  await pause(300); // a breath between parts, so the cuts are clean
}
const scrollMain = (dy) => page.mouse.wheel(0, dy);
const type = async (loc, text) => {
  const el = typeof loc === "string" ? page.locator(loc).first() : loc;
  await clickOn(page, el, { glideMs: 700 });
  await el.pressSequentially(text, { delay: 45 });
};
const toast = () => undefined;
const goalTab = (name) => clickOn(page, page.getByRole("tab", { name: new RegExp(`^${name}`) }).first()); // the page keeps the last one used

// --- start: a black screen, then a white flash that the recording is lined up on ---------------------------
await page.goto("about:blank");
await page.setContent('<body style="margin:0;background:#000"></body>');
await pause(2500);
await page.evaluate(() => (document.body.style.background = "#fff"));
t0 = Date.now();
const frames = [];
const framesDir = join(out, "frames");
if (capture) {
  rmSync(framesDir, { recursive: true, force: true });
  mkdirSync(framesDir, { recursive: true });
  const cdp = await ctx.newCDPSession(page);
  cdp.on("Page.screencastFrame", ({ data, sessionId }) => {
    const file = join(framesDir, `${String(frames.length).padStart(6, "0")}.jpg`);
    frames.push({ t: Date.now() / 1000, file }); // when it came: the page's own times run backwards now and then
    writeFileSync(file, Buffer.from(data, "base64"));
    void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 85, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
}
await pause(700);
await page.goto(`${base}/?project=${PROJECT}#/board`);
await page.getByText("Board").first().waitFor();
await pause(1200);

// --- 1 Set up in two minutes ---------------------------------------------------------------------------------
await part("Every AI app, one click", async (p) => {
  await clickOn(page, page.getByRole("button", { name: /^Settings/ }).last());
  await clickOn(page, page.getByRole("button", { name: /^AI apps/ }).first());
  await page.getByText("Connected apps").first().waitFor();
  await p.focus("main");
  await pause(800);
  await clickOn(page, page.getByRole("button", { name: "Connect" }).nth(1));
  await pause(1500);
});
await part("Always there", async (p) => {
  await clickOn(page, page.getByRole("button", { name: /^Home/ }).first());
  await page.getByText("Projects").first().waitFor();
  await p.focus("main");
  await pause(1500);
});

// --- 2 Your AI keeps a plan you can see ----------------------------------------------------------------------
const demoGoal = "Share a recipe by link";
let rb;
await part("Ask, and it plans", async (p) => {
  await clickOn(page, page.getByText("recipe-box").first());
  await nav("Board");
  await pause(1200);
  rb = ai("recipe-box");
  rb.addGoal(
    demoGoal,
    [
      { title: "Make a link for a recipe", estimate: 40, summary: "Each recipe gets a short link that anyone can open without signing in.", code: ["src/share.ts", "src/routes/recipe.ts"] },
      { title: "A Share button", estimate: 30, summary: "A button on the recipe that copies its link.", code: ["src/ui/RecipeCard.tsx"] },
      { title: "Show a shared recipe", estimate: 45, summary: "The page a friend sees when they open the link.", code: ["src/ui/SharedRecipe.tsx"] },
    ],
    { outcome: "A recipe can be shared with a link that opens without signing in." },
  );
  await pause(2000);
  await clickOn(page, page.getByText(demoGoal).first());
  await page.getByText("Make a link for a recipe").first().waitFor();
  await p.focus("main");
});
await part(
  "Watch it work",
  async (p) => {
    const goal = rb.roadmap().goals.find((g) => g.title === demoGoal).id;
    rb.claimGoal(goal);
    const tasks = rb.plan(goal).tasks;
    await p.focus("main");
    for (const [i, t] of tasks.entries()) {
      rb.startTask(t.id, goal);
      await pause(1500);
      rb.completeTask(t.id, t.code ?? [], undefined, goal);
      await pause(i === tasks.length - 1 ? 600 : 1100);
    }
    rb.releaseGoal(goal);
  },
  { min: 9000 },
);
await part("Every goal at a glance", async (p) => {
  await nav("Board");
  await pause(1000);
  await p.focus("main");
  const g = ai("recipe-box"); // the AI takes the release up: its card moves to Under way
  g.claimGoal("release-0-2-0");
  g.startTask("t1", "release-0-2-0");
  await pause(1500);
  await moveTo(page, 560, 330, 900);
  await pause(3000);
  g.releaseGoal("release-0-2-0");
});
await part("The route it took", async (p) => {
  await clickOn(page, page.getByText("Sign in with Google").first());
  await page.getByText("Google sign-in button").first().waitFor();
  await pause(800);
  await goalTab("Map");
  await pause(600);
  await page.getByRole("tab", { name: "Map" }).evaluate((e) => e.scrollIntoView({ block: "start", behavior: "smooth" })); // the wheel would zoom the map
  await pause(1000);
  await p.focus("main");
});

// --- 3 It never loses the thread -------------------------------------------------------------------------------
const act = async (what) => {
  const { writeFileSync: wf, mkdirSync: mk } = await import("node:fs");
  mk(desk.actDir, { recursive: true });
  wf(join(desk.actDir, what), "");
};
await part("Memory compressed? No problem", async (p) => {
  await act("claude");
  await nav("Board");
  await pause(1200);
  await clickOn(page, page.getByText("Meal planner").first());
  await goalTab("Tasks");
  const now = page.locator("main").getByText("Print the shopping list").first();
  await now.waitFor();
  await now.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "smooth" }));
  await pause(900);
  await p.focus("main");
  await pause(1000);
});
await part("A new chat picks up", async (p) => {
  await nav("Board");
  const chats = page.locator(".live-sessions").first();
  await chats.waitFor();
  await chats.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "smooth" }));
  await pause(1000);
  await p.focus(chats, 90);
  await moveTo(page, 330, 420, 900);
});
await part("Switch AI apps freely", async (p) => {
  const chats = page.locator(".live-sessions").first();
  await p.focus(chats, 90);
  await pause(3400);
  await act("codex"); // the chat in Claude Code ends, one in Codex carries on
  await chats.getByText(/Codex/).first().waitFor({ timeout: 8000 });
});

// --- 4 No quiet drift ---------------------------------------------------------------------------------------------
await part("Every detour, with its reason", async (p) => {
  await page.goto(`${base}/?project=${GARDEN}#/goal/sowing-calendar`);
  await page.getByText("Fix the crash when a bed has no name").first().waitFor();
  await pause(1500);
  await p.focus("main");
  await pause(1800);
  const g = ai("garden-planner");
  g.claimGoal("sowing-calendar");
  g.endDetour("merge back", [], "sowing-calendar");
  g.releaseGoal("sowing-calendar");
  await pause(2000);
});
await part("Rules it follows", async (p) => {
  await page.goto(`${base}/?project=${PROJECT}#/context`);
  await page.getByText("Ask me before adding a new dependency").first().waitFor();
  await p.focus(page.getByText("Ask me before adding a new dependency").first(), 80);
  await moveTo(page, 500, 260, 900);
});
await part("What it should know", async (p) => {
  const ctxBox = page.locator("textarea").first();
  await p.focus(page.getByText("Recipe box is a small web app").first(), 120);
  await moveTo(page, 600, 420, 900);
  await pause(800);
});

// --- 5 Done means done -------------------------------------------------------------------------------------------
await part("Proof on every task", async (p) => {
  await nav("Board");
  await clickOn(page, page.getByText("Save favourite recipes").first());
  await page.getByText("Heart button on a recipe").first().waitFor();
  await pause(600);
  await p.focus("main");
  await goalTab("Tasks");
  await clickOn(page, page.getByText("Heart button on a recipe").first());
  await pause(600);
  await p.focus(page.locator("main li", { hasText: "Heart button on a recipe" }).last(), 30);
});
await part("Pull requests and checks", async (p) => {
  const pr = page.locator("main li", { hasText: "Heart button on a recipe" }).last().getByText(/Pull request #12/).first();
  await p.focus(pr, 150);
  const at = await pr.boundingBox();
  await moveTo(page, at.x + at.width / 2, at.y + at.height + 8, 900);
});
await part("It tries its own work", async (p) => {
  await clickOn(page, page.getByText(/^Notes/).first());
  const tried = page.getByText("Tried by the AI").first();
  await tried.waitFor();
  await tried.scrollIntoViewIfNeeded();
  await pause(900);
  await moveTo(page, 600, 380, 900);
  await p.focus(tried, 220);
});
await part("Only what truly needs you", async (p) => {
  const works = page.getByRole("button", { name: "Works", exact: true }).first();
  await works.scrollIntoViewIfNeeded();
  await pause(600);
  await p.focus(works, 200);
  await type(page.getByPlaceholder(/note for your AI/i).first(), "Smooth on my phone.");
  await clickOn(page, works);
  await pause(800);
});
await part("Go back any time", async (p) => {
  await nav("Board");
  await clickOn(page, page.getByText("Sign in with Google").first());
  await page.getByText(/Go back to|restore point|Restore/i).first().waitFor({ timeout: 8000 }).catch(() => undefined);
  await p.focus(page.getByText(/restore point|Go back to this/i).first(), 160);
  await pause(1000);
});

// --- 6 You stay in charge, without babysitting ------------------------------------------------------------------
await part("One Inbox", async (p) => {
  await clickOn(page, page.getByRole("button", { name: /^Home/ }).first());
  await page.getByText("Inbox").first().waitFor();
  await p.focus("main");
  await page.getByText("Inbox").first().scrollIntoViewIfNeeded();
  await pause(1500);
});
await part("Talk to your AI from the page", async (p) => {
  await clickOn(page, page.getByText("recipe-box").first());
  await nav("Message your AI");
  await type(page.locator("textarea").first(), "Please do the shopping list before dark mode.");
  await clickOn(page, page.getByRole("button", { name: /^Send/ }));
  await pause(1500);
  const m = rb.projectMessages().find((x) => x.state !== "replied");
  if (m) rb.replyToProjectMessage(m.id, "Understood. I'll finish the shopping list first, then start on dark mode.");
  await p.focus("main");
  await pause(1500);
}, { min: 8500 });
await part("A say in big choices", async (p) => {
  await nav("Board");
  await clickOn(page, page.getByText("Meal planner").first());
  await page.getByText("A seven-day grid").first().waitFor();
  await page.getByText("A seven-day grid").first().scrollIntoViewIfNeeded();
  await pause(600);
  await p.focus(page.getByText("A seven-day grid").first(), 260);
  await moveTo(page, 700, 420, 900);
});
await part("Urgent bugs first", async (p) => {
  await nav("Hotfixes");
  await page.getByText("Add a hotfix").first().waitFor();
  await p.focus("main");
  await type(page.locator("textarea").first(), "Checkout fails with an error when the cart has a coupon.");
  await clickOn(page, page.getByRole("button", { name: /Add hotfix/ }));
  await pause(1200);
});
await part("Undo any change", async (p) => {
  await nav("History");
  await page.getByText("Go back to before this").first().waitFor();
  await p.focus("main");
  await clickOn(page, page.getByText("Go back to before this").first());
  await pause(1500);
  const confirm = page.getByRole("button", { name: /Go back|Yes|Confirm/i }).last();
  if (await confirm.count()) await clickOn(page, confirm).catch(() => undefined);
  await pause(1500);
  const undo = page.getByText(/Undo this|Go back to before this/i).first();
  await clickOn(page, undo).catch(() => undefined);
  await pause(1000);
}, { min: 9000 });

// --- 7 Many projects at once -------------------------------------------------------------------------------------
await part("Every project on one page", async (p) => {
  await clickOn(page, page.getByRole("button", { name: /^Home/ }).first());
  await page.getByText("garden-planner").first().waitFor();
  await p.focus("main");
  await scrollMain(300);
  await pause(2200);
});
await part("Your order", async (p) => {
  await page.mouse.wheel(0, -600);
  const from = page.getByText("garden-planner").first();
  const to = page.getByText("Side projects").first();
  await p.focus("aside", 0).catch(() => undefined);
  await from.dragTo(to).catch(() => undefined);
  await pause(1500);
});
await part("Find anything", async (p) => {
  await type(page.getByPlaceholder("Search"), "flour");
  await pause(1200);
  await p.focus(page.locator("#search-results"), 120);
  await pause(1500);
});
await part("The numbers", async (p) => {
  await page.keyboard.press("Escape");
  await page.evaluate(() => (location.hash = "#/statistics"));
  await pause(1500);
  await p.focus("main");
  await scrollMain(300);
});
await part("What your AI costs", async (p) => {
  await page.evaluate(() => (location.hash = "#/usage"));
  await page.getByText("This month").first().waitFor();
  await pause(1000);
  await p.focus("main");
  await scrollMain(420);
});

// --- 8 In it for the long run ------------------------------------------------------------------------------------
await part("What comes next, and when", async (p) => {
  await page.goto(`${base}/?project=${PROJECT}#/calendar`);
  await page.getByText("Calendar").first().waitFor();
  await pause(900);
  await p.focus("main");
  const list = page.getByRole("button", { name: "List", exact: true }).first();
  if (await list.count()) await clickOn(page, list);
  await pause(800);
});
await part("Where it was meant to go", async (p) => {
  await nav("Milestones");
  await page.getByText("Version 1.0").first().waitFor();
  await pause(800);
  await p.focus("main");
});
await part("What could go wrong", async (p) => {
  await nav("Risks");
  await page.getByText("Photos make pages slow on phones").first().waitFor();
  await pause(800);
  await p.focus("main");
});
await part("Ready to ship?", async (p) => {
  await nav("Release checklist");
  await page.getByText(/Not ready yet|Ready/).first().waitFor();
  await pause(800);
  await p.focus("main");
  await scrollMain(380);
});
await part("Releases written for you", async (p) => {
  await page.evaluate(() => (location.hash = "#/settings/history"));
  await page.getByText(/release/i).first().waitFor();
  await pause(900);
  await p.focus("main");
  await scrollMain(300);
});
await part("Chores that come back", async (p) => {
  await nav("Board");
  await clickOn(page, page.locator("main").getByText("Weekly dependency check").first());
  const back = page.getByText(/Comes back every/).first();
  await back.waitFor();
  await goalTab("Tasks");
  await pause(500);
  const at = await back.boundingBox();
  await moveTo(page, at.x + at.width / 2, at.y + at.height + 6, 900);
  await p.focus("main");
});
await part("Hand it over", async (p) => {
  await nav("Handoffs");
  await page.getByText("Where Recipe box stands").first().waitFor();
  await pause(800);
  await p.focus("main");
});
await part("Bring your plan", async (p) => {
  await nav("Board");
  await clickOn(page, page.getByText("Import a plan").first());
  await page.getByText(/tasks\.md/).first().waitFor({ timeout: 8000 }).catch(() => undefined);
  await pause(1200);
  await p.focus("main");
});
await part("Your ideas, kept", async (p) => {
  await page.keyboard.press("Escape");
  await nav("Ideas");
  await page.getByText("Scan a recipe from a cookbook photo").first().waitFor();
  await pause(800);
  await p.focus("main");
});

// --- 9 Your way ----------------------------------------------------------------------------------------------------
await part("Three themes", async (p) => {
  await page.evaluate(() => (location.hash = "#/settings"));
  const m = page.locator("main");
  await m.getByText("Theme").first().waitFor();
  await p.focus(m.getByText("Theme").first(), 200);
  await clickOn(page, m.getByText("Dark", { exact: true }).first());
  await pause(1500);
  await clickOn(page, m.getByText("System", { exact: true }).first());
  await pause(1200);
  await clickOn(page, m.getByText("Light", { exact: true }).first());
});
await part("Only what you need", async (p) => {
  await page.evaluate(() => (location.hash = "#/settings/features"));
  await page.getByText("Pages and AI tools").first().waitFor();
  await pause(800);
  await p.focus("main");
  await scrollMain(300);
});
await part("Alone or with a team", async (p) => {
  await page.evaluate(() => (location.hash = "#/settings/sharing"));
  await pause(1500);
  await p.focus("main");
});
await part("Every computer", async (p) => {
  await page.evaluate(() => (location.hash = "#/settings/sync"));
  await pause(1500);
  await p.focus("main");
});
await part("Connect GitHub", async (p) => {
  await page.evaluate(() => (location.hash = "#/settings/github"));
  await pause(1800);
  await p.focus("main");
});
await part("Tell your other tools", async (p) => {
  await page.evaluate(() => (location.hash = "#/settings/webhooks"));
  await page.getByText("Send it when").first().waitFor();
  await pause(900);
  await p.focus("main");
  await scrollMain(300);
});

await part("Light on your computer", async (p) => {
  await page.evaluate(() => (location.hash = "#/settings/memory"));
  await page.locator(".memory-use").waitFor();
  await page.addStyleTag({ content: "[data-section=servers] { display: none !important; }" }); // its folder paths hold this computer's user name
  await pause(900);
  await p.focus(".memory-use", 60);
});

// --- 10 Anywhere you are ----------------------------------------------------------------------------------------------
await part("An app in one click", async (p) => {
  await nav("Board"); // the install prompt is drawn over this in the film
  await pause(1500);
  await p.focus("main");
});

// --- done ---------------------------------------------------------------------------------------------------------------
await pause(1500);
writeFileSync(join(out, live ? "parts.json" : capture ? `parts-${take || "capture"}.json` : "parts-dry.json"), JSON.stringify({ viewport: await page.evaluate(() => ({ w: innerWidth, h: innerHeight })), parts }, null, 2));
if (capture) {
  const taken = frames.splice(0); // what still comes in is not part of the take
  const shown = framesShown(taken, t0 / 1000, Date.now() / 1000);
  writeList(join(out, "frames.txt"), shown);
  await encodeFrames(shown, join(out, take ? `footage-${take}.mp4` : "footage.mp4"));
  console.log(`${taken.length} frames -> footage.mp4`);
}
console.log(`${parts.length} parts recorded in ${((Date.now() - t0) / 1000).toFixed(0)} s.`);
if (failed.length) console.log("Failed:\n" + failed.join("\n"));
await browser.close();
process.exit(0);
