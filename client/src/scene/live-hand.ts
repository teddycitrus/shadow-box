import * as THREE from 'three';
import type { ArmAt, P3 } from '../tracking/arms3d.ts';
import type { Outcome } from '../../../shared/types.ts';

/** What one of the player's real arms looks like in the game this instant, in metres from the eyes: x right, y up, z forward. */
export interface HandGoal {
  wrist: THREE.Vector3;
  /** Which way the elbow hangs and the thumb points; x is measured outward from the body for both hands. */
  elbow: THREE.Vector3;
  thumb: THREE.Vector3;
}

/** Wrist distance from the eyes in the game: in guard, with a slow arm stretched out, and at the target. */
const DEPTH = { near: 0.46, slow: 0.68, hook: 0.7, straight: 0.82 };
/** Time for the glove to cover what the camera has not seen yet of a strike, and to let go of it again, seconds. */
const REACH = { out: 0.075, hold: 0.17, back: 0.06 };
/** The last known speed carries a hand for this long at most between two camera frames, seconds. */
const CARRY = 0.05;
/** How much of the way to the exact point of contact the glove is drawn once it is known. */
const PULL = 0.8;

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};

/**
 * Turns the tracked arm into the glove on screen. The glove is always where the player's fist is;
 * two things are added. Depth is stretched, because a real arm is shorter than the gap to the
 * opponent. And a strike completes its reach: a camera takes 20 to 30 pictures a second and a jab is
 * out and back in five of them, so the picture with the arm at full length is often never taken.
 */
export class LiveHand {
  private side: number;
  private w: P3 = { x: 0, y: -0.14, z: 0.22 };
  private e: P3 = { x: 0, y: -0.35, z: 0.1 };
  private v: P3 = { x: 0, y: 0, z: 0 };
  private at = 0;
  private reach = { rest: 0.22, full: 0.46 };
  /** Time since the strike was seen, or null when there is none. */
  private t: number | null = null;
  private from = 0;
  private gone = 0;
  private over = 0;
  private point: THREE.Vector3 | null = null;

  constructor(hand: 'left' | 'right') {
    this.side = hand === 'right' ? 1 : -1;
    this.w.x = this.side * 0.12;
    this.e.x = this.side * 0.24;
  }

  /** A new camera frame, taken at `t` (seconds). */
  seen(a: ArmAt, t: number, reach: { rest: number; full: number }): void {
    const dt = t - this.at;
    if (dt > 0.001 && dt < 0.25) {
      const k = 0.7;
      this.v.x += ((a.wrist.x - this.w.x) / dt - this.v.x) * k;
      this.v.y += ((a.wrist.y - this.w.y) / dt - this.v.y) * k;
      this.v.z += ((a.wrist.z - this.w.z) / dt - this.v.z) * k;
    } else if (dt >= 0.25) this.v = { x: 0, y: 0, z: 0 };
    this.w = a.wrist;
    this.e = a.elbow;
    this.at = t;
    this.reach = reach;
  }

  strike(): void {
    this.from = this.ext;
    this.t = 0;
    this.gone = 0;
    this.over = 0;
    this.point = null;
  }

  /** The point the fist goes to, once that is known, in the same frame as the goal. */
  goFor(p: THREE.Vector3): void {
    if (this.t !== null) this.point = p;
  }

  /** The punch met something, or nothing. */
  contact(outcome: Outcome): void {
    if (this.t === null) return;
    if (outcome === 'hit' || outcome === 'block') this.t = Math.max(this.t, REACH.hold);
    else this.over = 1;
  }

  /** How far the strike has been completed, 0 to 1. */
  private get ext(): number {
    if (this.t === null) return 0;
    const out = this.from + (1 - this.from) * smooth(this.t / REACH.out);
    return out * (1 - smooth(this.gone / (REACH.back * 2)));
  }

  /** `now` in seconds on the clock of `seen`. `lift` moves a fist at full reach so that a punch at the face meets the face. */
  update(now: number, dt: number, lift: number, out: HandGoal): void {
    const s = this.side, h = Math.min(CARRY, Math.max(0, now - this.at)) * 0.7;
    const x = this.w.x + this.v.x * h, y = this.w.y + this.v.y * h, z = this.w.z + this.v.z * h;
    const { rest, full } = this.reach;
    const own = clamp01((z - rest) / (full - rest));

    if (this.t !== null) {
      this.t += dt;
      if (this.t > REACH.hold + this.over * 0.05) {
        this.gone += dt;
        if (this.gone >= REACH.back * 2) this.t = this.point = null;
      }
    }
    const ext = this.ext;

    // The forearm in the frame of a right arm: outward, up, forward.
    const fx = s * (this.w.x - this.e.x), fy = this.w.y - this.e.y, fz = this.w.z - this.e.z;
    const fl = Math.hypot(fx, fy, fz) || 1;
    const across = smooth((-fx / fl - 0.35) / 0.4), up = smooth((fy / fl - 0.6) / 0.3);
    const far = THREE.MathUtils.lerp(DEPTH.straight, DEPTH.hook, across) + 0.07 * this.over * ext;
    const slow = THREE.MathUtils.lerp(DEPTH.near, DEPTH.slow, own) + Math.min(0, z - rest) * 0.6;
    const depth = THREE.MathUtils.lerp(slow, Math.max(slow, far), ext);
    const e = Math.max(own, ext);

    // The middle of the view belongs to the opponent while the hands are home. Gloves at the real
    // distance from the eyes would fill the picture, so at home they are drawn lower and further out.
    const clear = 0.15 * (1 - e);
    out.wrist.set(s * Math.max(clear, s * x), Math.min(y - 0.07 * (1 - e), THREE.MathUtils.lerp(-0.14, 0.4, e)) + lift * e, depth);
    if (this.point) {
      const k = PULL * ext, q = depth / Math.max(0.3, this.point.z);
      out.wrist.x += (this.point.x * q - out.wrist.x) * k;
      out.wrist.y += (this.point.y * q - out.wrist.y) * k;
    }

    // The elbow leans the way the player's does, but mostly hangs: seen from the eyes it is guesswork.
    const shoulderY = -0.24;
    const px = s * (this.e.x - (s * 0.19 + this.w.x) / 2), py = this.e.y - (shoulderY + this.w.y) / 2, pz = this.e.z - this.w.z / 2;
    out.elbow.set(px / 0.3 + 0.15, Math.min(0.3, py / 0.3) - 0.9, -pz / 0.6 + 0.1);

    // A straight turns the palm down as it goes out, a hook keeps the thumb up, an uppercut shows the palm.
    out.thumb.set(-0.35, 0.9, 0.35);
    out.thumb.lerp(tmp.set(-1, 0.05, 0), smooth((e - 0.35) / 0.55) * (1 - across) * (1 - up));
    out.thumb.lerp(tmp.set(-0.15, 1, 0.25), across * e);
    out.thumb.lerp(tmp.set(1, 0.05, 0.1), up * smooth((e - 0.3) / 0.5) * (1 - across));
  }
}

const tmp = V(0, 0, 0);
