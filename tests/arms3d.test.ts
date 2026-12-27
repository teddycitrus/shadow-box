import { describe, expect, it } from 'vitest';
import { ArmSolver, BODY, FACE_BELOW_EYE, WARM_UP, type ArmAt, type P3 } from '../client/src/tracking/arms3d.ts';
import type { BodyFrame, Joint, Pt } from '../client/src/tracking/keypoints.ts';

/** A player `far` metres from a camera that leans back by `lean`, arms given in metres from the eyes (right, up, forward). */
function picture(t: number, arms: Record<'left' | 'right', ArmAt>, lean = 0.4, far = 1): BodyFrame {
  const c = Math.cos(lean), s = Math.sin(lean);
  const eye = { x: 0.02, y: -0.24, z: far - 0.06 };
  const put = (p: P3): Pt => {
    // Level to the camera's frame, then through the lens.
    const y = p.y * c - p.z * s, z = p.z * c + p.y * s;
    const X = eye.x - p.x, Y = eye.y - y, Z = eye.z - z;
    return { x: 2 / 3 + (BODY.focal * X) / Z, y: 0.5 + (BODY.focal * Y) / Z, c: 0.9 };
  };
  const flat = (x: number, y: number, z = far): Pt => ({ x: 2 / 3 + (BODY.focal * x) / z, y: 0.5 + (BODY.focal * y) / z, c: 0.9 });
  const p = {} as Record<Joint, Pt>;
  p.nose = p.lEar = p.rEar = flat(eye.x, eye.y, eye.z);
  p.lShoulder = flat(0.19, 0);
  p.rShoulder = flat(-0.19, 0);
  p.lHip = flat(0.12, 0.5);
  p.rHip = flat(-0.12, 0.5);
  p.lWrist = put(arms.left.wrist);
  p.lElbow = put(arms.left.elbow);
  p.rWrist = put(arms.right.wrist);
  p.rElbow = put(arms.right.elbow);
  return { t, p };
}

/** An arm from a shoulder (in the solver's camera frame) to a wrist, with the elbow found by the bone lengths. */
function arm(side: 1 | -1, wrist: P3, lean: number): ArmAt {
  const c = Math.cos(lean), s = Math.sin(lean);
  // Shoulder relative to the eyes, camera frame to level.
  const sh = { x: side * 0.19 + 0.02, y: -0.24, z: -0.06 };
  const S = { x: sh.x, y: sh.y * c + sh.z * s, z: sh.z * c - sh.y * s };
  const d = { x: wrist.x - S.x, y: wrist.y - S.y, z: wrist.z - S.z };
  const l = Math.min(BODY.upper + BODY.fore - 0.005, Math.hypot(d.x, d.y, d.z)), n = Math.hypot(d.x, d.y, d.z);
  const u = { x: d.x / n, y: d.y / n, z: d.z / n };
  const a = (BODY.upper ** 2 - BODY.fore ** 2 + l * l) / (2 * l), h = Math.sqrt(Math.max(0, BODY.upper ** 2 - a * a));
  // The elbow hangs down and out.
  const pole = { x: side * 0.5, y: -1, z: 0.15 }, k = pole.x * u.x + pole.y * u.y + pole.z * u.z;
  const q = { x: pole.x - k * u.x, y: pole.y - k * u.y, z: pole.z - k * u.z }, m = Math.hypot(q.x, q.y, q.z);
  return { shoulder: S, wrist: { x: S.x + u.x * l, y: S.y + u.y * l, z: S.z + u.z * l }, elbow: { x: S.x + u.x * a + (q.x / m) * h, y: S.y + u.y * a + (q.y / m) * h, z: S.z + u.z * a + (q.z / m) * h } };
}

const off = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

const guard = (lean: number) => arm(-1, { x: -0.12, y: -0.12, z: 0.22 }, lean);
/** Throws a right straight that ends `y` above the eyes, and returns what the game is told about it. */
function straight(s: ArmSolver, t0: number, y: number, lean: number): P3 {
  let fist: P3 | null = null;
  for (let i = 0; i < 24; i++) {
    const t = t0 + i * 33, k = Math.max(0, 1 - Math.abs(i - 10) / 4);
    if (i === 7) s.threw(t);
    s.update(picture(t, { left: guard(lean), right: arm(1, { x: 0.05, y: -0.15 + (0.15 + y) * k, z: 0.2 + 0.25 * k }, lean) }, lean));
    if (i === 10) fist = s.fist('right', t - 130);
  }
  return fist!;
}

describe('arms in 3D', () => {
  // One flat picture has two answers when a forearm stands upright or an elbow hangs straight down.
  // The nearer one is taken, so there the depth may be off by a hand's width; a stretched arm is exact.
  it('puts the fists where they are, exact when the arm is out', () => {
    for (const [w, limit] of [
      [{ x: 0.05, y: -0.06, z: 0.44 }, 0.01], [{ x: 0.2, y: 0.02, z: 0.42 }, 0.01], [{ x: 0.12, y: -0.12, z: 0.2 }, 0.07], [{ x: 0.3, y: -0.2, z: 0.3 }, 0.07], [{ x: 0.1, y: -0.4, z: 0.35 }, 0.12],
    ] as [P3, number][]) {
      const s = new ArmSolver(0), right = arm(1, w, 0), left = guard(0);
      let got = s.update(picture(0, { left, right }, 0));
      for (let i = 1; i < 30; i++) got = s.update(picture(i * 33, { left, right }, 0));
      expect(off(got.right.wrist, right.wrist), JSON.stringify(w)).toBeLessThan(limit);
      expect(Math.hypot(got.right.wrist.x - right.wrist.x, got.right.wrist.y - right.wrist.y), JSON.stringify(w)).toBeLessThan(0.08);
    }
  });

  it('keeps up with a fast punch instead of smoothing it away', () => {
    const s = new ArmSolver(0);
    let far = 0;
    for (let i = 0; i < 40; i++) {
      const t = i * 33, k = Math.max(0, 1 - Math.abs(t - 800) / 130);
      const got = s.update(picture(t, { left: guard(0), right: arm(1, { x: 0.12 - 0.08 * k, y: -0.14 + 0.07 * k, z: 0.2 + 0.25 * k }, 0) }, 0));
      far = Math.max(far, got.right.wrist.z);
    }
    expect(far).toBeGreaterThan(0.36);
  });

  it('puts punches at the face at the height of a face, however far the screen leans', () => {
    for (const lean of [-0.3, 0, 0.25, 0.5]) {
      const s = new ArmSolver();
      let end = 0;
      for (let n = 0; n < 5; n++) end = straight(s, n * 900, -FACE_BELOW_EYE, lean).y;
      expect(s.warm).toBe(WARM_UP);
      expect(Math.abs(end + FACE_BELOW_EYE), `lean ${lean}`).toBeLessThan(0.03);
    }
  });

  it('does not let a run of body punches move that reference', () => {
    const s = new ArmSolver(), low = -FACE_BELOW_EYE - 0.32;
    for (let n = 0; n < 4; n++) straight(s, n * 900, -FACE_BELOW_EYE, 0.2);
    const ends = Array.from({ length: 12 }, (_, n) => straight(s, (n + 4) * 900, low, 0.2).y);
    expect(ends[0]).toBeLessThan(-0.27);
    expect(Math.abs(ends[11] - ends[0])).toBeLessThan(0.02);
  });

  it('waits for punches that agree, and is not fooled by reaching for the laptop', () => {
    const s = new ArmSolver();
    straight(s, 0, -0.5, 0.2);
    straight(s, 900, -0.3, 0.2);
    for (let n = 2; n < 4; n++) straight(s, n * 900, -FACE_BELOW_EYE, 0.2);
    expect(s.warm).toBeLessThan(WARM_UP);
    expect(Math.abs(straight(s, 3600, -FACE_BELOW_EYE, 0.2).y + FACE_BELOW_EYE)).toBeLessThan(0.03);
    expect(s.warm).toBe(WARM_UP);
  });

  it('finds back when the reference was set far too low', () => {
    const s = new ArmSolver();
    for (let n = 0; n < 4; n++) straight(s, n * 900, -0.42, 0.2);
    expect(straight(s, 3600, -FACE_BELOW_EYE, 0.2).y).toBeGreaterThan(0.1);
    for (let n = 5; n < 8; n++) straight(s, n * 900, -FACE_BELOW_EYE, 0.2);
    expect(Math.abs(straight(s, 7200, -FACE_BELOW_EYE, 0.2).y + FACE_BELOW_EYE)).toBeLessThan(0.03);
  });

  it('never keeps anybody in the warm-up: after seven punches it goes on with the best it has', () => {
    const s = new ArmSolver();
    const heights = [0.3, -0.45, 0.02, -0.75, 0.5, -0.2, -1];
    heights.forEach((y, n) => {
      expect(s.warm).toBeLessThan(WARM_UP);
      straight(s, n * 900, y, 0);
    });
    expect(s.warm).toBe(WARM_UP);
    // And it still finds the real height afterwards.
    for (let n = 7; n < 13; n++) straight(s, n * 900, -FACE_BELOW_EYE, 0.2);
    expect(Math.abs(straight(s, 13 * 900, -FACE_BELOW_EYE, 0.2).y + FACE_BELOW_EYE)).toBeLessThan(0.1);
  });

  it('can be told to go on at once', () => {
    const s = new ArmSolver();
    s.settle();
    expect(s.warm).toBe(WARM_UP);
  });
});
