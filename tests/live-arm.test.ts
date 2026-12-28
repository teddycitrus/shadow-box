import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLOVE, LiveArm, REACH } from '../client/src/scene/live-arm.ts';
import { ArmWatch, AT_HOME, ELBOW_MAX, type ArmLook } from '../client/src/tracking/arm-look.ts';
import type { BodyFrame } from '../client/src/tracking/keypoints.ts';
import type { Strike } from '../client/src/tracking/strike.ts';
import type { PunchType } from '../shared/types.ts';

const UPPER = 0.27, FORE = 0.26, DT = 1 / 60, DEG = 180 / Math.PI;
const TYPES: PunchType[] = ['jab', 'cross', 'leftHook', 'rightHook', 'leftUppercut', 'rightUppercut'];
const FACE = new THREE.Vector3(0, -0.05, -1);

function mulberry(a: number): () => number {
  return () => {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function arm(hand: 'left' | 'right' = 'right', rear = true): LiveArm {
  const a = new LiveArm(hand);
  a.setLengths(UPPER, FORE);
  a.setRear(rear);
  for (let i = 0; i < 60; i++) a.update(DT, 0, 0);
  return a;
}
const elbowAngle = (a: LiveArm) => a.shoulder.clone().sub(a.elbow).angleTo(a.wrist.clone().sub(a.elbow)) * DEG;

/** What has to hold on every single frame. */
function sound(a: LiveArm, side: 1 | -1): void {
  expect(a.elbow.distanceTo(a.shoulder)).toBeCloseTo(UPPER, 5);
  expect(a.wrist.distanceTo(a.elbow)).toBeCloseTo(FORE, 5);
  expect(elbowAngle(a)).toBeGreaterThan(35);
  expect(elbowAngle(a)).toBeLessThan(172);
  // The shoulder stays on the body and on its own side.
  expect(side * a.shoulder.x).toBeGreaterThan(0.1);
  expect(Math.abs(a.shoulder.z)).toBeLessThan(0.22);
  // The elbow hangs or lifts outward, it never points up or across the chest.
  const s2w = a.wrist.clone().sub(a.shoulder).normalize(), off = a.elbow.clone().sub(a.shoulder);
  off.addScaledVector(s2w, -off.dot(s2w)).normalize();
  expect(off.y).toBeLessThan(0.45);
  // From thumb up the forearm turns less than a quarter turn either way.
  const f = a.wrist.clone().sub(a.elbow).normalize(), up = off.clone().negate().addScaledVector(f, off.dot(f)).normalize();
  expect(a.thumb.angleTo(up) * DEG).toBeLessThan(92);
}

describe('the drawn arm', () => {
  it('keeps the shape of a human arm whatever it is told', () => {
    const rnd = mulberry(7), r = (a: number, b: number) => a + rnd() * (b - a);
    for (const hand of ['left', 'right'] as const) {
      const a = arm(hand, hand === 'right'), last = a.wrist.clone();
      for (let i = 0; i < 4000; i++) {
        if (rnd() < 0.3) a.seen({ out: rnd() < 0.5 ? 0 : rnd(), across: r(-2, 2), up: r(-2, 2), elbow: r(0, ELBOW_MAX) });
        if (rnd() < 0.03) a.throw({ type: TYPES[Math.floor(rnd() * 6)], dx: r(-1, 2.5), dy: r(-2, 2.5), speed: r(0, 40) }, new THREE.Vector3(r(-2, 2), r(-2, 1.5), r(-3, 0.5)));
        if (rnd() < 0.03) a.settle(TYPES[Math.floor(rnd() * 6)]);
        if (rnd() < 0.05) a.aim(new THREE.Vector3(r(-2, 2), r(-2, 1.5), r(-3, 0.5)));
        if (rnd() < 0.03) a.contact((['hit', 'block', 'dodge', 'whiff'] as const)[Math.floor(rnd() * 4)]);
        if (rnd() < 0.02) a.absorb(rnd());
        if (rnd() < 0.01) a.broken = !a.broken;
        a.update(rnd() < 0.02 ? 0.1 : DT, rnd(), rnd());
        sound(a, hand === 'right' ? 1 : -1);
        last.copy(a.wrist);
      }
    }
  });

  it('is calm in guard and stays in front of the chin', () => {
    const a = arm(), at = a.wrist.clone();
    let most = 0;
    for (let i = 0; i < 600; i++) {
      const was = a.wrist.clone();
      a.seen(AT_HOME);
      a.update(DT, 0, 0);
      most = Math.max(most, a.wrist.distanceTo(was) / DT);
      expect(a.wrist.distanceTo(at)).toBeLessThan(0.04);
    }
    // Metres per second: breathing, not twitching.
    expect(most).toBeLessThan(0.12);
  });

  it('reaches a face within a tenth of a second or so, and comes back to the guard', () => {
    for (const [type, dx, dy] of [['cross', 0.3, 0.3], ['rightHook', 1.4, 0.2], ['rightUppercut', 0.2, 1.6]] as const) {
      const a = arm(), home = a.wrist.clone(), target = new THREE.Vector3(0, -0.05, -0.82);
      a.throw({ type, dx, dy, speed: 12 }, target);
      const way: number[] = [];
      let fastest = 0;
      for (let i = 0; i < 60; i++) {
        const was = a.wrist.clone();
        if (i === 4) a.settle(type);
        a.update(DT, 0, 0);
        fastest = Math.max(fastest, a.wrist.distanceTo(was) / DT);
        const fist = a.wrist.clone().addScaledVector(a.wrist.clone().sub(a.elbow).normalize(), GLOVE);
        way.push(fist.distanceTo(target));
      }
      // The step forward covers the last centimetres; a hook stops at the side of the head.
      const near = Math.min(...way), when = (way.findIndex((d) => d < near + 0.03) + 1) * DT;
      expect(near, type).toBeLessThan(type === 'rightHook' ? 0.17 : 0.11);
      expect(when, type).toBeLessThan(0.17);
      expect(fastest, type).toBeGreaterThan(3);
      expect(fastest, type).toBeLessThan(14);
      expect(a.wrist.distanceTo(home), type).toBeLessThan(0.05);
    }
  });

  it('says how far the body has to come along instead of growing', () => {
    const a = arm();
    a.throw({ type: 'cross', dx: 0.2, dy: 0.2, speed: 12 }, FACE.clone().setZ(-1.3));
    for (let i = 0; i < 8; i++) a.update(DT, 0, 0);
    expect(a.short).toBeGreaterThan(0.2);
    expect(a.wrist.distanceTo(a.shoulder)).toBeLessThanOrEqual((UPPER + FORE) * REACH.max + 1e-6);
  });
});

describe('a hand that is not punching', () => {
  const run = (look: Partial<ArmLook>, hand: 'left' | 'right' = 'right') => {
    const a = arm(hand, hand === 'right'), from = a.wrist.clone();
    a.seen({ ...AT_HOME, ...look });
    for (let i = 0; i < 40; i++) a.update(DT, 0, 0);
    return a.wrist.clone().sub(from);
  };

  it('takes the glove along to either side, and never out of sight', () => {
    for (const [hand, s] of [['right', 1], ['left', -1]] as const) {
      // Toward the midline is to the left for the right hand.
      const way = [-0.6, -0.3, -0.2, -0.1, 0.1, 0.2].map((across) => -s * run({ across }, hand).x);
      way.slice(1).forEach((x, i) => expect(x).toBeGreaterThan(way[i]));
      expect(way[0]).toBeGreaterThan(-0.27);
      expect(way[1]).toBeLessThan(-0.15);
      expect(way[3]).toBeCloseTo(-0.08, 1);
      expect(way[5]).toBeCloseTo(0.2, 1);
    }
  });

  it('takes it up and down, and never out of sight', () => {
    expect(run({ up: 0.2 }).y).toBeGreaterThan(0.1);
    const low = run({ up: -0.2 }).y, hanging = run({ up: -0.7 }).y;
    expect(low).toBeLessThan(-0.08);
    expect(hanging).toBeLessThan(low);
    expect(hanging).toBeGreaterThan(-0.2);
  });

  it('is followed within a tenth of a second', () => {
    const a = arm();
    let t = 0, lag = 0;
    // Side to side by 16 cm, once in 1.6 seconds, seen 20 times a second.
    const at = (s: number) => 0.08 + 0.08 * Math.sin((s * 2 * Math.PI) / 1.6), x: number[] = [], home = a.wrist.x;
    for (let i = 0; i < 400; i++, t += DT) {
      if (i % 3 === 0) a.seen({ ...AT_HOME, across: at(t) });
      a.update(DT, 0, 0);
      x.push(home - a.wrist.x);
    }
    let best = Infinity;
    for (let k = 0; k < 20; k++) {
      const miss = x.slice(100).reduce((m, v, i) => m + (v - at((i + 100 - k) * DT)) ** 2, 0);
      if (miss < best) [best, lag] = [miss, k * DT];
    }
    expect(lag).toBeLessThan(0.1);
    // Root of the mean square; up to 1.8 cm is what counts as shaking and is left out on purpose.
    expect(Math.sqrt(best / 300)).toBeLessThan(0.025);
  });

  it('that shakes a little does not shake the glove', () => {
    const a = arm(), rnd = mulberry(5), speeds: number[] = [];
    for (let i = 0; i < 900; i++) {
      if (i % 3 === 0) a.seen({ ...AT_HOME, across: (rnd() - 0.5) * 0.04, up: (rnd() - 0.5) * 0.04 });
      const was = a.wrist.clone();
      a.update(DT, 0, 0);
      speeds.push(a.wrist.distanceTo(was) / DT);
    }
    // The hand on camera moves half a metre a second there and back; the glove a tenth of that.
    expect(speeds.sort((x, y) => x - y)[Math.floor(speeds.length * 0.95)]).toBeLessThan(0.08);
  });

  it('is where a punch starts from and comes back to', () => {
    const a = arm(), look: ArmLook = { ...AT_HOME, across: -0.25, up: -0.1 };
    a.seen(look);
    for (let i = 0; i < 40; i++) a.update(DT, 0, 0);
    const from = a.wrist.clone();
    a.throw({ type: 'rightHook', dx: 0.5, dy: 0.1, speed: 12 }, FACE);
    a.update(DT, 0, 0);
    expect(a.wrist.distanceTo(from)).toBeLessThan(0.1);
    for (let i = 0; i < 60; i++) a.update(DT, 0, 0);
    expect(a.wrist.distanceTo(from)).toBeLessThan(0.04);
  });

  it('gives every kind of punch its own way from the first picture on', () => {
    const way = (type: PunchType) => {
      const a = arm();
      a.throw({ type, dx: 0.3, dy: 0.35, speed: 10 }, FACE);
      let low = Infinity, wide = -Infinity;
      for (let i = 0; i < 6; i++) {
        a.update(DT, 0, 0);
        low = Math.min(low, a.wrist.y);
        wide = Math.max(wide, a.wrist.x);
      }
      return { low, wide };
    };
    const cross = way('cross'), hook = way('rightHook'), upper = way('rightUppercut');
    expect(hook.wide).toBeGreaterThan(cross.wide + 0.05);
    expect(upper.low).toBeLessThan(cross.low - 0.05);
  });
});

describe('reading the arms from the camera', () => {
  const SW = 0.36, guard = { left: { x: 0.55, y: -0.4 }, right: { x: -0.55, y: -0.4 } }, solver = { reach: { rest: 0.25, full: 0.46 }, rise: 0 };
  /** A player in guard in the middle of the picture; the right hand and elbow go where they are told, in shoulder widths from there. */
  const frame = (t: number, hand = { x: 0, y: 0 }, elbow = { x: -0.62, y: 0.75 }, c = 0.8): BodyFrame => {
    const at = (x: number, y: number, q = 0.8) => ({ x: 0.667 + x * SW, y: 0.4 + y * SW, c: q });
    return { t, p: {
      nose: at(0, -0.6), lEar: at(0.2, -0.6), rEar: at(-0.2, -0.6), lShoulder: at(0.5, 0), rShoulder: at(-0.5, 0), lElbow: at(0.62, 0.75), rElbow: at(elbow.x, elbow.y),
      lWrist: at(0.55, -0.2), rWrist: at(-0.55 + hand.x, -0.2 - hand.y, c), lHip: at(0.4, 1.4), rHip: at(-0.4, 1.4),
    } };
  };
  const strike = (t: number): Strike => ({ hand: 'right', t, startT: t - 60, dx: 0.4, dy: 0.3, speed: 10 });
  const see = (w: ArmWatch, f: BodyFrame, strikes: Strike[] = []) => w.update(f, solver, SW, strikes).right;
  /** Straight at the lens: the elbow comes up to the shoulder. */
  const STRETCHED = { x: -0.45, y: 0.05 };

  it('has the hands at home in the guard that was shown', () => {
    const w = new ArmWatch(guard);
    let l = AT_HOME;
    for (let t = 0; t < 1000; t += 50) l = see(w, frame(t));
    expect(Math.abs(l.across)).toBeLessThan(0.01);
    expect(Math.abs(l.up)).toBeLessThan(0.01);
    expect(l.out).toBeLessThan(0.02);
    expect(w.home(1000)).toBe(true);
  });

  it('sees a hand float from side to side, up and down, and still counts it as a guard', () => {
    const w = new ArmWatch(guard);
    for (let t = 0; t < 4000; t += 50) {
      const x = 0.5 * Math.sin(t / 300), y = 0.3 * Math.cos(t / 300), l = see(w, frame(t, { x, y }));
      expect(l.across).toBeCloseTo(x * 0.38 * 0.77, 1);
      expect(l.up).toBeCloseTo(y * 0.38 * 0.77, 1);
      if (t > 500) expect(w.home(t)).toBe(true);
    }
  });

  it('does not believe a hand that is somewhere else for one picture', () => {
    const w = new ArmWatch(guard);
    for (let t = 0; t < 3000; t += 50) expect(Math.abs(see(w, frame(t, t % 500 === 450 ? { x: 1.8, y: 0.5 } : { x: 0, y: 0 })).across)).toBeLessThan(0.05);
    // Nor one the camera cannot make out.
    for (let t = 3000; t < 3500; t += 50) expect(Math.abs(see(w, frame(t, { x: 0.8, y: 0 }, undefined, 0.05)).across)).toBeLessThan(0.05);
  });

  it('knows a stretched arm from one raised to the side', () => {
    const w = new ArmWatch(guard);
    let l = AT_HOME;
    for (let t = 0; t <= 600; t += 50) l = see(w, frame(t, { x: 0.1, y: 0.1 }, STRETCHED));
    expect(l.out).toBeGreaterThan(0.9);
    expect(w.home(600)).toBe(false);
    for (let t = 650; t <= 1300; t += 50) l = see(w, frame(t));
    expect(l.out).toBeLessThan(0.05);
    expect(w.home(1300)).toBe(true);
    for (let t = 1350; t <= 2000; t += 50) l = see(w, frame(t, { x: -0.6, y: 0.2 }, { x: -1.25, y: 0.05 }));
    expect(l.out).toBeLessThan(0.3);
    expect(l.elbow).toBeGreaterThan(1.2);
  });

  it('opens the guard for a punch at once and closes it when the arm is back', () => {
    const w = new ArmWatch(guard);
    see(w, frame(1000), [strike(1000)]);
    expect(w.home(1000)).toBe(false);
    let shut = 0;
    for (let t = 1050; t < 2000 && !shut; t += 50) {
      see(w, frame(t));
      if (w.home(t)) shut = t - 1000;
    }
    expect(shut).toBeGreaterThan(250);
    expect(shut).toBeLessThan(450);
  });

  it('a hand that hangs at the waist protects nothing, one at the chest does', () => {
    const w = new ArmWatch(guard);
    for (let t = 0; t < 1000; t += 50) see(w, frame(t, { x: 0, y: -0.8 }));
    expect(w.home(1000)).toBe(true);
    for (let t = 1000; t < 2000; t += 50) see(w, frame(t, { x: 0, y: -1.8 }));
    expect(w.home(2000)).toBe(false);
  });
});
