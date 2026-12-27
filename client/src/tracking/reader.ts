import type { Body, Hand } from '../../../shared/types.ts';
import { ARM, pdist, type BodyFrame, type Pt } from './keypoints.ts';
import { StrikeDetector, type P2, type Strike } from './strike.ts';

/** Distances in shoulder widths (sw), times in ms. */
export const READ = {
  /** Crouched from this deep on, and upright again once up past crouchUp. Behind the guard a crouch covers the body too. */
  crouchDown: 0.32 as number,
  crouchUp: 0.2 as number,
  /** Where the player stands follows slowly; standing up taller is learned fast, sinking slowly. */
  sideFollowMs: 2_500 as number,
  riseFollowMs: 500 as number,
  sinkFollowMs: 12_000 as number,
  /** A hand is in guard within this distance of where the player showed it (or closer to the face). */
  guardReach: 0.5 as number,
  guardHold: 0.15 as number,
  /** Leaves a hand this long to come back before the guard counts as open. */
  guardGapMs: 90 as number,
  /** Head jumps faster than this (sw per second) are tracking glitches unless the next frame agrees. */
  headGlitch: 14 as number,
};

/** What the player showed while holding a guard: scale and where each hand sits. */
export interface Stance2D {
  /** Shoulder width in frame heights. */
  sw: number;
  /** Head centre in image units. */
  head: P2;
  /** Wrists relative to the head centre, in sw (x toward the player's own left, y up). */
  guard: Record<Hand, P2>;
}

export interface Read {
  t: number;
  body: Body;
  crouched: boolean;
  strikes: Strike[];
  /** Wrists relative to the head centre, in sw (x toward the player's own left, y up). */
  hands: Record<Hand, P2>;
}

/** Centre of the head: nose and ears together move less than the nose when the head turns. */
export function headOf(f: BodyFrame): Pt {
  let x = 0, y = 0, c = 0;
  for (const j of ['nose', 'lEar', 'rEar'] as const) {
    const p = f.p[j];
    const w = p.c < 0.2 ? 0 : p.c;
    x += p.x * w;
    y += p.y * w;
    c += w;
  }
  return c > 0 ? { x: x / c, y: y / c, c: c / 3 } : { ...f.p.nose };
}

export function handsOf(f: BodyFrame, head: P2, sw: number): Record<Hand, P2> {
  const at = (h: Hand): P2 => {
    const w = f.p[ARM[h].wrist];
    return { x: (w.x - head.x) / sw, y: -(w.y - head.y) / sw };
  };
  return { left: at('left'), right: at('right') };
}

/** Median stance over a held guard. */
export function measureStance(frames: BodyFrame[]): Stance2D {
  const med = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
  const sw = med(frames.map((f) => pdist(f.p.lShoulder, f.p.rShoulder)));
  const heads = frames.map(headOf);
  const hands = frames.map((f, i) => handsOf(f, heads[i], sw));
  const g = (h: Hand): P2 => ({ x: med(hands.map((x) => x[h].x)), y: med(hands.map((x) => x[h].y)) });
  return { sw, head: { x: med(heads.map((p) => p.x)), y: med(heads.map((p) => p.y)) }, guard: { left: g('left'), right: g('right') } };
}

/**
 * Turns tracked frames into what the game needs: where the head is, whether the guard is up, and
 * strikes the moment they are thrown.
 */
export class BodyReader {
  readonly strikes: StrikeDetector;
  private home: P2;
  private head: (P2 & { t: number }) | null = null;
  private odd: P2 | null = null;
  private crouched = false;
  private guarded = -Infinity;
  private guardOn = false;

  constructor(readonly stance: Stance2D, private cfg: typeof READ = READ) {
    this.strikes = new StrikeDetector(stance.sw);
    this.home = { ...stance.head };
  }

  update(f: BodyFrame): Read {
    const c = this.cfg;
    const seen = headOf(f), g = this.stance.guard, w = this.strikes.scale;
    const spot = (h: Hand): P2 => ({ x: seen.x + g[h].x * w, y: seen.y - g[h].y * w });
    const strikes = this.strikes.update(f, { left: spot('left'), right: spot('right') });
    const sw = this.strikes.scale;
    const h = this.steady(seen, f.t, sw);
    const dt = Math.max(0, f.t - (this.head?.t ?? f.t));
    this.head = { ...h, t: f.t };
    const k = (ms: number) => 1 - Math.exp(-dt / ms);
    const x = (h.x - this.home.x) / sw, y = (h.y - this.home.y) / sw;
    this.home.x += (h.x - this.home.x) * k(c.sideFollowMs);
    this.home.y += (h.y - this.home.y) * k(y < 0 ? c.riseFollowMs : c.sinkFollowMs);
    if (y >= c.crouchDown) this.crouched = true;
    else if (y <= c.crouchUp) this.crouched = false;
    const hands = handsOf(f, h, sw);
    if (this.inGuard('left', hands) && this.inGuard('right', hands)) this.guarded = f.t;
    this.guardOn = f.t - this.guarded <= c.guardGapMs;
    return { t: f.t, body: { x, y, guard: !this.guardOn ? 'none' : this.crouched ? 'full' : 'high' }, crouched: this.crouched, strikes, hands };
  }

  /** Ignores a one-frame jump of the head (a fist in front of the face), accepts it once it persists. */
  private steady(h: Pt, t: number, sw: number): P2 {
    const p = this.head;
    if (!p) return h;
    const v = Math.hypot(h.x - p.x, h.y - p.y) / sw / Math.max(0.001, (t - p.t) / 1000);
    if (v < this.cfg.headGlitch || (this.odd && Math.hypot(h.x - this.odd.x, h.y - this.odd.y) < 0.3 * sw)) {
      this.odd = null;
      return h;
    }
    this.odd = { x: h.x, y: h.y };
    return p;
  }

  private inGuard(hand: Hand, hands: Record<Hand, P2>): boolean {
    const g = this.stance.guard[hand], p = hands[hand];
    const reach = this.cfg.guardReach + (this.guardOn ? this.cfg.guardHold : 0);
    // Closer to the face than shown is still a guard.
    return Math.hypot(p.x - g.x, p.y - g.y) <= reach || (Math.hypot(p.x, p.y) <= Math.hypot(g.x, g.y) && p.y > g.y - reach);
  }
}
