import type { Hand } from '../../../shared/types.ts';
import { ARM, pdist, type BodyFrame } from './keypoints.ts';

/** Distances in shoulder widths (sw), speeds in sw per second, times in ms. */
export const STRIKE = {
  /** A stroke fires once it has covered this much ground from where it was launched... */
  minTravel: 0.45 as number,
  /** ...and was this fast over its fastest step. */
  minSpeed: 6 as number,
  /** Slower than this, the hand is resting: strokes start here and the home position follows. */
  restSpeed: 1.8 as number,
  homeFollowMs: 160 as number,
  /** A stroke ends (and the next is launched) when the hand turns by more than acos(this). */
  turnCos: 0.2 as number,
  /** Heading home (cosine) from at least returnFrom away is a retraction, until it passes home by returnPast. */
  returnCos: 0.6 as number,
  returnFrom: 0.35 as number,
  returnPast: 0.4 as number,
  /** Mostly downward strokes are wind-ups or dropped hands. */
  dropCos: 0.75 as number,
  /** Punches go toward the midline, up or at the camera; a stroke this much outward (cosine) is a hand swinging home. */
  outCos: 0.45 as number,
  /** Faster than any human hand: a tracking glitch, only believed when the next frame agrees. */
  glitchSpeed: 24 as number,
  /** The other hand making the same move (cosine, size ratio) is a guard going up or down. */
  pairCos: 0.8 as number,
  pairRatio: 0.55 as number,
  /** No hand strikes twice within this time. */
  refractoryMs: 170 as number,
  /** Longer than this without a frame and the stroke starts over. */
  maxGapMs: 260 as number,
  neckFollowMs: 90 as number,
  swFollowMs: 1500 as number,
};

export interface P2 {
  x: number;
  y: number;
}

interface Sample extends P2 {
  t: number;
}

interface HandTrack {
  buf: Sample[];
  home: P2 | null;
  /** Where the current stroke was launched. */
  from: Sample | null;
  /** Fastest step of the current stroke. */
  top: number;
  spent: boolean;
  lastFire: number;
}

export interface Strike {
  hand: Hand;
  /** Time of the frame that showed the strike. */
  t: number;
  /** When the stroke was launched. */
  startT: number;
  /** Displacement so far in the hand's own frame: x toward the body midline, y up, in sw. */
  dx: number;
  dy: number;
  speed: number;
}

const newHand = (): HandTrack => ({ buf: [], home: null, from: null, top: 0, spent: false, lastFire: -Infinity });

/**
 * Finds the moment a hand is thrown. Every hand motion is cut into strokes at the points where the
 * hand rests or turns; a stroke that goes out far enough and fast enough is a strike, at once,
 * while the arm is still extending. Strokes that bring the hand home, drop it, or move both hands
 * together are not. Nothing here depends on taught examples, so nothing can veto a real punch.
 */
export class StrikeDetector {
  private hands: Record<Hand, HandTrack> = { left: newHand(), right: newHand() };
  private neck: P2 | null = null;
  private sw: number;
  private lastT = -Infinity;

  constructor(sw: number, private cfg: typeof STRIKE = STRIKE) {
    this.sw = sw;
  }

  /** The player's shoulder width in image units, as followed. */
  get scale(): number {
    return this.sw;
  }

  homeOf(hand: Hand): P2 | null {
    return this.hands[hand].home;
  }

  update(f: BodyFrame): Strike[] {
    const c = this.cfg;
    const ls = f.p.lShoulder, rs = f.p.rShoulder;
    const dt = f.t - this.lastT;
    const nx = (ls.x + rs.x) / 2, ny = (ls.y + rs.y) / 2;
    if (!this.neck || dt > 1000) this.neck = { x: nx, y: ny };
    else {
      const k = 1 - Math.exp(-dt / c.neckFollowMs);
      this.neck.x += (nx - this.neck.x) * k;
      this.neck.y += (ny - this.neck.y) * k;
      // Shoulders overlap on screen when the body turns into a punch, so the width only follows slowly.
      this.sw += (Math.max(this.sw * 0.7, Math.min(this.sw * 1.4, pdist(ls, rs))) - this.sw) * (1 - Math.exp(-dt / c.swFollowMs));
    }
    this.lastT = f.t;
    this.step('left', f);
    this.step('right', f);
    const out: Strike[] = [];
    for (const hand of ['left', 'right'] as const) {
      const s = this.judge(hand);
      if (s) out.push(s);
    }
    return out;
  }

  private step(hand: Hand, f: BodyFrame): void {
    const c = this.cfg;
    const h = this.hands[hand];
    const w = f.p[ARM[hand].wrist];
    const sx = hand === 'left' ? -1 : 1;
    const s: Sample = { t: f.t, x: (sx * (w.x - this.neck!.x)) / this.sw, y: -(w.y - this.neck!.y) / this.sw };
    const prev = h.buf.at(-1);
    h.buf.push(s);
    if (h.buf.length > 24) h.buf.shift();
    if (!prev || !h.home || s.t - prev.t > c.maxGapMs) {
      h.home ??= { x: s.x, y: s.y };
      h.from = s;
      h.top = 0;
      h.spent = false;
      return;
    }
    const dt = (s.t - prev.t) / 1000;
    const vx = (s.x - prev.x) / dt, vy = (s.y - prev.y) / dt;
    const v = Math.hypot(vx, vy);
    if (v < c.restSpeed) {
      const k = 1 - Math.exp(-(s.t - prev.t) / c.homeFollowMs);
      h.home.x += (s.x - h.home.x) * k;
      h.home.y += (s.y - h.home.y) * k;
      h.from = s;
      h.top = 0;
      h.spent = false;
      return;
    }
    const from = h.from ?? prev;
    const ox = prev.x - from.x, oy = prev.y - from.y;
    const o = Math.hypot(ox, oy);
    if (o > 0.08 && (ox * vx + oy * vy) / (o * v) < c.turnCos) {
      h.from = prev;
      h.top = v;
      h.spent = false;
    } else {
      h.from = from;
      h.top = Math.max(h.top, v);
    }
  }

  private judge(hand: Hand): Strike | null {
    const c = this.cfg;
    const h = this.hands[hand];
    const s = h.buf.at(-1)!;
    const from = h.from;
    if (!from || from === s || h.spent || !h.home) return null;
    const dx = s.x - from.x, dy = s.y - from.y;
    const d = Math.hypot(dx, dy);
    if (d < c.minTravel || h.top < c.minSpeed) return null;
    if (s.t - h.lastFire < c.refractoryMs) return null;
    const hx = h.home.x - from.x, hy = h.home.y - from.y;
    const away = Math.hypot(hx, hy);
    if (away > c.returnFrom && (dx * hx + dy * hy) / (d * away) > c.returnCos && (dx * hx + dy * hy) / away < away + c.returnPast) return null;
    if (-dy / d > c.dropCos || -dx / d > c.outCos) return null;
    const prev = h.buf.at(-2)!;
    const step = Math.hypot(s.x - prev.x, s.y - prev.y) / ((s.t - prev.t) / 1000);
    if (step > c.glitchSpeed) return null;
    // Both hands making the same move: compare over this stroke's own time span.
    const ob = this.hands[hand === 'left' ? 'right' : 'left'].buf;
    const o1 = ob.at(-1);
    const o0 = ob.find((q) => q.t >= from.t);
    if (o0 && o1) {
      // Same direction on screen vertically, mirrored sideways: both frames already point x inward.
      const ex = o1.x - o0.x, ey = o1.y - o0.y;
      const e = Math.hypot(ex, ey);
      if (e > c.pairRatio * d && (dx * ex + dy * ey) / (d * e) > c.pairCos) return null;
    }
    h.spent = true;
    h.lastFire = s.t;
    return { hand, t: s.t, startT: from.t, dx, dy, speed: h.top };
  }
}
