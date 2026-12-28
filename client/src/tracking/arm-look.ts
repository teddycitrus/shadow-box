import type { Hand } from '../../../shared/types.ts';
import { BODY, type ArmSolver } from './arms3d.ts';
import { ARM, type BodyFrame } from './keypoints.ts';
import { headOf, type Stance2D } from './reader.ts';
import type { Strike } from './strike.ts';

/** What one of the player's arms is doing, in terms a drawn arm can follow. */
export interface ArmLook {
  /** Where the hand is from where the player holds it in guard, in metres: toward the midline, and up. */
  across: number;
  up: number;
  /** 0 with the hand at the distance of a guard, 1 with the arm stretched out at the camera. */
  out: number;
  /** How far the elbow is lifted sideways, in radians: 0 hangs down, a quarter turn is level with the shoulder. */
  elbow: number;
}

/** A hand in guard, for whenever nothing better is known. */
export const AT_HOME: ArmLook = { across: 0, up: 0, out: 0, elbow: 0.35 };

/**
 * For the rules. A thrown arm is out at once and for at least thrownMs. A slow one counts as out when
 * it has been beyond `on` for onMs, until it has been back under `off` for offMs. Hands this far under
 * the guard (metres) for downMs protect nothing. The guard is closed again closeMs after all that ended.
 */
const RULE = { on: 0.7, onMs: 160, off: 0.35, offMs: 60, thrownMs: 230, down: 0.42, downMs: 300, closeMs: 130 };
/**
 * Whether an arm is stretched out at the camera shows in the elbow: it comes up to the shoulder, and the
 * upper arm gets short. An arm raised to the side does only the first. The strike network sees it too.
 * On 54 straights against 1,700 calm moments that tells them apart in 88 and 99 of 100 cases; the depth
 * rebuilt from the joints does in 81. An arm is on its way out from `from` on, `span` later it is out.
 */
const OUT = { net: 0.6, calm: 0.25, from: 0.45, span: 0.35, hz: 4 };
/** A wrist less certain than `none` is not followed at all, one above `all` completely. */
const TRUST = { none: 0.1, all: 0.35 };
/** No hand moves faster than this between two pictures (m/s); one that seems to is believed when the next picture agrees within `same` metres. */
const JUMP = { speed: 9, same: 0.12 };
/** A hand nobody has made out for this long goes back to the guard. */
const LOST_MS = 700;
/**
 * Where a guard usually is, in shoulder widths from the head. What the player showed counts half: one of them held
 * a hand 11 cm lower in that second than in the fight, and the glove then hung in front of the eyes all round.
 */
const SOME_GUARD: Stance2D['guard'] = { left: { x: 0.55, y: -0.4 }, right: { x: -0.55, y: -0.4 } };
/** A shoulder lifts the elbow this far to the side at most, radians. */
export const ELBOW_MAX = 1.45;

const HANDS: Hand[] = ['left', 'right'];
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smooth = (x: number) => {
  const u = clamp(x, 0, 1);
  return u * u * (3 - 2 * u);
};

interface Track {
  /** Extended by the rules, and since when that is about to change. */
  on: boolean;
  since: number | null;
  thrown: number;
  downSince: number | null;
  /** The hand as last believed, and when. */
  at: { across: number; up: number } | null;
  t: number;
  odd: { across: number; up: number } | null;
  out: number;
  elbow: number;
}
const track = (): Track => ({ on: false, since: null, thrown: -Infinity, downSince: null, at: null, t: -Infinity, odd: null, out: 0, elbow: AT_HOME.elbow });

/** Follows both hands for the picture, and tells the rules whether they are guarding. */
export class ArmWatch {
  private hands: Record<Hand, Track> = { left: track(), right: track() };
  private busy = -Infinity;
  private last = -Infinity;

  private guard: Stance2D['guard'];

  constructor(shown: Stance2D['guard'] = SOME_GUARD) {
    const half = (h: Hand) => ({ x: (shown[h].x + SOME_GUARD[h].x) / 2, y: (shown[h].y + SOME_GUARD[h].y) / 2 });
    this.guard = { left: half('left'), right: half('right') };
  }

  /** `sw` is the player's shoulder width in image units. */
  update(f: BodyFrame, solver: Pick<ArmSolver, 'reach' | 'rise'>, sw: number, strikes: Strike[]): Record<Hand, ArmLook> {
    const { t } = f, { reach } = solver, dt = Math.min(0.25, Math.max(0.001, (t - this.last) / 1000));
    this.last = t;
    for (const s of strikes) this.hands[s.hand].thrown = t;
    const head = headOf(f), cx = (f.aspect ?? 4 / 3) / 2;
    /** Metres per image unit at the player's distance, and that distance. */
    const scale = BODY.shoulders / sw, dist = BODY.focal * scale;
    // How far a point at depth z in front of the head is from it, in metres, to the player's left and up. What is
    // nearer to the lens looks bigger and further out, more so for a player who is not in the middle.
    const left = (dx: number, z: number) => scale * (dx * (1 - z / dist) - ((head.x - cx) * z) / dist);
    const above = (dy: number, z: number) => -scale * (dy * (1 - z / dist) - ((head.y - 0.5) * z) / dist) + solver.rise * clamp(z / (0.6 * reach.full), 0, 1);
    const out = {} as Record<Hand, ArmLook>;
    for (const h of HANDS) {
      const s = this.hands[h], w = f.p[ARM[h].wrist], g = this.guard[h], side = h === 'right' ? 1 : -1;
      const sh = f.p[ARM[h].shoulder], el = f.p[ARM[h].elbow], upper = (sw * BODY.upper) / BODY.shoulders;
      const seenOut = (1 - Math.hypot(el.x - sh.x, el.y - sh.y) / upper + 1 - (el.y - sh.y) / upper) / 2 + OUT.net * ((f.net?.[h].p ?? OUT.calm) - OUT.calm);
      const sure = clamp((el.c - TRUST.none) / (TRUST.all - TRUST.none), 0, 1);
      s.out += (smooth((seenOut - OUT.from) / OUT.span) * sure - s.out) * (1 - Math.exp(-dt * 2 * Math.PI * OUT.hz));
      const z = reach.rest + (reach.full - reach.rest) * s.out;
      this.believe(s, {
        across: side * (left(w.x - head.x, z) - left(g.x * sw, reach.rest)), up: above(w.y - head.y, z) - above(-g.y * sw, reach.rest),
      }, w.c, t, dt);
      // The elbow hangs or is lifted out to the side; one that points at the camera shows neither, and is left at rest.
      const wide = (-side * (el.x - sh.x)) / upper, low = (el.y - sh.y) / upper, clear = clamp(Math.hypot(wide, low) * 1.4 - 0.3, 0, 1);
      const lift = AT_HOME.elbow + (clamp(Math.atan2(wide, Math.max(0.05, low)), 0, ELBOW_MAX) - AT_HOME.elbow) * clear;
      s.elbow += (lift - s.elbow) * (1 - Math.exp(-dt * 2 * Math.PI * 3)) * sure;

      const seen = s.at ?? AT_HOME;
      out[h] = { across: seen.across, up: seen.up, out: s.out, elbow: s.elbow };

      const flips = s.on ? s.out < RULE.off : s.out > RULE.on;
      if (!flips) s.since = null;
      else if (t - (s.since ??= t) >= (s.on ? RULE.offMs : RULE.onMs)) {
        s.on = !s.on;
        s.since = null;
      }
      if (seen.up > -RULE.down) s.downSince = null;
      else s.downSince ??= t;
      if (s.on || t - s.thrown < RULE.thrownMs || (s.downSince !== null && t - s.downSince >= RULE.downMs)) this.busy = t;
    }
    return out;
  }

  /** Both hands are home: the player is in guard. */
  home(t: number): boolean {
    return t - this.busy >= RULE.closeMs;
  }

  private believe(s: Track, p: { across: number; up: number }, c: number, t: number, dt: number): void {
    const trust = clamp((c - TRUST.none) / (TRUST.all - TRUST.none), 0, 1);
    if (trust === 0) {
      if (s.at && t - s.t > LOST_MS) {
        const k = 1 - Math.exp(-dt / 0.3);
        s.at = { across: s.at.across * (1 - k), up: s.at.up * (1 - k) };
      }
      return;
    }
    const gone = (q: { across: number; up: number }) => Math.hypot(p.across - q.across, p.up - q.up);
    if (s.at && gone(s.at) > JUMP.speed * Math.min(0.12, (t - s.t) / 1000) && !(s.odd && gone(s.odd) < JUMP.same)) {
      s.odd = p;
      return;
    }
    s.odd = null;
    s.t = t;
    s.at = s.at ? { across: s.at.across + (p.across - s.at.across) * trust, up: s.at.up + (p.up - s.at.up) * trust } : p;
  }
}
