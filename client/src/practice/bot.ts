import { RULES, punchKind } from '../../../shared/rules.ts';
import { ROSTER, type FighterId } from '../../../shared/roster.ts';
import type { Match } from '../../../shared/match.ts';
import { NEUTRAL, other, type Body, type Guard, type LandEvent, type MatchEvent, type Punch, type PunchType, type Slot } from '../../../shared/types.ts';
import { handFor } from '../tracking/names.ts';
import { LEVELS, STYLES, type Combo, type Habit, type Level, type Style } from './styles.ts';

/** From the end of the wind-up to the impact, by kind: the glove is in the air this long. */
const EXTEND_MS = { jab: 170, cross: 200, hook: 230, uppercut: 230 } as const;
/** Between the punches of a combination the wind-up is this much shorter. */
const FOLLOW = 0.62;
const EVADE = { side: 0.75, down: 0.72, inMs: 150, outMs: 220 };

export interface Windup {
  punch: Punch;
  /** Time until the punch lands. */
  ms: number;
}

interface Attack {
  punch: Punch;
  /** When the wind-up began, when the glove leaves, and when it lands. */
  from: number;
  goAt: number;
  landAt: number;
  gone: boolean;
}

interface Move {
  habit: Habit;
  from: number;
  to: number;
}

/**
 * Computer fighter. Everything it does shows before it matters: attacks wind up, guards and slips
 * are held, and it never reacts to a punch that is already on its way. It does learn: hit it
 * at one level a few times and it covers that level, which opens the other.
 */
export class Bot {
  body: Body = NEUTRAL;
  onWindup: (w: Windup) => void = () => {};
  /** The current wind-up was knocked out of it. */
  onCancel: () => void = () => {};
  private style: Style;
  private lv: (typeof LEVELS)[Level];
  private queue: Punch[] = [];
  private attack: Attack | null = null;
  private move: Move | null = null;
  private next = 0;
  private cover: { guard: Guard; until: number } = { guard: 'none', until: 0 };
  private taken: { at: number; target: Punch['target'] }[] = [];
  private getUpAt = 0;
  private phase = Math.random() * 10;

  constructor(private match: Match, private slot: Slot, readonly fighter: FighterId, level: Level = 'normal', private rand: () => number = Math.random) {
    this.style = STYLES[fighter];
    this.lv = LEVELS[level];
  }

  static options(fighter: FighterId, level: Level) {
    return { bot: true, power: STYLES[fighter].power * LEVELS[level].power, frailty: STYLES[fighter].frailty * LEVELS[level].frailty };
  }

  private between(a: number, b: number): number {
    return a + this.rand() * (b - a);
  }

  private pick<T>(xs: [number, T][]): T {
    let r = this.rand() * xs.reduce((n, [w]) => n + w, 0);
    for (const [w, x] of xs) if ((r -= w) < 0) return x;
    return xs[xs.length - 1][1];
  }

  update(now: number): void {
    const me = this.match.fighters[this.slot];
    if (me.status === 'down') {
      if (!this.getUpAt) this.getUpAt = now + this.between(1500, 4500);
      this.stop();
      this.body = { ...NEUTRAL, guard: now > this.getUpAt ? 'high' : 'none' };
    } else {
      this.getUpAt = 0;
      const open = this.match.isOpen(this.slot, now);
      if (open) this.stop();
      else if (this.match.phase === 'round' && me.status === 'up') this.think(now);
      else this.stop();
      this.body = this.pose(now, open);
    }
    this.match.setBody(this.slot, this.body, now, now);
  }

  /** What just happened, to learn from and answer. */
  event(ev: MatchEvent, now: number): void {
    if (ev.e !== 'land') return;
    if (ev.attacker === this.slot) return;
    if (ev.outcome === 'hit') this.hurt(ev, now);
    // A punch into the air or onto the gloves leaves the player open.
    const chance = this.style.counters * this.lv.counters * (ev.outcome === 'dodge' ? 1 : ev.outcome === 'block' ? 0.4 : 0);
    if (!this.attack && this.rand() < chance) {
      this.move = null;
      this.start(this.parse(this.rand() < 0.5 ? 'c' : 'h'), now, 0.75);
    }
  }

  private hurt(ev: LandEvent, now: number): void {
    this.taken = this.taken.filter((t) => now - t.at < 2_000);
    this.taken.push({ at: now, target: ev.punch.target });
    if (this.taken.filter((t) => t.target === ev.punch.target).length >= this.style.learns) {
      this.cover = { guard: ev.punch.target === 'head' ? 'high' : 'low', until: now + this.between(900, 1800) };
      this.taken = [];
      this.move = null;
    }
    // A solid shot stops a punch that has not left yet.
    if (this.attack && !this.attack.gone && punchKind(ev.punch.type) !== 'jab') {
      this.stop();
      this.next = now + this.between(400, 900);
    }
  }

  private stop(): void {
    if (this.attack && !this.attack.gone) this.onCancel();
    this.attack = null;
    this.queue = [];
    this.move = null;
  }

  private think(now: number): void {
    const a = this.attack;
    if (a) {
      if (!a.gone && now >= a.goAt) {
        a.gone = true;
        const lockMs = Math.min(this.lv.lock, a.landAt - a.from);
        this.match.punch(this.slot, a.punch, a.goAt, now, { ms: a.landAt - a.goAt, lockMs });
      }
      if (now < a.landAt + 60) return;
      this.attack = null;
      const n = this.queue.shift();
      if (n) return this.throw(n, now, FOLLOW);
      this.next = now + this.between(...this.style.pace) * 1000 * this.lv.pace;
      return;
    }
    if (this.move && now >= this.move.to) this.move = null;
    if (now >= this.next && !this.move && now >= this.cover.until) {
      if (!this.next) this.next = now + this.between(600, 1400);
      else this.start(this.parse(this.pick(this.style.combos)), now, 1);
      return;
    }
    if (!this.move && now >= this.cover.until && now < this.next - 500 && this.rand() < 0.04) {
      if (this.rand() < this.style.open) this.move = null;
      else {
        const habit = this.pick(this.style.habits);
        const ms = habit === 'high' || habit === 'low' ? this.between(700, 1700) : habit === 'weave' ? 1100 : this.between(480, 750);
        this.move = { habit, from: now, to: Math.min(now + ms, Math.max(now + 450, this.next)) };
      }
    }
  }

  private start(punches: Punch[], now: number, scale: number): void {
    const [first, ...rest] = punches;
    this.queue = rest;
    this.throw(first, now, scale);
  }

  private throw(punch: Punch, now: number, scale: number): void {
    // Gloves in front of the face leave the ribs open, and everybody in this sport knows it.
    if (punch.target === 'head' && this.match.bodyOf(this.target).guard === 'high' && this.rand() < this.lv.under) punch = { ...punch, target: 'body' };
    const kind = punchKind(punch.type);
    const tired = this.match.fighters[this.slot].stamina < RULES.gassedBelow ? 1.3 : 1;
    const goAt = now + this.style.windup[kind] * this.lv.windup * scale * tired * this.between(0.92, 1.12);
    this.attack = { punch, from: now, goAt, landAt: goAt + EXTEND_MS[kind], gone: false };
    this.onWindup({ punch, ms: this.attack.landAt - now });
  }

  private parse(combo: Combo): Punch[] {
    const { stance } = ROSTER[this.fighter];
    const lead = stance === 'orthodox' ? 'left' : 'right', rear = stance === 'orthodox' ? 'right' : 'left';
    const type: Record<string, PunchType> = { j: 'jab', c: 'cross', h: `${lead}Hook`, H: `${rear}Hook`, u: `${lead}Uppercut`, U: `${rear}Uppercut` };
    return combo.split(' ').map((s) => ({ type: type[s[0]], hand: handFor(type[s[0]], stance), target: s.endsWith('.') ? 'body' : 'head' }));
  }

  private pose(now: number, open: boolean): Body {
    const s = this.style.sway * (open ? 0.4 : 1);
    const t = now / 1000 + this.phase;
    const b: Body = { x: Math.sin(t * 1.9) * s + Math.sin(t * 3.1) * s * 0.4, y: Math.abs(Math.sin(t * 2.3)) * s * 0.6, guard: 'none' };
    if (open) return b;
    if (now < this.cover.until && !this.attack) b.guard = this.cover.guard;
    const m = this.move;
    if (!m || this.attack) return b;
    if (m.habit === 'high' || m.habit === 'low') b.guard = m.habit;
    else {
      const k = Math.min(1, (now - m.from) / EVADE.inMs, Math.max(0, (m.to - now) / EVADE.outMs));
      const e = k * k * (3 - 2 * k);
      if (m.habit === 'duck') b.y += e * EVADE.down;
      else if (m.habit === 'weave') {
        const u = ((now - m.from) / (m.to - m.from)) * Math.PI * 2;
        b.x += Math.sin(u) * 0.6 * e;
        b.y += Math.abs(Math.sin(u)) * 0.45 * e;
      } else b.x += (m.habit === 'slipLeft' ? 1 : -1) * e * EVADE.side;
    }
    return b;
  }

  /** The other fighter's slot, for callers that hold only the bot. */
  get target(): Slot {
    return other(this.slot);
  }
}
