import { describe, expect, it } from 'vitest';
import type { BodyFrame } from '../client/src/tracking/keypoints.ts';
import { Calibrator } from '../client/src/tracking/calibration.ts';
import { BodyReader, measureStance } from '../client/src/tracking/reader.ts';
import { cropYuv, fullCrop, nextCrop } from '../client/src/tracking/crop.ts';
import { evades } from '../shared/hit.ts';
import { frame, type Pose } from './synthetic.ts';

const DT = 1000 / 30;
const still = Array.from({ length: 40 }, (_, i) => frame(i * DT));
const reader = () => {
  const r = new BodyReader(measureStance(still));
  for (const f of still) r.update(f);
  return r;
};
const at = (i: number) => 40 * DT + i * DT;

describe('calibration', () => {
  it('needs a still guard, says what is wrong, and measures the player', () => {
    const c = new Calibrator();
    expect(c.update(null)).toEqual({ stage: 'framing', message: 'Step into view' });
    expect(c.update(frame(0, { low: true }))).toMatchObject({ stage: 'hold', message: 'Hands up by your face' });
    let s = c.update(frame(DT));
    for (let i = 2; i < 45 && s.stage !== 'done'; i++) s = c.update(frame(i * DT, {}, 0.02));
    expect(s.stage).toBe('done');
    if (s.stage === 'done') expect(s.stance.sw).toBeCloseTo(0.25, 1);
  });

  it('forgives a bad picture now and then, on which a hand jumps or the player is lost', () => {
    const c = new Calibrator();
    let done = 0;
    for (let i = 0; i < 90 && !done; i++) {
      const bad = i % 6 === 5;
      const s = c.update(bad ? (i % 12 === 5 ? null : frame(i * DT, { throws: [{ hand: 'left', kind: 'hook', at: i * DT - 60, ms: 100 }] })) : frame(i * DT, {}, 0.03));
      if (s.stage === 'done') done = i * DT;
    }
    expect(done).toBeGreaterThan(1_000);
    expect(done).toBeLessThan(1_700);
  });

  it('is not talked into it by somebody who keeps moving', () => {
    const c = new Calibrator();
    for (let i = 0; i < 300; i++) {
      const at = Math.floor(i / 8) * 8 * DT;
      expect(c.update(frame(i * DT, { x: Math.sin(i / 5), throws: [{ hand: i % 16 < 8 ? 'left' : 'right', kind: 'hook', at, ms: 110 }] })).stage).not.toBe('done');
    }
  });
});

describe('head movement', () => {
  it('follows a slip and a duck on the very frame they happen', () => {
    const r = reader();
    expect(r.update(frame(at(0), { x: 0.3 })).body.x).toBeCloseTo(0.3, 1);
    expect(r.update(frame(at(1), { x: 0.3, y: 0.35 })).body.y).toBeCloseTo(0.35, 1);
  });

  it('a fast duck or slip started as the punch leaves gets the head out of the way in time', () => {
    for (const [pose, type] of [[{ y: 0.7 }, 'leftHook'], [{ x: 0.7 }, 'rightUppercut'], [{ x: -0.7 }, 'jab']] as [Pose, 'jab'][]) {
      const r = reader();
      const aim = r.update(frame(at(0))).body;
      // 150 ms for the whole move, as a person does it.
      let out = -1;
      for (let i = 1; i <= 6 && out < 0; i++) {
        const k = Math.min(1, (i * DT) / 150);
        const b = r.update(frame(at(i), { x: (pose.x ?? 0) * k, y: (pose.y ?? 0) * k })).body;
        if (evades({ type, hand: 'left', target: 'head' }, aim, b)) out = i * DT;
      }
      expect(out, type).toBeGreaterThan(0);
      expect(out, type).toBeLessThanOrEqual(135);
    }
  });

  it('ignores a single wild frame', () => {
    const r = reader();
    const wild = frame(at(0));
    for (const j of ['nose', 'lEar', 'rEar'] as const) wild.p[j].x += 0.4;
    expect(Math.abs(r.update(wild).body.x)).toBeLessThan(0.1);
    expect(Math.abs(r.update(frame(at(1))).body.x)).toBeLessThan(0.1);
  });

  it('settles on a new standing place', () => {
    const r = reader();
    let b = r.update(frame(at(0), { x: 1 })).body;
    for (let i = 1; i < 300; i++) b = r.update(frame(at(i), { x: 1 })).body;
    expect(Math.abs(b.x)).toBeLessThan(0.1);
  });
});

describe('crouch and guard', () => {
  it('knows when the player is crouched, without flickering in between', () => {
    const r = reader();
    const seen: boolean[] = [];
    const ys = [0, 0.15, 0.28, 0.36, 0.28, 0.24, 0.36, 0.28, 0.15, 0.24, 0];
    ys.forEach((y, i) => seen.push(r.update(frame(at(i), { y })).crouched));
    expect(seen.map((c) => (c ? 'c' : 'u')).join('')).toBe('uuucccccuuu');
  });

  it('crouching behind the gloves covers everything', () => {
    const r = reader();
    expect(r.update(frame(at(0), { y: 0.3 })).body.guard).toBe('high');
    expect(r.update(frame(at(1), { y: 0.5 })).body.guard).toBe('full');
  });

  it('reads the guard, drops it when the hands leave, and survives a flickering frame', () => {
    const r = reader();
    expect(r.update(frame(at(0))).body.guard).toBe('high');
    expect(r.update(frame(at(1), { low: true })).body.guard).toBe('high');
    expect(r.update(frame(at(2))).body.guard).toBe('high');
    for (let i = 3; i < 9; i++) r.update(frame(at(i), { low: true }));
    expect(r.update(frame(at(9), { low: true })).body.guard).toBe('none');
  });
});

describe('camera crop', () => {
  it('keeps an outstretched arm in view and searches everywhere when the player is lost', () => {
    const f: BodyFrame = frame(0);
    const c = nextCrop(f.p, 640, 480, null)!;
    expect(c.s).toBeGreaterThan(0.25 * 480 * 3.5);
    expect(c.x).toBeLessThan(0.67 * 480 - 0.25 * 480 * 1.7);
    for (const p of Object.values(f.p)) p.c = 0.05;
    expect(nextCrop(f.p, 640, 480, c)).toBeNull();
    expect(fullCrop(640, 480)).toEqual({ x: 0, y: -80, s: 640 });
  });

  it('samples a camera frame into the model input with black outside the picture', () => {
    const w = 64, h = 48, y = w * h;
    const src = new Uint8Array(y * 1.5).fill(128);
    for (let i = 0; i < y; i++) src[i] = i % w < 32 ? 235 : 16;
    const out = new Uint8Array(16 * 16 * 3);
    cropYuv(src, { w, h, y: { offset: 0, stride: w }, u: { offset: y, stride: 32 }, v: { offset: y * 1.25, stride: 32 }, uvStep: 1 }, fullCrop(w, h), 16, out);
    const px = (i: number, j: number) => out[(j * 16 + i) * 3];
    expect(px(3, 8)).toBeGreaterThan(245);
    expect(px(12, 8)).toBeLessThan(8);
    expect(px(3, 0)).toBe(0);
  });
});
