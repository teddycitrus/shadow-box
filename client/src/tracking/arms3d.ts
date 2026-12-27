import type { Hand } from '../../../shared/types.ts';
import { ARM, pdist, type BodyFrame, type Pt } from './keypoints.ts';
import { headOf } from './reader.ts';

export interface P3 {
  x: number;
  y: number;
  z: number;
}

/** One arm as the player holds it, in metres from their eyes: x to their right, y up, z forward, level with the floor. */
export interface ArmAt {
  wrist: P3;
  elbow: P3;
  shoulder: P3;
}

/** Body sizes in metres, and the camera's focal length in frame heights (about 49 degrees tall). */
export const BODY = { shoulders: 0.38, upper: 0.3, fore: 0.27, focal: 1.1 };
/** Metres added to the height of a fist that is out: for a screen leaning back as most do, and the range it may take. */
const RISE = { start: 0.15, min: -0.5, max: 0.6 };
/** The whole of it applies from this share of the full reach on; hands at home need less. */
const RISE_FROM = 0.6;
/** A straight at somebody's face ends this far below one's own eyes. */
export const FACE_BELOW_EYE = 0.06;
/** Punches at the face that set the reference, and how many of the last ones count. */
export const WARM_UP = 3;
const KEEP = 9;
/** Later punches this close to the height of a face still refine the reference; body punches must not move it. */
const SAME_LEVEL = 0.12;
/** The warm-up punches have to end within this of their middle one; reaching for the laptop is not a punch at a face. */
const AGREE = 0.12;
/** Punches after which the warm-up ends anyway, with the best of what was seen: nobody may be stuck in it. */
const ENOUGH = 7;
/** How far in front of the eyes the wrists are in guard and at full reach, until they have been measured. */
const REACH = { rest: 0.22, full: 0.46 };

/** Smooths a value that is mostly still, and lets fast moves through (One Euro filter). */
class Euro {
  private v: number | null = null;
  private d = 0;
  constructor(private calm: number, private eager: number) {}
  next(x: number, dt: number): number {
    if (this.v === null || dt > 0.5) {
      this.v = x;
      this.d = 0;
      return x;
    }
    const k = (hz: number) => 1 / (1 + 1 / (2 * Math.PI * hz * Math.max(dt, 0.001)));
    this.d += ((x - this.v) / Math.max(dt, 0.001) - this.d) * k(3);
    this.v += (x - this.v) * k(this.calm + this.eager * Math.abs(this.d));
    return this.v;
  }
}

const filters = () => ({ x: new Euro(3.5, 4), y: new Euro(3.5, 4), z: new Euro(1.8, 3.5) });
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/**
 * Rebuilds both arms in 3D from one flat picture. An upper arm and a forearm do not change length,
 * so how short they look says how much they point at the camera: the elbow is where the line of
 * sight through it meets a sphere of one upper arm around the shoulder, and the wrist follows from
 * the elbow the same way. Of the two solutions the nearer one is taken, since boxers' hands are in
 * front of them.
 *
 * Heights only mean something next to the player's own punches, because the lean of the screen, the
 * lens and the height of the camera are unknown. The first punches at the opponent's face set that
 * reference: afterwards a punch thrown the same way ends FACE_BELOW_EYE under the eyes.
 */
export class ArmSolver {
  private size: number | null = null;
  private lastT = 0;
  private f = { head: filters(), left: { wrist: filters(), elbow: filters() }, right: { wrist: filters(), elbow: filters() } };
  /** Heights the correction was learned from, or, during the warm-up, all that were offered. */
  private rises: number[] = [];
  private fulls: number[] = [];
  private learned = false;
  private tries = 0;
  /** The warm-up ended without punches that agree: the first three that do still set the reference. */
  private guessed = false;
  /** Punches in a row that went over the opponent's head: nobody does that, so the reference is off. */
  private over: number[] = [];
  private lift = RISE.start;
  private rest = REACH.rest;
  /** Recent wrists before any correction, to find where a punch ended. */
  private trail: Record<Hand, { t: number; p: P3 }[]> = { left: [], right: [] };
  private busyUntil = 0;

  constructor(rise?: number) {
    if (rise !== undefined) this.lift = clamp(rise, RISE.min, RISE.max);
  }

  /** What puts punches at the face at the height of a face, in metres. */
  get rise(): number {
    return this.lift;
  }

  /** Punches so far that agree on a height, up to WARM_UP. */
  get warm(): number {
    return this.learned ? WARM_UP : Math.min(WARM_UP - 1, agreeing(this.rises).length);
  }

  /** How far in front of the eyes this player's wrists are in guard and at full reach, metres. */
  get reach(): { rest: number; full: number } {
    const full = this.fulls.length ? clamp(median(this.fulls), 0.3, 0.6) : REACH.full;
    return { rest: Math.min(this.rest, full - 0.1), full };
  }

  /** A strike was seen: until it is over, the hands say nothing about the guard. */
  threw(t: number): void {
    this.busyUntil = t + 500;
  }

  /**
   * Where the fist of a strike went: the point furthest from where it was launched. The reference is
   * learned from the same number the game decides on, so the two always agree.
   */
  fist(hand: Hand, from: number): P3 | null {
    const end = this.furthest(hand, from);
    if (!end) return null;
    this.learn(end);
    if (!this.learned && ++this.tries >= ENOUGH) this.settle();
    return this.level(end);
  }

  /** The same while the strike is still under way: a first guess, nothing is learned from it. */
  peek(hand: Hand, from: number): P3 | null {
    const end = this.furthest(hand, from);
    return end && this.level(end);
  }

  private furthest(hand: Hand, from: number): P3 | null {
    const seen = this.trail[hand].filter((q) => q.t >= from);
    if (!seen.length) return null;
    const a = seen[0].p, gone = (p: P3) => Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z);
    return seen.reduce((b, c) => (gone(c.p) > gone(b.p) ? c : b)).p;
  }

  update(f: BodyFrame): Record<Hand, ArmAt> {
    const dt = this.size === null ? 1 : (f.t - this.lastT) / 1000;
    this.lastT = f.t;
    const { lShoulder: ls, rShoulder: rs, nose } = f.p;
    const mid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2, c: 1 };
    // Turning the body narrows the shoulders on screen, so the head's height above them counts too.
    const size = Math.max(pdist(ls, rs), pdist(nose, mid) * 1.15);
    this.size = this.size === null ? size : this.size + (clamp(size, this.size * 0.8, this.size * 1.3) - this.size) * (1 - Math.exp(-dt / 0.8));
    const far = (BODY.focal * BODY.shoulders) / this.size;
    const cx = (f.aspect ?? 4 / 3) / 2;
    const ray = (p: Pt): P3 => ({ x: (p.x - cx) / BODY.focal, y: (p.y - 0.5) / BODY.focal, z: 1 });
    const at = (p: Pt, z: number): P3 => {
      const r = ray(p);
      return { x: r.x * z, y: r.y * z, z };
    };
    const smooth = (q: ReturnType<typeof filters>, p: P3): P3 => ({ x: q.x.next(p.x, dt), y: q.y.next(p.y, dt), z: q.z.next(p.z, dt) });
    // The face sits a little in front of the shoulders.
    const eye = smooth(this.f.head, at(headOf(f), far - 0.06));

    const out = {} as Record<Hand, ArmAt>;
    for (const hand of ['left', 'right'] as const) {
      const { shoulder, elbow, wrist } = ARM[hand];
      const s = at(f.p[shoulder], far);
      const e = meet(s, ray(f.p[elbow]), BODY.upper);
      const w = meet(e, ray(f.p[wrist]), BODY.fore);
      const e2 = smooth(this.f[hand].elbow, e), w2 = smooth(this.f[hand].wrist, w);
      const raw = { x: eye.x - w2.x, y: eye.y - w2.y, z: eye.z - w2.z };
      const tr = this.trail[hand];
      tr.push({ t: f.t, p: raw });
      while (tr[0].t < f.t - 600) tr.shift();
      out[hand] = { wrist: this.level(raw), elbow: this.level({ x: eye.x - e2.x, y: eye.y - e2.y, z: eye.z - e2.z }), shoulder: this.level({ x: eye.x - s.x, y: eye.y - s.y, z: eye.z - s.z }) };
    }
    if (f.t > this.busyUntil) {
      const z = clamp((out.left.wrist.z + out.right.wrist.z) / 2, 0.08, 0.32);
      this.rest += (z - this.rest) * (1 - Math.exp(-Math.min(dt, 0.2) / 3));
    }
    return out;
  }

  /**
   * From the camera's frame to one that is level with the floor. A plain shift of the height: what is
   * learned holds the errors of the lens and of the player's size as well, so turning the arm by it
   * spoils its reach, and scaling it with the reach turns noise in depth into noise in height.
   */
  private level(p: P3): P3 {
    return { x: p.x, y: p.y + this.lift * clamp(p.z / (RISE_FROM * this.reach.full), 0, 1), z: p.z };
  }

  /** Ends the warm-up with the heights that agree best, or with what suits most screens. Later punches still correct it. */
  settle(): void {
    if (this.learned) return;
    const same = agreeing(this.rises);
    if (same.length > 1) this.lift = median(same);
    this.rises = [];
    this.learned = this.guessed = true;
  }

  private learn(end: P3): void {
    const rise = -FACE_BELOW_EYE - end.y;
    if (end.z < 0.15 || rise < RISE.min || rise > RISE.max) return;
    if (this.learned && !this.guessed) {
      const high = this.lift - rise;
      this.over = high > SAME_LEVEL ? [...this.over, rise] : [];
      if (agreeing(this.over).length >= WARM_UP) this.rises = agreeing(this.over);
      else if (Math.abs(high) <= SAME_LEVEL) this.rises.push(rise);
      else return;
    } else this.rises.push(rise);
    if (this.rises.length > KEEP) this.rises.shift();
    this.fulls.push(end.z);
    if (this.fulls.length > KEEP) this.fulls.shift();
    const same = agreeing(this.rises);
    if (!this.learned || this.guessed) {
      if (same.length < WARM_UP) return;
      this.rises = same;
      this.learned = true;
      this.guessed = false;
    }
    this.lift = median(this.rises);
  }
}

/** The largest group of heights that lie within AGREE of one of them. */
function agreeing(a: number[]): number[] {
  return a.map((m) => a.filter((x) => Math.abs(x - m) <= AGREE)).reduce((x, y) => (y.length > x.length ? y : x), []);
}

/** Where a line of sight first meets a sphere of radius r around c, or the closest it gets. */
function meet(c: P3, d: P3, r: number): P3 {
  const a = d.x * d.x + d.y * d.y + d.z * d.z;
  const b = d.x * c.x + d.y * c.y + d.z * c.z;
  const q = b * b - a * (c.x * c.x + c.y * c.y + c.z * c.z - r * r);
  const k = (b - Math.sqrt(Math.max(0, q))) / a;
  return { x: d.x * k, y: d.y * k, z: d.z * k };
}
