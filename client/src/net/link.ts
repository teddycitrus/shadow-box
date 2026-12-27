import type { FighterId } from '../../../shared/roster.ts';
import type { Body, Hand, LobbyPlayer, MatchEvent, MatchSnapshot, Punch, PunchType, Slot, Stance } from '../../../shared/types.ts';

/** A person's arm is coiled for this long on screen, until the punch has its name (see NAME_MS). */
export const GUESS_WINDUP_MS = 110;

export interface LinkHandlers {
  state(s: MatchSnapshot, rejoinMs: number | null): void;
  event(e: MatchEvent): void;
  body(slot: Slot, b: Body): void;
  lobby(players: [LobbyPlayer | null, LobbyPlayer | null], spectators: number): void;
  /** A punch is coming and lands in `ms`. From a person its type is only a `guess`, and `throw` follows at once. */
  windup(slot: Slot, punch: Punch, ms: number, guess?: boolean): void;
  /** Bots only: the wind-up was stopped before the punch left. */
  cancel(slot: Slot): void;
}

/** Connection between a view and an authoritative match, local (practice) or remote (server). */
export interface MatchLink {
  readonly slot: Slot | null;
  handlers: LinkHandlers;
  /** `at` is a performance.now() timestamp; the link converts it to match time. */
  punch(p: Punch, at: number): void;
  /** A hand has just left for a punch; warns a person on the other side before it has a name. */
  launch(type: PunchType, hand: Hand, at: number): void;
  body(b: Body, at: number): void;
  ready(ready: boolean, calibrated: boolean, stance: Stance, fighter: FighterId): void;
}

export const noopHandlers = (): LinkHandlers => ({ state() {}, event() {}, body() {}, lobby() {}, windup() {}, cancel() {} });
