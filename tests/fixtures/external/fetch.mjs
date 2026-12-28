// Brings the external clips back for as long as it takes to extract from them.
//   node tests/fixtures/external/fetch.mjs [filter] [--force]
//   node tests/fixtures/external/fetch.mjs --discard
// Needs yt-dlp and ffmpeg on the PATH. Each source is downloaded once at up to 720p into a
// temporary folder, trimmed frame by frame and deleted. --discard deletes the trimmed clips;
// they show other people and are not kept. Authors and licences are in SOURCES.md.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

// id: YouTube id. from, length: seconds of the source. fps: the source's own rate, kept.
const CLIPS = [
  { file: "kitchen-webcam.mp4", id: "0x9gsEIpoO8", from: 1, length: 23.4, fps: "30" },
  { file: "hangout-slips.mp4", id: "Y8TGlMLvlD8", from: 2221.2, length: 8.8, fps: "30" },
  { file: "low-camera-wraps.mp4", id: "YnLUVtWYZSc", from: 0, length: 23.1, fps: "30" },
  { file: "home-gloves.mp4", id: "bd8wwUIRuFs", from: 8, length: 11.4, fps: "30" },
  { file: "wall-combos.mp4", id: "aeyRWUyunGM", from: 40.1, length: 16.7, fps: "30" },
  { file: "terrace-straights.mp4", id: "YfklgPxZqjo", from: 13, length: 7.6, fps: "25" },
  { file: "uppercuts-60fps.mp4", id: "z11FdCmioCk", from: 201, length: 15.7, fps: "60", vf: "crop=404:480:438:130" },
  { file: "dorm-webcam.mp4", id: "W6e64iSHRw4", from: 477, length: 9.6, fps: "30" },
  { file: "neg-dorm-talk.mp4", id: "W6e64iSHRw4", from: 552, length: 14.6, fps: "30" },
  { file: "neg-cap-and-glove.mp4", id: "Y8TGlMLvlD8", from: 2576.2, length: 16.8, fps: "30" },
  { file: "neg-hands-talk.mp4", id: "Y8TGlMLvlD8", from: 60, length: 22, fps: "30" },
  { file: "neg-arm-sweeps.mp4", id: "x0HhFLENVcE", from: 3.4, length: 20, fps: "30" },
  { file: "neg-arm-wave.mp4", id: "qeCJeATNEVo", from: 145, length: 14.5, fps: "60" },
  { file: "neg-signing.mp4", id: "3siOfcl76rc", from: 63.75, length: 16.6, fps: "30000/1001", vf: "crop=540:720:740:0" },
];

const args = process.argv.slice(2);
if (args.includes("--discard")) {
  for (const c of CLIPS) rmSync(join(here, c.file), { force: true });
  console.log("clips deleted");
  process.exit();
}
const force = args.includes("--force");
const filter = args.find((a) => !a.startsWith("--")) ?? "";
const cache = mkdtempSync(join(tmpdir(), "boxing-external-"));

const FORMAT = "bv*[height<=720][vcodec^=avc1][protocol=https]/bv*[width<=720][vcodec^=avc1][protocol=https]";
const run = (cmd, a) => execFileSync(cmd, a, { stdio: ["ignore", "ignore", "inherit"] });

let failed = 0;
for (const c of CLIPS.filter((c) => c.file.includes(filter))) {
  const out = join(here, c.file);
  if (existsSync(out) && !force) {
    console.log(`have ${c.file}`);
    continue;
  }
  try {
    const src = join(cache, `${c.id}.mp4`);
    if (!existsSync(src)) run("yt-dlp", ["-q", "--no-warnings", "-f", FORMAT, "-o", src, `https://www.youtube.com/watch?v=${c.id}`]);
    run("ffmpeg", [
      "-v", "error", "-y", "-threads", "2", "-ss", String(c.from), "-i", src, "-t", String(c.length), "-an",
      ...(c.vf ? ["-vf", c.vf] : []),
      "-r", c.fps, "-fps_mode", "cfr", "-c:v", "libx264", "-preset", "medium", "-crf", "18",
      "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-threads", "2", out,
    ]);
    console.log(`made ${c.file}`);
  } catch (e) {
    failed++;
    console.error(`failed ${c.file}: ${e.message.split("\n")[0]}`);
  }
}
rmSync(cache, { recursive: true, force: true });
process.exitCode = failed ? 1 : 0;
