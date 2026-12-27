import { describe, expect, it } from 'vitest';
import { Match } from '../shared/match.ts';
import { RULES } from '../shared/rules.ts';
import { NEUTRAL, type Body, type LandEvent, type MatchEvent, type Punch } from '../shared/types.ts';
import { decodeOff, decodeSwing } from '../shared/wire.ts';

const upper: Punch = { type: 'rightUppercut', hand: 'right', target: 'head' };
const jab: Punch = { type: 'jab', hand: 'left', target: 'body' };
const UPPER = 8.5;
const GUARD: Body = { ...NEUTRAL, guard: 'high' };
/** Long enough after a throw for any punch to be decided. */
const DONE = 600;

function started(opts?: ConstructorParameters<typeof Match>[0]): { m: Match; t: number } {
  const m = new Match(opts);
  m.start(0);
  m.tick(RULES.countdownMs);
  return { m, t: RULES.countdownMs };
}

/** Throws and resolves a punch, returning the time after resolution. */
function hit(m: Match, t: number, p: Punch = upper, slot: 0 | 1 = 0): number {
  m.punch(slot, p, t, t);
  m.tick(t + DONE);
  return t + DONE;
}

function events(m: Match, e: MatchEvent['e']): MatchEvent[] {
  return m.drain().filter((x) => x.e === e);
}

describe('match flow', () => {
  it('starts round 1 after the countdown', () => {
    const { m } = started();
    expect(m.phase).toBe('round');
    expect(m.round).toBe(1);
    expect(events(m, 'roundStart')).toHaveLength(1);
  });

  it('rejects punches outside a round', () => {
    const m = new Match();
    m.start(0);
    expect(m.punch(0, jab, 10, 10)).toBe(false);
  });

  it('applies damage when the punch arrives, not when it is thrown', () => {
    const { m, t } = started();
    m.punch(0, upper, t, t);
    const arrives = RULES.travelMs.uppercut + RULES.duelTravelMs;
    expect(m.drain().find((e) => e.e === 'throw')).toMatchObject({ slot: 0, ms: arrives });
    m.tick(t + arrives);
    expect(m.fighters[1].hp).toBe(100);
    m.tick(t + arrives + RULES.settleMs);
    expect(m.fighters[1].hp).toBe(100 - UPPER);
  });

  it('runs 3 rounds and decides on HP', () => {
    const { m, t } = started();
    hit(m, t);
    let now = t;
    for (let i = 0; i < 3; i++) {
      now += RULES.roundMs;
      m.tick(now);
      if (i < 2) {
        expect(m.phase).toBe('break');
        now += RULES.breakMs;
        m.tick(now);
        expect(m.round).toBe(i + 2);
      }
    }
    expect(m.phase).toBe('ended');
    expect(m.result).toEqual({ kind: 'decision', winner: 0 });
  });

  it('declares a draw on equal HP and knockdowns', () => {
    const { m, t } = started();
    m.tick(t + RULES.roundMs * 3 + RULES.breakMs * 2 + 10);
    expect(m.result).toEqual({ kind: 'draw', winner: null });
  });

  it('pausing freezes the clock', () => {
    const { m, t } = started();
    m.pause(t + 1000, 'disconnect');
    m.tick(t + 50_000);
    m.resume(t + 50_000);
    m.tick(t + 51_000);
    expect(m.snapshot().clockMs).toBe(RULES.roundMs - 2000);
  });

  it('keeps defense changes made while paused', () => {
    const { m, t } = started();
    m.setBody(1, GUARD, t, t);
    m.pause(t + 500, 'disconnect');
    m.setBody(1, NEUTRAL, t + 5_000, t + 5_000);
    m.resume(t + 10_000);
    m.tick(t + 10_000);
    hit(m, t + 10_400);
    expect(m.fighters[1].hp).toBe(100 - UPPER);
  });

  it('forfeit gives the win to the other player', () => {
    const { m } = started();
    m.forfeit(1);
    expect(m.result).toEqual({ kind: 'forfeit', winner: 0 });
  });
});

describe('what you see is what you get', () => {
  const bot = () => started([{}, { bot: true }]);
  const lands = (m: Match) => m.drain().filter((e): e is LandEvent => e.e === 'land');

  it('the same punch at the same open target lands every single time', () => {
    const { m, t } = bot();
    m.fighters[1].hp = 1e6;
    for (let i = 0; i < 200; i++) {
      m.fighters[0].stamina = 100;
      m.punch(0, upper, t + i * 100, t + i * 100);
    }
    m.tick(t + 21_000);
    const l = lands(m);
    expect(l).toHaveLength(200);
    expect(new Set(l.map((e) => `${e.outcome} ${e.damage}`))).toEqual(new Set([`hit ${UPPER}`]));
  });

  it('a bot cannot block or dodge after the punch was thrown', () => {
    const { m, t } = bot();
    m.punch(0, upper, t + 500, t + 500);
    m.setBody(1, { x: 1, y: 0, guard: 'high' }, t + 510, t + 510);
    m.tick(t + 1500);
    expect(lands(m)[0]).toMatchObject({ outcome: 'hit' });
  });

  it('a guard or slip the attacker could see works', () => {
    const { m, t } = bot();
    m.setBody(1, GUARD, t, t);
    hit(m, t + 300);
    m.setBody(1, { x: 0.6, y: 0, guard: 'none' }, t + 1000, t + 1000);
    hit(m, t + 1300);
    hit(m, t + 2300, { ...upper, target: 'body' });
    expect(lands(m).map((e) => [e.outcome, e.miss])).toEqual([['block', undefined], ['dodge', 'slip'], ['dodge', 'slip']]);
  });

  it('a camera player dodges by moving away from where the punch was aimed', () => {
    const { m, t } = started([{ bot: true }, {}]);
    const cross: Punch = { type: 'cross', hand: 'right', target: 'head' };
    // The punch locks on 400 ms before it lands; the head moves 250 ms before.
    m.punch(0, cross, t + 1000, t + 1000, { ms: 200, lockMs: 400 });
    m.setBody(1, { x: 0.45, y: 0, guard: 'none' }, t + 1010, t + 1010);
    m.tick(t + 1400);
    // Holding that position does not dodge the next one.
    m.punch(0, cross, t + 2000, t + 2000, { ms: 200, lockMs: 400 });
    m.tick(t + 2600);
    expect(lands(m).map((e) => e.outcome)).toEqual(['dodge', 'hit']);
  });

  it('dodging opens a counter that hits half as hard again, once', () => {
    const { m, t } = started([{ bot: true }, {}]);
    m.punch(0, jab, t + 1000, t + 1000, { ms: 200, lockMs: 400 });
    m.setBody(1, { x: 0.5, y: 0, guard: 'none' }, t + 1050, t + 1050);
    m.tick(t + 1400);
    expect(m.snapshot().fighters[1].counterMs).toBeGreaterThan(0);
    m.fighters[0].opts.bot = true;
    m.punch(1, upper, t + 1450, t + 1450);
    m.punch(1, upper, t + 1500, t + 1500);
    m.tick(t + 2500);
    expect(lands(m).slice(1).map((e) => [e.counter, e.damage])).toEqual([[true, 12.7], [false, UPPER]]);
  });

  it('a heavy head shot leaves the fighter open', () => {
    const { m, t } = bot();
    m.setBody(1, GUARD, t + 300, t + 300);
    m.punch(0, upper, t + 100, t + 100);
    m.tick(t + 400);
    expect(m.isOpen(1, t + 400)).toBe(true);
    hit(m, t + 500);
    expect(lands(m).map((e) => [e.outcome, e.stagger])).toEqual([['hit', true], ['hit', true]]);
  });
});

describe('stamina', () => {
  it('charges punch cost even on a miss', () => {
    const { m, t } = started();
    m.punch(0, upper, t, t);
    expect(m.fighters[0].stamina).toBe(RULES.maxStamina - RULES.punchCost.uppercut);
  });

  it('never refuses a punch, only weakens it', () => {
    const { m, t } = started([{}, { bot: true }]);
    m.fighters[0].stamina = 0;
    m.fighters[0].exhausted = true;
    for (let i = 0; i < 20; i++) expect(m.punch(0, upper, t + i * 50, t + i * 50)).toBe(true);
    m.tick(t + 2000);
    const l = m.drain().filter((e): e is LandEvent => e.e === 'land');
    expect(l).toHaveLength(20);
    expect(l.every((e) => e.outcome === 'hit' && e.damage < UPPER)).toBe(true);
  });

  it('body shots drain the defender, blocking drains it and can break the guard', () => {
    const { m, t } = started([{}, { bot: true }]);
    hit(m, t, { ...upper, target: 'body' });
    expect(m.fighters[1].stamina).toBeLessThan(RULES.maxStamina);
    m.setBody(1, GUARD, t + 700, t + 700);
    m.fighters[1].stamina = 3;
    const now = hit(m, t + 1000);
    const land = m.drain().filter((e): e is LandEvent => e.e === 'land').at(-1)!;
    expect(land).toMatchObject({ outcome: 'block', broke: true });
    expect(m.snapshot().fighters[1].guardBroken).toBe(true);
    hit(m, now);
    expect(m.drain().find((e) => e.e === 'land')).toMatchObject({ outcome: 'hit' });
  });

  it('comes back while boxing, faster at rest, slower in guard', () => {
    const rate = (guard: Body['guard'], idle: boolean) => {
      const { m, t } = started();
      m.fighters[0].stamina = 40;
      m.setBody(0, { ...NEUTRAL, guard }, t, t);
      m.fighters[0].lastPunchAt = idle ? t - 5_000 : t;
      m.tick(t + 500);
      return (m.fighters[0].stamina - 40) * 2;
    };
    expect(rate('none', false)).toBeCloseTo(RULES.recoverPerSec);
    expect(rate('none', true)).toBeCloseTo(RULES.restRecoverPerSec);
    expect(rate('high', true)).toBeCloseTo(RULES.guardRecoverPerSec);
  });
});

describe('knockdowns', () => {
  function knock(m: Match, t: number): number {
    m.fighters[1].hp = 5;
    return hit(m, t);
  }

  it('HP 0 knocks down, counts, and KOs at 10', () => {
    const { m, t } = started();
    let now = knock(m, t);
    expect(m.fighters[1].status).toBe('down');
    expect(events(m, 'knockdown')).toHaveLength(1);
    now += 9_900;
    m.tick(now);
    expect(m.snapshot().fighters[1].count).toBe(10);
    m.tick(now + 200);
    expect(m.result).toEqual({ kind: 'ko', winner: 0 });
  });

  it('holding guard 2 s beats the first count and restores health and stamina', () => {
    const { m, t } = started();
    let now = knock(m, t);
    m.setBody(1, GUARD, now, now);
    m.tick(now + 1000);
    m.tick(now + 2000);
    expect(m.fighters[1].status).toBe('gettingUp');
    expect(m.fighters[1].hp).toBe(RULES.getUpRestoreHp[0]);
    expect(m.fighters[1].stamina).toBe(RULES.getUpStamina);
    now += 2000;
    m.setBody(1, NEUTRAL, now, now);
    hit(m, now, jab);
    now += RULES.getUpAnimMs + 10;
    m.tick(now);
    expect(m.fighters[1].status).toBe('up');
    hit(m, now, jab);
    expect(m.fighters[1].hp).toBe(RULES.getUpRestoreHp[0]);
    hit(m, now + RULES.protectAfterGetUpMs, jab);
    expect(m.fighters[1].hp).toBe(RULES.getUpRestoreHp[0] - RULES.damage.jab);
  });

  it('the second knockdown needs 3.5 s; the third is a TKO', () => {
    const { m, t } = started();
    let now = t;
    for (let k = 1; k <= 2; k++) {
      now = knock(m, now);
      m.setBody(1, GUARD, now, now);
      const need = RULES.getUpHoldMs[k - 1];
      m.tick(now + need - 100);
      expect(m.fighters[1].status).toBe('down');
      m.tick(now + need);
      expect(m.fighters[1].hp).toBe(RULES.getUpRestoreHp[k - 1]);
      m.setBody(1, NEUTRAL, now + need, now + need);
      now += need + RULES.getUpAnimMs + RULES.protectAfterGetUpMs + 100;
      m.tick(now);
      m.fighters[0].stamina = 100;
    }
    knock(m, now);
    expect(m.result).toEqual({ kind: 'tko', winner: 0 });
  });

  it('round clock stops during a count', () => {
    const { m, t } = started();
    const now = knock(m, t);
    const before = m.snapshot().clockMs;
    m.tick(now + 5000);
    expect(m.snapshot().clockMs).toBe(before);
  });
});

describe('a punch that says where the fist went', () => {
  const at = (x: number, y = 0) => ({ x, y, guard: 'none' as const });
  const high: Punch = { ...jab, target: 'head' };
  const outcome = (m: Match) => events(m, 'land').at(-1) as LandEvent;

  it('meets a bot whose slipped head it goes at, and misses at the old spot', () => {
    for (const [off, want] of [[{ x: 0, y: 0 }, 'hit'], [{ x: -0.75, y: 0 }, 'dodge']] as const) {
      const m = new Match([{}, { bot: true }]);
      m.start(0);
      m.tick(RULES.countdownMs);
      const t = RULES.countdownMs + 1000;
      m.setBody(1, at(0.75), t - 500, t - 500);
      m.punch(0, { ...high, off }, t, t);
      m.tick(t + 1000);
      expect(outcome(m).outcome).toBe(want);
    }
  });

  it('is still dodged by a person who moves after it was thrown', () => {
    for (const [move, want] of [[0, 'hit'], [0.6, 'dodge']] as const) {
      const m = new Match();
      m.start(0);
      m.tick(RULES.countdownMs);
      const t = RULES.countdownMs + 1000;
      m.setBody(1, at(0.5), t - 500, t - 500);
      m.punch(0, { ...high, off: { x: 0, y: 0 } }, t, t);
      m.setBody(1, at(0.5 + move), t + 200, t + 200);
      m.tick(t + 1000);
      expect(outcome(m).outcome).toBe(want);
    }
  });

  it('keeps nonsense from the network in range', () => {
    expect(decodeOff({ x: 1e9, y: 'a' })).toEqual({ off: { x: 3, y: 0 } });
    expect(decodeOff(null)).toEqual({});
    expect(decodeOff('x')).toEqual({});
    expect(decodeSwing([9, -0.456, 1e9])).toEqual({ swing: [3, -0.46, 40] });
    for (const bad of [null, 'x', [1, 2], [1, NaN, 3], [1, 'a', 3]]) expect(decodeSwing(bad)).toEqual({});
  });
});
