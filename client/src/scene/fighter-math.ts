/** Quaternion and vector helpers on flat arrays, so posing a fighter allocates nothing. Offsets are element indices. */
export type Arr = Float32Array;

export function qMul(o: Arr, oi: number, a: Arr, ai: number, b: Arr, bi: number): void {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3];
  const bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by;
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** conj(a) * b */
export function qMulInv(o: Arr, oi: number, a: Arr, ai: number, b: Arr, bi: number): void {
  const ax = -a[ai], ay = -a[ai + 1], az = -a[ai + 2], aw = a[ai + 3];
  const bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by;
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** a * conj(b) */
export function qDiv(o: Arr, oi: number, a: Arr, ai: number, b: Arr, bi: number): void {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3];
  const bx = -b[bi], by = -b[bi + 1], bz = -b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by;
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** Normalised blend along the shorter arc: a at t = 0, b at t = 1. */
export function qMix(o: Arr, oi: number, a: Arr, ai: number, b: Arr, bi: number, t: number): void {
  const d = a[ai] * b[bi] + a[ai + 1] * b[bi + 1] + a[ai + 2] * b[bi + 2] + a[ai + 3] * b[bi + 3];
  const u = 1 - t;
  const v = d < 0 ? -t : t;
  const x = a[ai] * u + b[bi] * v;
  const y = a[ai + 1] * u + b[bi + 1] * v;
  const z = a[ai + 2] * u + b[bi + 2] * v;
  const w = a[ai + 3] * u + b[bi + 3] * v;
  const s = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
  o[oi] = x * s;
  o[oi + 1] = y * s;
  o[oi + 2] = z * s;
  o[oi + 3] = w * s;
}

/** The rotation at qi scaled down to a share k of its angle (small angles, normalised). */
export function qShare(o: Arr, oi: number, q: Arr, qi: number, k: number): void {
  const g = q[qi + 3] < 0 ? -1 : 1;
  const x = q[qi] * g * k;
  const y = q[qi + 1] * g * k;
  const z = q[qi + 2] * g * k;
  const w = 1 - k + q[qi + 3] * g * k;
  const s = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
  o[oi] = x * s;
  o[oi + 1] = y * s;
  o[oi + 2] = z * s;
  o[oi + 3] = w * s;
}

/** Rotates vector v by quaternion q into o (which may be v). */
export function qRot(o: Arr, oi: number, q: Arr, qi: number, v: Arr, vi: number): void {
  const x = q[qi], y = q[qi + 1], z = q[qi + 2], w = q[qi + 3];
  const vx = v[vi], vy = v[vi + 1], vz = v[vi + 2];
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  o[oi] = vx + w * tx + y * tz - z * ty;
  o[oi + 1] = vy + w * ty + z * tx - x * tz;
  o[oi + 2] = vz + w * tz + x * ty - y * tx;
}

/** Rotation by `a` radians about a unit axis. */
export function qAxis(o: Arr, oi: number, x: number, y: number, z: number, a: number): void {
  const s = Math.sin(a / 2);
  o[oi] = x * s;
  o[oi + 1] = y * s;
  o[oi + 2] = z * s;
  o[oi + 3] = Math.cos(a / 2);
}

/** Shortest rotation taking direction a to direction b (both of any length). */
export function qBetween(o: Arr, oi: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
  const la = Math.sqrt(ax * ax + ay * ay + az * az), lb = Math.sqrt(bx * bx + by * by + bz * bz);
  let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
  let w = la * lb + ax * bx + ay * by + az * bz;
  let l = Math.sqrt(x * x + y * y + z * z + w * w);
  if (l < 1e-9) {
    x = y = z = 0;
    w = l = 1;
  }
  o[oi] = x / l;
  o[oi + 1] = y / l;
  o[oi + 2] = z / l;
  o[oi + 3] = w / l;
}

export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);

export function smooth(x: number, a: number, b: number): number {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
}

/** Frame-rate independent approach of `x` to `goal`; `rate` is per second. */
export const ease = (x: number, goal: number, rate: number, dt: number): number => x + (goal - x) * (1 - Math.exp(-rate * dt));
