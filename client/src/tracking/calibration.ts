import { ARM, pdist, type BodyFrame } from './keypoints.ts';
import { handsOf, headOf, measureStance, type Stance2D } from './reader.ts';

/** Framing limits: confidence, and shoulder width and head height in frame heights. */
export const FRAMING = { minSeen: 0.3, minShoulders: 0.09, maxShoulders: 0.5, minHeadY: 0.05 };
/**
 * How long the guard is held, how still, and how close to the face the hands must be (sw). `share` of
 * the pictures in that time have to be good: on a webcam some always show a hand or a shoulder in the
 * wrong place, and starting over for each of them kept people waiting.
 */
export const HOLD = { ms: 1_200, still: 0.35, reach: 1.25, share: 0.75 };

/** Returns null when framing is good, otherwise the instruction to show. */
export function framingCheck(f: BodyFrame | null): string | null {
  if (!f) return 'Step into view';
  const { nose, lShoulder, rShoulder } = f.p;
  const sw = pdist(lShoulder, rShoulder);
  if (nose.c < FRAMING.minSeen || nose.y < FRAMING.minHeadY) return 'Raise the camera or step back';
  if (sw > FRAMING.maxShoulders) return 'Step back';
  if (Math.min(lShoulder.c, rShoulder.c) < FRAMING.minSeen) return 'Show both shoulders';
  if (sw < FRAMING.minShoulders) return 'Move closer';
  return null;
}

/** Loose guard check usable before calibration: both wrists up by the face. */
export function looksLikeGuard(f: BodyFrame): boolean {
  const sw = pdist(f.p.lShoulder, f.p.rShoulder);
  const h = handsOf(f, headOf(f), sw);
  return (['left', 'right'] as const).every((x) => f.p[ARM[x].wrist].c > 0.15 && Math.hypot(h[x].x, h[x].y) < HOLD.reach && h[x].y > -1.05);
}

export type CalibrationStatus =
  | { stage: 'framing'; message: string }
  | { stage: 'hold'; message: string; progress: number }
  | { stage: 'done'; stance: Stance2D };

/** Watches for a guard held still and measures the player from it. */
export class Calibrator {
  /** The last HOLD.ms of pictures: good ones as frames, the others as what was wrong with them. */
  private recent: { t: number; frame: BodyFrame | null; message: string }[] = [];
  private done: Stance2D | null = null;

  reset(): void {
    this.recent = [];
    this.done = null;
  }

  update(f: BodyFrame | null): CalibrationStatus {
    if (this.done) return { stage: 'done', stance: this.done };
    const framing = framingCheck(f), t = f?.t ?? (this.recent.at(-1)?.t ?? -40) + 40;
    const message = framing ?? (looksLikeGuard(f!) ? '' : 'Hands up by your face');
    this.recent.push({ t, frame: message ? null : f, message });
    while (t - this.recent[0].t > HOLD.ms) this.recent.shift();

    const good = this.recent.flatMap((r) => (r.frame ? [r.frame] : []));
    if (good.length < this.recent.length * 0.5) {
      // Say what is wrong most of the time, not what the last picture happened to show; the newest wins a tie.
      const count = new Map<string, number>();
      for (const r of [...this.recent].reverse()) if (r.message) count.set(r.message, (count.get(r.message) ?? 0) + 1);
      const most = [...count].sort((a, b) => b[1] - a[1])[0][0];
      return most === 'Hands up by your face' ? { stage: 'hold', message: most, progress: 0 } : { stage: 'framing', message: most };
    }
    const still = steady(good);
    const held = (t - this.recent[0].t) / HOLD.ms, share = still.length / this.recent.length;
    if (held > 0.95 && share >= HOLD.share) {
      this.done = measureStance(still);
      return { stage: 'done', stance: this.done };
    }
    return { stage: 'hold', message: 'Hold still', progress: Math.min(0.95, held * Math.min(1, share / HOLD.share)) };
  }
}

/** The frames in which both hands are close to where they are most of the time. */
function steady(frames: BodyFrame[]): BodyFrame[] {
  const mid = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
  const usual = (j: 'lWrist' | 'rWrist') => ({ x: mid(frames.map((f) => f.p[j].x)), y: mid(frames.map((f) => f.p[j].y)), c: 1 });
  const l = usual('lWrist'), r = usual('rWrist'), sw = mid(frames.map((f) => pdist(f.p.lShoulder, f.p.rShoulder)));
  return frames.filter((f) => Math.max(pdist(f.p.lWrist, l), pdist(f.p.rWrist, r)) <= HOLD.still * sw);
}
