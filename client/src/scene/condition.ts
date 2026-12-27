import { RULES } from '../../../shared/rules.ts';
import type { FighterSnapshot, Zone } from '../../../shared/types.ts';
import type { Condition } from './contracts.ts';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => x * x * (3 - 2 * x);

/** 0 above about half health, then steeper and steeper, 1 near zero. */
export function hurtFrom(hp: number): number {
  return Math.pow(clamp01((0.55 - hp / RULES.maxHp) / 0.5), 1.25);
}

/** 0 while fresh, about 0.75 where a fighter counts as gassed, 1 when there is next to nothing left. */
export function tiredFrom(stamina: number): number {
  return smooth(clamp01((0.78 - stamina / RULES.maxStamina) / 0.7));
}

/** Follows a goal without overshoot, with its own speed up and down. Independent of the frame rate. */
function follow(from: number, to: number, dt: number, up: number, down: number): number {
  return to + (from - to) * Math.exp(-dt / (to > from ? up : down));
}

/** Turns health, stamina and the punches taken into one smooth Condition. Works for either fighter. */
export class ConditionTracker {
  private hurt = 0;
  private tired = 0;
  private dazed = 0;
  /** Strength of the current daze, how long it lasts and how much of that has passed, in seconds. */
  private daze = { peak: 0, lasts: 1, age: 1 };

  /** As of the last update. */
  get now(): Condition {
    return { hurt: this.hurt, tired: this.tired, dazed: this.dazed };
  }

  update(dt: number, me: FighterSnapshot): Condition {
    this.hurt = follow(this.hurt, hurtFrom(me.hp), dt, 0.3, 1.2);
    this.tired = follow(this.tired, tiredFrom(me.stamina), dt, 0.5, 1.8);
    this.daze.age += dt;
    this.dazed = follow(this.dazed, this.dazeNow(), dt, 0.05, 0.12);
    return this.now;
  }

  /** `strength` 0 to 1. Only heavy punches to the head daze; a second one while dazed adds to the first. */
  hit(strength: number, zone: Zone, stagger: boolean): void {
    if (!zone.startsWith('head')) return;
    const add = Math.max(stagger ? 0.75 : 0, clamp01((strength - 0.4) / 0.5) * 0.85);
    if (add <= 0) return;
    const peak = Math.min(1, this.dazeNow() * 0.6 + add);
    this.daze = { peak, lasts: 2 + 3 * peak, age: 0 };
  }

  reset(): void {
    this.hurt = this.tired = this.dazed = 0;
    this.daze = { peak: 0, lasts: 1, age: 1 };
  }

  private dazeNow(): number {
    const { peak, lasts, age } = this.daze;
    return peak * smooth(clamp01(1 - age / lasts));
  }
}

export interface Breath {
  kind: 'in' | 'out';
  /** Seconds this half of the breath takes. */
  seconds: number;
  /** 0 calm to 1 gasping. */
  depth: number;
  /** First breath after the wind was knocked out. */
  gasp?: boolean;
}

/** Announced ahead of the beat, so sound can schedule it exactly and the picture hits the same moment. */
const BEAT_AHEAD = 0.1;

/**
 * The player's heartbeat and breathing. One clock that Stage advances and both picture and sound
 * read, so the edges of the picture pulse on the beat that is heard.
 */
export class Vitals {
  /** 0 to 1, the pulse of the current heartbeat. */
  heart = 0;
  /** -1 lungs empty, 1 full. */
  breath = 0;
  onBeat: ((inSeconds: number, strength: number) => void) | null = null;
  onBreath: ((b: Breath) => void) | null = null;
  private c: Condition = { hurt: 0, tired: 0, dazed: 0 };
  private toBeat = 0.8;
  private sinceBeat = 9;
  private announced = false;
  private phase: 'in' | 'out' | 'rest' = 'rest';
  private left = 0.5;
  private length = 1;
  private from = 0;
  private winded = false;

  constructor(private rand: () => number = Math.random) {}

  set(c: Condition): void {
    this.c = c;
  }

  get beatsPerMinute(): number {
    return 72 + 68 * this.c.hurt + 22 * this.c.tired;
  }

  get breathsPerMinute(): number {
    return 15 + 41 * Math.pow(this.c.tired, 0.85) + 5 * this.c.hurt;
  }

  /** Air leaves with a punch or a hit; the next breath starts after it. */
  exhale(seconds = 0.22): void {
    if (this.winded) return;
    this.phase = 'out';
    this.from = this.breath;
    this.left = this.length = seconds;
  }

  /** Wind knocked out: no air for a moment, then a gasp. */
  wind(seconds = 0.9): void {
    this.winded = true;
    this.phase = 'rest';
    this.from = this.breath;
    this.left = this.length = seconds;
  }

  update(dt: number): void {
    this.toBeat -= dt;
    this.sinceBeat += dt;
    if (!this.announced && this.toBeat <= BEAT_AHEAD) {
      this.announced = true;
      this.onBeat?.(Math.max(0, this.toBeat), this.c.hurt);
    }
    if (this.toBeat <= 0) {
      this.sinceBeat = -this.toBeat;
      this.toBeat += 60 / this.beatsPerMinute;
      this.announced = false;
    }
    const thump = (t: number) => (t < 0 ? 0 : Math.min(1, t / 0.035) * Math.exp(-t / 0.11));
    this.heart = Math.min(1, 1.25 * thump(this.sinceBeat) + 0.7 * thump(this.sinceBeat - 0.19));

    this.left -= dt;
    while (this.left <= 0) this.next();
    const u = 1 - this.left / this.length;
    const goal = this.phase === 'in' ? 1 : this.phase === 'out' ? -1 : this.winded ? -1 : this.from;
    // Air goes out in a rush and comes in more evenly.
    const eased = this.phase === 'out' ? 1 - (1 - u) * (1 - u) : smooth(u);
    this.breath = this.from + (goal - this.from) * eased;
  }

  private next(): void {
    const { tired, hurt } = this.c;
    const cycle = (60 / this.breathsPerMinute) * (0.92 + 0.16 * this.rand());
    const over = -this.left;
    const start = (phase: 'in' | 'out' | 'rest', share: number) => {
      this.phase = phase;
      this.length = Math.max(0.12, cycle * share);
      this.left = this.length - Math.min(over, 0.05);
    };
    const depth = clamp01(tired * 0.9 + hurt * 0.2) * (0.9 + 0.2 * this.rand());
    if (this.phase === 'in') {
      this.from = 1;
      start('out', 0.44);
      this.onBreath?.({ kind: 'out', seconds: this.length, depth });
    } else if (this.phase === 'out' && this.rand() > tired) {
      this.from = -1;
      start('rest', 0.16);
    } else {
      this.from = this.breath;
      start('in', 0.42);
      const gasp = this.winded;
      if (gasp) this.left = this.length = 0.55;
      this.winded = false;
      this.onBreath?.({ kind: 'in', seconds: this.length, depth: gasp ? 1 : depth, gasp });
    }
  }
}

export const vitals = new Vitals();
