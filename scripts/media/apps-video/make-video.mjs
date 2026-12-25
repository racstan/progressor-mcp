// Builds the newcomer video's HyperFrames project (scripts/media/apps-video/video/) from timeline.json, the
// takes' events (videos/working-files/apps-video/clips/*.events.json), the Earshot sounds and, when made, the voice
// (videos/working-files/apps-video/voice/<part>.wav). Colours and type are the dashboard's Light theme
// (src/ui/styles.css: accent #4f5bd5, green #2f8f5b, amber #b4690e, black text on white); there is no
// DESIGN.md for Progressor yet. The browser and window frames, the phone and its notification are drawn;
// what is inside them is the real dashboard and apps on made-up projects.
//   node scripts/media/apps-video/make-video.mjs
// Then check, preview or render it with HyperFrames (see README.md next to this file).
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { here, repo, timeline } from "./demo.mjs";

const T = timeline;
const W = 1920;
const H = 1080;
const FFMPEG = process.env.FFMPEG || "C:/ffmpeg/bin/ffmpeg.exe";
const FFPROBE = FFMPEG.replace(/ffmpeg(\.exe)?$/, "ffprobe$1");
const media = join(repo, "videos", "working-files", "apps-video");
const dir = join(here, "video");
const assets = join(dir, "assets");
rmSync(join(dir, "compositions"), { recursive: true, force: true });
rmSync(assets, { recursive: true, force: true });
for (const d of ["compositions", "assets/clips", "assets/sounds", "assets/voice"]) mkdirSync(join(dir, d), { recursive: true });

const r2 = (n) => Math.round(n * 100) / 100;
const seconds = (file) => Number(execFileSync(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" }));
const events = (clip) => JSON.parse(readFileSync(join(media, "clips", `${clip}.events.json`), "utf8"));
const clipLength = (clip) => seconds(join(media, "clips", `${clip}.mp4`));
const ch = Object.fromEntries(T.chapters.map((c, i) => [c.id, { ...c, n: i + 1 }]));

// --- assets ----------------------------------------------------------------------------------------
for (const c of ["dash-chats", "dash-proof", "dash-detour", "dash-home", "dash-inbox", "desktop-open", "phone-dashboard"])
  copyFileSync(join(media, "clips", `${c}.mp4`), join(assets, "clips", `${c}.mp4`));
for (const s of ["intro", "card", "click", "notify", "connected", "outro"]) copyFileSync(join(media, "sounds", `${s}.wav`), join(assets, "sounds", `${s}.wav`));
copyFileSync(join(repo, "docs", "media", "logo.png"), join(assets, "logo.png"));
// the desktop app's last frame, held under its take once the take has ended
execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-sseof", "-0.2", "-i", join(media, "clips", "desktop-open.mp4"), "-frames:v", "1", join(assets, "desktop-last.png")]);

/** The voice for a part, when it has been made: its file in the project and its length. */
function voiceOf(id) {
  const from = join(media, "voice", `${id}.wav`);
  if (!existsSync(from)) return undefined;
  copyFileSync(from, join(assets, "voice", `${id}.wav`));
  return { src: `assets/voice/${id}.wav`, length: seconds(from) };
}

// --- shared look -----------------------------------------------------------------------------------
const CSS = `
  #root { position: absolute; inset: 0; overflow: hidden; font-family: Inter, sans-serif; color: #000;
    background: radial-gradient(1400px 900px at 50% 10%, #eef0fc 0%, #f7f7fb 55%, #ffffff 100%); }
  .card { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; }
  .label { position: absolute; left: 0; right: 0; top: 924px; text-align: center; font-size: 28px; font-weight: 700; color: #4f5bd5; letter-spacing: .1em; text-transform: uppercase; }
  .caption { position: absolute; left: 120px; right: 120px; top: 966px; text-align: center; font-size: 40px; font-weight: 700; line-height: 1.25; }
  .browser { position: absolute; left: 210px; top: 18px; width: 1500px; height: 884px; border-radius: 12px; overflow: hidden; background: #fff;
    box-shadow: 0 30px 80px rgba(30, 34, 90, .22), 0 0 0 1px rgba(0, 0, 0, .08); }
  .browser .bar { height: 40px; display: flex; align-items: center; gap: 10px; padding: 0 16px; background: #f1f1f4; border-bottom: 1px solid #e4e4e4; }
  .browser .bar i { width: 13px; height: 13px; border-radius: 7px; background: #d0d0d6; }
  .browser .bar .url { margin-left: 18px; padding: 4px 18px; border-radius: 999px; background: #fff; font-size: 18px; color: #444; }
  .screen { position: absolute; left: 0; top: 40px; width: 1500px; height: 844px; overflow: hidden; }
  .zoom { position: absolute; inset: 0; }
  .zoom video { position: absolute; left: 0; top: 0; width: 1500px; height: 844px; }
  .win { position: absolute; left: 150px; top: 60px; width: 1200px; height: 713px; border-radius: 10px; overflow: hidden; background: #fff;
    box-shadow: 0 30px 80px rgba(30, 34, 90, .22), 0 0 0 1px rgba(0, 0, 0, .08); }
  .win .bar { height: 38px; display: flex; align-items: center; gap: 10px; padding-left: 14px; background: #f3f3f3; border-bottom: 1px solid #e4e4e4; font-size: 16px; }
  .win .bar img { width: 18px; height: 18px; }
  .win .bar .ctl { margin-left: auto; display: flex; }
  .win .bar .ctl span { width: 46px; text-align: center; color: #333; }
  .win video { position: absolute; left: 0; top: 38px; width: 1200px; height: 675px; }
  .phone { position: absolute; box-sizing: border-box; width: 384px; height: 824px; border-radius: 54px; background: #111; padding: 12px;
    box-shadow: 0 30px 80px rgba(30, 34, 90, .25); }
  .phone .glass { position: relative; width: 360px; height: 800px; border-radius: 44px; overflow: hidden; background: #fff; }
  .phone video { position: absolute; left: 0; top: 0; width: 360px; height: 800px; object-fit: cover; }
`;

const video = (id, src, start, duration, { mediaStart = 0, rate = 1 } = {}) =>
  `<video id="${id}" class="clip" src="assets/clips/${src}.mp4" data-start="${r2(start)}" data-duration="${r2(duration)}"${mediaStart ? ` data-media-start="${r2(mediaStart)}"` : ""}${rate !== 1 ? ` data-playback-rate="${r2(rate)}"` : ""} data-track-index="0" muted playsinline></video>`;

/** The dashboard in a drawn browser window; the picture can zoom (Recordly-style) with zoom(). */
const browser = (id, inner) => `
    <div class="browser" id="${id}">
      <div class="bar"><i></i><i></i><i></i><span class="url">localhost:4747</span></div>
      <div class="screen"><div class="zoom" id="${id}-zoom">${inner}</div></div>
    </div>`;
/** A zoom on a part of the picture (x, y as fractions of it), held, then back: scene seconds. */
const zoom = (target, { from, to, x, y, scale }) => `
    tl.to("#${target}", { scale: ${scale}, transformOrigin: "${r2(x * 100)}% ${r2(y * 100)}%", duration: .8, ease: "power3.inOut" }, ${r2(from)});
    tl.to("#${target}", { scale: 1, duration: .7, ease: "power3.inOut" }, ${r2(to - 0.7)});`;

const scenes = [];
const sounds = [];
const voices = [];
function scene(id, duration, body, js, sfx = []) {
  scenes.push({ id, duration });
  for (const [name, at] of sfx) sounds.push({ name, scene: id, at });
  writeFileSync(
    join(dir, "compositions", `${id}.html`),
    `<template>
  <style>${CSS}</style>
  <div id="root" data-composition-id="${id}" data-width="${W}" data-height="${H}">${body}
  </div>
  <script>
    const tl = gsap.timeline({ paused: true });${js}
    window.__timelines["${id}"] = tl;
  </script>
</template>
`,
  );
}

/** A part's length: the planned one, or longer when its voice needs it. */
function lengthOf(id, planned) {
  const v = voiceOf(id);
  if (v) voices.push({ id, ...v, at: 0.35 });
  return r2(Math.max(planned, v ? v.length + 1.1 : 0));
}

/** A chapter's label and its one-line caption (the voice's words). */
function band(c, length) {
  return {
    html: `
    <div id="${c.id}-label" class="clip label" data-start="0" data-duration="${r2(length)}" data-track-index="3"><span id="${c.id}-label-t">${c.n} · ${c.title}</span></div>
    <div id="${c.id}-cap" class="clip caption" data-start="0" data-duration="${r2(length)}" data-track-index="4"><span id="${c.id}-cap-t">${c.line}</span></div>`,
    js: `
    tl.fromTo("#${c.id}-label-t", { opacity: 0 }, { opacity: 1, duration: .4 }, 0);
    tl.fromTo("#${c.id}-cap-t", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: .4, ease: "power2.out" }, .15);
    tl.to(["#${c.id}-label-t", "#${c.id}-cap-t"], { opacity: 0, duration: .25 }, ${r2(length - 0.3)});`,
  };
}

/**
 * A dashboard chapter: part of a take in the browser frame, sped or slowed to fill the chapter, with
 * zooms on the parts that matter. `zooms` and `sfx` are in take seconds.
 */
function dashChapter(id, take, { from = 0, to, zooms = [], sfx = [], extra = "", extraJs = "" }) {
  const c = ch[id];
  const length = lengthOf(id, c.length);
  const end = to ?? clipLength(take);
  const rate = (end - from) / length;
  const at = (t) => (t - from) / rate;
  const { html, js } = band(c, length);
  scene(
    id,
    length,
    `${browser(`${id}-b`, video(`${id}-v`, take, 0, length, { mediaStart: from, rate }))}${extra}${html}`,
    `${js}
    tl.fromTo("#${id}-b", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: .5, ease: "power3.out" }, 0);${zooms.map((z) => zoom(`${id}-b-zoom`, { ...z, from: at(z.from), to: Math.min(length - 0.2, at(z.to)) })).join("")}${extraJs}`,
    [["card", 0], ...sfx.map(([n, t]) => [n, r2(at(t))])],
  );
  return { at, length };
}

// --- intro -----------------------------------------------------------------------------------------
{
  const c = T.intro;
  const length = lengthOf("intro", c.length);
  scene(
    "intro",
    length,
    `
    <div class="card">
      <img id="intro-logo" data-hold src="assets/logo.png" alt="" style="width:150px;height:150px">
      <div id="intro-name" data-hold style="font-size:120px;font-weight:900;letter-spacing:-.03em">${c.title}</div>
      <div id="intro-line" style="font-size:44px;max-width:1400px;text-align:center">${c.line}</div>
    </div>`,
    `
    tl.fromTo("#intro-logo", { scale: .9 }, { scale: 1, duration: .9, ease: "back.out(1.6)" }, 0);
    tl.fromTo("#intro-line", { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: .6, ease: "power3.out" }, .5);
    tl.to(["#intro-logo", "#intro-name", "#intro-line"], { opacity: 0, duration: .4 }, ${r2(length - 0.45)});`,
    [["intro", 0.1]],
  );
}

// The Active sessions box (bottom left of the sidebar), as fractions of the picture.
const SESSIONS = { x: 0.03, y: 0.86, scale: 2.2 };
const chats = events("dash-chats");

// --- 1. your AI forgets: a new chat picks up the Meal planner where the last one stopped ----------
dashChapter("forgets", "dash-chats", {
  from: 0.3,
  to: chats.codex - 0.3,
  zooms: [{ from: chats.claude + 0.2, to: chats.codex - 0.4, ...SESSIONS }],
  sfx: [["connected", chats.claude]],
});

// --- 2. switch AI apps: Codex carries on with the same plan and finishes it -------------------------
dashChapter("switch", "dash-chats", {
  from: chats.codex - 0.3,
  zooms: [{ from: chats.codex, to: chats.done - 1.2, ...SESSIONS }],
  sfx: [["connected", chats.codex], ["connected", chats.done]],
});

// --- 3. done comes with proof --------------------------------------------------------------------
{
  const e = events("dash-proof");
  dashChapter("proof", "dash-proof", {
    zooms: [
      { from: e.checks - 0.3, to: e.task - 0.5, x: 0.3, y: 0.2, scale: 1.8 },
      { from: e.task + 0.6, to: clipLength("dash-proof"), x: 0.62, y: 0.92, scale: 1.5 },
    ],
    sfx: [["click", e.task]],
  });
}

// --- 4. drift is visible: a Detour -----------------------------------------------------------------
{
  const e = events("dash-detour");
  dashChapter("detour", "dash-detour", {
    zooms: [{ from: e.detour - 0.4, to: clipLength("dash-detour"), x: 0.6, y: 0.62, scale: 1.45 }],
  });
}

// --- 5. many projects at once on Home --------------------------------------------------------------
dashChapter("home", "dash-home", {});

// --- 6. only what needs you: the Inbox, and the phone's notification --------------------------------
{
  const e = events("dash-inbox");
  const ring = 6.6; // scene seconds: the phone slides in with the notification
  dashChapter("inbox", "dash-inbox", {
    zooms: [{ from: e.question + 0.3, to: clipLength("dash-inbox"), x: 0.62, y: 0.34, scale: 1.4 }],
    sfx: [["click", e.question - 0.6]],
    extra: `
    <div class="phone" id="inbox-phone" data-layout-allow-overlap data-layout-allow-occlusion style="left:1440px;top:150px">
      <div class="glass" style="background:linear-gradient(160deg,#2b2f5e,#4f5bd5)">
        <div style="position:absolute;top:120px;width:100%;text-align:center;color:#fff;font-size:84px;font-weight:300">9:41</div>
        <div id="inbox-note" style="position:absolute;left:14px;right:14px;top:300px;padding:16px 18px;border-radius:22px;background:rgba(255,255,255,.92)">
          <div style="display:flex;align-items:center;gap:8px;font-size:18px;color:#444"><img src="assets/logo.png" alt="" style="width:22px;height:22px">Progressor · recipe-box</div>
          <div style="font-size:24px;font-weight:700;margin-top:8px">Your AI has a question</div>
          <div style="font-size:21px;color:#222;margin-top:4px">Dark mode: follow the phone's setting, or add a switch in the app?</div>
        </div>
      </div>
    </div>`,
    extraJs: `
    tl.fromTo("#inbox-phone", { opacity: 0, y: 160 }, { opacity: 1, y: 0, duration: .7, ease: "power3.out" }, ${ring});
    tl.fromTo("#inbox-note", { opacity: 0, y: -30 }, { opacity: 1, y: 0, duration: .5, ease: "back.out(1.4)" }, ${r2(ring + 0.8)});
    tl.to("#inbox-b", { x: -260, duration: .7, ease: "power3.inOut" }, ${r2(ring - 0.1)});`,
  });
  sounds.push({ name: "notify", scene: "inbox", at: r2(ring + 0.8) });
}

// --- 7. the optional apps: the desktop app opens, then the phone ------------------------------------
{
  const c = ch.apps;
  const length = lengthOf("apps", c.length);
  const d = events("desktop-open");
  const p = events("phone-dashboard");
  const phoneAt = 7.5;
  const desk = Math.min(clipLength("desktop-open"), length);
  const { html, js } = band(c, length);
  scene(
    "apps",
    length,
    `
    <div class="win" id="apps-win">
      <div class="bar"><img src="assets/logo.png" alt=""><span>Progressor</span><div class="ctl"><span>&#8212;</span><span>&#9633;</span><span>&#10005;</span></div></div>
      <img src="assets/desktop-last.png" alt="" style="position:absolute;left:0;top:38px;width:1200px;height:675px">
      ${video("apps-dv", "desktop-open", 0, desk)}
    </div>
    <div class="phone" id="apps-phone" data-layout-allow-overlap data-layout-allow-occlusion style="left:1400px;top:40px">
      <div class="glass">${video("apps-pv", "phone-dashboard", phoneAt, length - phoneAt, { mediaStart: p.dashboard - 0.5, rate: 1.25 })}</div>
    </div>${html}`,
    `${js}
    tl.fromTo("#apps-win", { opacity: 0, scale: .94, y: 30 }, { opacity: 1, scale: 1, y: 0, duration: .7, ease: "power3.out" }, 0);
    tl.fromTo("#apps-phone", { opacity: 0, y: 200 }, { opacity: 1, y: 0, duration: .8, ease: "power3.out" }, ${r2(phoneAt - 0.5)});
    tl.to("#apps-win", { x: -60, scale: .92, duration: .8, ease: "power3.inOut" }, ${r2(phoneAt - 0.7)});`,
    [["card", 0], ["click", r2(d.dashboard ?? 0.7)], ["click", r2(phoneAt + 0.2)]],
  );
}

// --- outro -----------------------------------------------------------------------------------------
{
  const c = T.outro;
  const length = lengthOf("outro", c.length);
  scene(
    "outro",
    length,
    `
    <div class="card">
      <img id="outro-logo" data-hold src="assets/logo.png" alt="" style="width:130px;height:130px">
      <div id="outro-name" style="font-size:110px;font-weight:900;letter-spacing:-.03em">${c.title}</div>
      <div id="outro-line" style="font-size:40px">${T.takeaway}</div>
      <div id="outro-works" style="font-size:30px;color:#333">Works with Claude Code, Codex, Cursor and other AI apps.</div>
      <div id="outro-url" style="margin-top:16px;font:32px 'JetBrains Mono', monospace;color:#4f5bd5">${T.repo}</div>
      <div id="outro-free" style="font-size:30px;color:#2f8f5b;font-weight:700">${c.line}</div>
    </div>`,
    `
    tl.fromTo("#outro-logo", { opacity: 0, scale: .7 }, { opacity: 1, scale: 1, duration: .6, ease: "back.out(1.6)" }, .1);
    tl.fromTo("#outro-name", { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: .5, ease: "power3.out" }, .3);
    tl.fromTo("#outro-line", { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: .5, ease: "power3.out" }, .7);
    tl.fromTo("#outro-works", { opacity: 0 }, { opacity: 1, duration: .5 }, 1.2);
    tl.fromTo("#outro-url", { opacity: 0 }, { opacity: 1, duration: .5 }, 1.6);
    tl.fromTo("#outro-free", { opacity: 0 }, { opacity: 1, duration: .5 }, 2);`,
    [["outro", 0.2]],
  );
}

// --- the root --------------------------------------------------------------------------------------
let at = 0;
const starts = {};
const hosts = scenes
  .map((s) => {
    starts[s.id] = at;
    const h = `      <div id="${s.id}" data-composition-id="${s.id}" data-composition-src="compositions/${s.id}.html" data-start="${r2(at)}" data-duration="${r2(s.duration)}" data-track-index="1" data-track-kind="graphics" data-width="${W}" data-height="${H}"></div>`;
    at += s.duration;
    return h;
  })
  .join("\n");
const total = r2(at);
const audio = [
  ...sounds.map(
    (s, i) =>
      `      <audio id="sfx${i}-${s.name}" class="clip" src="assets/sounds/${s.name}.wav" data-start="${r2(starts[s.scene] + s.at)}" data-duration="${r2(seconds(join(assets, "sounds", `${s.name}.wav`)))}" data-track-index="${5 + (i % 2)}" data-volume="${voices.length ? 0.45 : s.name === "card" ? 0.5 : 0.8}"></audio>`,
  ),
  ...voices.map((v) => `      <audio id="voice-${v.id}" class="clip" src="${v.src}" data-start="${r2(starts[v.id] + v.at)}" data-duration="${r2(v.length)}" data-track-index="7" data-volume="1"></audio>`),
].join("\n");
writeFileSync(
  join(dir, "index.html"),
  `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=1920, height=1080">
    <title>Progressor demo video</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
  </head>
  <body style="margin:0">
    <div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="${W}" data-height="${H}">
${hosts}
${audio}
    </div>
    <script>
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`,
);
const titles = { intro: "Intro", outro: "Get it", ...Object.fromEntries(T.chapters.map((c) => [c.id, c.title])) };
writeFileSync(join(media, "segments.json"), JSON.stringify(scenes.map((s) => ({ id: s.id, title: titles[s.id], start: r2(starts[s.id]) })), null, 2));
console.log(`HyperFrames project in ${dir}: ${scenes.length} scenes, ${total} s, ${sounds.length} sounds, ${voices.length} voice parts.`);
