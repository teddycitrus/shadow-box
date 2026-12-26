import { beat, breath, knock, seeded, slap, spray, thump, whoosh } from './dsp.ts';

/** Recorded gloves and breaths in audio/fight.mp3 (sources in audio/CREDITS.md): start and length, seconds. */
export const SLICES = {
  slap: [[0.05, 0.27], [0.3905, 0.27], [0.7309, 0.248], [1.0488, 0.27], [1.3892, 0.27], [1.7297, 0.27]],
  smack: [[2.0701, 0.3], [2.4406, 0.3], [2.811, 0.3], [3.1815, 0.3], [3.552, 0.3], [3.9224, 0.3]],
  heavy: [[4.2929, 0.326], [4.6893, 0.42], [5.1798, 0.42], [5.6702, 0.377], [6.1169, 0.42], [6.6074, 0.298], [6.9755, 0.356], [7.4014, 0.384]],
  thud: [[7.8549, 0.34], [8.2654, 0.34], [8.6759, 0.34], [9.0863, 0.34], [9.4968, 0.267], [9.834, 0.235]],
  gasp: [[10.1393, 0.264], [10.4734, 0.27], [10.8131, 0.288]],
  pantOut: [[11.171, 0.329], [11.5701, 0.36], [11.9997, 0.372], [12.4413, 0.356], [12.867, 0.358], [13.2945, 0.388]],
  pantIn: [[13.753, 0.283], [14.1061, 0.311], [14.4874, 0.302], [14.8593, 0.345], [15.2745, 0.346], [15.6901, 0.341], [16.1014, 0.383]],
  softOut: [[16.5539, 0.631], [17.2551, 0.346], [17.6715, 0.275], [18.0164, 0.251]],
  softIn: [[18.3374, 0.6], [19.0073, 0.525], [19.6025, 0.32], [19.9924, 0.299]],
} as const satisfies Record<string, readonly (readonly [number, number])[]>;

const LAYERS = ['low', 'deep', 'knock', 'jaw', 'spray', 'air', 'gust', 'lub', 'dub'] as const;
export type BankName = keyof typeof SLICES | (typeof LAYERS)[number];

const PERCUSSIVE = new Set<string>(['slap', 'smack', 'heavy', 'thud']);

/** Every short sound of the fight, several takes each. */
export class Bank {
  private takes = new Map<BankName, AudioBuffer[]>();
  private recent = new Map<BankName, number[]>();
  /** How to compute each take that has not been made yet. */
  private makers = new Map<BankName, (() => Float32Array)[]>();

  constructor(private ctx: BaseAudioContext) {
    const r = seeded(4711), rate = ctx.sampleRate;
    const plan = (name: BankName, n: number, fn: () => Float32Array) => this.makers.set(name, Array.from({ length: n }, () => fn));
    plan('low', 5, () => thump(rate, r));
    plan('deep', 5, () => thump(rate, r, 150, 52, 0.3));
    plan('knock', 5, () => knock(rate, r));
    plan('jaw', 4, () => knock(rate, r, 1));
    plan('spray', 6, () => spray(rate, r));
    plan('air', 6, () => whoosh(rate, r, 0.25));
    plan('gust', 6, () => whoosh(rate, r, 0.9));
    plan('lub', 1, () => beat(rate, false));
    plan('dub', 1, () => beat(rate, true));
    // Only computed when something is played before the recordings are there.
    plan('slap', 5, () => slap(rate, r));
    plan('smack', 5, () => slap(rate, r, 0.5));
    plan('heavy', 5, () => slap(rate, r, 0.35));
    plan('thud', 5, () => slap(rate, r, 0.95));
    plan('gasp', 3, () => breath(rate, r, true, 1));
    plan('pantOut', 4, () => breath(rate, r, true, 0.6));
    plan('pantIn', 4, () => breath(rate, r, false, 0.6));
    plan('softOut', 3, () => breath(rate, r, true, 0.1));
    plan('softIn', 3, () => breath(rate, r, false, 0.1));
    this.makeSoon();
  }

  /** One take at a time between frames: all at once is a quarter of a second on the click that starts sound. */
  private makeSoon(): void {
    const name = LAYERS.find((n) => this.makers.has(n));
    if (!name) return;
    setTimeout(() => {
      this.makeOne(name);
      this.makeSoon();
    }, 8);
  }

  private makeOne(name: BankName): void {
    const todo = this.makers.get(name), fn = todo?.pop();
    if (!todo || !fn) return;
    this.takes.set(name, [...(this.takes.get(name) ?? []), this.buffer(fn())]);
    if (!todo.length) this.makers.delete(name);
  }

  private buffer(d: Float32Array): AudioBuffer {
    const b = this.ctx.createBuffer(1, d.length, this.ctx.sampleRate);
    b.getChannelData(0).set(d);
    return b;
  }

  /** Replaces the stand-ins with the recordings. */
  load(file: AudioBuffer): void {
    const d = file.getChannelData(0), rate = file.sampleRate;
    for (const [name, slices] of Object.entries(SLICES)) {
      this.makers.delete(name as BankName);
      this.takes.set(name as BankName, slices.map(([at, length]) => {
        let from = Math.round(at * rate);
        const to = Math.min(d.length, from + Math.round(length * rate));
        if (PERCUSSIVE.has(name)) {
          // Decoders differ in how much silence they add up front, and a late punch feels wrong.
          const lo = Math.max(0, from - Math.round(0.03 * rate)), hi = from + Math.round(0.07 * rate);
          let peak = 0;
          for (let i = lo; i < hi; i++) peak = Math.max(peak, Math.abs(d[i]));
          let i = lo;
          while (i < hi && Math.abs(d[i]) < peak * 0.06) i++;
          from = Math.max(0, i - 40);
        }
        const cut = d.slice(from, to);
        const tail = Math.min(cut.length, 600);
        for (let k = 0; k < tail; k++) cut[cut.length - 1 - k] *= k / tail;
        return this.buffer(cut);
      }));
    }
    this.recent.clear();
  }

  /** A random take, never one of the last two. */
  pick(name: BankName, rand: () => number): AudioBuffer {
    // Two takes are enough to start with.
    while ((this.takes.get(name)?.length ?? 0) < 2 && this.makers.has(name)) this.makeOne(name);
    const list = this.takes.get(name)!, used = this.recent.get(name) ?? [];
    const free = list.map((_, i) => i).filter((i) => !used.includes(i));
    const from = free.length ? free : list.map((_, i) => i);
    const i = from[Math.floor(rand() * from.length)];
    this.recent.set(name, [i, ...used].slice(0, Math.min(2, list.length - 1)));
    return list[i];
  }
}
