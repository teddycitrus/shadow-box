import type { FighterId } from '../../../shared/roster.ts';
import type { Body, LobbyPlayer, MatchEvent, MatchSnapshot, Punch, Slot, Stance } from '../../../shared/types.ts';

export interface LinkHandlers {
  state(s: MatchSnapshot, rejoinMs: number | null): void;
  event(e: MatchEvent): void;
  body(slot: Slot, b: Body): void;
  lobby(players: [LobbyPlayer | null, LobbyPlayer | null], spectators: number): void;
  /** Bots only: a punch is coming and lands in `ms`. */
  windup(slot: Slot, punch: Punch, ms: number): void;
  /** Bots only: the wind-up was stopped before the punch left. */
  cancel(slot: Slot): void;
}

/** Connection between a view and an authoritative match, local (practice) or remote (server). */
export interface MatchLink {
  readonly slot: Slot | null;
  handlers: LinkHandlers;
  /** `at` is a performance.now() timestamp; the link converts it to match time. */
  punch(p: Punch, at: number): void;
  body(b: Body, at: number): void;
  ready(ready: boolean, calibrated: boolean, stance: Stance, fighter: FighterId): void;
}

export const noopHandlers = (): LinkHandlers => ({ state() {}, event() {}, body() {}, lobby() {}, windup() {}, cancel() {} });
