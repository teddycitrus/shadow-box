import type { FighterId } from '../../../shared/roster.ts';
import type { PunchKind } from '../../../shared/rules.ts';

/** Punch letters: j jab, c cross, h lead hook, H rear hook, u lead uppercut, U rear uppercut; after a dot, to the body. */
export type Combo = string;

export type Habit = 'high' | 'low' | 'duck' | 'slipLeft' | 'slipRight' | 'weave';

export interface Style {
  /** Seconds between attacks. */
  pace: [number, number];
  /** Weighted attacks. */
  combos: [number, Combo][];
  /** Wind-up before each kind of punch, ms. Longer reads easier. */
  windup: Record<PunchKind, number>;
  /** Weighted things to do between attacks. */
  habits: [number, Habit][];
  /** Share of idle beats spent open rather than on a habit. */
  open: number;
  /** Clean hits at one level within two seconds before covering it. */
  learns: number;
  /** Throws back at once when a punch of the player's misses. */
  counters: number;
  power: number;
  frailty: number;
  /** Small constant head movement, in shoulder widths. */
  sway: number;
}

export const STYLES: Record<FighterId, Style> = {
  moretti: {
    pace: [1.5, 2.8], combos: [[3, 'H'], [2, 'h H'], [2, 'c'], [1, 'j'], [1, 'h. H']],
    windup: { jab: 420, cross: 620, hook: 760, uppercut: 760 }, habits: [[3, 'high'], [1, 'low']], open: 0.6, learns: 4, counters: 0.1,
    power: 1.75, frailty: 1.12, sway: 0.05,
  },
  tanaka: {
    pace: [0.7, 1.6], combos: [[4, 'j j'], [3, 'j c'], [2, 'j j c'], [1, 'h'], [2, 'j. c'], [1, 'j c h']],
    windup: { jab: 330, cross: 440, hook: 520, uppercut: 540 }, habits: [[4, 'high'], [2, 'weave'], [1, 'slipLeft'], [1, 'slipRight']], open: 0.35, learns: 3, counters: 0.25,
    power: 1.15, frailty: 1.05, sway: 0.16,
  },
  ortega: {
    pace: [0.9, 1.9], combos: [[3, 'h.'], [2, 'H.'], [3, 'h. h'], [2, 'j c h.'], [1, 'U'], [1, 'c h. H']],
    windup: { jab: 380, cross: 500, hook: 560, uppercut: 600 }, habits: [[4, 'high'], [2, 'duck'], [2, 'weave']], open: 0.35, learns: 3, counters: 0.2,
    power: 0.8, frailty: 0.96, sway: 0.13,
  },
  cutler: {
    pace: [1.6, 2.8], combos: [[2, 'j'], [3, 'U'], [2, 'u'], [2, 'j U'], [1, 'c. u']],
    windup: { jab: 330, cross: 460, hook: 540, uppercut: 480 }, habits: [[3, 'low'], [2, 'slipLeft'], [2, 'slipRight'], [2, 'high']], open: 0.4, learns: 2, counters: 0.65,
    power: 1.55, frailty: 1.0, sway: 0.06,
  },
  byrne: {
    pace: [0.9, 2.3], combos: [[3, 'c'], [2, 'j c'], [2, 'H'], [1, 'c H'], [1, 'u'], [1, 'j. c']],
    windup: { jab: 340, cross: 480, hook: 600, uppercut: 580 }, habits: [[2, 'slipLeft'], [2, 'slipRight'], [2, 'duck'], [2, 'low'], [1, 'high']], open: 0.45, learns: 3, counters: 0.35,
    power: 1.15, frailty: 0.95, sway: 0.18,
  },
  reed: {
    pace: [1.3, 2.4], combos: [[3, 'j'], [2, 'c'], [2, 'j j c'], [2, 'c h'], [1, 'h']],
    windup: { jab: 290, cross: 420, hook: 500, uppercut: 540 }, habits: [[3, 'slipLeft'], [3, 'slipRight'], [3, 'low'], [1, 'duck']], open: 0.25, learns: 2, counters: 0.7,
    power: 1.3, frailty: 0.92, sway: 0.15,
  },
  volkov: {
    pace: [1.4, 2.6], combos: [[4, 'j'], [3, 'j c'], [2, 'c'], [1, 'H'], [1, 'j j c']],
    windup: { jab: 380, cross: 620, hook: 700, uppercut: 700 }, habits: [[5, 'high'], [1, 'low']], open: 0.4, learns: 2, counters: 0.15,
    power: 1.8, frailty: 0.78, sway: 0.04,
  },
  okafor: {
    pace: [0.8, 1.7], combos: [[2, 'j c h'], [2, 'j j c'], [2, 'j c. h'], [2, 'c h c'], [1, 'j U h'], [2, 'h. h'], [1, 'j']],
    windup: { jab: 280, cross: 400, hook: 460, uppercut: 480 }, habits: [[3, 'high'], [2, 'slipLeft'], [2, 'slipRight'], [2, 'duck'], [2, 'weave']], open: 0.25, learns: 2, counters: 0.55,
    power: 1.15, frailty: 0.84, sway: 0.13,
  },
};

export type Level = 'easy' | 'normal' | 'hard';
/**
 * Slower tells and longer rests on easy; `lock` is how long before the impact a punch stops following
 * the player's head, `under` how often a punch meant for the head goes under a high guard instead.
 */
export const LEVELS: Record<Level, { windup: number; pace: number; lock: number; power: number; frailty: number; counters: number; under: number }> = {
  easy: { windup: 1.35, pace: 1.35, lock: 560, power: 0.8, frailty: 0.85, counters: 0.4, under: 0.25 },
  normal: { windup: 1, pace: 0.85, lock: 460, power: 1.9, frailty: 0.56, counters: 1, under: 0.6 },
  hard: { windup: 0.8, pace: 0.62, lock: 380, power: 2.3, frailty: 0.46, counters: 1.3, under: 0.7 },
};
