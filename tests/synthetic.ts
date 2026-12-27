// A simple boxer as the camera sees them: keypoints for any mix of head movement, guard and punches.
import type { Hand } from '../shared/types.ts';
import type { BodyFrame, Joint, Pt } from '../client/src/tracking/keypoints.ts';
import type { Kind } from '../client/src/tracking/names.ts';

/** Shoulder width and neck position on screen, in frame heights. */
export const SW = 0.25;
const NECK = { x: 0.67, y: 0.5 };

export interface Throw {
  hand: Hand;
  kind: Kind;
  /** When the arm starts going out, and how long it takes to get there (ms). An uppercut drops just before. */
  at: number;
  ms: number;
  /** Goes to the stomach instead of the face. */
  low?: boolean;
}

export interface Pose {
  /** Head offset in shoulder widths: x toward the player's own left, y down. */
  x?: number;
  y?: number;
  /** Hands down at the waist instead of by the face. */
  low?: boolean;
  throws?: Throw[];
}

const DIP_MS = 170;
const ease = (k: number) => k * k * (3 - 2 * k);
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Hand position in its own frame (x toward the midline, y up from the neck, in shoulder widths). */
function hand(h: Hand, t: number, p: Pose): { x: number; y: number } {
  const home = p.low ? { x: -0.75, y: -1.1 } : { x: -0.35, y: 0.45 };
  const w = p.throws?.find((q) => q.hand === h && t >= q.at - (q.kind === 'uppercut' ? DIP_MS : 0) && t < q.at + q.ms * 2.6);
  if (!w) return home;
  const k = (t - w.at) / w.ms;
  if (k < 0) return { x: home.x, y: home.y - 1.1 * ease(1 + (t - w.at) / DIP_MS) };
  const out = k <= 1 ? ease(clamp(k)) : 1 - ease(clamp((k - 1) / 1.6));
  if (w.kind === 'straight') return { x: home.x + 0.4 * out, y: home.y + (w.low ? -1.2 : 0.7) * out };
  if (w.kind === 'hook') return { x: home.x + 1.4 * out - 0.25 * Math.sin(Math.PI * clamp(k)), y: home.y + 0.35 * out };
  return { x: home.x + 0.25 * out, y: home.y + 0.6 * out - (k <= 1 ? 1.1 * (1 - out) : 0) };
}

export function frame(t: number, p: Pose = {}, jitter = 0): BodyFrame {
  const n = () => (jitter ? (Math.random() - 0.5) * 2 * jitter * SW : 0);
  const at = (x: number, y: number): Pt => ({ x: NECK.x + x * SW + n(), y: NECK.y + y * SW + n(), c: 0.9 });
  const hx = p.x ?? 0, hy = p.y ?? 0;
  const j = {} as Record<Joint, Pt>;
  // The whole upper body follows a duck and partly a slip.
  const bx = hx * 0.55, by = hy;
  j.nose = at(hx, hy - 0.75);
  j.lEar = at(hx + 0.2, hy - 0.8);
  j.rEar = at(hx - 0.2, hy - 0.8);
  j.lShoulder = at(bx + 0.5, by);
  j.rShoulder = at(bx - 0.5, by);
  j.lHip = at(0.35, 1.5);
  j.rHip = at(-0.35, 1.5);
  for (const h of ['left', 'right'] as const) {
    const s = h === 'left' ? -1 : 1;
    const q = hand(h, t, p);
    j[h === 'left' ? 'lWrist' : 'rWrist'] = at(bx + s * q.x, by - q.y);
    j[h === 'left' ? 'lElbow' : 'rElbow'] = at(bx - s * 0.7 + s * (q.x + 0.35) * 0.4, by + 0.55 - (q.y - 0.45) * 0.5);
  }
  // A fist going down looks like a hand being dropped; only the picture tells them apart.
  const seen = (h: Hand) => ({ p: p.throws?.some((q) => q.low && q.hand === h && t > q.at + q.ms * 0.3 && t < q.at + q.ms * 1.3) ? 0.9 : 0.1, straight: 1, hook: 0, uppercut: 0 });
  return p.throws?.some((q) => q.low) ? { t, p: j, net: { left: seen('left'), right: seen('right') } } : { t, p: j };
}
