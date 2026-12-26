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

/** Fastest a real head moves, in shoulder widths per second. Turns key presses into a quick move. */
const HEAD_SPEED = 13;
/** Longest the last known speed is carried on, seconds. A little less than one camera frame. */
const CARRY = 0.026;

/**
 * Head position between camera frames. Large moves pass through untouched, tiny ones are treated as
 * tracking noise, and the last known speed carries the view until the next camera frame.
 */
export class HeadPredictor {
  x = 0;
  y = 0;
  private est = { x: 0, y: 0 };
  private vel = { x: 0, y: 0 };
  private seen = { x: 0, y: 0 };
  private at = 0;

  /** `now` in seconds. Call once per rendered frame with the latest known head offset. */
  update(now: number, dt: number, x: number, y: number): void {
    if (x !== this.seen.x || y !== this.seen.y) {
      const gap = Math.min(0.12, Math.max(1 / 90, now - this.at));
      this.push('x', x, gap);
      this.push('y', y, gap);
      this.seen.x = x;
      this.seen.y = y;
      this.at = now;
    }
    const since = now - this.at;
    // Nothing new for a while: the head is still, or the player is lost.
    const carry = since > 0.09 ? 0 : Math.min(since, CARRY);
    const limit = HEAD_SPEED * dt;
    for (const k of ['x', 'y'] as const) {
      if (since > 0.05) this.est[k] += (this.seen[k] - this.est[k]) * (1 - Math.exp(-dt * 12));
      const want = this.est[k] + this.vel[k] * carry;
      this[k] += Math.min(limit, Math.max(-limit, want - this[k]));
    }
  }

  private push(k: 'x' | 'y', z: number, gap: number): void {
    const predicted = this.est[k] + this.vel[k] * Math.min(gap, CARRY);
    const r = z - predicted;
    const trust = 0.22 + 0.73 * Math.min(1, Math.max(0, (Math.abs(r) - 0.015) / 0.06));
    this.est[k] = predicted + r * trust;
    const v = (z - this.seen[k]) / gap;
    // Believe a head that stops sooner than one that starts, or the view slides past where it stopped.
    this.vel[k] += (Math.max(-HEAD_SPEED, Math.min(HEAD_SPEED, v)) - this.vel[k]) * (Math.abs(v) < Math.abs(this.vel[k]) ? 0.95 : 0.6);
    if (Math.abs(this.vel[k]) < 0.7) this.vel[k] = 0;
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
