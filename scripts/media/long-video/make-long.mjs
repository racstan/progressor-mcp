// Builds the long Progressor video's HyperFrames project (scripts/media/long-video/video/) from the approved
// script, scripts/media/video-script.md: an intro card, two "What Progressor solves" table slides that tick
// row by row, then a short card per chapter and one part per row of its table, laid out like the KDE AI Chat
// video: the part's title and lines on the left (exactly as in the script), the dashboard on the right.
// A part's footage is videos/working-files/long-video/takes/<part>.mp4 (named by its title, see slug()); a part with
// no take yet shows a plain placeholder, so the whole film can be previewed while takes are recorded.
// Sounds are Earshot's (videos/working-files/apps-video/sounds); no narration. Colours and type are the dashboard's
// Light theme (accent #4f5bd5, green #2f8f5b, black text on white).
//   node scripts/media/long-video/make-long.mjs [--only <part-slug>,...]
//   node scripts/media/long-video/make-long.mjs --short     the 90 second cut (SHORT below), in video-short/
// Then, in video/: hyperframes render. The mix comes out quiet (-29 LUFS), so raise it to about -16 without touching the picture:
//   ffmpeg -i <render>.mp4 -c:v copy -af "volume=13dB,alimiter=limit=0.6:level=false:attack=1:release=80" -c:a aac -b:a 256k <film>.mp4
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MEDIA } from "../apps-video/demo.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const W = 1920;
const H = 1080;
const FFMPEG = process.env.FFMPEG || "C:/ffmpeg/bin/ffmpeg.exe";
const FFPROBE = FFMPEG.replace(/ffmpeg(\.exe)?$/, "ffprobe$1");
const media = join(MEDIA, "long-video");
const sfxFrom = join(media, "sounds");
const short = process.argv.includes("--short");
const dir = join(here, short ? "video-short" : "video");
// The short cut: the parts in order, where in the take each starts (seconds), how long it stays, and which of its
// lines fit in that time (all of them when left out), or a line of its own.
const SHORT = [
  { id: "one-message-sets-it-up", length: 7.8 },
  { id: "watch-it-work", from: 0.6, length: 7.6 },
  { id: "every-goal-at-a-glance", from: 0.9, length: 6 },
  { id: "memory-compressed-no-problem", from: 2.2, length: 5.8, lines: [1] },
  { id: "switch-ai-apps-freely", from: 2.4, length: 5.6, lines: [1] },
  { id: "proof-on-every-task", from: 2.6, length: 5.5 },
  { id: "one-inbox", from: 1.4, length: 5.4, focus: { x: 0.2, y: 0.14, w: 0.44, h: 0.5 } },
  { id: "a-say-in-big-choices", from: 2.6, length: 5.5, lines: [0] },
  { id: "urgent-bugs-first", from: 0.8, length: 6, lines: [1] },
  { id: "what-your-ai-costs", from: 0.6, length: 5, lines: [0] },
  { id: "three-themes", from: 0.8, length: 5.4 },
  { id: "light-on-your-computer", from: 0.6, length: 5, lines: [0] },
  { id: "any-screen-at-home", length: 6, say: ["Open the dashboard on any phone, tablet or computer on your network."] },
];
const assets = join(dir, "assets");
const only = (() => {
  const i = process.argv.indexOf("--only");
  return i > 0 ? new Set(process.argv[i + 1].split(",")) : undefined;
})();

const r2 = (n) => Math.round(n * 100) / 100;
const seconds = (file) => Number(execFileSync(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" }));
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** A part's id from its title: "Proof on every task" -> proof-on-every-task. */
export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// --- the script ------------------------------------------------------------------------------------
/** Reads video-script.md: intro, the table slides, the chapters with their parts, and the outro. */
export function readScript(file = join(repo, "scripts", "media", "video-script.md")) {
  const text = readFileSync(file, "utf8").replace(/\r/g, "");
  const sections = text.split(/^## /m).slice(1).map((s) => {
    const [head, ...rest] = s.split("\n");
    return { head: head.trim(), body: rest };
  });
  const rows = (lines) =>
    lines
      .filter((l) => l.startsWith("|") && !/^\|\s*-/.test(l))
      .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()))
      .slice(1); // the header row
  const plain = (lines) => lines.map((l) => l.trim()).filter((l) => l && !l.startsWith("|"));
  const card = (s) => {
    const lines = plain(s.body);
    return { title: lines[0].replace(/\*\*/g, ""), lines: lines.slice(1) };
  };
  const script = { chapters: [], slides: [] };
  for (const s of sections) {
    if (/^Intro card/i.test(s.head)) script.intro = card(s);
    else if (/^Outro card/i.test(s.head)) script.outro = card(s);
    else if (/^What it solves/i.test(s.head)) {
      const heading = (s.body.join("\n").match(/Heading on both: \*\*(.+?)\*\*/) || [])[1] ?? "What Progressor solves";
      let current;
      for (const l of s.body) {
        const m = l.match(/^\*\*Slide \d+: (.+)\*\*/);
        if (m) script.slides.push((current = { heading, title: m[1], rows: [] }));
        else if (current && l.startsWith("|") && !/^\|\s*-/.test(l) && !/The problem/.test(l)) current.rows.push(l.split("|")[1].trim());
      }
    } else {
      const m = s.head.match(/^(\d+)\. (.+)/);
      if (m)
        script.chapters.push({
          n: Number(m[1]),
          title: m[2],
          parts: rows(s.body).map(([shown, title, lines]) => {
            const t = title.replace(/\*\*/g, "");
            return { id: slug(t), shown, title: t, lines: lines.split(/(?<=[.?!:])\s+(?=[A-Z])/) };
          }),
        });
    }
  }
  return script;
}

// --- shared look -----------------------------------------------------------------------------------
// Progressor's Light theme: white and cool greys, one accent (indigo), green for done. Big bold type, soft
// drifting colour, one rounded window with the dashboard, a camera that moves in on what the caption talks about.
const WIN = { x: 664, w: 1216, h: 684, bar: 38 };
const CSS = `
  #root { position: absolute; inset: 0; overflow: hidden; font-family: Inter, sans-serif; color: #0e1020;
    background: linear-gradient(135deg, #f7f8ff 0%, #eef0fd 45%, #f6f2ff 100%); }
  .orb { position: absolute; border-radius: 50%; filter: blur(110px); opacity: .55; }
  .o1 { width: 760px; height: 760px; left: -180px; top: -260px; background: #c9ceff; }
  .o2 { width: 680px; height: 680px; right: -160px; bottom: -280px; background: #e0cfff; }
  .o3 { width: 420px; height: 420px; right: 320px; top: -140px; background: #bfe8d4; opacity: .4; }
  .centre { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
  .logo { width: 132px; height: 132px; filter: drop-shadow(0 18px 30px rgba(79, 91, 213, .35)); }
  .big { font-size: 128px; font-weight: 800; letter-spacing: -.035em; margin: 22px 0 -10px; line-height: 1; padding-bottom: .14em; }
  .grad { background: linear-gradient(100deg, #4f5bd5 0%, #8a5cf0 100%); -webkit-background-clip: text; background-clip: text; color: transparent; }
  .sub { font-size: 44px; font-weight: 600; color: #20243a; max-width: 1500px; line-height: 1.28; margin: 8px 0; letter-spacing: -.01em; }
  .small { font-size: 30px; color: #5b6078; max-width: 1500px; line-height: 1.4; margin: 8px 0; font-weight: 500; text-wrap: balance; }
  .pill { display: inline-block; padding: 10px 26px; border-radius: 999px; background: #4f5bd5; color: #fff; font-size: 28px; font-weight: 700; margin-top: 26px; letter-spacing: .01em; }
  .green { color: #2f8f5b; font-weight: 700; }
  .mono { font-family: "JetBrains Mono", monospace; color: #4f5bd5; font-size: 42px; margin: 22px 0; font-weight: 600; }
  /* table slides */
  .tbl-head { position: absolute; left: 230px; right: 230px; top: 56px; }
  .tbl-head h1 { margin: 0; font-size: 78px; font-weight: 800; letter-spacing: -.03em; }
  .tbl-head h2 { margin: 6px 0 0; font-size: 36px; font-weight: 700; color: #4f5bd5; }
  .tbl { position: absolute; left: 230px; right: 230px; top: 244px; border-radius: 22px; overflow: hidden; background: #fff;
    box-shadow: 0 40px 90px rgba(50, 56, 140, .18), 0 0 0 1px rgba(79, 91, 213, .12); }
  .tr { display: flex; align-items: center; height: var(--row); padding: 0 40px; font-size: 31px; font-weight: 500; border-top: 1px solid #ececf6; }
  .tr.th { height: 64px; font-size: 21px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; color: #6b7090; background: #f3f4fc; border-top: 0; }
  .tr .p { flex: 1; }
  .tr .c { width: 220px; text-align: center; }
  .tick { display: inline-flex; width: 44px; height: 44px; border-radius: 22px; align-items: center; justify-content: center;
    background: #2f8f5b; color: #fff; font-size: 27px; font-weight: 800; box-shadow: 0 8px 18px rgba(47, 143, 91, .4); }
  /* chapter cards */
  .ch-num { position: absolute; font-size: 760px; font-weight: 900; letter-spacing: -.06em; color: rgba(79, 91, 213, .09); line-height: .8; }
  .ch-n { font-size: 32px; font-weight: 800; color: #4f5bd5; letter-spacing: .22em; text-transform: uppercase; }
  .ch-t { font-size: 124px; font-weight: 800; letter-spacing: -.035em; margin-top: 18px; line-height: 1.02; max-width: 1560px; }
  .ch-bar { width: 200px; height: 12px; border-radius: 6px; background: linear-gradient(90deg, #4f5bd5, #8a5cf0); margin-top: 40px; }
  /* parts: the caption column and the window */
  .cap { position: absolute; left: 92px; width: 520px; top: 0; bottom: 0; display: flex; flex-direction: column; justify-content: center; }
  .tag { display: inline-flex; align-self: flex-start; align-items: center; gap: 12px; font-size: 21px; font-weight: 800; color: #4f5bd5; letter-spacing: .12em; text-transform: uppercase;
    background: rgba(79, 91, 213, .1); padding: 9px 18px; border-radius: 999px; }
  .dots { display: flex; gap: 8px; margin: 22px 0 26px; }
  .dots i { width: 28px; height: 8px; border-radius: 4px; background: #d6d9f0; }
  .dots i.on { background: #4f5bd5; width: 56px; }
  .cap h1 { margin: 0 0 26px; font-size: 76px; font-weight: 800; line-height: 1.02; letter-spacing: -.035em; }
  .cap p { margin: 0 0 16px; font-size: 32px; line-height: 1.38; color: #30354c; font-weight: 500; }
  .win { position: absolute; left: ${WIN.x}px; top: ${(1080 - WIN.h - WIN.bar) / 2}px; width: ${WIN.w}px; height: ${WIN.h + WIN.bar}px; border-radius: 20px; overflow: hidden; background: #fff;
    box-shadow: 0 50px 110px rgba(50, 56, 140, .3), 0 0 0 1px rgba(79, 91, 213, .18); }
  .wbar { height: ${WIN.bar}px; display: flex; align-items: center; gap: 9px; padding: 0 16px; background: #f4f5fb; border-bottom: 1px solid #e6e8f4; }
  .wbar i { width: 12px; height: 12px; border-radius: 6px; background: #d3d6ea; }
  .wbar span { margin-left: 16px; padding: 3px 18px; border-radius: 999px; background: #fff; font-size: 16px; color: #50556e; font-weight: 500; }
  .scr { position: absolute; left: 0; top: ${WIN.bar}px; width: ${WIN.w}px; height: ${WIN.h}px; overflow: hidden; background: #fff; }
  .zoom { position: absolute; left: 0; top: 0; width: ${WIN.w}px; height: ${WIN.h}px; transform-origin: 0 0; }
  .zoom video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .chip { position: absolute; padding: 14px 24px; border-radius: 14px; font-size: 26px; font-weight: 700; box-shadow: 0 18px 40px rgba(20, 24, 70, .3); }
  .chip.dark { background: #14172e; color: #fff; }
  .chip.ok { background: #2f8f5b; color: #fff; }
  .chip.acc { background: #4f5bd5; color: #fff; }
  /* drawn scenes */
  .stage { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: linear-gradient(160deg, #f2f3ff, #fbfaff); }
  .chatw { width: 900px; border-radius: 18px; background: #fff; box-shadow: 0 24px 60px rgba(50, 56, 140, .2), 0 0 0 1px rgba(0,0,0,.06); overflow: hidden; }
  .chatw .h { padding: 18px 26px; background: #14172e; color: #fff; font-weight: 700; font-size: 24px; }
  .bubble { margin: 22px 26px 0; padding: 18px 24px; border-radius: 18px; font-size: 25px; line-height: 1.45; }
  .bubble.me { background: #4f5bd5; color: #fff; margin-left: 140px; }
  .bubble.ai { background: #f0f1fa; color: #1b1f36; margin-right: 80px; }
  .done { display: flex; align-items: center; gap: 14px; margin: 10px 0 0; font-size: 25px; font-weight: 600; }
  .done b { display: inline-flex; width: 30px; height: 30px; border-radius: 15px; background: #2f8f5b; color: #fff; align-items: center; justify-content: center; font-size: 19px; }
  .phone { position: absolute; width: 330px; height: 690px; border-radius: 50px; background: #0e1020; padding: 14px; box-shadow: 0 40px 90px rgba(20, 24, 70, .45); }
  .phone .glass { position: relative; width: 100%; height: 100%; border-radius: 38px; overflow: hidden; background: linear-gradient(170deg, #5b66e8, #8a5cf0 60%, #c28bf0); }
  .phone video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .tablet { position: absolute; width: 640px; height: 460px; border-radius: 34px; background: #0e1020; padding: 16px; box-shadow: 0 40px 90px rgba(20, 24, 70, .4); }
  .tablet .glass { position: relative; width: 100%; height: 100%; border-radius: 20px; overflow: hidden; background: #fff; }
  .tablet video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: top; }
  .toast { position: absolute; border-radius: 18px; background: rgba(255, 255, 255, .96); padding: 16px 20px; box-shadow: 0 20px 50px rgba(20, 24, 70, .3); font-size: 21px; line-height: 1.35; }
  .toast b { display: block; font-size: 22px; margin-bottom: 3px; }
  .todo { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; background: #f1f2fa; color: #8a8f9c; font-size: 28px; }
`;

// --- scenes ----------------------------------------------------------------------------------------
const scenes = [];
const sounds = [];
function scene(id, duration, body, js, sfx = []) {
  scenes.push({ id, duration });
  for (const [name, at, volume] of sfx) sounds.push({ name, scene: id, at, volume });
  writeFileSync(
    join(dir, "compositions", `${id}.html`),
    `<template>
  <style>${CSS}</style>
  <div id="root" data-composition-id="${id}" data-width="${W}" data-height="${H}">
    <div class="orb o1 a1"></div><div class="orb o2 a2"></div><div class="orb o3 a3"></div>${body}
  </div>
  <script>
    const tl = gsap.timeline({ paused: true });
    tl.to("#root .a1", { x: 90, y: 60, duration: ${r2(duration + 1)}, ease: "sine.inOut" }, 0);
    tl.to("#root .a2", { x: -80, y: -50, duration: ${r2(duration + 1)}, ease: "sine.inOut" }, 0);
    tl.to("#root .a3", { x: -60, y: 70, duration: ${r2(duration + 1)}, ease: "sine.inOut" }, 0);${js}
    window.__timelines["${id}"] = tl;
  </script>
</template>
`,
  );
}
/** Fades the scene's content in and out. */
const inOut = (sel, length) => `
    tl.from("${sel}", { opacity: 0, y: 36, duration: .7, ease: "power3.out", stagger: .14 }, .1);
    tl.to("${sel}", { opacity: 0, y: -14, duration: .4, ease: "power2.in" }, ${r2(length - 0.45)});`;

function intro(c) {
  const length = short ? 5.5 : 7.5;
  scene(
    "intro",
    length,
    `
    <div class="centre">
      <img class="logo i" src="assets/logo.png" alt="">
      <div class="big i grad">${esc(c.title)}</div>
      ${c.lines.map((l, i) => `<div class="${i === 0 ? "sub" : "small"} i">${esc(l)}</div>`).join("\n      ")}
    </div>`,
    `${inOut("#root .i", length)}
    tl.from("#root .logo", { scale: .5, rotation: -12, duration: .9, ease: "back.out(1.8)" }, .05);`,
    [["intro", 0.1, 0.8]],
  );
}

function tableSlide(i, s) {
  const id = `solves-${i + 1}`;
  const rowH = s.rows.length > 11 ? 56 : 60;
  const first = 1.4;
  const step = 0.75;
  const length = r2(first + s.rows.length * step + 3);
  scene(
    id,
    length,
    `
    <div class="tbl-head t"><h1>${esc(s.heading)}</h1><h2>${esc(s.title)}</h2></div>
    <div class="tbl t" style="--row:${rowH}px">
      <div class="tr th"><span class="p">The problem</span><span class="c">Progressor</span></div>
      ${s.rows.map((r, k) => `<div class="tr" id="${id}-r${k}"><span class="p">${esc(r)}</span><span class="c"><span class="tick" id="${id}-k${k}">✓</span></span></div>`).join("\n      ")}
    </div>`,
    `
    tl.from("#root .t", { opacity: 0, y: 28, duration: .7, ease: "power3.out", stagger: .15 }, .05);
    ${s.rows
      .map(
        (_, k) => `tl.from("#${id}-r${k}", { opacity: 0, x: -40, duration: .4, ease: "power3.out" }, ${r2(first + k * step)});
    tl.from("#${id}-k${k}", { scale: 0, rotation: -90, duration: .42, ease: "back.out(2.6)" }, ${r2(first + k * step + 0.22)});`,
      )
      .join("\n    ")}
    tl.to("#root .t", { opacity: 0, duration: .4, ease: "power2.in" }, ${r2(length - 0.45)});`,
    [["card", 0.05, 0.4], ...s.rows.map((_, k) => ["tap", r2(first + k * step + 0.25), 0.4])],
  );
}

function chapterCard(c) {
  const id = `ch${c.n}`;
  const length = 2.8;
  scene(
    id,
    length,
    `
    <div class="ch-num c" style="right:140px;top:70px">${c.n}</div>
    <div class="centre" style="align-items:flex-start;padding-left:200px;text-align:left">
      <div class="ch-n c">Chapter ${c.n}</div>
      <div class="ch-t c">${esc(c.title)}</div>
      <div class="ch-bar c"></div>
    </div>`,
    `${inOut("#root .c", length)}
    tl.from("#root .ch-bar", { scaleX: 0, transformOrigin: "0 50%", duration: .8, ease: "power3.out" }, .35);`,
    [["card", 0.05, 0.5]],
  );
}

// --- footage ---------------------------------------------------------------------------------------
/** Every part's take: which video, and where in it, and the box to move in on. Later files override earlier ones. */
function loadTakes() {
  const takes = new Map();
  for (const [json, video] of [["parts-capture.json", "footage.mp4"], ["parts.json", "footage-recordly.mp4"], ["parts-patch.json", "footage-patch.mp4"], ["parts-patch2.json", "footage-patch2.mp4"]]) {
    const f = join(media, json);
    if (!existsSync(f) || !existsSync(join(media, video))) continue;
    for (const p of JSON.parse(readFileSync(f, "utf8")).parts) takes.set(p.id, { ...p, video });
  }
  return takes;
}
const takes = loadTakes();
const copied = new Set();
function footage(video) {
  if (!copied.has(video)) {
    copyFileSync(join(media, video), join(assets, video));
    copied.add(video);
  }
  return `assets/${video}`;
}
/** Where the camera goes for a take: scale and shift of the window's picture, from the part's focus box (0..1). */
function camera(f) {
  if (!f) return { z: 1, x: 0, y: 0 };
  const z = Math.max(1, Math.min(2.3, 0.94 / f.w, 0.94 / f.h));
  if (z < 1.08) return { z: 1, x: 0, y: 0 };
  const cx = (f.x + f.w / 2) * WIN.w * z;
  const cy = (f.y + f.h / 2) * WIN.h * z;
  const x = Math.max(-(z - 1) * WIN.w, Math.min(0, WIN.w / 2 - cx));
  const y = Math.max(-(z - 1) * WIN.h, Math.min(0, WIN.h / 2 - cy));
  return { z: r2(z), x: Math.round(x), y: Math.round(y) };
}

// Overlays drawn on top of some takes (what the film adds to the picture), by part id.
const OVERLAYS = {
  "memory-compressed-no-problem": {
    html: `<div class="chip dark ov" style="right:26px;top:22px">⟳ Chat compressed: the AI forgot everything</div><div class="chip ok ov" style="right:26px;top:92px">✓ Plan picked up at “Print the shopping list”</div>`,
    js: `tl.from("#root .ov", { opacity: 0, y: -18, duration: .5, ease: "power3.out", stagger: 1.6 }, 1.2);`,
  },
  "an-app-in-one-click": {
    html: `<div class="toast ov" style="right:26px;top:14px;width:430px"><b>Install app?</b>Progressor<div style="margin-top:12px;display:flex;gap:12px"><span class="chip acc" style="position:static;padding:8px 20px;font-size:21px;box-shadow:none">Install</span><span style="padding:8px 14px;font-size:21px;color:#555">Not now</span></div></div>`,
    js: `tl.from("#root .ov", { opacity: 0, y: -24, scale: .94, duration: .6, ease: "back.out(1.6)" }, 1.4);`,
  },
};

function viewOf(p, video, k, c) {
  const take = takes.get(p.id);
  if (!take) return undefined;
  return { take, k, c, video };
}

const words = (p) => (p.title + " " + p.lines.join(" ")).split(/\s+/).length;
/** A part: caption on the left; the window on the right is the take (moved in on what the caption talks about), or a drawn scene. */
function part(c, p, k, drawn, cut) {
  const whole = takes.get(p.id);
  const take = whole && cut ? { ...whole, start: whole.start + (cut.from ?? 0), focus: cut.focus ?? whole.focus } : whole;
  const read = Math.min(8.2, Math.max(6.2, words(p) / 3.4 + 1.6));
  let length = read;
  let inner;
  let zoomJs = "";
  const extra = OVERLAYS[p.id];
  if (!drawn && take) {
    length = cut?.length ?? r2(Math.max(6.2, Math.min(9.5, take.end - take.start - 0.35)));
    const cam = camera(take.focus);
    const src = footage(take.video);
    inner = `<div class="zoom z"><video id="${p.id}-v" src="${src}" data-start="0" data-duration="${length}" data-media-start="${r2(take.start)}" data-track-index="0" muted playsinline></video></div>${extra?.html ?? ""}`;
    const at = r2(Math.min(2.3, length * 0.3));
    if (cam.z > 1) zoomJs = `tl.to("#root .z", { scale: ${cam.z}, x: ${cam.x}, y: ${cam.y}, duration: 1.2, ease: "power3.inOut" }, ${at});`;
  } else if (drawn) {
    inner = drawn.html;
    zoomJs = drawn.js;
    length = cut?.length ?? drawn.length ?? length;
  } else inner = `<div class="todo"><b>${esc(p.shown)}</b><span>Take still to record</span></div>`;
  const dots = c.parts.map((_, i) => `<i class="${i === k ? "on" : ""}"></i>`).join("");
  scene(
    p.id,
    length,
    `
    <div class="cap">
      ${cut ? "" : `<div class="tag q">${c.n} · ${esc(c.title)}</div>
      <div class="dots q">${dots}</div>`}
      <h1 class="q">${esc(p.title)}</h1>
      ${p.lines.map((l) => `<p class="q">${esc(l)}</p>`).join("\n      ")}
    </div>
    <div class="win w"><div class="wbar"><i></i><i></i><i></i><span>localhost:4747</span></div><div class="scr">${inner}</div></div>`,
    `
    tl.from("#root .q", { opacity: 0, x: -34, duration: .6, ease: "power3.out", stagger: .09 }, .08);
    tl.from("#root .w", { opacity: 0, y: 44, scale: .97, duration: .75, ease: "power3.out" }, .12);
    ${zoomJs}${extra?.js ?? ""}
    tl.to("#root .q, #root .w", { opacity: 0, duration: .35, ease: "power2.in" }, ${r2(length - 0.4)});`,
    [["card", 0.05, 0.22], ...(drawn?.sfx ?? [["click", 1.2, 0.18]])],
  );
}

// --- drawn scenes (parts that are not the dashboard in a browser) ---------------------------------------
function drawnFor(id) {
  const small = existsSync(join(media, "phone.mp4"));
  switch (id) {
    case "one-message-sets-it-up":
      return {
        length: 8.2,
        html: `<div class="stage"><div class="chatw">
          <div class="h">Claude Code</div>
          <div class="bubble me" id="m1"><span id="m1t"></span></div>
          <div class="bubble ai" id="m2" style="margin-bottom:26px">Setting it up…
            <div class="done" id="d1"><b>✓</b> Installed progressor-mcp</div>
            <div class="done" id="d2"><b>✓</b> Connected to Claude Code</div>
            <div class="done" id="d3"><b>✓</b> Dashboard open on this computer</div></div></div></div>`,
        js: `const msg = "Set up Progressor for this project: install it, connect it to this app and open the dashboard.";
    const o = { n: 0 };
    tl.to(o, { n: msg.length, duration: 2.2, ease: "none", onUpdate: () => { document.querySelector("#root #m1t").textContent = msg.slice(0, Math.round(o.n)); } }, .6);
    tl.from("#root #m1", { opacity: 0, y: 16, duration: .4 }, .4);
    tl.from("#root #m2", { opacity: 0, y: 16, duration: .5 }, 3.2);
    for (const [i, id] of ["d1", "d2", "d3"].entries()) tl.from("#root #" + id, { opacity: 0, x: -20, duration: .4 }, 4.0 + i * .9);`,
        sfx: [["tap", 4.1, 0.4], ["tap", 5.0, 0.4], ["tap", 5.9, 0.4], ["connected", 6.1, 0.3]],
      };
    case "on-your-phone":
      return {
        length: 7.5,
        html: `<div class="stage"><div class="phone" style="left:455px;top:-6px;transform:scale(.98)"><div class="glass">
          <div style="position:absolute;top:70px;width:100%;text-align:center;color:#fff"><div style="font-size:90px;font-weight:300">9:41</div><div style="font-size:22px;opacity:.85">Tuesday, 15 December</div></div>
          <div class="toast ov" style="left:16px;right:16px;top:300px"><b>Progressor · recipe-box</b>Your AI has a question: Dark mode: follow the phone's setting, or add a switch?</div>
          </div></div></div>`,
        js: `tl.from("#root .phone", { y: 120, opacity: 0, duration: .8, ease: "power3.out" }, .2);
    tl.from("#root .ov", { y: -80, opacity: 0, scale: .9, duration: .6, ease: "back.out(1.7)" }, 1.6);`,
        sfx: [["notify", 1.6, 0.6]],
      };
    case "the-desktop-app": {
      const t = takes.get("always-there");
      const v = t ? `<video id="shown-1" src="${footage(t.video)}" data-start="0" data-duration="8" data-media-start="${r2(t.start)}" data-track-index="0" muted playsinline style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"></video>` : "";
      return {
        length: 8,
        html: `<div class="stage"><div class="chatw" style="width:1000px;height:590px;position:relative;border-radius:14px"><div class="wbar" style="background:#14172e"><i style="background:#555a80"></i><i style="background:#555a80"></i><i style="background:#555a80"></i><span style="background:#232744;color:#fff">Progressor</span></div><div style="position:absolute;left:0;right:0;top:38px;bottom:0;overflow:hidden">${v}</div></div>
          <div class="toast ov" style="right:60px;bottom:50px;width:400px"><b>Progressor</b>recipe-box: Dark mode needs your answer.</div>
          <div class="chip dark" style="position:absolute;left:0;right:0;bottom:0;height:64px;border-radius:0;display:flex;align-items:center;justify-content:flex-end;gap:20px;padding:0 40px;font-size:22px;box-shadow:none"><span class="tray" style="display:inline-flex;width:34px;height:34px;border-radius:9px;background:#4f5bd5;align-items:center;justify-content:center">P</span><span>9:41</span></div></div>`,
        js: `tl.from("#root .tray", { scale: 0, duration: .5, ease: "back.out(3)" }, 1.0);
    tl.from("#root .ov", { x: 120, opacity: 0, duration: .6, ease: "power3.out" }, 3.2);`,
        sfx: [["click", 1.0, 0.3], ["notify", 3.2, 0.55]],
      };
    }
    case "the-dashboard-on-your-phone":
      return {
        length: 8,
        html: `<div class="stage">
          <div class="chatw" style="width:560px;padding:34px;margin-right:80px;text-align:center"><div style="font-size:26px;font-weight:700;margin-bottom:18px">Settings › Phone and network</div>
            <div id="qr" style="width:300px;height:300px;margin:0 auto;border-radius:14px;background:repeating-conic-gradient(#14172e 0 25%, #fff 0 50%) 0 0/36px 36px;box-shadow:0 0 0 14px #fff, 0 0 0 16px #e3e5f6"></div>
            <div style="margin-top:30px;font-size:24px;color:#50556e">Scan this with your phone</div></div>
          <div class="phone" style="position:relative;transform:scale(.9)"><div class="glass" style="background:#fff">${small ? `<video id="shown-2" src="${footage("phone.mp4")}" data-start="0" data-duration="8" data-media-start="0" data-track-index="0" muted playsinline></video>` : ""}
            <div class="scan" style="position:absolute;left:0;right:0;top:0;bottom:0;background:#14172e;display:flex;align-items:center;justify-content:center;color:#fff;font-size:26px;font-weight:700;text-align:center">Scanning…<div id="bracket" style="position:absolute;width:210px;height:210px;border:5px solid #8a93ff;border-radius:22px"></div></div></div></div></div>`,
        js: `tl.from("#root .chatw", { opacity: 0, x: -40, duration: .6 }, .2);
    tl.from("#root .phone", { opacity: 0, y: 60, duration: .7, ease: "power3.out" }, .4);
    tl.fromTo("#root #bracket", { scale: 1.25, opacity: .4 }, { scale: 1, opacity: 1, duration: 1.2, ease: "power2.inOut", repeat: 1, yoyo: true }, 1.0);
    tl.to("#root .scan", { opacity: 0, duration: .5 }, 3.6);`,
        sfx: [["card", 0.3, 0.2], ["connected", 3.6, 0.55]],
      };
    case "any-screen-at-home": {
      const hasT = existsSync(join(media, "tablet.mp4"));
      return {
        length: 8,
        html: `<div class="stage"><div class="tablet" style="left:140px;top:110px"><div class="glass">${hasT ? `<video id="shown-3" src="${footage("tablet.mp4")}" data-start="0" data-duration="8" data-media-start="0" data-track-index="0" muted playsinline></video>` : ""}</div></div>
          <div class="phone" style="left:830px;top:20px;transform:scale(.8)"><div class="glass" style="background:#fff">${small ? `<video id="shown-4" src="${footage("phone.mp4")}" data-start="0" data-duration="8" data-media-start="0" data-track-index="0" muted playsinline></video>` : ""}</div></div>
          <div class="toast" style="left:120px;bottom:50px;font-size:30px;font-weight:800;padding:18px 30px;letter-spacing:.04em">Code <span style="color:#4f5bd5;font-family:'JetBrains Mono',monospace">4JUU-VHZ8</span></div></div>`,
        js: `tl.from("#root .tablet", { opacity: 0, x: -80, duration: .8, ease: "power3.out" }, .2);
    tl.from("#root .phone", { opacity: 0, x: 80, duration: .8, ease: "power3.out" }, .5);
    tl.from("#root .toast", { opacity: 0, y: 30, duration: .6 }, 1.6);`,
        sfx: [["connected", 1.7, 0.4]],
      };
    }
    default:
      return undefined;
  }
}

function outro(c) {
  const length = short ? 6 : 8.5;
  const [url, ...rest] = c.lines;
  scene(
    "outro",
    length,
    `
    <div class="centre">
      <img class="logo o" src="assets/logo.png" alt="">
      <div class="big o grad">${esc(c.title)}</div>
      <div class="mono o">${esc(url)}</div>
      ${rest.map((l, i) => `<div class="${i === rest.length - 1 ? "small green" : "sub"} o">${esc(l)}</div>`).join("\n      ")}
    </div>`,
    `tl.from("#root .o", { opacity: 0, y: 34, duration: .7, ease: "power3.out", stagger: .16 }, .1);
    tl.from("#root .logo", { scale: .5, rotation: 12, duration: .9, ease: "back.out(1.8)" }, .05);`,
    [["outro", 0.1, 0.8]],
  );
}

// --- build -----------------------------------------------------------------------------------------
const isMain = process.argv[1]?.replace(/\\/g, "/").endsWith("long-video/make-long.mjs");
if (isMain) {
  const S = readScript();
  rmSync(join(dir, "compositions"), { recursive: true, force: true });
  rmSync(assets, { recursive: true, force: true });
  for (const d of ["compositions", "assets/sounds"]) mkdirSync(join(dir, d), { recursive: true });
  for (const s of ["intro", "card", "tap", "click", "notify", "connected", "outro"]) copyFileSync(join(sfxFrom, `${s}.wav`), join(assets, "sounds", `${s}.wav`));
  copyFileSync(join(repo, "docs", "media", "logo.png"), join(assets, "logo.png"));
  copyFileSync(join(media, "music.m4a"), join(assets, "music.m4a"));
  if (!existsSync(join(dir, "hyperframes.json")))
    copyFileSync(join(here, "..", "apps-video", "video", "hyperframes.json"), join(dir, "hyperframes.json"));

  const want = (id) => !only || only.has(id);
  if (want("intro")) intro(S.intro);
  if (short)
    for (const cut of SHORT) {
      const c = S.chapters.find((x) => x.parts.some((q) => q.id === cut.id));
      const p = c?.parts.find((q) => q.id === cut.id);
      if (!p) throw new Error(`No part ${cut.id} in the script.`);
      if (want(p.id)) part(c, { ...p, lines: cut.say ?? (cut.lines ? cut.lines.map((i) => p.lines[i]) : p.lines) }, 0, drawnFor(p.id), cut);
    }
  if (!short) S.slides.forEach((s, i) => want(`solves-${i + 1}`) && tableSlide(i, s));
  for (const c of short ? [] : S.chapters) {
    if (want(`ch${c.n}`)) chapterCard(c);
    c.parts.forEach((p, k) => want(p.id) && part(c, p, k, drawnFor(p.id)));
  }
  if (want("outro")) outro(S.outro);

  let at = 0;
  const starts = {};
  const hosts = scenes
    .map((s) => {
      starts[s.id] = at;
      const h = `      <div id="${s.id}" data-composition-id="${s.id}" data-composition-src="compositions/${s.id}.html" data-start="${r2(at)}" data-duration="${r2(s.duration)}" data-track-index="1" data-track-kind="graphics"></div>`;
      at += s.duration;
      return h;
    })
    .join("\n");
  const audio = sounds
    .map(
      (s, i) =>
        `      <audio id="sfx${i}-${s.name}" class="clip" src="assets/sounds/${s.name}.wav" data-start="${r2(starts[s.scene] + s.at)}" data-duration="${r2(seconds(join(assets, "sounds", `${s.name}.wav`)))}" data-track-index="${10 + (i % 6)}" data-volume="${s.volume}"></audio>`,
    )
    .join("\n");
  const music = `      <audio id="music" class="clip" src="assets/music.m4a" data-start="0" data-duration="${r2(at)}" data-track-index="2" data-volume="0.2" data-media-start="0"></audio>`;
  writeFileSync(
    join(dir, "index.html"),
    `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=1920, height=1080">
    <title>Progressor: ${short ? "in 90 seconds" : "the full tour"}</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
  </head>
  <body style="margin:0">
    <div id="root" data-composition-id="main" data-start="0" data-duration="${r2(at)}" data-width="${W}" data-height="${H}">
${hosts}
${music}
${audio}
    </div>
    <script>
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`,
  );
  mkdirSync(media, { recursive: true });
  writeFileSync(join(media, short ? "segments-short.json" : "segments.json"), JSON.stringify(scenes.map((s) => ({ id: s.id, start: r2(starts[s.id]), length: s.duration })), null, 2));
  const parts = S.chapters.reduce((n, c) => n + c.parts.length, 0);
  const missing = S.chapters.flatMap((c) => c.parts).filter((p) => !takes.has(p.id) && !drawnFor(p.id)).map((p) => p.id);
  console.log(`HyperFrames project in ${dir}: ${scenes.length} scenes, ${r2(at)} s (${Math.floor(at / 60)}:${String(Math.round(at % 60)).padStart(2, "0")}), ${parts} parts in the script, ${sounds.length} sounds.`);
  if (missing.length) console.log(`No take for: ${missing.join(", ")}`);
}
