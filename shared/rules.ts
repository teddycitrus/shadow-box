import type { PunchType } from './types.ts';

export type PunchKind = 'jab' | 'cross' | 'hook' | 'uppercut';

export const RULES = {
  maxHp: 100,
  rounds: 3,
  roundMs: 60_000,
  breakMs: 8_000,
  countdownMs: 3_000,

  damage: { jab: 2, cross: 4.5, hook: 5.5, uppercut: 6.5 } as Record<PunchKind, number>,
  headMultiplier: 1.3,
  counterMultiplier: 1.5,
  gassedDamageMultiplier: 0.6,
  /** A blocked punch still takes this fraction of its damage off HP. */
  chipFraction: 0.15,
  staggerMinDamage: 8,
  staggerMs: 900,

  /** From the moment a punch is seen to its impact, by kind. */
  travelMs: { jab: 130, cross: 140, hook: 160, uppercut: 160 } as Record<PunchKind, number>,
  /** Added to the travel between two camera players, so the defender has a chance to see it. */
  duelTravelMs: 170,
  /** The head has to be this far from where the punch was aimed when it arrives (shoulder widths). */
  slipDistance: 0.4,
  duckDistance: 0.35,
  /** The dodge may be complete this long before or after the exact impact. */
  dodgeGraceMs: 70,
  /** A guard held at any moment this long before or after the impact blocks. */
  guardGraceMs: 90,
  /** Wait past the impact so the defender's camera frames from that moment have arrived. */
  settleMs: 110,
  /** What the attacker sees of a bot is about this old. */
  seenLagMs: 50,
  counterWindowMs: 900,
  /** Punch timestamps older than this (relative to receive time) are clamped. */
  maxPunchAgeMs: 400,

  maxStamina: 100,
  punchCost: { jab: 2, cross: 4, hook: 5, uppercut: 6 } as Record<PunchKind, number>,
  /** Blocking costs this much stamina plus blockStaminaPerDamage per point of the punch's damage. */
  blockCost: 1.5,
  blockStaminaPerDamage: 0.6,
  /** Covering head and body at once tires this much faster. */
  fullGuardCost: 1.6,
  /** A clean body punch takes this much stamina per point of damage. */
  bodyStaminaPerDamage: 1.6,
  guardBreakMs: 1_200,
  /** Stamina comes back all the time, faster once no punch was thrown for a moment, slower in guard. */
  recoverPerSec: 6,
  restRecoverPerSec: 14,
  guardRecoverPerSec: 7,
  recoverDelayMs: 600,
  gassedBelow: 30,
  exhaustedResumeAt: 20,

  countStepMs: 1_000,
  countMax: 10,
  getUpHoldMs: [2_000, 3_500],
  getUpRestoreHp: [40, 28],
  getUpStamina: 60,
  getUpAnimMs: 1_600,
  protectAfterGetUpMs: 1_200,
  tkoKnockdowns: 3,

  rejoinMs: 60_000,
} as const;

export function punchKind(p: PunchType): PunchKind {
  if (p === 'jab' || p === 'cross') return p;
  return p.endsWith('Hook') ? 'hook' : 'uppercut';
}

export function isStraight(p: PunchType): boolean {
  return p === 'jab' || p === 'cross';
}
