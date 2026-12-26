// Tracking lab: the camera (or a test clip with ?replay=/__clips/<name>.mp4) through the same input
// code as the game, with every strike listed as it is seen.
import { CameraInput } from '../src/tracking/input.ts';
import { WebcamBox } from '../src/ui/webcam.ts';

const input = new CameraInput();
const box = new WebcamBox(input.video);
document.getElementById('view')!.append(box.root);
const stats = document.getElementById('stats')!, hits = document.getElementById('hits')!;
const seen: { t: number; type: string; hand: string; target: string; age: number }[] = [];
Object.assign(globalThis, { __seen: seen });
input.onTick = (tick) => {
  for (const p of tick.punches) {
    const age = performance.now() - p.at;
    seen.push({ t: input.video.currentTime, type: p.type, hand: p.hand, target: p.target, age });
    const el = document.createElement('div');
    el.textContent = `${input.video.currentTime.toFixed(2)} s  ${p.type} ${p.target}  speed ${p.speed.toFixed(1)}  named ${age.toFixed(0)} ms after it was seen`;
    hits.prepend(el);
  }
};
const loop = () => {
  box.draw(input.frame, input.video, input.calibrated);
  stats.textContent = `${input.stats}\n${input.calibrated ? 'calibrated' : JSON.stringify(input.status)}`;
  requestAnimationFrame(loop);
};
loop();
input.start().catch((e: unknown) => (stats.textContent = String(e)));
