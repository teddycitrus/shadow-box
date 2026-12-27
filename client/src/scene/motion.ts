/** Springs, the head predictor and the frame governor: the parts of Stage that need no GPU. */

/** Damped spring toward 0 or a goal. `hz` is how fast it swings, `damping` 1 comes back without overshoot. */
export class Spring {
  x = 0;
  v = 0;
  constructor(public hz: number, public damping = 1) {}

  update(dt: number, goal = 0): number {
    const w = this.hz * Math.PI * 2;
    // Small steps keep stiff springs stable on slow frames.
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (w * w * (goal - this.x) - 2 * this.damping * w * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }

  /** Push that carries the spring about `peak` away before it turns back. */
  push(peak: number): void {
    this.v += peak * this.hz * Math.PI * 2 * Math.E * (0.45 + 0.55 * this.damping);
  }

  set(x: number): void {
    this.x = x;
    this.v = 0;
  }
}

/** Fastest a real head moves, in shoulder widths per second. */
const HEAD_SPEED = 7;
/** How tightly the view follows, swings per second, and how much of the delay that costs is made up from the known speed. */
const VIEW = { hz: 9.5, lead: 0.28, carry: 0.78, start: 0.6, stop: 0.95 };

interface Axis {
  /** Best guess at the last camera picture, its speed, and the last raw sample. */
  est: number;
  vel: number;
  seen: number;
  /** The view's own speed. */
  v: number;
}

/**
 * Head position between camera pictures. Webcams deliver 15 to 30 a second, so the last known speed
 * carries the view until the next one is due, however long that is on this camera, and the view
 * moves there without a kink. Large moves count fully, tiny ones are treated as tracking noise.
 */
export class HeadPredictor {
  x = 0;
  y = 0;
  private a: Record<'x' | 'y', Axis> = { x: { est: 0, vel: 0, seen: 0, v: 0 }, y: { est: 0, vel: 0, seen: 0, v: 0 } };
  private at = 0;
  /** Usual time between two pictures, seconds. */
  private every = 0.04;

  /** `now` in seconds. Call once per rendered frame with the latest known head offset. */
  update(now: number, dt: number, x: number, y: number): void {
    if (x !== this.a.x.seen || y !== this.a.y.seen) {
      const gap = Math.min(0.12, Math.max(1 / 90, now - this.at));
      this.every += (gap - this.every) * 0.2;
      this.sample(this.a.x, x, gap);
      this.sample(this.a.y, y, gap);
      this.at = now;
    }
    const since = now - this.at, w = VIEW.hz * Math.PI * 2;
    // The next picture is overdue: the head is still, or the player is lost.
    const live = since > this.every * 1.5 ? Math.exp(-(since - this.every * 1.5) * 18) : 1;
    for (const k of ['x', 'y'] as const) {
      const a = this.a[k];
      if (since > 0.05) a.est += (a.seen - a.est) * (1 - Math.exp(-dt * 12));
      const goal = a.est + a.vel * live * (Math.min(since, this.every * VIEW.carry) + (VIEW.lead * 2) / w);
      const d = this[k] - goal, e = Math.exp(-w * dt), n = (a.v + w * d) * dt;
      this[k] = goal + (d + n) * e;
      a.v = (a.v - w * n) * e;
    }
  }

  private sample(a: Axis, z: number, gap: number): void {
    const predicted = a.est + a.vel * Math.min(gap, 0.07);
    const r = z - predicted, trust = Math.min(1, Math.max(0, (Math.abs(r) - 0.02) / 0.08));
    a.est = predicted + r * (0.3 + 0.65 * trust);
    // A head that stops is believed sooner than one that starts, or the view slides past it.
    const v = Math.min(HEAD_SPEED, Math.max(-HEAD_SPEED, (z - a.seen) / gap));
    a.vel += (v - a.vel) * (Math.abs(v) < Math.abs(a.vel) ? VIEW.stop : VIEW.start * (0.25 + 0.75 * trust));
    if (Math.abs(a.vel) < 0.5) a.vel = 0;
    a.seen = z;
  }
}

/** Render resolution per level, as a share of the capped pixel ratio. The last level also drops the effects. */
export const LEVELS = [
  { scale: 1, post: true },
  { scale: 0.85, post: true },
  { scale: 0.7, post: true },
  { scale: 0.6, post: true },
  { scale: 0.6, post: false },
] as const;

/** A frame longer than this missed the screen's refresh. */
const LONG_MS = 21;

/**
 * Trades picture quality for time: down within a second or two when frames run long or the tracker
 * skips camera frames, back up slowly and more slowly each time that did not hold.
 */
export class FrameGovernor {
  level = 0;
  /** Set when the level changed, for the debug log. */
  why = '';
  private frames = 0;
  private long = 0;
  private windowMs = 0;
  private settle = 3000;
  private goodMs = 0;
  private wait = 10_000;
  private sinceRaise = Infinity;
  private trackBad = 0;
  /** Skips per second before the last step taken for the tracker, or null. */
  private trackBefore: number | null = null;
  private trackTried = 0;
  /** The tracker did not get faster with fewer pixels, so leave the picture alone for this long. */
  private deafMs = 0;

  /** One rendered frame that came `ms` after the previous one. Returns true when the level changed. */
  frame(ms: number): boolean {
    this.sinceRaise += ms;
    this.deafMs = Math.max(0, this.deafMs - ms);
    // Hidden tabs and loading say nothing about the picture.
    if (ms > 250) {
      this.settle = Math.max(this.settle, 1000);
      return false;
    }
    if (this.settle > 0) {
      this.settle -= ms;
      return false;
    }
    this.frames++;
    this.windowMs += ms;
    if (ms > LONG_MS) this.long++;
    if (this.windowMs < 1000) return false;
    const share = this.long / this.frames;
    this.frames = this.long = this.windowMs = 0;
    if (share > 0.2) return this.down(`${Math.round(share * 100)}% long frames`);
    this.goodMs = share < 0.05 && this.trackBad === 0 ? this.goodMs + 1000 : 0;
    if (this.level > 0 && this.goodMs >= this.wait) {
      this.move(this.level - 1, 'steady');
      this.sinceRaise = 0;
      return true;
    }
    return false;
  }

  /** The tracker's numbers for the last second. Returns true when the level changed. */
  track(skippedPerSec: number, detectMs: number): boolean {
    const bad = skippedPerSec >= 3 || detectMs > 60;
    this.trackBad = bad ? this.trackBad + 1 : 0;
    if (this.trackBefore !== null && ++this.trackTried >= 3) {
      const helped = skippedPerSec < this.trackBefore * 0.7;
      this.trackBefore = null;
      if (!helped && bad) {
        this.deafMs = 60_000;
        this.move(Math.max(0, this.level - 1), 'tracker did not gain');
        return true;
      }
    }
    if (this.trackBad < 2 || this.deafMs > 0 || this.trackBefore !== null || this.settle > 0) return false;
    this.trackBefore = Math.max(1, skippedPerSec);
    this.trackTried = 0;
    this.trackBad = 0;
    return this.down(`tracker skips ${skippedPerSec}/s`);
  }

  private down(why: string): boolean {
    // Going up did not hold: wait longer before the next try.
    if (this.sinceRaise < 12_000) this.wait = Math.min(120_000, this.wait * 2);
    if (this.level >= LEVELS.length - 1) return false;
    this.move(this.level + 1, why);
    return true;
  }

  private move(level: number, why: string): void {
    this.level = level;
    this.why = why;
    this.goodMs = 0;
    this.frames = this.long = this.windowMs = 0;
    // The first frames after a resize are slow by themselves.
    this.settle = 700;
  }
}
