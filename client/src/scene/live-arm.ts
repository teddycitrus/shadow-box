import * as THREE from 'three';
import type { Hand, Outcome, PunchType } from '../../../shared/types.ts';
import { AT_HOME, type ArmLook } from '../tracking/arm-look.ts';
import { punchKind } from '../../../shared/rules.ts';

/**
 * The player's own arm as a real one: two bones that never change length, on a shoulder that turns
 * only as far as a shoulder turns. Everything the player does goes through six numbers that each
 * stay within what a person can do, so no input, however noisy, can stretch or bend it wrongly.
 *
 * Space: metres from the player's eyes, level with the floor, x right, y up, z backward (three.js).
 */

/** Wrist to the front of the glove. */
export const GLOVE = 0.14;
/** The right shoulder when standing square; the left one is mirrored. */
const SHOULDER = { x: 0.19, y: -0.25, z: 0.03 };
/** How far a shoulder comes forward with a punch: the lead one a little, the rear one with the hips behind it. */
const TURN = { lead: 0.12, rear: 0.17 };
/** An elbow never opens or folds completely. Shares of the whole arm's length. */
export const REACH = { min: 0.34, max: 0.985 };
/** The elbow points at most this far up: the sine of the angle. */
const ELBOW_HIGH = 0.3;
/** Longest step in with a punch, metres. */
export const STEP_IN = 0.13;
const TAU = Math.PI * 2, DEG = Math.PI / 180;

/** How the arm is held: reach as a share of its length, then angles in radians. */
interface Pose {
  reach: number;
  /** Direction from shoulder to wrist: outward from the body, and up. */
  side: number;
  up: number;
  /** Elbow around that line: 0 hangs down, 90 degrees points outward. */
  elbow: number;
  /** Turn of the forearm from thumb up: positive turns the palm down, negative shows it. */
  twist: number;
  /** The shoulder forward, 0 to 1. */
  turn: number;
}
const KEYS = ['reach', 'side', 'up', 'elbow', 'twist', 'turn'] as const;

const GUARD: Record<'lead' | 'rear', Pose> = {
  lead: { reach: 0.74, side: -8 * DEG, up: 7 * DEG, elbow: 16 * DEG, twist: 22 * DEG, turn: 0.15 },
  rear: { reach: 0.68, side: -5 * DEG, up: 7 * DEG, elbow: 14 * DEG, twist: 14 * DEG, turn: 0 },
};
/** Arms knocked down and apart when a guard gives way. */
const BROKEN: Pose = { reach: 0.8, side: 34 * DEG, up: -38 * DEG, elbow: 30 * DEG, twist: 20 * DEG, turn: 0 };
/** Shape of the arm where each kind of punch lands. */
const LAND = {
  straight: { elbow: 26 * DEG, twist: 80 * DEG, fist: new THREE.Vector3(0, 0, -1) },
  hook: { elbow: 78 * DEG, twist: -22 * DEG, fist: new THREE.Vector3(-0.8, 0.02, -0.6) },
  uppercut: { elbow: 10 * DEG, twist: -72 * DEG, fist: new THREE.Vector3(0, 0.78, -0.62) },
};
/**
 * How quickly the arm follows, swings per second. A thrown one is quick. One that follows the hand goes by how far it
 * is behind: a hand that shakes by less than `near` metres on camera is followed calmly, one that is `far` away at once.
 */
const QUICK = { strike: 11, calm: 3, live: 9, near: 0.01, far: 0.06 };
/**
 * The hand on camera moves the glove from where it is in guard, one to one at first. Movements smaller than `still`
 * metres are mostly noise and fade out. Up counts `lift` of what it is, or a high guard would hide the opponent. The
 * view ends a little below the guard and an arm's length to the side, so a hand that sinks or swings out takes the
 * glove along by `sink` and `wide` at most: always in sight.
 */
const FOLLOW = { still: 0.018, sink: 0.17, wide: 0.26, lift: 0.7, rise: 0.24, inward: 0.3, near: 0.05 };
/** Goes along with x at first and never past `most`. */
const upTo = (most: number, x: number) => most * (1 - Math.exp(-Math.max(0, x) / most));
/** Seconds a strike takes from being seen to landing, for a slow and for a fast hand (shoulder widths per second). */
const TRAVEL = { slow: 0.125, fast: 0.085, speeds: [6, 18] };
/** A punch nothing answers comes home after this long at full reach. */
const LINGER = 0.09;

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (x: number) => {
  const u = clamp(x, 0, 1);
  return u * u * (3 - 2 * u);
};

/** Follows a goal without overshoot and without a kink, the same at every frame rate. */
class Follow {
  v = 0;
  constructor(public x: number) {}
  update(goal: number, w: number, dt: number): void {
    const d = this.x - goal, e = Math.exp(-w * dt), n = (this.v + w * d) * dt;
    this.x = goal + (d + n) * e;
    this.v = (this.v - w * n) * e;
  }
}

/** What the arm throws, measured from the player's own movement. */
export interface Throwing {
  /** What it looks like so far. */
  type: PunchType;
  /** Travel so far on camera in shoulder widths: toward the midline, and up. */
  dx: number;
  dy: number;
  speed: number;
}

export class LiveArm {
  private s: number;
  private p: Record<(typeof KEYS)[number], Follow>;
  private look: ArmLook = AT_HOME;
  private rear = false;
  private strike: { t: number; travel: number; hook: number; upper: number; done: number | null; miss: boolean; point: THREE.Vector3 } | null = null;
  /** How the player's elbow and swing differ from the textbook, kept from their own punch. */
  private own = 0;
  private clock = Math.random() * 100;
  broken = false;

  readonly shoulder = new THREE.Vector3();
  readonly elbow = new THREE.Vector3();
  readonly wrist = new THREE.Vector3();
  /** Which way the elbow bends and the thumb points. */
  readonly pole = new THREE.Vector3();
  readonly thumb = new THREE.Vector3();
  /** How much further than the arm the target is: the body has to bring the rest. */
  short = 0;

  /** Shoulder to elbow and elbow to wrist, metres: whatever the model has. */
  private upper = 0.3;
  private fore = 0.27;

  constructor(readonly hand: Hand) {
    this.s = hand === 'right' ? 1 : -1;
    const g = GUARD.lead;
    this.p = Object.fromEntries(KEYS.map((k) => [k, new Follow(g[k])])) as LiveArm['p'];
  }

  setLengths(upper: number, fore: number): void {
    this.upper = upper;
    this.fore = fore;
  }

  setRear(rear: boolean): void {
    this.rear = rear;
  }

  /** What the camera sees of this arm. */
  seen(l: ArmLook): void {
    this.look = l;
  }

  get busy(): boolean {
    return this.strike !== null || this.look.out > 0.05;
  }

  /** 0 in guard, 1 with the shoulder all the way in. */
  get turned(): number {
    return this.p.turn.x;
  }

  /** The hand was thrown. `point` is what it goes for, as far as known. */
  throw(m: Throwing, point: THREE.Vector3): void {
    const k = clamp((m.speed - TRAVEL.speeds[0]) / (TRAVEL.speeds[1] - TRAVEL.speeds[0]), 0, 1);
    // How far it swings already; the kind decides the rest. Waiting for the swing itself made every punch start as a jab.
    const hook = smooth((m.dx - 0.5) / 0.7) * smooth((m.dx - 0.6 * Math.abs(m.dy)) / 0.4 + 0.5);
    const upper = smooth((m.dy - 0.8) / 0.6) * smooth((m.dy - 1.1 * m.dx) / 0.4) * (1 - hook);
    this.own = clamp((this.look.elbow - AT_HOME.elbow) * 0.35, -0.2, 0.25);
    this.strike = { t: 0, travel: mix(TRAVEL.slow, TRAVEL.fast, k), hook, upper, done: null, miss: false, point: point.clone() };
    this.settle(m.type);
  }

  /** The punch has a name. Its shape settles on the named one without a jump. */
  settle(type: PunchType): void {
    const a = this.strike;
    if (!a) return;
    const kind = punchKind(type);
    a.hook = kind === 'hook' ? Math.max(0.8, a.hook) : Math.min(kind === 'uppercut' ? 0 : 0.2, a.hook);
    a.upper = kind === 'uppercut' ? Math.max(0.85, a.upper) : Math.min(0.1, a.upper);
  }

  /** Where the target is from the eyes now; both may have moved since the punch left. */
  aim(point: THREE.Vector3): void {
    this.strike?.point.copy(point);
  }

  /** The fist met something: it stops there and is thrown back a little. Or it met nothing and swings through. */
  contact(outcome: Outcome): void {
    const a = this.strike;
    if (outcome === 'hit' || outcome === 'block') {
      const k = outcome === 'block' ? 1.7 : 1;
      this.p.reach.v = Math.min(0, this.p.reach.v) - 2.2 * k;
      this.p.turn.v -= 1.5 * k;
      this.p.up.v += (Math.random() - 0.35) * 1.6 * k;
      this.p.side.v += Math.random() * 1.4 * k;
      if (a) a.done = LINGER;
    } else if (a) a.miss = true;
  }

  /** A punch lands on this glove while it guards. */
  absorb(strength: number): void {
    this.p.reach.v -= 1.2 + 2.2 * strength;
    this.p.up.v += 1.2 * strength * (Math.random() - 0.3);
    this.p.side.v -= 1 + 1.5 * strength;
  }

  update(dt: number, tired: number, otherTurn: number): void {
    this.clock += dt;
    const home = GUARD[this.rear ? 'rear' : 'lead'], goal: Pose = { ...(this.broken ? BROKEN : home) };
    this.short = 0;
    if (!this.broken) {
      // An arm belongs to a living body: it breathes, drifts and sinks when it gets heavy.
      const c = this.clock * TAU;
      goal.up += 0.9 * DEG * Math.sin(c * 0.31) + 0.5 * DEG * Math.sin(c * 0.73) - 7 * DEG * tired;
      goal.side += 0.7 * DEG * Math.sin(c * 0.23 + 1) + 4 * DEG * tired;
      goal.reach += 0.006 * Math.sin(c * 0.37 + 2);
      goal.turn -= 0.35 * Math.max(0, otherTurn - 0.2);
      this.follow(goal);
    }

    const a = this.strike;
    let w = this.pace(goal) * (1 - 0.3 * tired);
    if (a) {
      const from = goal.twist;
      a.t += dt;
      const u = Math.min(1, a.t / a.travel), k = Math.pow(u, 1.5);
      this.land(a, goal);
      const straight = 1 - Math.max(a.hook, a.upper);
      // Where the fist swings through on its way: hooks from outside, uppercuts from below.
      goal.side += (1 - k) * 42 * DEG * a.hook;
      goal.up -= (1 - k) * (40 * DEG * a.upper + 5 * DEG * straight);
      goal.reach = mix(mix(this.p.reach.x, goal.reach, 0.35), goal.reach, k);
      goal.twist = mix(from, goal.twist, smooth((u - 0.25) / 0.75));
      if (a.miss) {
        goal.side -= 14 * DEG * a.hook;
        goal.up += 16 * DEG * a.upper;
      }
      w = QUICK.strike;
      if (u >= 1) a.done = (a.done ?? 0) + dt;
      if (a.done !== null && a.done > LINGER + (a.miss ? 0.05 : 0)) this.strike = null;
    }
    for (const q of KEYS) this.p[q].update(goal[q], w * TAU, dt);
    this.solve();
  }

  /** Moves a pose in guard to where the player's own hand is, as closely as an arm can. */
  private follow(pose: Pose): void {
    const l = this.look, all = this.upper + this.fore;
    const far = Math.hypot(l.across, l.up), sure = far > 1e-6 ? 1 - (FOLLOW.still / far) * Math.tanh(far / FOLLOW.still) : 0;
    const across = l.across > 0 ? Math.min(FOLLOW.inward, l.across * sure) : -upTo(FOLLOW.wide, -l.across * sure);
    const up = l.up * sure, down = upTo(FOLLOW.sink, -up);
    // Where the glove is in guard, from the shoulder: outward, up, forward.
    const d = pose.reach * all, x = d * Math.sin(pose.side) * Math.cos(pose.up), y = d * Math.sin(pose.up), z = d * Math.cos(pose.side) * Math.cos(pose.up);
    const at = v1.set(x - across, y + (up > 0 ? Math.min(FOLLOW.rise, FOLLOW.lift * up) : -down), mix(z - (FOLLOW.near * down) / FOLLOW.sink, all * 0.97, l.out));
    pose.reach = clamp(at.length() / all, REACH.min, REACH.max);
    pose.side = Math.atan2(at.x, at.z);
    pose.up = Math.atan2(at.y, Math.hypot(at.x, at.z));
    pose.elbow = clamp(pose.elbow + (l.elbow - AT_HOME.elbow) * 0.85, 4 * DEG, 78 * DEG);
    pose.twist = mix(pose.twist, 62 * DEG, l.out);
    pose.turn = mix(pose.turn, 0.7, l.out);
  }

  /** How quickly to go to a pose, swings per second. */
  private pace(to: Pose): number {
    const { reach, side, up } = this.p, all = this.upper + this.fore;
    const off = all * Math.hypot(to.reach - reach.x, reach.x * (to.side - side.x), reach.x * (to.up - up.x));
    return mix(QUICK.calm, QUICK.live, smooth((off - QUICK.near) / (QUICK.far - QUICK.near)));
  }

  /** The pose in which the glove is at the point aimed at. */
  private land(a: NonNullable<LiveArm['strike']>, out: Pose): void {
    const st = 1 - Math.max(a.hook, a.upper), { hook: h, upper: c } = a;
    out.turn = 1;
    out.elbow = st * (LAND.straight.elbow + this.own) + h * (LAND.hook.elbow + this.own * 0.5) + c * LAND.uppercut.elbow;
    out.twist = st * LAND.straight.twist + h * LAND.hook.twist + c * LAND.uppercut.twist;
    v1.set(0, 0, 0).addScaledVector(LAND.hook.fist, h).addScaledVector(LAND.uppercut.fist, c);
    v1.x *= this.s;
    // A straight fist points along the arm.
    this.place(1, v2);
    v3.subVectors(a.point, v2).normalize();
    v1.addScaledVector(v3, st).normalize();
    v3.copy(a.point).addScaledVector(v1, -GLOVE).sub(v2);
    // A hook lands on the near side of the head and stops there.
    v3.x += this.s * 0.035 * h;
    const all = this.upper + this.fore, d = v3.length();
    this.short = Math.max(0, d - all * REACH.max);
    out.reach = clamp(d / all, REACH.min, REACH.max);
    out.side = clamp(Math.atan2(this.s * v3.x, -v3.z), -50 * DEG, 60 * DEG);
    out.up = clamp(Math.atan2(v3.y, Math.hypot(v3.x, v3.z)), -58 * DEG, 48 * DEG);
  }

  /** Where the shoulder is when it has turned in by `t`. */
  private place(t: number, out: THREE.Vector3): THREE.Vector3 {
    const f = TURN[this.rear ? 'rear' : 'lead'];
    return out.set(this.s * (SHOULDER.x - 0.05 * Math.max(0, t)), SHOULDER.y + 0.03 * Math.max(0, t), SHOULDER.z - f * t);
  }

  private solve(): void {
    const { p, s, fore, upper } = this;
    const all = upper + fore;
    const reach = clamp(p.reach.x, REACH.min, REACH.max), side = clamp(p.side.x, -55 * DEG, 65 * DEG), up = clamp(p.up.x, -60 * DEG, 50 * DEG);
    this.place(clamp(p.turn.x, -0.4, 1.05), this.shoulder);
    const dir = v1.set(s * Math.sin(side) * Math.cos(up), Math.sin(up), -Math.cos(side) * Math.cos(up));
    const d = reach * all;
    this.wrist.copy(this.shoulder).addScaledVector(dir, d);
    // Down and outward, both square to the arm.
    const down = v2.set(0, -1, 0).addScaledVector(dir, dir.y).normalize();
    const out = v3.set(s, 0, 0).addScaledVector(dir, -s * dir.x).normalize();
    // Lifted as far as asked, but never winging up above the arm.
    const high = Math.hypot(down.y, out.y), most = high > ELBOW_HIGH ? Math.atan2(-down.y, out.y) + Math.asin(ELBOW_HIGH / high) : Math.PI;
    const e = clamp(p.elbow.x, 0, Math.min(80 * DEG, most));
    this.pole.copy(down).multiplyScalar(Math.cos(e)).addScaledVector(out, Math.sin(e)).normalize();
    const along = (upper * upper - fore * fore + d * d) / (2 * d);
    this.elbow.copy(this.shoulder).addScaledVector(dir, along).addScaledVector(this.pole, Math.sqrt(Math.max(0, upper * upper - along * along)));
    // Thumb up means away from the elbow; the forearm turns from there, never past what a wrist allows.
    const f = v1.subVectors(this.wrist, this.elbow).normalize();
    const t0 = v2.copy(this.pole).negate().addScaledVector(f, this.pole.dot(f)).normalize();
    const a = clamp(p.twist.x, -80 * DEG, 85 * DEG);
    this.thumb.copy(t0).multiplyScalar(Math.cos(a)).addScaledVector(v3.crossVectors(f, t0), -s * Math.sin(a)).normalize();
  }
}

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
