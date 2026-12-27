// Plays every bot against simple stand-ins for a human, to balance damage, stamina and bot styles.
// Usage: npx tsx scripts/sim-fights.ts [fights per cell]
import { covers, evades } from '../shared/hit.ts';
import { Match } from '../shared/match.ts';
import { FIGHTER_IDS, type FighterId } from '../shared/roster.ts';
import { RULES } from '../shared/rules.ts';
import { NEUTRAL, type Body, type LandEvent, type Punch, type PunchType } from '../shared/types.ts';
import { Bot, type Windup } from '../client/src/practice/bot.ts';
import type { Level } from '../client/src/practice/styles.ts';

export interface Human {
  name: string;
  /** Punches per second while the target is open, and chance to look before punching. */
  rate: number;
  reads: number;
  /** Chance to dodge the right way in time, or else to crouch behind the guard. */
  dodge: number;
  guard: number;
}

/** From seeing a punch until both hands count as home again (tracking/arm-look.ts). */
const ARM_OUT_MS = 360;

export const HUMANS: Human[] = [
  { name: 'flails', rate: 2.2, reads: 0.1, dodge: 0.08, guard: 0.1 },
  { name: 'casual', rate: 1.3, reads: 0.5, dodge: 0.3, guard: 0.3 },
  { name: 'good', rate: 1.5, reads: 0.85, dodge: 0.55, guard: 0.3 },
];

export function mulberry(a: number): () => number {
  return () => {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function fight(id: FighterId, level: Level, man: Human, seed: number) {
  const rnd = mulberry(seed);
  const m = new Match([{}, Bot.options(id, level)]);
  const bot = new Bot(m, 1, id, level, rnd);
  // Assigned in a callback, which the compiler cannot follow.
  let w = null as (Windup & { lands: number; plan: 'dodge' | 'guard' | 'none' }) | null;
  let next = 0, out = -Infinity;
  const stat = { thrown: 0, landed: 0, taken: 0, thrownAt: 0, dodged: 0, downs: [0, 0] };
  bot.onWindup = (x) => {
    const r = rnd();
    w = { ...x, lands: t + x.ms, plan: r < man.dodge ? 'dodge' : r < man.dodge + man.guard ? 'guard' : 'none' };
  };
  const TYPES: PunchType[] = ['jab', 'jab', 'cross', 'leftHook', 'rightHook', 'rightUppercut'];
  let t = 0;
  m.start(0);
  for (; t < 400_000 && !m.ended; t += 16) {
    m.tick(t);
    bot.update(t);
    // Hands that are not out are home, and home is a guard.
    const home = t - out > ARM_OUT_MS ? ('high' as const) : ('none' as const);
    let me: Body = { ...NEUTRAL, guard: home };
    if (m.fighters[0].status === 'down') me.guard = rnd() < 0.98 ? 'high' : 'none';
    else if (w) {
      const left = w.lands - t;
      if (left < -100) w = null;
      else if (left < 260 && w.plan === 'dodge') {
        const k = Math.min(1, (260 - left) / 180);
        const hook = w.punch.type.endsWith('Hook'), body = w.punch.target === 'body';
        me = hook && body ? { x: 0, y: 0.5, guard: 'full' } : { x: hook ? 0 : 0.7 * k, y: hook ? 0.7 * k : 0, guard: home };
      } else if (left < 200 && w.plan === 'guard' && home === 'high') me.guard = w.punch.target === 'body' && rnd() < man.reads ? 'full' : 'high';
    }
    m.setBody(0, me, t, t);
    if (m.phase === 'round' && t >= next && (!w || w.lands - t > 350)) {
      const type = TYPES[Math.floor(rnd() * TYPES.length)];
      const p: Punch = { type, hand: type === 'jab' || type.startsWith('left') ? 'left' : 'right', target: rnd() < 0.75 ? 'head' : 'body' };
      const foe = m.bodyOf(1);
      if (rnd() < man.reads && covers(foe.guard, p)) p.target = p.target === 'head' ? 'body' : 'head';
      if (!(rnd() < man.reads && evades(p, NEUTRAL, foe))) {
        m.punch(0, p, t, t);
        out = t;
      }
      next = t + (1000 / man.rate) * (0.6 + rnd() * 0.8);
    }
    for (const e of m.drain()) {
      bot.event(e, t);
      if (e.e === 'throw') e.slot === 0 ? stat.thrown++ : stat.thrownAt++;
      if (e.e === 'land') count(e);
      if (e.e === 'knockdown') stat.downs[e.slot]++;
    }
  }
  function count(e: LandEvent) {
    if (e.attacker === 0) stat.landed += e.outcome === 'hit' ? 1 : 0;
    else if (e.outcome === 'hit') stat.taken++;
    else if (e.outcome === 'dodge') stat.dodged++;
  }
  return { ...stat, winner: m.result?.winner ?? null, kind: m.result?.kind, secs: t / 1000 };
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('sim-fights.ts')) {
  const n = Number(process.argv[2] ?? 40);
  for (const man of HUMANS) for (const level of ['easy', 'normal', 'hard'] as Level[]) {
    const row = FIGHTER_IDS.map((id, k) => {
      const f = Array.from({ length: n }, (_, i) => fight(id, level, man, 1000 * k + i));
      const avg = (g: (x: (typeof f)[number]) => number) => f.reduce((s, x) => s + g(x), 0) / n;
      return `${id.slice(0, 7).padEnd(7)} ${String(Math.round(100 * avg((x) => (x.winner === 0 ? 1 : 0)))).padStart(3)}% ${avg((x) => x.secs).toFixed(0).padStart(3)}s ${avg((x) => x.landed / x.thrown * 100).toFixed(0)}/${avg((x) => x.taken / Math.max(1, x.thrownAt) * 100).toFixed(0)}`;
    });
    console.log(`${man.name.padEnd(7)} ${level.padEnd(6)} ${row.join(' | ')}`);
  }
  console.log('win rate, fight length, clean punches landed / taken in percent', RULES.roundMs / 1000, 's rounds');
}
