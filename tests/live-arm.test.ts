import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLOVE, LiveArm, REACH } from '../client/src/scene/live-arm.ts';
import { ArmWatch, LIMITS, type ArmLook } from '../client/src/tracking/arm-look.ts';
import type { ArmAt } from '../client/src/tracking/arms3d.ts';
import type { Strike } from '../client/src/tracking/strike.ts';

const UPPER = 0.27, FORE = 0.26, DT = 1 / 60, DEG = 180 / Math.PI;
const HOME: ArmLook = { out: 0, side: 0, up: 0, elbow: 0.4 };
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
        if (rnd() < 0.3) a.seen({ out: rnd() < 0.5 ? 0 : rnd(), side: r(...LIMITS.side), up: r(...LIMITS.up), elbow: r(...LIMITS.elbow) });
        if (rnd() < 0.03) a.throw({ dx: r(-1, 2.5), dy: r(-2, 2.5), speed: r(0, 40) }, new THREE.Vector3(r(-2, 2), r(-2, 1.5), r(-3, 0.5)));
        if (rnd() < 0.03) a.settle((['jab', 'cross', 'leftHook', 'rightHook', 'leftUppercut', 'rightUppercut'] as const)[Math.floor(rnd() * 6)]);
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
      a.seen(HOME);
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
      a.throw({ dx, dy, speed: 12 }, target);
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
    a.throw({ dx: 0.2, dy: 0.2, speed: 12 }, FACE.clone().setZ(-1.3));
    for (let i = 0; i < 8; i++) a.update(DT, 0, 0);
    expect(a.short).toBeGreaterThan(0.2);
    expect(a.wrist.distanceTo(a.shoulder)).toBeLessThanOrEqual((UPPER + FORE) * REACH.max + 1e-6);
  });
});

describe('telling a used arm from a resting hand', () => {
  const reach = { rest: 0.22, full: 0.46 };
  const at = (z: number, x = 0.12, y = -0.15): ArmAt => ({ shoulder: { x: 0.19, y: -0.25, z: -0.05 }, elbow: { x: 0.26, y: -0.4, z: 0.08 }, wrist: { x, y, z } });
  const left: ArmAt = { shoulder: { x: -0.19, y: -0.25, z: -0.05 }, elbow: { x: -0.26, y: -0.4, z: 0.08 }, wrist: { x: -0.12, y: -0.15, z: 0.22 } };
  const strike = (t: number): Strike => ({ hand: 'right', t, startT: t - 60, dx: 0.4, dy: 0.3, speed: 10 });

  it('keeps wandering, low and shaky hands at home', () => {
    const w = new ArmWatch(), rnd = mulberry(3);
    for (let t = 0; t < 20_000; t += 50) {
      const l = w.update(t, { left, right: at(0.22 + (rnd() - 0.5) * 0.2, 0.12 + (rnd() - 0.5) * 0.4, -0.15 - rnd() * 0.5) }, reach, []);
      expect(l.right.out).toBe(0);
      expect(w.home(t)).toBe(true);
    }
  });

  it('is not fooled by a hand that jumps out for one or two pictures', () => {
    const w = new ArmWatch();
    for (let i = 0; i < 100; i++) expect(w.update(i * 50, { left, right: at(i % 10 < 2 ? 0.5 : 0.22) }, reach, []).right.out).toBe(0);
  });

  it('follows an arm that is really stretched out, and lets it go again', () => {
    const w = new ArmWatch();
    let l = w.update(0, { left, right: at(0.22) }, reach, []);
    for (let t = 50; t <= 500; t += 50) l = w.update(t, { left, right: at(0.46) }, reach, []);
    expect(l.right.out).toBeGreaterThan(0.95);
    expect(l.left.out).toBe(0);
    expect(w.home(500)).toBe(false);
    for (let t = 550; t <= 900; t += 50) l = w.update(t, { left, right: at(0.22) }, reach, []);
    expect(l.right.out).toBe(0);
    expect(w.home(900)).toBe(true);
  });

  it('opens the guard for a punch at once and closes it when the arm is back', () => {
    const w = new ArmWatch();
    w.update(1000, { left, right: at(0.3) }, reach, [strike(1000)]);
    expect(w.home(1000)).toBe(false);
    let shut = 0;
    for (let t = 1050; t < 2000 && !shut; t += 50) {
      w.update(t, { left, right: at(0.22) }, reach, []);
      if (w.home(t)) shut = t - 1000;
    }
    expect(shut).toBeGreaterThan(250);
    expect(shut).toBeLessThan(450);
  });
});
