import type { Hand } from '../../../shared/types.ts';
import type { ArmAt, ArmSolver, P3 } from './arms3d.ts';
import type { Strike } from './strike.ts';

/** What one of the player's arms is doing, in terms a drawn arm can follow. */
export interface ArmLook {
  /** 0 with the hand at home, 1 with the arm stretched out. Stays 0 until the player really extends it. */
  out: number;
  /** Where the wrist is from the shoulder, in radians: outward from the body, and up. */
  side: number;
  up: number;
  /** How far the elbow is lifted sideways, in radians: 0 hangs down, a quarter turn is level with the shoulder. */
  elbow: number;
}

/**
 * A thrown arm goes out at once. A slow one counts as extended when it has been seen beyond `on` of
 * full reach for `onMs`, until it has been back under `off` for `offMs`. Everything else is a hand
 * at home: where people hold their hands between punches says nothing, and in two recorded rounds
 * half of the moments beyond 0.6 were tracking noise.
 */
const EXTENDED = { on: 0.8, onMs: 160, off: 0.4, offMs: 60 };
/** A thrown arm is out for at least this long, and the guard is closed again this long after the last arm came home (ms). */
const THROWN_MS = 230;
const CLOSE_MS = 130;
/** What a shoulder and an elbow can do in front of the body, radians. */
export const LIMITS = { side: [-0.75, 0.9], up: [-0.95, 0.75], elbow: [0, 1.45] } as const;

const HANDS: Hand[] = ['left', 'right'];
const clamp = (x: number, [a, b]: readonly [number, number]) => Math.min(b, Math.max(a, x));
const smooth = (x: number) => {
  const u = Math.min(1, Math.max(0, x));
  return u * u * (3 - 2 * u);
};

/** Tells arms that are really used from hands that are merely somewhere. */
export class ArmWatch {
  private state: Record<Hand, { on: boolean; since: number | null; thrown: number }> = {
    left: { on: false, since: null, thrown: -Infinity }, right: { on: false, since: null, thrown: -Infinity },
  };
  private busy = -Infinity;

  update(t: number, at: Record<Hand, ArmAt>, reach: ArmSolver['reach'], strikes: Strike[]): Record<Hand, ArmLook> {
    for (const s of strikes) this.state[s.hand].thrown = t;
    const out = {} as Record<Hand, ArmLook>;
    for (const h of HANDS) {
      const s = this.state[h], { wrist, elbow, shoulder } = at[h];
      const far = (wrist.z - reach.rest) / (reach.full - reach.rest);
      const flips = s.on ? far < EXTENDED.off : far > EXTENDED.on;
      if (!flips) s.since = null;
      else if (t - (s.since ??= t) >= (s.on ? EXTENDED.offMs : EXTENDED.onMs)) {
        s.on = !s.on;
        s.since = null;
      }
      if (s.on || t - s.thrown < THROWN_MS) this.busy = t;
      const side = h === 'right' ? 1 : -1;
      const d = { x: side * (wrist.x - shoulder.x), y: wrist.y - shoulder.y, z: Math.max(0.12, wrist.z - shoulder.z) };
      out[h] = {
        out: s.on ? smooth((far - EXTENDED.off) / (1 - EXTENDED.off)) : 0,
        side: clamp(Math.atan2(d.x, d.z), LIMITS.side), up: clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), LIMITS.up),
        elbow: clamp(swivel(d, { x: side * (elbow.x - shoulder.x), y: elbow.y - shoulder.y, z: elbow.z - shoulder.z }), LIMITS.elbow),
      };
    }
    return out;
  }

  /** Both hands are home: the player is in guard. */
  home(t: number): boolean {
    return t - this.busy >= CLOSE_MS;
  }
}

/** Angle of the elbow around the line from shoulder to wrist, from hanging down to pointing outward. */
function swivel(w: P3, e: P3): number {
  const l = Math.hypot(w.x, w.y, w.z), a = { x: w.x / l, y: w.y / l, z: w.z / l };
  const along = e.x * a.x + e.y * a.y + e.z * a.z;
  const p = { x: e.x - along * a.x, y: e.y - along * a.y, z: e.z - along * a.z };
  // Down and outward, both square to that line.
  const down = { x: a.y * a.x, y: -1 + a.y * a.y, z: a.y * a.z }, dl = Math.hypot(down.x, down.y, down.z) || 1;
  const outw = { x: 1 - a.x * a.x, y: -a.x * a.y, z: -a.x * a.z }, ol = Math.hypot(outw.x, outw.y, outw.z) || 1;
  const pd = (p.x * down.x + p.y * down.y + p.z * down.z) / dl, po = (p.x * outw.x + p.y * outw.y + p.z * outw.z) / ol;
  // An almost straight arm has no clear elbow; it hangs a little outward then.
  return Math.hypot(pd, po) < 0.05 ? 0.4 : Math.atan2(po, pd);
}
