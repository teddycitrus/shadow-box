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
  /**
   * A hand that rested low and goes up to its own guard is not a punch. Toward the guard (cosine
   * guardCos) from at least guardFrom away a stroke counts only once it is guardPast beyond it, or
   * when the network is at least guardNet in favour.
   */
  guardCos: 0.8 as number,
  guardFrom: 0.3 as number,
  guardPast: 0.15 as number,
  guardNet: 0.45 as number,
  /** Mostly downward strokes are wind-ups or dropped hands. */
  dropCos: 0.75 as number,
  /** Punches go toward the midline, up or at the camera; a stroke this much outward (cosine) is a hand swinging home. */
  outCos: 0.45 as number,
  /** Faster than any human hand: a tracking glitch, only believed when the next frame agrees. */
  glitchSpeed: 24 as number,
  /** The other hand making the same move (cosine, size ratio) is a guard going up or down. */
  pairCos: 0.8 as number,
  pairRatio: 0.55 as number,
  /** No hand strikes twice within this time; the fastest double on record is 233 ms apart. */
  refractoryMs: 220 as number,
  /** A hand the camera can hardly make out (confidence below this over the stroke) jumps about; it needs the network at guardNet. */
  seenMin: 0.3 as number,
  /** Longer than this without a frame and the stroke starts over. */
  maxGapMs: 260 as number,
  /**
   * The strike network's say (see strike-net.ts). At netSure it calls a strike by itself, once
   * until it has dropped below netRearm.
   */
  netSure: 0.65 as number,
  netRearm: 0.35 as number,
  /**
   * A stroke counts while the network sees a punch: at least netNow on the picture that completes the
   * stroke, or within netWaitMs of it. What it saw before belongs to the punch before; an arm on its
   * way back looked like a second punch for that reason.
   */
  netNow: 0.4 as number,
  netWaitMs: 70 as number,
  /**
   * And while the arm really moves: wrist or elbow this fast (sw per second) over a tenth of a second.
   * The network also likes an arm that is slowly stretched out, which is not a punch.
   */
  minPace: 3.4 as number,
  paceMs: 80 as number,
  /** With the network at least this much in favour, a stroke needs only softShare of the travel and speed. */
  netLikely: 0.3 as number,
  softShare: 0.7 as number,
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
  /** Highest reading of the last few frames, and whether the network may call the next strike. */
  net: number[];
  armed: boolean;
  /** Confidence in the wrist over the last few frames. */
  seen: number;
  /** A stroke the network has not agreed to yet. */
  held: Strike | null;
  /** Elbow in the frame of the samples in buf, for the pace. */
  elbows: Sample[];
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

const newHand = (): HandTrack => ({ buf: [], home: null, from: null, top: 0, spent: false, lastFire: -Infinity, net: [], armed: true, seen: 1, held: null, elbows: [] });

/**
 * Finds the moment a hand is thrown, from the joints and, when there is a picture, from what the
 * strike network sees in it; either is enough. From the joints: every hand motion is cut into strokes at the points where the
 * hand rests or turns; a stroke that goes out far enough and fast enough is a strike, at once,
 * while the arm is still extending. Strokes that bring the hand home, drop it, or move both hands
 * together are not.
 */
export class StrikeDetector {
  private hands: Record<Hand, HandTrack> = { left: newHand(), right: newHand() };
  private neck: P2 | null = null;
  private sw: number;
  private lastT = -Infinity;
  private guard: Record<Hand, P2> | null = null;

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

  /** `guard` is where each hand is held in guard on this frame, in image units, when that is known. */
  update(f: BodyFrame, guard: Record<Hand, P2> | null = null): Strike[] {
    const c = this.cfg;
    this.guard = guard;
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
      const h = this.hands[hand];
      const p = f.net?.[hand].p;
      if (p !== undefined) {
        h.net.push(p);
        if (h.net.length > 3) h.net.shift();
        if (p < c.netRearm) h.armed = true;
      }
      const sure = p !== undefined && h.armed && p >= c.netSure;
      let s = this.judge(hand) ?? (sure ? this.called(hand) : null);
      if (p !== undefined) {
        if (h.held && f.t - h.held.t > c.netWaitMs) h.held = null;
        const now = p >= c.netNow && this.pace(hand) >= c.minPace;
        if (s && !now) {
          h.held ??= s;
          s = null;
        } else if (h.held && now) s = { ...(s ?? h.held), t: f.t, startT: h.held.startT };
      }
      if (!s || s.t - h.lastFire < c.refractoryMs) continue;
      if (p !== undefined && h.seen < c.seenMin && Math.max(...h.net) < c.guardNet) continue;
      h.spent = true;
      h.armed = false;
      h.held = null;
      h.lastFire = s.t;
      out.push(s);
    }
    return out;
  }

  /** A strike only the picture shows: the hand may hardly have moved on screen. */
  private called(hand: Hand): Strike {
    const h = this.hands[hand];
    const s = h.buf.at(-1)!;
    const from = h.from && h.from !== s && s.t - h.from.t < 400 ? h.from : h.buf.find((q) => s.t - q.t <= 130) ?? s;
    return { hand, t: s.t, startT: from.t, dx: s.x - from.x, dy: s.y - from.y, speed: Math.max(h.top, 8) };
  }

  /** Fastest tenth of a second of the wrist or the elbow in the last fifth of one. */
  private pace(hand: Hand): number {
    const { paceMs } = this.cfg, h = this.hands[hand], now = h.buf.at(-1)!.t;
    let top = 0;
    for (const way of [h.buf, h.elbows]) way.forEach((a, i) => {
      const b = now - a.t > 230 ? undefined : way.slice(i + 1).find((q) => q.t - a.t >= paceMs);
      if (b) top = Math.max(top, (1000 * Math.hypot(b.x - a.x, b.y - a.y)) / (b.t - a.t));
    });
    return top;
  }

  private step(hand: Hand, f: BodyFrame): void {
    const c = this.cfg;
    const h = this.hands[hand];
    const w = f.p[ARM[hand].wrist];
    const sx = hand === 'left' ? -1 : 1;
    const s: Sample = { t: f.t, x: (sx * (w.x - this.neck!.x)) / this.sw, y: -(w.y - this.neck!.y) / this.sw };
    h.seen += (w.c - h.seen) * 0.4;
    const prev = h.buf.at(-1);
    h.buf.push(s);
    if (h.buf.length > 24) h.buf.shift();
    const e = f.p[ARM[hand].elbow];
    h.elbows.push({ t: f.t, x: (e.x - this.neck!.x) / this.sw, y: (e.y - this.neck!.y) / this.sw });
    if (h.elbows.length > 24) h.elbows.shift();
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
    // Over a long gap between frames the average hides the peak of the stroke.
    const peak = v * (1 + Math.min(0.25, Math.max(0, (s.t - prev.t - 34) / 400)));
    const from = h.from ?? prev;
    const ox = prev.x - from.x, oy = prev.y - from.y;
    const o = Math.hypot(ox, oy);
    if (o > 0.08 && (ox * vx + oy * vy) / (o * v) < c.turnCos) {
      h.from = prev;
      h.top = peak;
      h.spent = false;
    } else {
      h.from = from;
      h.top = Math.max(h.top, peak);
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
    const k = Math.max(0, ...h.net) >= c.netLikely ? c.softShare : 1;
    if (d < c.minTravel * k || h.top < c.minSpeed * k) return null;
    const hx = h.home.x - from.x, hy = h.home.y - from.y;
    const away = Math.hypot(hx, hy);
    if (away > c.returnFrom && (dx * hx + dy * hy) / (d * away) > c.returnCos && (dx * hx + dy * hy) / away < away + c.returnPast) return null;
    const g = this.guard?.[hand];
    if (g) {
      const gx = ((hand === 'left' ? -1 : 1) * (g.x - this.neck!.x)) / this.sw - from.x, gy = -(g.y - this.neck!.y) / this.sw - from.y;
      const far = Math.hypot(gx, gy);
      if (far > c.guardFrom && (dx * gx + dy * gy) / (d * far) > c.guardCos && d < far + c.guardPast && Math.max(0, ...h.net) < c.guardNet) return null;
    }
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
    return { hand, t: s.t, startT: from.t, dx, dy, speed: h.top };
  }
}
