// Speaks each part's line from timeline.json with HyperFrames' local text-to-speech (Kokoro-82M; its model
// is downloaded once into the HyperFrames cache), into videos/working-files/apps-video/voice/<part>.wav.
// make-video.mjs then places each part's voice and lengthens a part when its voice needs it.
//   node scripts/media/apps-video/make-voice.mjs [voice]     (default af_heart)
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { here, repo, timeline } from "./demo.mjs";

const HF = process.env.HYPERFRAMES_CLI ?? (() => { throw new Error("Set HYPERFRAMES_CLI to the HyperFrames CLI's .mjs file."); })();
const voice = process.argv[2] ?? "af_heart";
const out = join(repo, "videos", "working-files", "apps-video", "voice");
mkdirSync(out, { recursive: true });

const parts = [
  ["intro", timeline.intro.line],
  ...timeline.chapters.map((c) => [c.id, c.line]),
  ["outro", timeline.outro.say ?? timeline.outro.line],
];
for (const [id, text] of parts) {
  execFileSync(process.execPath, [HF, "tts", text, "--voice", voice, "--output", join(out, `${id}.wav`)], { cwd: join(here, "video"), stdio: "inherit" });
}
console.log(`Voice for ${parts.length} parts in ${out}.`);
