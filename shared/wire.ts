// Compact encodings for the high-rate messages (body relay and state snapshots). The server
// encodes once per broadcast; the client decodes back to the plain types.
import type { Body, FighterStatus, Guard, MatchSnapshot, Phase, ResultKind, Slot, WireBody } from './types.ts';

const PHASES: readonly Phase[] = ['lobby', 'countdown', 'round', 'break', 'ended'];
const STATUSES: readonly FighterStatus[] = ['up', 'down', 'gettingUp'];
const RESULTS: readonly ResultKind[] = ['ko', 'tko', 'decision', 'draw', 'forfeit'];
const GUARDS: readonly Guard[] = ['none', 'high', 'low', 'full'];
/** Furthest head offset a client may claim, in shoulder widths. */
const MAX_OFFSET = 3;

/** A Body as whole hundredths of a shoulder width and a guard index. */
export function encodeBody(b: Body): WireBody {
  return [Math.round(b.x * 100), Math.round(b.y * 100), Math.max(0, GUARDS.indexOf(b.guard))];
}

/** Junk becomes the neutral stance, so one bad client cannot break a room. */
export function decodeBody(w: unknown): Body {
  const a = Array.isArray(w) ? w : [];
  const n = (v: unknown) => Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, (Number(v) || 0) / 100));
  return { x: n(a[0]), y: n(a[1]), guard: GUARDS[Number(a[2])] ?? 'none' };
}

/** The measured offset of a punch, kept in range, or nothing when there is none. */
export function decodeOff(o: unknown): { off?: { x: number; y: number } } {
  if (!o || typeof o !== 'object') return {};
  const n = (v: unknown) => Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, Number(v) || 0));
  const { x, y } = o as { x?: unknown; y?: unknown };
  return { off: { x: n(x), y: n(y) } };
}

/** How a punch was swung, kept in range, or nothing when it is missing or broken. */
export function decodeSwing(o: unknown): { swing?: [number, number, number] } {
  if (!Array.isArray(o) || o.length !== 3 || !o.every((v) => Number.isFinite(v))) return {};
  const n = (v: number, m: number) => Math.round(Math.max(-m, Math.min(m, v)) * 100) / 100;
  return { swing: [n(o[0], 3), n(o[1], 3), n(o[2], 40)] };
}

/** Numbers per fighter in a WireSnapshot. */
const FIGHTER_LEN = 9;
/** Offset of the result fields: phase, paused, round, clock, then two fighters. */
const RESULT_AT = 4 + 2 * FIGHTER_LEN;

/**
 * A MatchSnapshot as a flat array: phase, paused, round, clockMs, then per fighter hp, stamina,
 * flags (1 gassed, 2 exhausted, 4 guard broken), knockdowns, status, count, getUpProgress,
 * protectedMs, counterMs, then the result kind and winner (-1 when none). Times are whole ms and getUpProgress has two decimals.
 */
export type WireSnapshot = number[];

export function encodeSnapshot(s: MatchSnapshot): WireSnapshot {
  const out = [PHASES.indexOf(s.phase), s.paused ? 1 : 0, s.round, Math.round(s.clockMs)];
  for (const f of s.fighters) {
    out.push(
      f.hp, f.stamina, (f.gassed ? 1 : 0) | (f.exhausted ? 2 : 0) | (f.guardBroken ? 4 : 0), f.knockdowns, STATUSES.indexOf(f.status), f.count,
      Math.round(f.getUpProgress * 100) / 100, Math.round(f.protectedMs), Math.round(f.counterMs),
    );
  }
  out.push(s.result ? RESULTS.indexOf(s.result.kind) : -1, s.result?.winner ?? -1);
  return out;
}

export function decodeSnapshot(w: WireSnapshot): MatchSnapshot {
  const fighter = (o: number) => ({
    hp: w[o], stamina: w[o + 1], gassed: (w[o + 2] & 1) !== 0, exhausted: (w[o + 2] & 2) !== 0, knockdowns: w[o + 3],
    status: STATUSES[w[o + 4]] ?? 'up', count: w[o + 5], getUpProgress: w[o + 6], protectedMs: w[o + 7],
    guardBroken: (w[o + 2] & 4) !== 0, counterMs: w[o + 8],
  });
  const kind = RESULTS[w[RESULT_AT]];
  const winner = w[RESULT_AT + 1];
  return {
    phase: PHASES[w[0]] ?? 'lobby', paused: w[1] === 1, round: w[2], clockMs: w[3],
    fighters: [fighter(4), fighter(4 + FIGHTER_LEN)],
    result: kind ? { kind, winner: winner === 0 || winner === 1 ? (winner as Slot) : null } : null,
  };
}

/**
 * What a viewer can see change in a snapshot. The client runs the clock and protection timer
 * locally between updates, so only their whole seconds (and whether protection is on) count.
 */
export function snapshotKey(w: WireSnapshot, rejoinMs: number | null): string {
  const k = w.slice();
  k[3] = Math.ceil(k[3] / 1000);
  for (let o = 4; o < RESULT_AT; o += FIGHTER_LEN) for (const i of [7, 8]) k[o + i] = k[o + i] > 0 ? 1 : 0;
  k.push(rejoinMs === null ? -1 : Math.ceil(rejoinMs / 1000));
  return k.join(',');
}
