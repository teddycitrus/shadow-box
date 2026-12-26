/**
 * Short sounds computed as plain sample arrays: the low and high layers under the recorded gloves,
 * air moving past the head, the heartbeat, and stand-ins for the recordings while they load.
 * No Web Audio here, so tests can look at the samples.
 */

export type Rand = () => number;

export function seeded(seed: number): Rand {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = Math.PI * 2;

function normalize(d: Float32Array, peak = 0.9): Float32Array {
  let m = 1e-9;
  for (const x of d) m = Math.max(m, Math.abs(x));
  const k = peak / m;
  for (let i = 0; i < d.length; i++) d[i] *= k;
  // No click at the end.
  const tail = Math.min(d.length, 400);
  for (let i = 0; i < tail; i++) d[d.length - 1 - i] *= i / tail;
  return d;
}

/** State variable filter, stable while its frequency moves. */
class Svf {
  low = 0;
  band = 0;
  high = 0;
  constructor(private rate: number) {}
  run(x: number, freq: number, q: number): void {
    const f = 2 * Math.sin((Math.PI * Math.min(freq, this.rate / 5)) / this.rate);
    this.low += f * this.band;
    this.high = x - this.low - this.band / q;
    this.band += f * this.high;
  }
}

/**
 * The weight of a punch. A falling tone driven into soft clipping, so that small speakers, which
 * cannot play 60 Hz, still give its overtones.
 */
export function thump(rate: number, r: Rand, from = 210, to = 82, length = 0.18): Float32Array {
  const d = new Float32Array(Math.floor(rate * length));
  const f0 = from * (0.92 + 0.16 * r()), f1 = to * (0.92 + 0.16 * r()), fall = 0.02 + 0.015 * r();
  let ph = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    ph += (TAU * (f1 + (f0 - f1) * Math.exp(-t / fall))) / rate;
    const e = Math.min(1, t / 0.0015) * Math.exp(-t / (length * 0.24));
    d[i] = Math.tanh(Math.sin(ph) * 2.6 * e) + 0.12 * Math.sin(ph * 3.02) * e * e;
  }
  return normalize(d);
}

/** Bone: a few short modes, as heard from inside the head. `teeth` adds the click of a shut jaw. */
export function knock(rate: number, r: Rand, teeth = 0): Float32Array {
  const d = new Float32Array(Math.floor(rate * 0.12));
  const modes = [310, 520, 860, 1370].map((f, i) => ({ f: f * (0.9 + 0.2 * r()), a: [1, 0.7, 0.45, 0.25][i], t: [0.026, 0.017, 0.011, 0.007][i], p: r() * TAU }));
  if (teeth) for (const f of [2350, 3480, 4900]) modes.push({ f: f * (0.93 + 0.14 * r()), a: 0.5 * teeth, t: 0.004, p: r() * TAU });
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    for (const m of modes) d[i] += m.a * Math.sin(TAU * m.f * t + m.p) * Math.exp(-t / m.t) * Math.min(1, t / 0.0006);
  }
  return normalize(d);
}

/** Sweat: a hiss breaking up into single drops. */
export function spray(rate: number, r: Rand): Float32Array {
  const length = 0.22 + 0.1 * r();
  const d = new Float32Array(Math.floor(rate * length));
  const f = new Svf(rate);
  let grain = 0, tone = 5200;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate, u = t / length;
    if (r() < (900 * (1 - u) * (1 - u) + 40) / rate) {
      grain = 0.35 + 0.65 * r();
      tone = 3800 + 4200 * r();
    }
    grain *= Math.exp(-1 / (rate * 0.0011));
    f.run((r() * 2 - 1) * (grain + 0.16 * Math.exp(-t / 0.035)), tone, 1.4);
    d[i] = f.band * Math.min(1, t / 0.006);
  }
  return normalize(d);
}

/** A glove going past the ear: turbulence that rises and falls in pitch with the speed of the fist. */
export function whoosh(rate: number, r: Rand, heavy = 0.5): Float32Array {
  const length = 0.24 + 0.12 * heavy + 0.05 * r();
  const d = new Float32Array(Math.floor(rate * length));
  const a = new Svf(rate), b = new Svf(rate), c = new Svf(rate);
  const peakAt = 0.42 + 0.14 * r(), top = (1500 + 900 * r()) * (1.15 - 0.45 * heavy);
  let flutter = 0;
  for (let i = 0; i < d.length; i++) {
    const u = i / d.length;
    const near = Math.exp(-Math.pow((u - peakAt) / (u < peakAt ? 0.2 : 0.16), 2));
    flutter += (r() * 2 - 1 - flutter) * 0.004;
    const n = r() * 2 - 1;
    a.run(n, 160 + top * near, 1.1);
    b.run(a.low, 200 + 1.2 * top * near, 0.7);
    c.run(n, 90 + 260 * near, 0.9);
    d[i] = (b.low * 1.5 + c.low * (0.4 + 0.9 * heavy)) * near * near * (1 + 5 * flutter) * Math.min(1, u * 12, (1 - u) * 12);
  }
  return normalize(d);
}

/** One half of a heartbeat, from the inside. */
export function beat(rate: number, second: boolean): Float32Array {
  const length = second ? 0.16 : 0.22;
  const d = new Float32Array(Math.floor(rate * length));
  const f = second ? 74 : 56;
  let ph = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    ph += (TAU * f * (1 + 0.55 * Math.exp(-t / 0.018))) / rate;
    const e = Math.min(1, t / 0.007) * Math.exp(-t / (length * 0.23));
    d[i] = Math.tanh(Math.sin(ph) * 2.2 * e);
  }
  return normalize(d);
}

/** Leather on something, for as long as the recordings are missing. */
export function slap(rate: number, r: Rand, dull = 0): Float32Array {
  const length = 0.16 + 0.1 * dull;
  const d = new Float32Array(Math.floor(rate * length));
  const f = new Svf(rate), g = new Svf(rate);
  const centre = (1500 + 900 * r()) * (1 - 0.6 * dull);
  // A glove never lands all at once.
  const taps = [0, 0.0015 + 0.003 * r(), 0.004 + 0.005 * r()];
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    let e = 0;
    taps.forEach((at, k) => (e += t > at ? [1, 0.7, 0.45][k] * Math.exp(-(t - at) / (0.007 + 0.012 * dull)) : 0));
    e += 0.12 * Math.exp(-t / 0.05);
    const n = r() * 2 - 1;
    f.run(n * e, centre, 0.8);
    g.run(n * e, 330, 1.2);
    d[i] = f.band + g.low * 1.6;
  }
  return normalize(d);
}

/** Breath through an open mouth, for as long as the recordings are missing. */
export function breath(rate: number, r: Rand, out: boolean, hard: number): Float32Array {
  const length = out ? 0.36 : 0.33;
  const d = new Float32Array(Math.floor(rate * length));
  const fs = (out ? [520, 1250, 2600] : [900, 1900, 3600]).map((f) => ({ f: f * (0.93 + 0.14 * r()), s: new Svf(rate) }));
  let rasp = 0;
  for (let i = 0; i < d.length; i++) {
    const u = i / d.length;
    const e = out ? Math.min(1, u / 0.12) * Math.pow(1 - u, 1.3) : Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.04)), 1.2);
    rasp += (r() * 2 - 1 - rasp) * 0.02;
    const n = (r() * 2 - 1) * e * (1 + 3.5 * hard * rasp);
    fs.forEach(({ f, s }, k) => {
      s.run(n, f, 2.2);
      d[i] += s.band * [1, 0.75, 0.5][k];
    });
  }
  return normalize(d, 0.6);
}
