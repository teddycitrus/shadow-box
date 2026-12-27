import * as THREE from 'three';
import { punchKind } from '../../../shared/rules.ts';
import type { Hand, Outcome, Punch, Target } from '../../../shared/types.ts';
import type { Condition, Corner } from './contracts.ts';
import { GLOVE_TINT, loadArms } from './fighter-assets.ts';
import { leatherTexture } from './fx.ts';
import { LiveHand, type HandGoal } from './live-hand.ts';
import { Spring } from './motion.ts';
import type { LiveArms } from '../tracking/input.ts';

const HANDS: Hand[] = ['left', 'right'];
/** From shoulder to elbow, metres. The forearm's length comes from the model. */
const UPPER = 0.3;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * One forearm and glove. Poses are given as directions, so any model works whose rest pose is known:
 * which way the forearm and the thumb point.
 */
interface ArmModel {
  /** From the shoulder to the elbow, along y. Seen when the arm is stretched out. */
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  hand: THREE.Object3D;
  length: number;
  /** Turns the rest frame (thumb, forearm, side) into the bones' own frames. */
  lowerRest: THREE.Quaternion;
  handRest: THREE.Quaternion;
}

interface ArmsRig {
  root: THREE.Object3D;
  arms: Record<Hand, ArmModel>;
  setGloveColor(c: THREE.ColorRepresentation): void;
}

const mx = new THREE.Matrix4(), vx = V(0, 0, 0), vy = V(0, 0, 0), vz = V(0, 0, 0);

/** Rotation with y along `dir` and x as close to `thumb` as it can be. */
function frame(dir: THREE.Vector3, thumb: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  vy.copy(dir).normalize();
  vx.copy(thumb).addScaledVector(vy, -thumb.dot(vy)).normalize();
  vz.crossVectors(vx, vy);
  return out.setFromRotationMatrix(mx.makeBasis(vx, vy, vz));
}

/**
 * Path of a punch thrown with a key, for the right hand; the left one is mirrored. Tracked arms never use these. Metres in camera space, -z is forward.
 * `via` and `end` have their x and y measured from the line of sight to the point aimed at.
 */
interface Path {
  /** Curve handle, relative to where the fist starts. */
  out: THREE.Vector3;
  via: THREE.Vector3;
  end: THREE.Vector3;
  /** Where the thumb points at impact, and which way the elbow hangs. */
  thumb: THREE.Vector3;
  elbow: THREE.Vector3;
  /** How far the shoulder goes with the punch. */
  drive: THREE.Vector3;
  /** Where the fist goes when nothing stops it. */
  past: THREE.Vector3;
  /** Share of the way at which the fist starts to turn over. */
  turnAt: number;
}

const PALM_DOWN = V(-1, 0.05, 0), HALF_TURN = V(-0.75, 0.7, 0), THUMB_UP = V(-0.15, 1, 0.25);
const DOWN = V(0.35, -1, 0.2);

const PATHS: Record<'jab' | 'cross' | 'hook' | 'uppercut', Record<'head' | 'body', Path[]>> = {
  jab: {
    head: [
      { out: V(0, 0.05, -0.1), via: V(0.09, -0.015, -0.52), end: V(0.03, 0, -0.8), thumb: PALM_DOWN, elbow: DOWN, drive: V(-0.03, 0.05, -0.14), past: V(-0.03, 0.005, -0.06), turnAt: 0.4 },
      { out: V(0.02, 0.08, -0.08), via: V(0.1, 0.045, -0.5), end: V(0.025, -0.005, -0.8), thumb: PALM_DOWN, elbow: V(0.7, -0.7, 0.2), drive: V(-0.03, 0.07, -0.14), past: V(-0.03, -0.03, -0.05), turnAt: 0.25 },
      { out: V(0, -0.02, -0.12), via: V(0.07, -0.105, -0.55), end: V(0.035, 0.01, -0.79), thumb: HALF_TURN, elbow: V(0.1, -1, 0.2), drive: V(-0.02, 0.03, -0.14), past: V(-0.02, 0.05, -0.04), turnAt: 0.55 },
    ],
    body: [
      { out: V(0, -0.05, -0.1), via: V(0.09, 0.085, -0.5), end: V(0.03, 0.005, -0.76), thumb: PALM_DOWN, elbow: DOWN, drive: V(-0.03, -0.06, -0.14), past: V(-0.02, -0.01, -0.06), turnAt: 0.4 },
      { out: V(0.02, 0.02, -0.08), via: V(0.1, 0.165, -0.48), end: V(0.02, -0.005, -0.75), thumb: PALM_DOWN, elbow: V(0.6, -0.8, 0.2), drive: V(-0.03, -0.04, -0.14), past: V(-0.03, -0.04, -0.04), turnAt: 0.3 },
    ],
  },
  cross: {
    head: [
      { out: V(-0.02, 0.06, -0.12), via: V(0.1, -0.005, -0.5), end: V(-0.005, 0.01, -0.84), thumb: PALM_DOWN, elbow: DOWN, drive: V(-0.09, 0.05, -0.2), past: V(-0.06, -0.015, -0.07), turnAt: 0.35 },
      { out: V(0.05, 0.13, -0.05), via: V(0.14, 0.135, -0.46), end: V(-0.01, 0.015, -0.81), thumb: V(-0.9, -0.3, 0), elbow: V(1, -0.25, 0.2), drive: V(-0.09, 0.09, -0.19), past: V(-0.07, -0.1, -0.03), turnAt: 0.2 },
      { out: V(-0.03, 0, -0.14), via: V(0.06, -0.085, -0.56), end: V(0.005, 0.005, -0.84), thumb: V(-1, 0.25, 0), elbow: V(0.15, -1, 0.2), drive: V(-0.08, 0.04, -0.2), past: V(-0.05, 0.02, -0.07), turnAt: 0.5 },
    ],
    body: [
      { out: V(-0.02, -0.06, -0.1), via: V(0.09, 0.105, -0.48), end: V(0, -0.005, -0.8), thumb: PALM_DOWN, elbow: DOWN, drive: V(-0.09, -0.08, -0.2), past: V(-0.05, -0.02, -0.07), turnAt: 0.35 },
      { out: V(0.02, 0.03, -0.08), via: V(0.12, 0.205, -0.46), end: V(-0.01, -0.015, -0.78), thumb: V(-0.9, -0.2, 0), elbow: V(0.8, -0.6, 0.2), drive: V(-0.09, -0.04, -0.19), past: V(-0.06, -0.06, -0.03), turnAt: 0.3 },
    ],
  },
  hook: {
    head: [
      { out: V(0.16, 0.02, 0.02), via: V(0.5, 0.015, -0.42), end: V(0.06, 0.005, -0.62), thumb: THUMB_UP, elbow: V(1, 0.15, 0.35), drive: V(-0.02, 0.09, -0.12), past: V(-0.26, 0.01, 0.06), turnAt: 0.1 },
      { out: V(0.12, 0.05, 0), via: V(0.4, 0.065, -0.36), end: V(0.05, 0.015, -0.56), thumb: V(-0.5, 0.35, 0.8), elbow: V(1, 0.3, 0.3), drive: V(-0.02, 0.1, -0.09), past: V(-0.3, 0, 0.1), turnAt: 0.1 },
      { out: V(0.18, -0.1, 0), via: V(0.52, -0.155, -0.46), end: V(0.07, 0.015, -0.66), thumb: V(0, 1, 0.3), elbow: V(1, -0.35, 0.3), drive: V(-0.03, 0.05, -0.14), past: V(-0.22, 0.1, 0.05), turnAt: 0.1 },
    ],
    body: [
      { out: V(0.14, -0.12, 0.02), via: V(0.44, -0.035, -0.42), end: V(0.08, -0.005, -0.62), thumb: V(0, 1, 0.3), elbow: V(1, -0.5, 0.35), drive: V(-0.02, -0.1, -0.13), past: V(-0.18, 0.05, 0.02), turnAt: 0.1 },
      { out: V(0.1, -0.18, 0), via: V(0.36, -0.115, -0.38), end: V(0.09, 0.025, -0.6), thumb: V(0.4, 0.9, 0.2), elbow: V(0.9, -0.8, 0.3), drive: V(-0.02, -0.12, -0.12), past: V(-0.12, 0.12, -0.01), turnAt: 0.1 },
    ],
  },
  uppercut: {
    head: [
      { out: V(0.03, -0.13, 0.02), via: V(0.09, -0.33, -0.5), end: V(0.03, -0.03, -0.62), thumb: V(1, 0.05, 0.1), elbow: V(0.25, -1, 0.1), drive: V(-0.05, 0.02, -0.13), past: V(-0.02, 0.2, 0.03), turnAt: 0.15 },
      { out: V(0.07, -0.11, 0), via: V(0.2, -0.3, -0.52), end: V(0.04, -0.035, -0.66), thumb: V(0.8, 0.5, 0), elbow: V(0.6, -0.9, 0.1), drive: V(-0.06, 0.03, -0.17), past: V(-0.08, 0.15, 0.02), turnAt: 0.2 },
      { out: V(0, -0.15, 0.04), via: V(0.03, -0.35, -0.42), end: V(0.02, -0.015, -0.55), thumb: V(1, -0.1, 0.1), elbow: V(0.1, -1, 0.05), drive: V(-0.04, 0.05, -0.1), past: V(0, 0.24, 0.05), turnAt: 0.15 },
    ],
    body: [
      { out: V(0.04, -0.2, 0.02), via: V(0.12, -0.175, -0.46), end: V(0.05, 0.035, -0.62), thumb: V(1, 0.1, 0), elbow: V(0.35, -1, 0.1), drive: V(-0.05, -0.1, -0.15), past: V(-0.02, 0.1, 0), turnAt: 0.15 },
      { out: V(0.08, -0.16, 0), via: V(0.22, -0.135, -0.46), end: V(0.06, 0.025, -0.64), thumb: V(0.7, 0.7, 0), elbow: V(0.7, -0.8, 0.1), drive: V(-0.05, -0.1, -0.16), past: V(-0.07, 0.07, 0), turnAt: 0.15 },
    ],
  },
};

/** How far away the opponent stands when nobody says, metres. */
const AHEAD = 1.2;
/** Springs reach their goal a little late; aiming this far ahead makes the fist arrive on time. */
const LEAD = 0.022;
/** A punch the match says nothing about comes back after this long at full reach, seconds. */
const HOLD = 0.15;
/** A strike without a name by then was a feint. */
const FEINT = 0.26;

type Phase = 'idle' | 'launch' | 'punch' | 'back';

class Arm {
  phase: Phase = 'idle';
  t = 0;
  private side: number;
  private pos: [Spring, Spring, Spring];
  private thumb: [Spring, Spring, Spring];
  private elbow: [Spring, Spring, Spring];
  private drive: [Spring, Spring, Spring];
  /** Bend of the wrist, back when the fist stops on something. */
  private wrist = new Spring(9, 0.45);
  /** Knock a tracked arm takes when it meets something. */
  private kick = [new Spring(5, 0.6), new Spring(5, 0.6), new Spring(4.5, 0.6)] as const;
  private start = V(0, 0, 0);
  private path: Path = PATHS.jab.head[0];
  private jitter = V(0, 0, 0);
  private ms = 200;
  private last = { jab: -1, cross: -1, hook: -1, uppercut: -1 };
  private follow = 0;
  private seed = Math.random() * 100;
  /** Where the punch goes, in the world, or null for straight ahead. */
  aim: THREE.Vector3 | null = null;
  target: Target = 'head';

  constructor(readonly hand: Hand) {
    this.side = hand === 'right' ? 1 : -1;
    const s = this.side;
    const v = (hz: number, d: number, x: number, y: number, z: number) => {
      const a = [new Spring(hz, d), new Spring(hz, d), new Spring(hz, d)] as [Spring, Spring, Spring];
      [x, y, z].forEach((q, i) => a[i].set(q));
      return a;
    };
    this.pos = v(6, 0.85, s * 0.17, -0.27, -0.42);
    this.thumb = v(7, 0.8, -s * 0.5, 0.8, 0.2);
    this.elbow = v(6, 0.9, s * 0.35, -1, 0.2);
    this.drive = v(6, 0.9, 0, 0, 0);
  }

  get at(): THREE.Vector3 {
    return V(this.pos[0].x, this.pos[1].x, this.pos[2].x);
  }

  launch(): void {
    if (this.phase === 'punch' && this.t * 1000 < this.ms) return;
    this.phase = 'launch';
    this.t = 0;
    this.start.copy(this.at);
  }

  punch(p: Punch, ms: number, aim: THREE.Vector3 | null): void {
    this.aim = aim && aim.clone();
    this.target = p.target;
    const kind = punchKind(p.type);
    const list = PATHS[kind][p.target];
    // Never the same variant twice in a row.
    let i = Math.floor(Math.random() * list.length);
    if (i === this.last[kind]) i = (i + 1) % list.length;
    this.last[kind] = i;
    this.path = list[i];
    this.jitter.set((Math.random() - 0.5) * 0.035, (Math.random() - 0.5) * 0.035, (Math.random() - 0.5) * 0.03);
    this.phase = 'punch';
    this.t = 0;
    this.ms = Math.max(40, ms);
    this.follow = 0;
    this.start.copy(this.at);
  }

  contact(outcome: Outcome): void {
    const s = this.side;
    const n = V(this.pos[0].v, this.pos[1].v, this.pos[2].v);
    if (outcome === 'hit' || outcome === 'block') {
      const block = outcome === 'block';
      const j = block ? 1.7 : 0.8;
      // Thrown back the way it came, with a knock to the side.
      this.pos[2].v = Math.max(0, n.z * -0.2) + j;
      this.pos[0].v += s * (block ? 0.55 : 0.2) * (0.6 + Math.random() * 0.8);
      this.pos[1].v += (Math.random() - 0.35) * (block ? 0.9 : 0.3);
      this.wrist.v += block ? 15 : 8;
      this.back();
    } else {
      this.follow = 1;
      this.t = Math.max(this.t, this.ms / 1000);
    }
  }

  private back(): void {
    this.phase = 'back';
    this.t = 0;
  }

  /** The same for a tracked arm, whose place is the player's to decide: it only gets knocked. */
  jolt(outcome: Outcome): void {
    if (outcome !== 'hit' && outcome !== 'block') return;
    const block = outcome === 'block';
    this.kick[0].push(this.side * (block ? 0.03 : 0.012) * (0.6 + Math.random() * 0.8));
    this.kick[1].push((Math.random() - 0.35) * (block ? 0.04 : 0.015));
    this.kick[2].push(block ? 0.11 : 0.05);
    this.wrist.v += block ? 15 : 8;
  }

  /** Goes where a tracked arm is. `goal` is in camera space. */
  live(dt: number, goal: THREE.Vector3, g: HandGoal, c: Condition, time: number): void {
    this.phase = 'idle';
    this.kick.forEach((k) => k.update(dt));
    const w = time * 6.283 + this.seed, shake = 0.003 * c.tired + 0.002 * c.hurt;
    goal.x += this.kick[0].x + shake * Math.sin(w * 8.3);
    goal.y += this.kick[1].x + shake * Math.sin(w * 9.7 + 1);
    goal.z += this.kick[2].x;
    this.move(dt, goal, g.thumb, g.elbow, none, 15, 0.9);
  }

  private move(dt: number, goal: THREE.Vector3, thumb: THREE.Vector3, elbow: THREE.Vector3, drive: THREE.Vector3, hz: number, damping: number): void {
    const s = this.side;
    const step = (a: [Spring, Spring, Spring], q: THREE.Vector3, k: number, d: number, side: number) => {
      a.forEach((x) => ((x.hz = k), (x.damping = d)));
      a[0].update(dt, q.x * side);
      a[1].update(dt, q.y);
      a[2].update(dt, q.z);
    };
    step(this.pos, goal, hz, damping, 1);
    step(this.thumb, thumb, Math.min(12, hz * 1.1), 0.9, s);
    step(this.elbow, elbow, Math.min(11, hz), 0.95, s);
    step(this.drive, drive, Math.min(11, hz), 0.95, s);
    this.wrist.update(dt);
  }

  /** Moves the wrist, thumb, elbow and shoulder toward where this moment wants them. */
  update(dt: number, idle: THREE.Vector3, guard: number, c: Condition, time: number, sight: (aim: THREE.Vector3 | null, target: Target) => THREE.Vector3): void {
    const s = this.side;
    this.t += dt;
    const goal = V(idle.x, idle.y, idle.z);
    const thumb = V(-0.55, 0.8, 0.15).lerp(V(-0.35, 0.9, 0.35), guard);
    const elbow = V(0.35, -1, 0.15).lerp(V(0.12, -1, 0.05), guard);
    const drive = V(0, 0, 0);
    // Idle hands answer at once; tired arms take their time.
    let hz = 6.5 - 2.9 * c.tired, damping = 0.88;

    if (this.phase === 'launch') {
      const u = Math.min(1, this.t / 0.17);
      goal.copy(this.start).lerp(V(s * 0.1, Math.max(-0.14, this.start.y + 0.04), -0.68), 0.62 * u * (2 - u));
      drive.set(-0.04, 0.03, -0.1).multiplyScalar(u);
      hz = 13;
      if (this.t > FEINT) this.back();
    } else if (this.phase === 'punch') {
      const p = this.path, T = this.ms / 1000;
      const u = Math.min(1, (this.t + LEAD) / T);
      // Slow off the mark, fastest at the end.
      const e = Math.pow(u, 1.45);
      const eye = sight(this.aim, this.target);
      const end = V(s * (p.end.x + this.jitter.x) - eye.x * p.end.z, p.end.y + this.jitter.y - eye.y * p.end.z, p.end.z + this.jitter.z);
      const c1 = V(this.start.x + s * p.out.x, this.start.y + p.out.y, this.start.z + p.out.z);
      const c2 = V(s * p.via.x - eye.x * p.via.z, p.via.y - eye.y * p.via.z, p.via.z);
      bezier(this.start, c1, c2, end, e, goal);
      const over = this.t - T;
      if (over > 0) {
        const f = this.follow ? 1 - Math.exp(-over / 0.07) : 0.25 * (1 - Math.exp(-over / 0.05));
        goal.x += s * p.past.x * f;
        goal.y += p.past.y * f;
        goal.z += p.past.z * f;
        if (over > (this.follow ? 0.19 : HOLD)) this.back();
      }
      thumb.lerp(p.thumb, smooth((e - p.turnAt) / (0.95 - p.turnAt)));
      elbow.lerp(p.elbow, smooth(e / 0.55));
      drive.copy(p.drive).multiplyScalar(smooth(e));
      hz = 15;
      damping = 0.92;
    } else if (this.phase === 'back') {
      // Off the target quickly, then home as fast as the arms still can.
      hz = Math.min(4.6 - 2.1 * c.tired, 2.2 + this.t * 16);
      damping = 0.82;
      if (this.t > 0.45 + 0.25 * c.tired) this.phase = 'idle';
    }

    // Tremor and drift: heavy arms never hold still.
    const shake = (0.0035 * c.tired + 0.002 * c.hurt) * (this.phase === 'punch' ? 0.3 : 1);
    const w = time * 6.283 + this.seed;
    goal.x += shake * (Math.sin(w * 8.3) + 0.6 * Math.sin(w * 11.9)) + 0.022 * c.dazed * Math.sin(w * 0.31);
    goal.y += shake * (Math.sin(w * 9.7 + 1) + 0.6 * Math.sin(w * 7.1)) + 0.018 * c.dazed * Math.sin(w * 0.23 + 2) + 0.0025 * Math.sin(w * 0.45);

    this.move(dt, goal, thumb, elbow, drive, hz, damping);
  }

  /** Solves the elbow and writes both bones. `lag` is how far the hands trail a moving view. */
  pose(m: ArmModel, lag: THREE.Vector3): void {
    const s = this.side;
    const wrist = this.at.add(lag);
    const shoulder = V(s * 0.19 + this.drive[0].x, -0.3 + this.drive[1].x, 0.07 + this.drive[2].x);
    const reach = V(0, 0, 0).subVectors(wrist, shoulder);
    const max = (UPPER + m.length) * 0.985;
    let d = reach.length();
    if (d > max) {
      // The shoulder comes along instead of the arm getting longer.
      shoulder.addScaledVector(reach, (d - max) / d);
      d = max;
    }
    const dir = reach.normalize();
    const along = (UPPER * UPPER - m.length * m.length + d * d) / (2 * d);
    const off = Math.sqrt(Math.max(0, UPPER * UPPER - along * along));
    const pole = V(this.elbow[0].x, this.elbow[1].x, this.elbow[2].x);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const elbow = shoulder.clone().addScaledVector(dir, along).addScaledVector(pole, off);

    const fore = V(0, 0, 0).subVectors(wrist, elbow).normalize();
    const thumb = V(this.thumb[0].x, this.thumb[1].x, this.thumb[2].x);
    frame(vy.subVectors(elbow, shoulder).normalize().clone(), pole, m.upper.quaternion);
    m.upper.position.copy(shoulder);
    frame(fore, thumb, q1);
    m.lower.position.copy(elbow);
    m.lower.quaternion.copy(q1).multiply(m.lowerRest);
    // The hand bone is a child of the forearm: turn it in the forearm's frame.
    q2.setFromAxisAngle(vx.set(-s, 0, 0), THREE.MathUtils.clamp(this.wrist.x, -0.5, 0.5));
    m.hand.quaternion.copy(q3.copy(m.lowerRest).invert()).multiply(q2).multiply(m.handRest);
  }
}

const none = V(0, 0, 0);
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion();
const smooth = (x: number) => {
  const u = Math.min(1, Math.max(0, x));
  return u * u * (3 - 2 * u);
};

function bezier(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, t: number, out: THREE.Vector3): void {
  const m = 1 - t;
  out.copy(a).multiplyScalar(m * m * m).addScaledVector(b, 3 * m * m * t).addScaledVector(c, 3 * m * t * t).addScaledVector(d, t * t * t);
}

/**
 * The player's own forearms and gloves. Add `object` to the camera. With a camera watching, both are
 * the player's real arms at every moment; from the keyboard, punches play drawn paths.
 */
export class FirstPersonArms {
  readonly object = new THREE.Group();
  private arm: Record<Hand, Arm> = { left: new Arm('left'), right: new Arm('right') };
  private rig: ArmsRig;
  private live: Record<Hand, LiveHand> | null = null;
  private goal: HandGoal = { wrist: V(0, 0, 0), elbow: V(0, 0, 0), thumb: V(0, 0, 0) };
  /** Height added to a fist at full reach, so that a punch at the face meets the face of this opponent. */
  lift = 0;
  private guardOn = false;
  private guardK = 0;
  private lastHand: Hand = 'left';
  private corner: Corner = 'red';
  private c: Condition = { hurt: 0, tired: 0, dazed: 0 };
  private time = 0;
  private lag = { x: new Spring(5, 0.6), y: new Spring(5, 0.6) };
  private seenTurn = new THREE.Quaternion();
  private seenTurnSet = false;

  constructor() {
    this.rig = standIn();
    this.object.add(this.rig.root);
    void loadArms().then((m) => {
      const rig = fromModel(m.scene, m.bones, (c) => m.setGloveColor(c));
      m.setSkinColor(SKIN);
      this.object.remove(this.rig.root);
      this.rig = rig;
      this.object.add(rig.root);
      this.setCorner(this.corner);
    }, () => undefined);
  }

  /** The player's arms on the camera frame taken at `t` (ms). From the first one on the gloves are theirs. */
  setArms(a: LiveArms, t: number): void {
    this.live ??= { left: new LiveHand('left'), right: new LiveHand('right') };
    for (const h of HANDS) this.live[h].seen(a.at[h], t / 1000, a.reach);
  }

  /** Where a tracked punch goes, in the world. */
  goFor(hand: Hand, point: THREE.Vector3): void {
    const eye = this.object.parent;
    if (eye) this.live?.[hand].goFor(V(point.x - eye.position.x, point.y - eye.position.y, eye.position.z - point.z));
  }

  /** The front of the glove in the world. */
  knuckles(hand: Hand, out: THREE.Vector3): THREE.Vector3 {
    const m = this.rig.arms[hand];
    out.set(0, 0, 0);
    m.hand.updateWorldMatrix(true, false);
    m.hand.getWorldPosition(out);
    m.lower.getWorldPosition(vz);
    return out.addScaledVector(vz.subVectors(out, vz).normalize(), 0.13);
  }

  /** Keyboard only: brings both gloves up in front of the face. */
  setGuard(on: boolean): void {
    this.guardOn = on;
  }

  /** A strike was seen but has no name yet: the fist leaves at once. */
  launch(hand: Hand): void {
    this.lastHand = hand;
    if (this.live) this.live[hand].strike();
    else this.arm[hand].launch();
  }

  /**
   * Keyboard only. The named punch arrives in `ms` milliseconds, from wherever the fist is now. `aim` is the point
   * it goes for in the world; without one it goes for somebody of average height straight ahead.
   */
  punch(p: Punch, ms: number, aim?: THREE.Vector3): void {
    this.lastHand = p.hand;
    this.arm[p.hand].punch(p, ms, aim ?? null);
  }

  /** What the last punch met. `hand` when it is not the hand that punched last. */
  contact(outcome: Outcome, hand: Hand = this.lastHand): void {
    if (this.live) {
      this.live[hand].contact(outcome);
      this.arm[hand].jolt(outcome);
    } else this.arm[hand].contact(outcome);
  }

  setCondition(c: Condition): void {
    this.c = c;
  }

  setCorner(c: Corner): void {
    this.corner = c;
    this.rig.setGloveColor(GLOVE_TINT[c]);
  }

  update(dt: number): void {
    this.time += dt;
    const c = this.c;
    // Tired arms are slow to come up and quick to drop.
    this.guardK += ((this.guardOn ? 1 : 0) - this.guardK) * (1 - Math.exp(-dt * (this.guardOn ? 15 - 7 * c.tired : 8)));
    this.trail(dt);
    const eye = this.object.parent;
    for (const h of HANDS) {
      if (this.live) {
        const g = this.goal;
        this.live[h].update(performance.now() / 1000, dt, this.lift, g);
        g.wrist.z *= -1;
        // The player's arms are level with the floor, the view may look up or down.
        if (eye) g.wrist.applyQuaternion(q1.copy(eye.quaternion).invert());
        this.arm[h].live(dt, g.wrist, g, c, this.time);
        this.arm[h].pose(this.rig.arms[h], none);
        continue;
      }
      const s = h === 'right' ? 1 : -1;
      const other = this.arm[h === 'right' ? 'left' : 'right'];
      const idle = V(s * 0.17, -0.27, -0.42);
      idle.y -= 0.085 * c.tired;
      idle.x += s * 0.03 * c.tired;
      const g = this.guardK;
      idle.lerp(V(s * 0.098, -0.125 - 0.045 * c.tired, -0.36), g);
      // The other glove stays home while one is out.
      if (other.phase === 'punch' || other.phase === 'launch') idle.lerp(V(s * 0.12, -0.17, -0.34), 0.45 * (1 - g));
      this.arm[h].update(dt, idle, g, c, this.time, this.sight);
      this.arm[h].pose(this.rig.arms[h], V(this.lag.x.x, this.lag.y.x, 0));
    }
  }

  /** Slope of the line of sight to a point: x and y per metre forward, in camera space. */
  private sight = (aim: THREE.Vector3 | null, target: Target): THREE.Vector3 => {
    const p = this.object.parent;
    if (!p) return V(0, 0, 0);
    const at = aim ? aim.clone() : V(0, 0, -1).applyQuaternion(p.quaternion).setY(0).normalize().multiplyScalar(AHEAD).add(p.position);
    if (!aim) at.y = target === 'head' ? 1.56 : 1.14;
    at.sub(p.position).applyQuaternion(q1.copy(p.quaternion).invert());
    const far = Math.max(0.3, -at.z);
    return V(THREE.MathUtils.clamp(at.x / far, -0.45, 0.45), THREE.MathUtils.clamp(at.y / far, -0.6, 0.5), 0);
  };

  /** Gloves have weight: they trail a view that turns, instead of being glued to it. */
  private trail(dt: number): void {
    const p = this.object.parent;
    if (!p || dt <= 0) return;
    if (this.seenTurnSet) {
      q1.copy(this.seenTurn).invert().multiply(p.quaternion);
      const yaw = 2 * q1.y * Math.sign(q1.w), pitch = 2 * q1.x * Math.sign(q1.w);
      this.lag.x.v += THREE.MathUtils.clamp(yaw, -0.1, 0.1) * 9;
      this.lag.y.v -= THREE.MathUtils.clamp(pitch, -0.1, 0.1) * 9;
    }
    this.seenTurn.copy(p.quaternion);
    this.seenTurnSet = true;
    this.lag.x.update(dt);
    this.lag.y.update(dt);
  }
}

const lathe = (pts: number[][], n = 28) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n);
const SKIN = 0xb98263;

/** Shoulder to elbow: the models end at the elbow. `uv` is a spot of the skin texture to take the colour from. */
function upperArm(skin: THREE.Material, uv?: THREE.Vector2): THREE.Mesh {
  const g = lathe([[0, -0.34], [0.05, -0.32], [0.052, -0.1], [0.049, 0.06], [0.049, 0.14], [0.044, 0.22], [0.041, 0.27], [0.041, 0.3], [0.036, 0.322], [0.02, 0.337], [0, 0.341]], 24);
  if (uv) {
    const a = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) a.setXY(i, uv.x + (a.getX(i) - 0.5) * 0.02, uv.y + (a.getY(i) - 0.5) * 0.02);
  }
  const m = new THREE.Mesh(g, skin);
  m.frustumCulled = false;
  return m;
}

/** Radius of the model's forearm at the elbow, metres. */
const ELBOW = 0.041;

/**
 * The model's skin runs on past the elbow, which sticks out as soon as the arm bends. This rolls
 * that part up into a round end. Returns the texture coordinates of the skin right there.
 */
function roundElbow(mesh: THREE.SkinnedMesh, elbow: THREE.Vector3, wrist: THREE.Vector3): THREE.Vector2 {
  const g = mesh.geometry, pos = g.getAttribute('position') as THREE.BufferAttribute, nor = g.getAttribute('normal') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const toWorld = mesh.matrixWorld, back = toWorld.clone().invert();
  const u = wrist.clone().sub(elbow), long = u.length();
  u.divideScalar(long);
  const p = V(0, 0, 0), r = V(0, 0, 0), spot = new THREE.Vector2();
  let best = Infinity;
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(toWorld).sub(elbow);
    const d = p.dot(u);
    r.copy(p).addScaledVector(u, -d);
    // The other arm is far off to the side.
    if (r.length() > 0.15) continue;
    if (Math.abs(d - 0.03) < best) {
      best = Math.abs(d - 0.03);
      spot.set(uv.getX(i), uv.getY(i));
    }
    if (d >= 0) continue;
    const t = ELBOW * (1 - Math.exp(d / ELBOW)), k = Math.sqrt(Math.max(0, 1 - (t / ELBOW) ** 2));
    const n = r.clone().normalize().multiplyScalar(k).addScaledVector(u, -t / ELBOW).normalize();
    p.copy(elbow).addScaledVector(u, -t).addScaledVector(r, k).applyMatrix4(back);
    pos.setXYZ(i, p.x, p.y, p.z);
    n.transformDirection(back);
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  pos.needsUpdate = nor.needsUpdate = true;
  return spot;
}

/** The delivered model: forearms and gloves in the rest pose of the fighters' rig. */
function fromModel(scene: THREE.Object3D, bones: Record<string, THREE.Bone>, setGloveColor: ArmsRig['setGloveColor']): ArmsRig {
  scene.updateMatrixWorld(true);
  let skin: THREE.SkinnedMesh | undefined;
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh && (m.material as THREE.Material).name === 'skin') skin = m;
  });
  // The loaded geometry is shared with every other copy of the arms.
  if (skin) skin.geometry = skin.geometry.clone();
  const plain = new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.55 });
  const arm = (h: Hand): ArmModel => {
    const suffix = h === 'left' ? 'l' : 'r';
    const lower = bones[`lowerarm_${suffix}`], hand = bones[`hand_${suffix}`];
    const a = lower.getWorldPosition(V(0, 0, 0)), b = hand.getWorldPosition(V(0, 0, 0));
    // In that rig the z axis of the hand points to the thumb.
    const thumb = V(0, 0, 1).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()));
    const rest = frame(b.clone().sub(a), thumb, new THREE.Quaternion()).invert();
    const lowerRest = rest.clone().multiply(lower.getWorldQuaternion(new THREE.Quaternion()));
    const handRest = rest.clone().multiply(hand.getWorldQuaternion(new THREE.Quaternion()));
    const spot = skin && roundElbow(skin, a, b);
    // Posed directly in the camera's space.
    scene.attach(lower);
    const upper = upperArm(skin ? (skin.material as THREE.Material) : plain, spot);
    scene.add(upper);
    return { upper, lower, hand, length: a.distanceTo(b), lowerRest, handRest };
  };
  const arms = { left: arm('left'), right: arm('right') };
  return { root: scene, arms, setGloveColor };
}

const LENGTH = 0.25;

/** Plain forearms and gloves for as long as the model has not loaded. */
function standIn(): ArmsRig {
  const root = new THREE.Group();
  const leather = new THREE.MeshStandardMaterial({ color: GLOVE_TINT.red, roughness: 0.48, bumpMap: leatherTexture(), bumpScale: 0.12 });
  leather.bumpMap!.repeat.set(6, 5);
  const trim = new THREE.MeshStandardMaterial({ color: 0xe9e6de, roughness: 0.7 });
  const skin = new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.58 });
  const part = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D) => {
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    parent.add(m);
    return m;
  };
  // y runs from the elbow to the wrist, x toward the thumb.
  const arm = lathe([[0, -0.03], [0.036, -0.02], [0.046, 0.03], [0.047, 0.08], [0.041, 0.14], [0.033, 0.2], [0.029, 0.26]], 20);
  const mitt = new THREE.SphereGeometry(1, 48, 36);
  sculpt(mitt, (p) => {
    // Rounded box, widest at the knuckles, fingers curled under on the palm side (+z).
    const e = 2.35;
    p.multiplyScalar(Math.pow(Math.abs(p.x) ** e + Math.abs(p.y) ** e + Math.abs(p.z) ** e, -1 / e));
    const y = p.y, wide = 0.8 + 0.2 * smooth((y + 1) / 1.3);
    p.x *= 0.064 * wide;
    p.z *= (p.z > 0 ? 0.062 : 0.05) * (0.78 + 0.22 * smooth((y + 1) / 1.1));
    p.y = 0.07 + y * 0.083;
    if (y > 0) p.z += 0.016 * y * y;
  });
  const thumb = new THREE.SphereGeometry(1, 28, 20);
  sculpt(thumb, (p) => {
    const y = p.y;
    p.set(p.x * 0.024 * (1 - 0.12 * y), y * 0.047, p.z * 0.026);
    p.x -= 0.012 * y * Math.abs(y);
  });
  const cuff = lathe([[0.03, -0.085], [0.045, -0.084], [0.05, -0.074], [0.051, -0.03], [0.047, 0.0], [0.05, 0.03], [0.03, 0.05]]);
  const band = lathe([[0.051, -0.068], [0.0545, -0.066], [0.0545, -0.03], [0.0505, -0.028]]);
  const make = (h: Hand): ArmModel => {
    const s = h === 'right' ? 1 : -1;
    const lower = new THREE.Group(), hand = new THREE.Group();
    const upper = upperArm(skin);
    root.add(lower, upper);
    lower.add(hand);
    hand.position.y = LENGTH;
    part(arm, skin, lower).scale.set(1, 1, 0.9);
    // The palm is on opposite sides of the two forearms.
    part(mitt, leather, hand).scale.z = s;
    part(cuff, leather, hand);
    part(band, trim, hand);
    const t = part(thumb, leather, hand);
    t.position.set(0.058, 0.052, s * 0.018);
    t.rotation.set(s * 0.12, 0, 0.12);
    const none = new THREE.Quaternion();
    return { upper, lower, hand, length: LENGTH, lowerRest: none, handRest: none };
  };
  return { root, arms: { left: make('left'), right: make('right') }, setGloveColor: (c) => leather.color.set(c) };
}

function sculpt(g: THREE.BufferGeometry, fn: (p: THREE.Vector3) => void): void {
  const a = g.getAttribute('position') as THREE.BufferAttribute, p = V(0, 0, 0);
  for (let i = 0; i < a.count; i++) {
    fn(p.fromBufferAttribute(a, i));
    a.setXYZ(i, p.x, p.y, p.z);
  }
  g.computeVertexNormals();
}

export { Sparks, type SparkKind, type SparkOptions } from './sparks.ts';
