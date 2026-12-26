import { describe, expect, it } from 'vitest';
import { Bot } from '../client/src/practice/bot.ts';
import { STYLES } from '../client/src/practice/styles.ts';
import { Match } from '../shared/match.ts';
import { FIGHTER_IDS } from '../shared/roster.ts';
import { RULES, punchKind } from '../shared/rules.ts';
import type { LandEvent, MatchEvent, Punch } from '../shared/types.ts';
import { fight, HUMANS, mulberry } from '../scripts/sim-fights.ts';

const DT = 16;

/** Runs a round against a player who only stands there, or does what `act` says. */
function round(id: (typeof FIGHTER_IDS)[number], ms: number, act: (m: Match, t: number, bot: Bot) => void = () => {}) {
  const m = new Match([{}, Bot.options(id, 'normal')]);
  const bot = new Bot(m, 1, id, 'normal', mulberry(5));
  const windups: { t: number; ms: number; punch: Punch }[] = [];
  const events: { t: number; e: MatchEvent }[] = [];
  let t = 0;
  bot.onWindup = (w) => windups.push({ t, ...w });
  m.start(0);
  for (; t < RULES.countdownMs + ms; t += DT) {
    m.tick(t);
    m.fighters[0].hp = m.fighters[1].hp = 100;
    bot.update(t);
    act(m, t, bot);
    for (const e of m.drain()) {
      bot.event(e, t);
      events.push({ t, e });
    }
  }
  return { windups, events };
}

describe('bots', () => {
  it('every punch is announced by a wind-up long enough to react to, and lands when it said', () => {
    for (const id of FIGHTER_IDS) {
      const { windups, events } = round(id, 40_000);
      const throws = events.filter((x) => x.e.e === 'throw');
      expect(throws.length, id).toBeGreaterThan(8);
      for (const { t, e } of throws) {
        const w = windups.filter((x) => x.t <= t).at(-1)!;
        expect(w.punch, id).toEqual((e as { punch: Punch }).punch);
        expect(w.ms, id).toBeGreaterThan(330);
        expect(Math.abs(w.t + w.ms - (t + (e as { ms: number }).ms)), id).toBeLessThan(2 * DT);
      }
    }
  });

  it('box differently: no two share their punches and defenses', () => {
    const print = (id: (typeof FIGHTER_IDS)[number]) => {
      const n: Record<string, number> = {};
      const { events } = round(id, 50_000, (m, t) => {
        if (t % 160 === 0) {
          const b = m.bodyOf(1);
          const k = b.guard !== 'none' ? b.guard : Math.abs(b.x) > 0.4 ? 'slip' : b.y > 0.35 ? 'duck' : 'open';
          n[k] = (n[k] ?? 0) + 1;
        }
      });
      for (const { e } of events) if (e.e === 'throw') n[`${punchKind(e.punch.type)}-${e.punch.target}`] = (n[`${punchKind(e.punch.type)}-${e.punch.target}`] ?? 0) + 4;
      const sum = Object.values(n).reduce((a, b) => a + b, 0);
      return Object.fromEntries(Object.entries(n).map(([k, v]) => [k, v / sum]));
    };
    const prints = FIGHTER_IDS.map(print);
    for (let i = 0; i < prints.length; i++) for (let j = 0; j < i; j++) {
      const keys = new Set([...Object.keys(prints[i]), ...Object.keys(prints[j])]);
      const d = [...keys].reduce((s, k) => s + Math.abs((prints[i][k] ?? 0) - (prints[j][k] ?? 0)), 0) / 2;
      expect(d, `${FIGHTER_IDS[i]} and ${FIGHTER_IDS[j]}`).toBeGreaterThan(0.12);
    }
  });

  it('learn: the same shot over and over gets covered, which opens the other level', () => {
    let last = -1e9;
    const { events } = round('cutler', 30_000, (m, t) => {
      if (m.phase !== 'round' || t - last < 420) return;
      last = t;
      m.punch(0, { type: 'cross', hand: 'right', target: 'head' }, t, t);
    });
    const mine = events.map((x) => x.e).filter((e): e is LandEvent => e.e === 'land' && e.attacker === 0);
    const share = (o: string) => mine.filter((e) => e.outcome === o).length / mine.length;
    expect(share('block')).toBeGreaterThan(0.2);
    expect(share('hit')).toBeGreaterThan(0.2);
  });

  it('a solid shot during the wind-up stops the punch', () => {
    let cancelled = 0, answered = 0, windup = -1;
    round('moretti', 60_000, (m, t, bot) => {
      bot.onCancel = () => cancelled++;
      bot.onWindup = () => (windup = t);
      if (windup < 0 || t < windup + 100) return;
      windup = -1;
      answered++;
      m.punch(0, { type: 'cross', hand: 'right', target: 'head' }, t, t);
    });
    expect(answered).toBeGreaterThan(5);
    expect(cancelled / answered).toBeGreaterThan(0.7);
  });

  it('difficulty makes sense: flailing beats no champion, reading the opponent does', () => {
    const wins = (man: number, id: 'okafor' | 'moretti', level: 'easy' | 'normal' | 'hard') => Array.from({ length: 10 }, (_, i) => fight(id, level, HUMANS[man], 50 + i)).filter((f) => f.winner === 0).length;
    expect(wins(0, 'moretti', 'easy')).toBeGreaterThanOrEqual(9);
    expect(wins(0, 'okafor', 'normal')).toBeLessThanOrEqual(3);
    expect(wins(2, 'okafor', 'normal')).toBeGreaterThanOrEqual(7);
    expect(wins(0, 'okafor', 'hard')).toBe(0);
  }, 60_000);

  it('every style is complete', () => {
    for (const id of FIGHTER_IDS) {
      const s = STYLES[id];
      expect(s.combos.every(([w, c]) => w > 0 && c.split(' ').every((x) => /^[jchHuU]\.?$/.test(x))), id).toBe(true);
    }
  });
});
