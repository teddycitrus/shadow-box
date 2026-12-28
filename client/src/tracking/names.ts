import type { Hand, PunchType, Stance } from '../../../shared/types.ts';
import type { ArmAt } from './arms3d.ts';
import { ARM, type BodyFrame } from './keypoints.ts';
import model from './names.json';
import type { Strike } from './strike.ts';

export type Kind = 'straight' | 'hook' | 'uppercut';

const MODEL = model as Layers;

/**
 * A strike is named once the hand has shown where it is going: this long after it was seen, still
 * before the punch arrives in the game. The nearest frame at or past it decides.
 */
export const NAME_MS = 80;

/** How far back before the launch a wind-up is looked for. */
const WINDUP_MS = 320;

/** The arm's shape on one frame, in shoulder widths: x toward the midline, y up, from the neck. */
interface Arm {
  wx: number;
  wy: number;
  ex: number;
  ey: number;
  sy: number;
  ny: number;
}

function armOf(f: BodyFrame, hand: Hand, sw: number): Arm {
  const { shoulder, elbow, wrist } = ARM[hand];
  const nx = (f.p.lShoulder.x + f.p.rShoulder.x) / 2, ny = (f.p.lShoulder.y + f.p.rShoulder.y) / 2;
  const s = hand === 'left' ? -1 : 1;
  const w = f.p[wrist], e = f.p[elbow];
  return {
    wx: (s * (w.x - nx)) / sw, wy: -(w.y - ny) / sw, ex: (s * (e.x - nx)) / sw, ey: -(e.y - ny) / sw,
    sy: -(f.p[shoulder].y - ny) / sw, ny: -(f.p.nose.y - ny) / sw,
  };
}

/**
 * A punch in numbers, from the picture it was launched on (`from`) to the one that names it (`to`):
 * how far and which way the fist went, how much it swung out or dipped on the way, and how the arm is
 * bent, first on screen, then in metres from the shoulder. The second part matters up close, where
 * perspective alone slides a straight punch sideways across the picture. Last comes the wind-up. assets/strike-net/names.py
 * trains on this, so any change here needs a new training run.
 */
export function describe(frames: BodyFrame[], arms: Record<Hand, ArmAt>[], from: number, to: number, hand: Hand, sw: number): number[] {
  const { shoulder, elbow, wrist } = ARM[hand], s = hand === 'left' ? -1 : 1;
  const w0 = frames[from].p[wrist];
  let far = from, best = -1;
  for (let k = from; k <= to; k++) {
    const w = frames[k].p[wrist], d = Math.hypot(w.x - w0.x, w.y - w0.y);
    if (d > best) [far, best] = [k, d];
  }
  const a = armOf(frames[from], hand, sw), b = armOf(frames[far], hand, sw);
  const dx = b.wx - a.wx, dy = b.wy - a.wy;
  let out = 0, low = 0, bow = 0;
  for (let k = from; k <= far; k++) {
    const w = frames[k].p[wrist], x = (s * (w.x - w0.x)) / sw, y = -(w.y - w0.y) / sw;
    out = Math.min(out, x);
    low = Math.min(low, y);
    const off = (x * dy - y * dx) / Math.sqrt(dx * dx + dy * dy + 1e-4);
    if (Math.abs(off) > Math.abs(bow)) bow = off;
  }
  const bent = (k: number) => {
    const w = frames[k].p[wrist], e = frames[k].p[elbow], sh = frames[k].p[shoulder];
    return [(s * (w.x - e.x)) / sw, -(w.y - e.y) / sw, (s * (e.x - sh.x)) / sw, -(e.y - sh.y) / sw];
  };
  const fore = ({ wrist: w, elbow: e }: ArmAt) => {
    const x = s * (w.x - e.x), y = w.y - e.y, z = w.z - e.z, l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  };
  const p = arms[from][hand], q = arms[far][hand];
  // Before it leaves, the hand gives the punch away: a hook swings out wide, an uppercut dips.
  let first = from;
  while (first > 0 && frames[from].t - frames[first - 1].t <= WINDUP_MS) first--;
  let wide = a, deep = a, past = -Infinity, top = b;
  for (let k = first; k <= to; k++) {
    const o = armOf(frames[k], hand, sw);
    if (k <= far && o.wx < wide.wx) wide = o;
    if (k <= far && o.wy < deep.wy) deep = o;
    if (k <= far) past = Math.max(past, o.ex - o.wx);
    if (k >= from && o.wy > top.wy) top = o;
  }
  return [
    dx, dy, a.wy - a.ny, b.wy - b.ny, b.ey - b.sy, b.wx - b.ex, b.wy - b.ey, b.ey - a.ey, Math.atan2(dy, Math.max(0.05, dx)), out, low, bow,
    ...bent(from), ...bent(far), ...bent(to), ...fore(p), ...fore(q), q.wrist.z - p.wrist.z,
    ...inSpace(arms, from, to, s, hand), (frames[to].t - frames[from].t) / 1000,
    wide.wx, wide.wy, wide.ex, wide.ey, deep.wx, deep.wy, deep.ey, past, top.wy - top.ny, top.wy - top.ey, top.ey - top.sy, b.wx - wide.wx, top.wy - deep.wy,
  ];
}

/** The same punch in metres from the shoulder: outward from the body, up, forward. */
function inSpace(arms: Record<Hand, ArmAt>[], from: number, to: number, s: number, hand: Hand): number[] {
  const at = (k: number, j: 'wrist' | 'elbow') => {
    const a = arms[k][hand];
    return [s * (a[j].x - a.shoulder.x), a[j].y - a.shoulder.y, a[j].z - a.shoulder.z];
  };
  const start = at(from, 'wrist'), gone = (k: number) => at(k, 'wrist').map((v, i) => v - start[i]);
  let far = from, best = -1;
  for (let k = from; k <= to; k++) {
    const d = Math.hypot(...gone(k));
    if (d > best) [far, best] = [k, d];
  }
  const d = gone(far), l = Math.hypot(...d) || 1, end = at(far, 'wrist');
  let out = 0, low = 0;
  for (let k = from; k <= far; k++) {
    const g = gone(k);
    out = Math.max(out, g[0]);
    low = Math.min(low, g[1]);
  }
  return [...d, ...d.map((v) => v / l), l, out, low, ...start, ...end, ...at(from, 'elbow'), ...at(far, 'elbow'), ...at(to, 'wrist'), ...at(to, 'elbow'), Math.hypot(end[1], end[2])];
}

/** Straights are the most common punch, and one that swings across a little looks like a hook: a hook has to be clear. */
const LEAN = [1, 0.65, 1];

interface Layers {
  mean: number[];
  std: number[];
  /** Per network: weights and biases of the hidden and of the last layer, row by row. */
  nets: { w1: number[][]; b1: number[]; w2: number[][]; b2: number[] }[];
}

/** The most likely kind: a few small networks vote. */
export function kindOf(v: number[], m: Layers = MODEL): Kind {
  const x = v.map((q, i) => Math.max(-4, Math.min(4, (q - m.mean[i]) / m.std[i])));
  const sum = [0, 0, 0];
  for (const n of m.nets) {
    const h = n.w1.map((row, i) => Math.max(0, row.reduce((t, w, j) => t + w * x[j], n.b1[i])));
    const o = n.w2.map((row, i) => row.reduce((t, w, j) => t + w * h[j], n.b2[i]));
    const top = Math.max(...o), e = o.map((q) => Math.exp(q - top)), all = e[0] + e[1] + e[2];
    e.forEach((q, i) => (sum[i] += (LEAN[i] * q) / all));
  }
  return (['straight', 'hook', 'uppercut'] as const)[sum.indexOf(Math.max(...sum))];
}

export function punchType(kind: Kind, hand: Hand, stance: Stance): PunchType {
  if (kind === 'straight') return hand === (stance === 'orthodox' ? 'left' : 'right') ? 'jab' : 'cross';
  return `${hand}${kind === 'hook' ? 'Hook' : 'Uppercut'}` as PunchType;
}

export function handFor(type: PunchType, stance: Stance): Hand {
  if (type === 'jab') return stance === 'orthodox' ? 'left' : 'right';
  if (type === 'cross') return stance === 'orthodox' ? 'right' : 'left';
  return type.startsWith('left') ? 'left' : 'right';
}

/** Keeps the last moments of the arms and names each strike when its shape is clear. */
export class Namer {
  private frames: BodyFrame[] = [];
  private arms: Record<Hand, ArmAt>[] = [];
  private open: Strike[] = [];
  private sw = 1;

  /** What a strike looks like up to now. On the frame that shows it, that is the final name for four in five. */
  guess(s: Strike): Kind {
    const from = Math.max(0, this.frames.findIndex((x) => x.t >= s.startT));
    return kindOf(describe(this.frames, this.arms, from, this.frames.length - 1, s.hand, this.sw));
  }

  update(f: BodyFrame, arms: Record<Hand, ArmAt>, fresh: Strike[], sw: number): { strike: Strike; kind: Kind }[] {
    this.frames.push(f);
    this.arms.push(arms);
    while (this.frames.length > 2 && f.t - this.frames[0].t > 900) {
      this.frames.shift();
      this.arms.shift();
    }
    this.open.push(...fresh);
    this.sw = sw;
    const out: { strike: Strike; kind: Kind }[] = [];
    this.open = this.open.filter((s) => {
      if (f.t - s.t < NAME_MS) return true;
      out.push({ strike: s, kind: this.guess(s) });
      return false;
    });
    return out;
  }
}
