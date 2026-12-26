import type * as THREE from 'three';
import type { DefenseState, Punch, Zone } from '../../../shared/types.ts';
import type { FighterId } from '../../../shared/roster.ts';

export type Corner = 'red' | 'blue';

/** How battered a fighter is, 0 (fresh) to 1. Picture, sound, arms and animation read the same values. */
export interface Condition {
  /** Rises as health drops below about half, 1 near zero. */
  hurt: number;
  /** Rises as stamina drops, 1 when exhausted. */
  tired: number;
  /** Set by heavy head shots, fades over a few seconds. */
  dazed: number;
}

export const FRESH: Condition = { hurt: 0, tired: 0, dazed: 0 };

/** What a fighter shows of its defense. `low` is a guard held over the body. */
export type VisibleDefense = DefenseState & { low?: boolean };

export interface HitReaction {
  outcome: 'hit' | 'block' | 'dodge';
  zone: Zone;
  punch: Punch;
  /** 0 (a tap) to 1 (the hardest punch in the game). */
  strength: number;
  stagger: boolean;
}

/** A rigged, animated fighter as the views use it. Feet at the object's origin, facing +z. */
export interface Fighter3D {
  readonly object: THREE.Object3D;
  readonly id: FighterId;
  setCorner(c: Corner): void;
  /** Held defense; the fighter moves into and out of it on its own. */
  setDefense(def: VisibleDefense): void;
  /** Live head offset of a camera player in shoulder widths (x toward the fighter's left, y down), added on top. */
  setLean(x: number, y: number): void;
  setCondition(c: Condition): void;
  /** Readable wind-up for a punch that starts in `ms` milliseconds. */
  windup(punch: Punch, ms: number): void;
  /** Throws a punch that lands in `ms` milliseconds; the glove reaches `target` (world space) at that moment when given. */
  punch(punch: Punch, ms: number, target?: THREE.Vector3): void;
  react(r: HitReaction): void;
  knockdown(from: Zone): void;
  getUp(): void;
  /** One-off performances; each returns its length in seconds. */
  perform(what: 'intro' | 'taunt' | 'win' | 'lose'): number;
  /** Back to the guard, on the feet, at once (round start). */
  reset(): void;
  /** World position of a hit zone, for sparks and the aim reticle. */
  zonePosition(zone: Zone, out: THREE.Vector3): THREE.Vector3;
  update(dt: number): void;
}
