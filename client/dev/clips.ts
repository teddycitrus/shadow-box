// Turns the labelled test clips into training data for the strike network, frame by frame, through
// the same pose and picture code as the game.
//   /dev/clips.html?save=http://localhost:4600/save/
import { poseModel, Recorder } from './pose.ts';

const q = new URLSearchParams(location.search);
const save = q.get('save');
const log = (s: string) => (document.getElementById('log')!.textContent += `${s}\n`);

interface Clip {
  file: string;
  fps: number;
  from: number;
  to: number;
  kind: string;
  punches?: unknown[];
  defense?: unknown[];
  ignore?: unknown[];
}
const { clips } = (await (await fetch(q.get('labels') ?? '/__clips/labels.json')).json()) as { clips: Clip[] };
const model = await poseModel();
const video = document.createElement('video');
video.muted = true;
const canvas = document.createElement('canvas');
const g = canvas.getContext('2d', { willReadFrequently: true })!;

for (const c of clips) {
  await new Promise((ok, fail) => {
    video.onloadeddata = ok;
    video.onerror = () => fail(new Error(`cannot read ${c.file}`));
    video.src = `${q.get('dir') ?? '/__clips/'}${c.file}`;
  });
  // Webcam size: larger pictures only slow this down.
  const h = Math.min(480, video.videoHeight), w = Math.round((video.videoWidth / video.videoHeight) * h);
  canvas.width = w;
  canvas.height = h;
  model.next();
  const rec = new Recorder();
  const frames = Math.floor(video.duration * c.fps);
  for (let i = 0; i < frames; i++) {
    await new Promise((ok) => {
      video.onseeked = ok;
      video.currentTime = (i + 0.5) / c.fps;
    });
    g.drawImage(video, 0, 0, w, h);
    rec.add(await model.run(g.getImageData(0, 0, w, h).data, w, h));
  }
  const name = c.file.replace(/\.\w+$/, '');
  if (save) await rec.save(save, { name, fps: c.fps, punches: c.punches ?? [], info: { real: true, from: c.from, to: c.to, kind: c.kind, defense: c.defense ?? [], ignore: c.ignore ?? [] } });
  log(`${name}: ${frames} frames`);
}
console.log('BENCH DONE');
