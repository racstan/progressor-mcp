// Drives the dashboard inside the demo desktop app through WebView2's DevTools port, so no real mouse or
// keyboard is used. A drawn pointer glides to each thing before it is clicked (a Recordly-style cursor),
// since the page gets the click without any pointer on the screen.
import { pathToFileURL } from "node:url";
import { pause } from "./demo.mjs";

const pw = process.env.PLAYWRIGHT_CORE ? pathToFileURL(process.env.PLAYWRIGHT_CORE).href : "playwright-core";

/** What the demo browser has already seen: no tour, no What's new, Light theme, desktop pop-ups on. */
export const SEEN = {
  "progressor.tour": "done",
  "progressor.whats-new-auto": "off",
  "progressor.theme": "light",
  "progressor.pop-ups": "on",
};

// The drawn pointer: an arrow with a soft shadow, and a ring on each click.
export function overlay() {
  const add = () => {
    if (document.getElementById("demo-cursor")) return;
    const c = document.createElement("div");
    c.id = "demo-cursor";
    c.innerHTML =
      '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.3-6.8L4 20z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    c.style.cssText =
      "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35));transform:translate(-40px,-40px);transition:transform .9s cubic-bezier(.4,.1,.2,1),opacity .3s;opacity:0";
    document.documentElement.appendChild(c);
  };
  window.__demoMove = (x, y, ms = 900) => {
    add();
    const c = document.getElementById("demo-cursor");
    c.style.transitionDuration = `${ms}ms, 300ms`;
    c.style.opacity = "1";
    c.style.transform = `translate(${x - 4}px, ${y - 2}px)`;
  };
  window.__demoRing = (x, y) => {
    const r = document.createElement("div");
    r.style.cssText = `position:fixed;left:${x - 18}px;top:${y - 18}px;width:36px;height:36px;border-radius:50%;border:3px solid #4f5bd5;z-index:2147483646;pointer-events:none;transition:transform .5s ease-out,opacity .5s ease-out;opacity:.9`;
    document.documentElement.appendChild(r);
    requestAnimationFrame(() => ((r.style.transform = "scale(1.8)"), (r.style.opacity = "0")));
    setTimeout(() => r.remove(), 600);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", add);
  else add();
}

/** Connects to the demo app's dashboard page (waits for it), with the drawn pointer on it. */
export async function connect(port, { timeoutMs = 30_000 } = {}) {
  const { chromium } = await import(pw);
  const end = Date.now() + timeoutMs;
  let browser;
  while (!browser) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch (e) {
      if (Date.now() > end) throw e;
      await pause(250);
    }
  }
  const context = browser.contexts()[0];
  await context.addInitScript(overlay);
  const page = () => context.pages().find((p) => p.url().startsWith("http://localhost:")) ?? context.pages()[0];
  return { browser, context, page };
}

/** Waits until the app's window shows the dashboard (not its own starting page). */
export async function dashboardPage(ctx, timeoutMs = 30_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const p = ctx.context.pages().find((x) => x.url().startsWith("http://localhost:"));
    if (p) {
      await p.waitForLoadState("domcontentloaded");
      await p.evaluate(overlay);
      return p;
    }
    if (Date.now() > end) throw new Error("The demo app never showed the dashboard.");
    await pause(150);
  }
}

/** Glides the drawn pointer to an element, then clicks it there. */
export async function clickOn(page, locator, { glideMs = 900, dry = false } = {}) {
  const el = typeof locator === "string" ? page.locator(locator).first() : locator;
  await el.scrollIntoViewIfNeeded();
  const box = await el.boundingBox();
  if (!box) throw new Error(`Nothing to click: ${locator}`);
  const x = box.x + Math.min(box.width / 2, 60);
  const y = box.y + box.height / 2;
  await page.evaluate(([x, y, ms]) => window.__demoMove(x, y, ms), [x, y, glideMs]);
  await pause(glideMs + 150);
  await page.evaluate(([x, y]) => window.__demoRing(x, y), [x, y]);
  if (!dry) await el.click();
  return { x, y };
}

/** Glides the drawn pointer to a point without clicking. */
export async function moveTo(page, x, y, glideMs = 900) {
  await page.evaluate(([x, y, ms]) => window.__demoMove(x, y, ms), [x, y, glideMs]);
  await pause(glideMs);
}
