import { ARM, pdist, type BodyFrame } from './keypoints.ts';
import { handsOf, headOf, measureStance, type Stance2D } from './reader.ts';

/** Framing limits: confidence, and shoulder width and head height in frame heights. */
export const FRAMING = { minSeen: 0.3, minShoulders: 0.13, maxShoulders: 0.5, minHeadY: 0.05 };
/** How long the guard is held, how still, and how close to the face the hands must be (sw). */
export const HOLD = { ms: 1_200, still: 0.3, reach: 1.25 };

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
  private frames: BodyFrame[] = [];
  private done: Stance2D | null = null;

  reset(): void {
    this.frames = [];
    this.done = null;
  }

  update(f: BodyFrame | null): CalibrationStatus {
    if (this.done) return { stage: 'done', stance: this.done };
    const msg = framingCheck(f);
    if (msg || !f) {
      this.frames = [];
      return { stage: 'framing', message: msg ?? 'Step into view' };
    }
    if (!looksLikeGuard(f)) {
      this.frames = [];
      return { stage: 'hold', message: 'Hands up by your face', progress: 0 };
    }
    const first = this.frames[0];
    if (first) {
      const sw = pdist(f.p.lShoulder, f.p.rShoulder);
      if (Math.max(pdist(f.p.lWrist, first.p.lWrist), pdist(f.p.rWrist, first.p.rWrist)) / sw > HOLD.still) this.frames = [];
    }
    this.frames.push(f);
    const progress = Math.min(1, (f.t - this.frames[0].t) / HOLD.ms);
    if (progress < 1) return { stage: 'hold', message: 'Hold still', progress };
    this.done = measureStance(this.frames);
    return { stage: 'done', stance: this.done };
  }
}
