// Turns a page's screencast (frames that come whenever the page changes) into a video of exactly 30 frames a second.
// ffmpeg's concat list rounds each frame's time, which made a 7 minute take 2 seconds too long; here every
// 30th of a second is given the frame that was on screen then, so the take keeps the clock's time.
//   node scripts/media/long-video/frames.mjs <frames.txt> <out.mp4>     again, from the kept frames
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const FFMPEG = process.env.FFMPEG || "C:/ffmpeg/bin/ffmpeg.exe";
export const FPS = 30;

/** `frames`: { file, seconds } in order, each shown for that long. */
export async function encodeFrames(frames, out, { crf = 16 } = {}) {
  const args = ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p", "-c:v", "libx264", "-crf", String(crf), "-preset", "fast", "-g", "30", "-movflags", "+faststart", out];
  const ff = spawn(FFMPEG, args, { stdio: ["pipe", "inherit", "inherit"], windowsHide: true });
  const closed = once(ff, "close");
  let end = 0;
  let tick = 0;
  for (const f of frames) {
    end += f.seconds;
    if (tick / FPS >= end) continue; // on screen for less than a 30th: another one stands for this moment
    const bytes = readFileSync(f.file);
    for (; tick / FPS < end; tick++) if (!ff.stdin.write(bytes)) await once(ff.stdin, "drain");
  }
  ff.stdin.end();
  const [code] = await closed;
  if (code !== 0) throw new Error(`ffmpeg ended with ${code}`);
  return tick / FPS;
}

/** How long each frame ({ t, file }, t in seconds) was on screen between `from` and `to`. */
export const framesShown = (frames, from, to) =>
  frames.map((f, i) => ({ file: f.file, seconds: Math.max(0, (frames[i + 1]?.t ?? to) - Math.max(from, i === 0 ? from : f.t)) }));

export const writeList = (file, frames) => writeFileSync(file, frames.map((f) => `file '${f.file.replace(/\\/g, "/")}'\nduration ${f.seconds.toFixed(4)}`).join("\n"));

/** The frames of a kept list (file and duration lines). */
export function readList(file) {
  const lines = readFileSync(file, "utf8").split("\n");
  const frames = [];
  for (let i = 0; i + 1 < lines.length; i++) if (lines[i + 1].startsWith("duration ")) frames.push({ file: lines[i].slice(6, -1), seconds: Number(lines[i + 1].slice(9)) });
  return frames;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(`${(await encodeFrames(readList(process.argv[2]), process.argv[3])).toFixed(2)} s`);
