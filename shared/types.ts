import type { FighterId } from './roster.ts';
import type { WireSnapshot } from './wire.ts';

export type Slot = 0 | 1;
export type Hand = 'left' | 'right';
export type Side = 'left' | 'right';
export type Target = 'head' | 'body';
export type Stance = 'orthodox' | 'southpaw';
export type PunchType = 'jab' | 'cross' | 'leftHook' | 'rightHook' | 'leftUppercut' | 'rightUppercut';
export type Zone = 'head-left' | 'head-right' | 'body-left' | 'body-right';

/** High covers the head, low the body, full (crouched behind the gloves) both. */
export type Guard = 'none' | 'high' | 'low' | 'full';

/**
 * Where a fighter's head is and what its hands protect. Offsets are in shoulder widths from where
 * the fighter stands: x toward the fighter's own left, y down.
 */
export interface Body {
  x: number;
  y: number;
  guard: Guard;
}

export const NEUTRAL: Body = { x: 0, y: 0, guard: 'none' };

/** Defense as shown on screen. Sides are the fighter's own left and right. */
export interface DefenseState {
  guard: boolean;
  duck: boolean;
  slip: 'none' | Side;
}

export const NO_DEFENSE: DefenseState = { guard: false, duck: false, slip: 'none' };

export interface Punch {
  type: PunchType;
  hand: Hand;
  target: Target;
  /**
   * Where the fist goes, measured from the middle of the defender's head as the attacker saw it, in
   * shoulder widths (x toward the defender's own left, y down). Left out when nobody measured it.
   */
  off?: { x: number; y: number };
  /**
   * How a camera player really swung: travel toward the midline and up in shoulder widths, and the
   * speed in shoulder widths per second. Only for the eyes of the others; the rules never look at it.
   */
  swing?: [dx: number, dy: number, speed: number];
}

export type FighterStatus = 'up' | 'down' | 'gettingUp';
export type Phase = 'lobby' | 'countdown' | 'round' | 'break' | 'ended';
export type ResultKind = 'ko' | 'tko' | 'decision' | 'draw' | 'forfeit';

export interface FighterSnapshot {
  hp: number;
  stamina: number;
  gassed: boolean;
  exhausted: boolean;
  knockdowns: number;
  status: FighterStatus;
  count: number;
  getUpProgress: number;
  protectedMs: number;
  /** Blocked until the stamina ran out: the guard is open for a moment. */
  guardBroken: boolean;
  /** Time left to land a counter after making a punch miss. */
  counterMs: number;
}

export interface MatchResult {
  kind: ResultKind;
  winner: Slot | null;
}

export interface MatchSnapshot {
  phase: Phase;
  paused: boolean;
  round: number;
  /** Remaining ms of the current round, break or countdown. */
  clockMs: number;
  fighters: [FighterSnapshot, FighterSnapshot];
  result: MatchResult | null;
}

export type Outcome = 'hit' | 'block' | 'dodge' | 'whiff';

/** How a punch was avoided, or why it could not count. */
export type Miss = 'duck' | 'slip' | 'down';

export interface LandEvent {
  e: 'land';
  attacker: Slot;
  punch: Punch;
  zone: Zone;
  outcome: Outcome;
  damage: number;
  stagger: boolean;
  /** Landed in the window opened by dodging. */
  counter: boolean;
  /** The defender's guard gave way on this punch. */
  broke: boolean;
  miss?: Miss;
}

export type MatchEvent =
  /** `ms` is how long after the event the punch arrives. */
  | { e: 'throw'; slot: Slot; punch: Punch; ms: number }
  | LandEvent
  | { e: 'knockdown'; slot: Slot; n: number }
  | { e: 'count'; slot: Slot; n: number }
  | { e: 'getUp'; slot: Slot }
  | { e: 'roundStart'; round: number }
  | { e: 'roundEnd'; round: number }
  | { e: 'matchEnd'; result: MatchResult }
  | { e: 'paused'; reason: string }
  | { e: 'resumed' };

export interface LobbyPlayer {
  connected: boolean;
  calibrated: boolean;
  ready: boolean;
  stance: Stance;
  fighter: FighterId;
}

export type ClientMsg =
  | { t: 'create' }
  /** `token` is the seat this window sat in; `old` are tokens other windows of the browser left behind. */
  | { t: 'join'; code: string; token?: string; old?: string[] }
  | { t: 'watch'; code: string }
  | { t: 'ping'; c: number }
  | { t: 'ready'; ready: boolean; calibrated: boolean; stance: Stance; fighter: FighterId }
  /** A hand has left for a punch that has no certain name yet: a warning for the other side, nothing more. */
  | { t: 'launch'; type: PunchType; hand: Hand; at: number }
  | { t: 'punch'; punch: Punch; at: number }
  /** `b` is a Body packed by encodeBody (shared/wire.ts). */
  | { t: 'body'; b: WireBody; at: number };

export type WireBody = [x: number, y: number, guard: number];

export type ServerMsg =
  | { t: 'joined'; code: string; role: 'player' | 'spectator'; slot: Slot | null; token: string | null }
  | { t: 'error'; msg: string }
  | { t: 'pong'; c: number; s: number }
  | { t: 'lobby'; players: [LobbyPlayer | null, LobbyPlayer | null]; spectators: number }
  | { t: 'body'; slot: Slot; b: WireBody }
  /** The punch `type` is a guess; it arrives in about `ms`. */
  | { t: 'launch'; slot: Slot; type: PunchType; hand: Hand; ms: number }
  /** `s` is packed by encodeSnapshot (shared/wire.ts); `r` is the rejoin countdown in ms while paused. */
  | { t: 'state'; s: WireSnapshot; r?: number }
  /** `at` is the server time of the event and `id` a sequence number, so every client can play the same audio cue at the same moment. */
  | { t: 'event'; ev: MatchEvent; at?: number; id?: number };

export function other(slot: Slot): Slot {
  return slot === 0 ? 1 : 0;
}
