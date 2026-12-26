import { RULES, isStraight, punchKind } from './rules.ts';
import type { Body, DefenseState, Miss, Punch, Side, Zone } from './types.ts';

export interface BodySample {
  at: number;
  body: Body;
}

/** The attacker's right hand lands on the defender's left side, and vice versa. */
export function zoneFor(punch: Punch): Zone {
  const side: Side = punch.hand === 'right' ? 'left' : 'right';
  return `${punch.target}-${side}` as Zone;
}

/** The body as it was at a moment: the last sample at or before it. History is sorted by time. */
export function bodyAt(history: BodySample[], at: number): Body {
  let b = history[0].body;
  for (const s of history) {
    if (s.at > at) break;
    b = s.body;
  }
  return b;
}

/**
 * Whether moving the head from `aim` (where the punch was sent) to `head` makes it miss. Straights
 * miss when the head goes sideways or down. A hook sweeps sideways, so only going under it works.
 * An uppercut rises, so only going sideways does. Body punches miss only when the whole body goes
 * sideways, and a body hook never does.
 */
export function evades(punch: Punch, aim: Body, head: Body): Miss | null {
  const kind = punchKind(punch.type);
  const side = Math.abs(head.x - aim.x) >= RULES.slipDistance;
  const down = head.y - aim.y >= RULES.duckDistance;
  if (punch.target === 'body') return side && kind !== 'hook' ? 'slip' : null;
  if (isStraight(punch.type)) return down ? 'duck' : side ? 'slip' : null;
  if (kind === 'hook') return down ? 'duck' : null;
  return side ? 'slip' : null;
}

/** The first way the head was out of the punch's way at any moment in [from, to], or null. */
export function evadedDuring(punch: Punch, aim: Body, history: BodySample[], from: number, to: number): Miss | null {
  const first = evades(punch, aim, bodyAt(history, from));
  if (first) return first;
  for (const s of history) {
    if (s.at <= from) continue;
    if (s.at > to) break;
    const m = evades(punch, aim, s.body);
    if (m) return m;
  }
  return null;
}

/** A high guard stops head punches, a low one body punches, a full one both. */
export function covers(guard: Body['guard'], punch: Punch): boolean {
  return guard === 'full' || guard === (punch.target === 'head' ? 'high' : 'low');
}

export function coveredDuring(punch: Punch, history: BodySample[], from: number, to: number): boolean {
  return covers(bodyAt(history, from).guard, punch) || history.some((s) => s.at > from && s.at <= to && covers(s.body.guard, punch));
}

export function rawDamage(punch: Punch, gassed: boolean, counter = false): number {
  let d = RULES.damage[punchKind(punch.type)];
  if (punch.target === 'head') d *= RULES.headMultiplier;
  if (gassed) d *= RULES.gassedDamageMultiplier;
  if (counter) d *= RULES.counterMultiplier;
  return round1(d);
}

/** The body as duck, slip and guard flags, for animation and the HUD. */
export function defenseOf(b: Body): DefenseState & { low: boolean } {
  const duck = b.y >= RULES.duckDistance;
  const slip = Math.abs(b.x) >= RULES.slipDistance ? (b.x > 0 ? 'left' : 'right') : 'none';
  return { guard: b.guard === 'high' || b.guard === 'full', low: b.guard === 'low' || b.guard === 'full', duck, slip };
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
