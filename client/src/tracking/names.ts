import type { Hand, PunchType, Stance } from '../../../shared/types.ts';
import { ARM, type BodyFrame } from './keypoints.ts';
import type { Strike } from './strike.ts';

export type Kind = 'straight' | 'hook' | 'uppercut';

/**
 * A strike is named once the hand has shown where it is going: this long after it was seen, still
 * before the punch arrives in the game. The nearest frame at or past it decides.
 */
export const NAME_MS = 80;

/** The arm's shape on one frame, in shoulder widths: x toward the midline, y up, from the neck. */
interface Arm {
  wx: number;
  wy: number;
  ex: number;
  ey: number;
  sy: number;
  ny: number;
}

function armOf(f: BodyFrame, hand: Hand, sw: number): Arm {
  const { shoulder, elbow, wrist } = ARM[hand];
  const nx = (f.p.lShoulder.x + f.p.rShoulder.x) / 2, ny = (f.p.lShoulder.y + f.p.rShoulder.y) / 2;
  const s = hand === 'left' ? -1 : 1;
  const w = f.p[wrist], e = f.p[elbow];
  return {
    wx: (s * (w.x - nx)) / sw, wy: -(w.y - ny) / sw, ex: (s * (e.x - nx)) / sw, ey: -(e.y - ny) / sw,
    sy: -(f.p[shoulder].y - ny) / sw, ny: -(f.p.nose.y - ny) / sw,
  };
}

export const FEATURES = ['dx', 'dy', 'startNose', 'endNose', 'elbow', 'foreX', 'foreY', 'elbowRise', 'slope'] as const;

/** What tells the punches apart: how far and which way the fist went, and how the arm is bent. */
export function shape(start: BodyFrame, now: BodyFrame, hand: Hand, sw: number): number[] {
  const a = armOf(start, hand, sw), b = armOf(now, hand, sw);
  const dx = b.wx - a.wx, dy = b.wy - a.wy;
  return [dx, dy, a.wy - a.ny, b.wy - b.ny, b.ey - b.sy, b.wx - b.ex, b.wy - b.ey, b.ey - a.ey, Math.atan2(dy, Math.max(0.05, dx))];
}

/**
 * Sideways is a hook, a steep rise from below the chin an uppercut, the rest straight. The limits
 * fit punches of seven people facing the camera: 85% right on whole punches, 69% (90 of 131) at the
 * moment the game has to decide.
 */
export function kindOf(v: number[]): Kind {
  const [dx, dy, start] = v;
  if (dx >= 0.95 && dx > Math.abs(dy)) return 'hook';
  if (dy >= 1.1 && dy > 1.3 * dx && start < -0.5) return 'uppercut';
  return 'straight';
}

export function punchType(kind: Kind, hand: Hand, stance: Stance): PunchType {
  if (kind === 'straight') return hand === (stance === 'orthodox' ? 'left' : 'right') ? 'jab' : 'cross';
  return `${hand}${kind === 'hook' ? 'Hook' : 'Uppercut'}` as PunchType;
}

export function handFor(type: PunchType, stance: Stance): Hand {
  if (type === 'jab') return stance === 'orthodox' ? 'left' : 'right';
  if (type === 'cross') return stance === 'orthodox' ? 'right' : 'left';
  return type.startsWith('left') ? 'left' : 'right';
}

/** Keeps the last moments of the arms and names each strike when its shape is clear. */
export class Namer {
  private frames: BodyFrame[] = [];
  private open: Strike[] = [];

  update(f: BodyFrame, fresh: Strike[], sw: number): { strike: Strike; kind: Kind }[] {
    this.frames.push(f);
    while (this.frames.length > 2 && f.t - this.frames[0].t > 900) this.frames.shift();
    this.open.push(...fresh);
    const out: { strike: Strike; kind: Kind }[] = [];
    this.open = this.open.filter((s) => {
      if (f.t - s.t < NAME_MS) return true;
      out.push({ strike: s, kind: kindOf(shape(...this.reach(s, sw), s.hand, sw)) });
      return false;
    });
    return out;
  }

  /** The frame the strike was launched on and the one where the fist was furthest out: a fast hand may already be on its way back. */
  private reach(s: Strike, sw: number): [BodyFrame, BodyFrame] {
    const from = this.frames.filter((x) => x.t >= s.startT);
    const start = from[0] ?? this.frames[0];
    const a = armOf(start, s.hand, sw);
    let far = start, best = -1;
    for (const f of from) {
      const b = armOf(f, s.hand, sw);
      const d = Math.hypot(b.wx - a.wx, b.wy - a.wy);
      if (d > best) [far, best] = [f, d];
    }
    return [start, far];
  }
}
