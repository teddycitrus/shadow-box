import type { Hand } from '../../../shared/types.ts';
import { pdist, type Joint, type Pt, type Reading } from './keypoints.ts';

/** Crop size in pixels, and what it covers in shoulder widths: this wide, with the neck this far below the top. */
const N = 48;
const SPAN = 3.6;
const UP = 1.95;
/** How long ago each of the five pictures the network sees was taken, in ms. */
export const STEPS = [0, 34, 68, 102, 170];
/** Rows of the small luma pictures kept as history. */
const ROWS = 120;
/** Joint order of the network's input, and the same with left and right swapped for the mirrored hand. */
const ORDER: Joint[] = ['nose', 'lEar', 'rEar', 'lShoulder', 'rShoulder', 'lElbow', 'rElbow', 'lWrist', 'rWrist'];
const SWAPPED: Joint[] = ['nose', 'rEar', 'lEar', 'rShoulder', 'lShoulder', 'rElbow', 'lElbow', 'rWrist', 'lWrist'];

export interface Luma {
  data: Uint8Array;
  w: number;
  h: number;
}

interface Moment {
  t: number;
  luma: Luma;
  p: Record<Joint, Pt>;
}

export type Weights = Record<string, { shape: number[]; data: Float32Array }>;

/** How many networks a weights file holds; their raw outputs are averaged. */
export function netCount(w: Weights): number {
  let n = 0;
  while (w[`${n}.o.bias`]) n++;
  return n;
}

/** Weights file: a JSON header (name, shape, offset per tensor) after its length, then half floats. */
export function readWeights(buf: ArrayBuffer): Weights {
  const n = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as { name: string; shape: number[]; at: number }[];
  const raw = new Int16Array(buf.slice(4 + n));
  const out: Weights = {};
  for (const { name, shape, at } of head) {
    // Each tensor is stored as 16 bit integers with its own scale in front (as a float).
    const scale = new Float32Array(raw.slice(at, at + 2).buffer)[0];
    const len = shape.reduce((a, b) => a * b, 1);
    const data = new Float32Array(len);
    for (let i = 0; i < len; i++) data[i] = raw[at + 2 + i] * scale;
    out[name] = { shape, data };
  }
  return out;
}

/** Brightness says nothing, change does: remove the mean, divide by the spread. */
export function normalize(im: Float32Array): void {
  let mean = 0;
  for (let i = 0; i < im.length; i++) mean += im[i];
  mean /= im.length;
  let v = 0;
  for (let i = 0; i < im.length; i++) v += (im[i] - mean) ** 2;
  const k = 1 / (Math.sqrt(v / (im.length - 1)) + 0.05);
  for (let i = 0; i < im.length; i++) im[i] = (im[i] - mean) * k;
}

/** Four raw outputs as a probability and three shares. */
function reading(y: ArrayLike<number>, o: number): Reading {
  const e = [Math.exp(y[o + 1]), Math.exp(y[o + 2]), Math.exp(y[o + 3])], sum = e[0] + e[1] + e[2];
  return { p: 1 / (1 + Math.exp(-y[o])), straight: e[0] / sum, hook: e[1] / sum, uppercut: e[2] / sum };
}

/** Strided convolution with ReLU. Input and output are channel-first. */
function conv(x: Float32Array, c: number, n: number, w: Weights, name: string, stride: number, pad: number, out: Float32Array): number {
  const { shape, data } = w[`${name}.weight`], bias = w[`${name}.bias`].data;
  const [oc, , k] = shape;
  const m = Math.floor((n + 2 * pad - k) / stride) + 1;
  let o = 0;
  for (let f = 0; f < oc; f++) {
    const fw = f * c * k * k;
    for (let j = 0; j < m; j++) {
      const y0 = j * stride - pad, ka = Math.max(0, -y0), kb = Math.min(k, n - y0);
      for (let i = 0; i < m; i++) {
        const x0 = i * stride - pad, la = Math.max(0, -x0), lb = Math.min(k, n - x0);
        let s = bias[f];
        for (let ch = 0; ch < c; ch++) {
          const cw = fw + ch * k * k, cx = ch * n * n;
          for (let a = ka; a < kb; a++) {
            const rw = cw + a * k, rx = cx + (y0 + a) * n + x0;
            for (let b = la; b < lb; b++) s += data[rw + b] * x[rx + b];
          }
        }
        out[o++] = s > 0 ? s : 0;
      }
    }
  }
  return m;
}

function dense(x: Float32Array, w: Weights, name: string, relu: boolean): Float32Array {
  const { shape, data } = w[`${name}.weight`], bias = w[`${name}.bias`].data;
  const [m, n] = shape;
  const out = new Float32Array(m);
  for (let j = 0; j < m; j++) {
    let s = bias[j];
    for (let i = 0; i < n; i++) s += data[j * n + i] * x[i];
    out[j] = relu && s < 0 ? 0 : s;
  }
  return out;
}

/**
 * Tells whether each hand is being thrown, from the last fifth of a second of picture around the
 * player and the tracked joints. A fist coming straight at the camera hardly moves on screen, it
 * grows; joints alone miss that. The right hand is seen through a mirror, so one network serves both.
 */
export class StrikeNet {
  readonly weights: Weights;
  /** Runs both hands on faster kernels when set (see strike-litert.ts); plain JavaScript otherwise. */
  fast: ((im: Float32Array, joints: Float32Array) => Promise<Float32Array>) | null = null;
  private past: Moment[] = [];
  private neck: { x: number; y: number } | null = null;
  private sw = 0;
  private lastT = -Infinity;
  private im = new Float32Array(STEPS.length * N * N);
  private both = new Float32Array(2 * STEPS.length * N * N);
  private a = new Float32Array(12 * 24 * 24);
  private b = new Float32Array(24 * 12 * 12);
  private c = new Float32Array(32 * 6 * 6);
  private d = new Float32Array(32 * 3 * 3);

  constructor(weights: ArrayBuffer) {
    this.weights = readWeights(weights);
  }

  /** Adds a frame and reads both hands. `luma` is a small copy of the whole frame (see shrink). */
  async update(t: number, p: Record<Joint, Pt>, luma: Luma): Promise<Record<Hand, Reading>> {
    this.follow(t, p);
    this.past.push({ t, luma, p });
    while (this.past.length > 2 && t - this.past[1].t > STEPS[STEPS.length - 1]) this.past.shift();
    const seen = STEPS.map((ms) => {
      let m = this.past[0];
      for (const q of this.past) if (q.t <= t - ms + 0.1) m = q;
      return m;
    });
    const joints = [this.joints(seen, false), this.joints(seen, true)];
    if (!this.fast) {
      const read = (i: number) => {
        this.crop(seen, i === 1);
        normalize(this.im);
        return this.forward(this.im, joints[i]);
      };
      return { left: read(0), right: read(1) };
    }
    const n = STEPS.length, area = N * N;
    for (const i of [0, 1]) {
      this.crop(seen, i === 1);
      normalize(this.im);
      // One picture after another here, side by side there.
      for (let c = 0; c < n; c++) for (let k = 0; k < area; k++) this.both[(i * area + k) * n + c] = this.im[c * area + k];
    }
    const both = new Float32Array(joints[0].length * 2);
    both.set(joints[0]);
    both.set(joints[1], joints[0].length);
    const y = await this.fast(this.both, both);
    return { left: reading(y, 0), right: reading(y, 4) };
  }

  /** Follows the neck and the size of the player, lightly smoothed, for a steady crop. */
  private follow(t: number, p: Record<Joint, Pt>): void {
    const mx = (p.lShoulder.x + p.rShoulder.x) / 2, my = (p.lShoulder.y + p.rShoulder.y) / 2;
    const size = Math.max(pdist(p.lShoulder, p.rShoulder), Math.hypot(p.nose.x - mx, p.nose.y - my) * 1.15);
    const dt = t - this.lastT;
    this.lastT = t;
    if (!this.neck || dt > 1000) {
      this.neck = { x: mx, y: my };
      this.sw = size;
      this.past = [];
      return;
    }
    this.sw += (Math.max(this.sw * 0.6, Math.min(this.sw * 1.5, size)) - this.sw) * (1 - Math.exp(-dt / 1200));
    const k = 1 - Math.exp(-dt / 90);
    this.neck.x += (mx - this.neck.x) * k;
    this.neck.y += (my - this.neck.y) * k;
  }

  private joints(seen: Moment[], mirror: boolean): Float32Array {
    const out = new Float32Array(STEPS.length * ORDER.length * 3);
    let o = 0;
    for (const m of seen) {
      for (const j of mirror ? SWAPPED : ORDER) {
        const q = m.p[j];
        const x = (q.x - this.neck!.x) / this.sw, y = (q.y - this.neck!.y) / this.sw;
        out[o++] = Math.max(-6, Math.min(6, mirror ? -x : x));
        out[o++] = Math.max(-6, Math.min(6, y));
        out[o++] = q.c;
      }
    }
    return out;
  }

  /** The networks themselves; `im` is five normalized crops, `joints` five sets of nine points. */
  forward(im: Float32Array, joints: Float32Array): Reading {
    const n = netCount(this.weights);
    const y = new Float32Array(4);
    for (let i = 0; i < n; i++) this.one(`${i}.`, im, joints).forEach((v, k) => (y[k] += v / n));
    return reading(y, 0);
  }

  private one(net: string, im: Float32Array, joints: Float32Array): Float32Array {
    const w = this.weights;
    let n = conv(im, STEPS.length, N, w, `${net}c1`, 2, 2, this.a);
    n = conv(this.a, 12, n, w, `${net}c2`, 2, 1, this.b);
    n = conv(this.b, 24, n, w, `${net}c3`, 2, 1, this.c);
    conv(this.c, 32, n, w, `${net}c4`, 2, 1, this.d);
    const f = dense(this.d, w, `${net}f1`, true);
    const g = dense(dense(joints, w, `${net}k1`, true), w, `${net}k2`, true);
    const both = new Float32Array(f.length + g.length);
    both.set(f);
    both.set(g, f.length);
    return dense(dense(both, w, `${net}m`, true), w, `${net}o`, false);
  }

  private crop(seen: Moment[], mirror: boolean): void {
    const { im } = this;
    let o = 0;
    for (const { luma } of seen) {
      const { data, w, h } = luma;
      const s = (this.sw * h * SPAN) / N;
      const x0 = this.neck!.x * h, y0 = this.neck!.y * h;
      // A close player covers several picture pixels per crop pixel; average a few of them.
      const tap = s > 1.6 ? [-s / 4, s / 4] : [0];
      const k = 1 / (255 * tap.length * tap.length);
      for (let j = 0; j < N; j++) {
        const y = y0 + ((j + 0.5) - (UP * N) / SPAN) * s;
        for (let i = 0; i < N; i++) {
          const dx = ((i + 0.5) - N / 2) * s;
          const x = x0 + (mirror ? -dx : dx);
          let v = 0;
          for (const ty of tap) {
            const yy = Math.floor(y + ty);
            if (yy < 0 || yy >= h) continue;
            for (const tx of tap) {
              const xx = Math.floor(x + tx);
              if (xx >= 0 && xx < w) v += data[yy * w + xx];
            }
          }
          im[o++] = v * k;
        }
      }
    }
  }
}

/** A small grey copy of a frame, averaged over whole blocks so fast fists stay visible as blur. */
export function shrink(src: Uint8Array | Uint8ClampedArray, w: number, h: number, offset: number, stride: number, pixel: (i: number) => number = (i) => src[i], step = 1): Luma {
  const k = Math.max(1, Math.round(h / ROWS));
  const ow = Math.floor(w / k), oh = Math.floor(h / k);
  const out = new Uint8Array(ow * oh);
  // Every other sample of a block is plenty.
  const hop = k >= 4 ? 2 : 1;
  for (let j = 0; j < oh; j++) {
    for (let i = 0; i < ow; i++) {
      let s = 0, n = 0;
      for (let b = 0; b < k; b += hop) {
        const row = offset + (j * k + b) * stride;
        for (let a = 0; a < k; a += hop) {
          s += pixel(row + (i * k + a) * step);
          n++;
        }
      }
      out[j * ow + i] = s / n;
    }
  }
  return { data: out, w: ow, h: oh };
}

