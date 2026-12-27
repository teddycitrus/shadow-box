import { bodyAt, coveredDuring, covers, evadedDuring, evades, rawDamage, round1, zoneFor, type BodySample } from './hit.ts';
import { RULES, punchKind } from './rules.ts';
import {
  NEUTRAL, other,
  type Body, type FighterSnapshot, type FighterStatus, type LandEvent, type MatchEvent, type MatchResult,
  type MatchSnapshot, type Miss, type Phase, type Punch, type Slot,
} from './types.ts';

export interface FighterOptions {
  /** Judged by what was on the attacker's screen when the punch was thrown, not by where it is when it lands. */
  bot?: boolean;
  /** Multipliers for damage dealt and taken. */
  power?: number;
  frailty?: number;
}

export interface PunchOptions {
  /** Time from `at` to the impact; the rules' travel time when left out. */
  ms?: number;
  /** How long before the impact the punch stops following the defender's head; the whole travel when left out. */
  lockMs?: number;
}

interface Fighter {
  opts: FighterOptions;
  hp: number;
  stamina: number;
  exhausted: boolean;
  knockdowns: number;
  status: FighterStatus;
  downAt: number;
  count: number;
  guardStart: number | null;
  getUpAt: number;
  protectedUntil: number;
  lastPunchAt: number;
  staggeredUntil: number;
  brokenUntil: number;
  counterUntil: number;
  body: BodySample[];
}

interface Pending {
  attacker: Slot;
  punch: Punch;
  impactAt: number;
  lockAt: number;
  gassed: boolean;
  resolveAt: number;
  /** Set at once against a bot (see FighterOptions.bot). */
  seen: { miss: Miss | null; covered: boolean } | null;
}

/** Returned by drain() when there is nothing new, so idle ticks allocate nothing. Never mutated. */
const NO_EVENTS: MatchEvent[] = [];

function newFighter(opts: FighterOptions = {}): Fighter {
  return {
    opts, hp: RULES.maxHp, stamina: RULES.maxStamina, exhausted: false, knockdowns: 0, status: 'up',
    downAt: 0, count: 0, guardStart: null, getUpAt: 0, protectedUntil: 0, lastPunchAt: -Infinity,
    staggeredUntil: -Infinity, brokenUntil: -Infinity, counterUntil: -Infinity,
    body: [{ at: -Infinity, body: NEUTRAL }],
  };
}

/**
 * Authoritative match simulation. Pure apart from the timestamps passed in, so the server
 * and the local practice mode run the exact same rules. Inputs use the caller's clock; the
 * match converts them to an internal game clock that stops while paused.
 */
export class Match {
  phase: Phase = 'lobby';
  round = 0;
  paused = false;
  result: MatchResult | null = null;
  readonly fighters: [Fighter, Fighter];
  private clock = 0;
  private game = 0;
  private pausedTotal = 0;
  private pausedAt = 0;
  private pending: Pending[] = [];
  private events: MatchEvent[] = [];

  constructor(opts: [FighterOptions?, FighterOptions?] = []) {
    this.fighters = [newFighter(opts[0]), newFighter(opts[1])];
  }

  get ended(): boolean {
    return this.phase === 'ended';
  }

  private g(now: number): number {
    return now - this.pausedTotal;
  }

  start(now: number): void {
    if (this.phase !== 'lobby') return;
    this.game = this.g(now);
    this.phase = 'countdown';
    this.clock = RULES.countdownMs;
  }

  pause(now: number, reason: string): void {
    if (this.paused || this.phase === 'ended') return;
    this.tick(now);
    this.paused = true;
    this.pausedAt = now;
    this.events.push({ e: 'paused', reason });
  }

  resume(now: number): void {
    if (!this.paused) return;
    this.pausedTotal += now - this.pausedAt;
    this.paused = false;
    this.events.push({ e: 'resumed' });
  }

  forfeit(loser: Slot): void {
    this.end({ kind: 'forfeit', winner: other(loser) });
  }

  bodyOf(slot: Slot): Body {
    return this.fighters[slot].body.at(-1)!.body;
  }

  /** True while a heavy hit or a broken guard leaves the fighter open. */
  isOpen(slot: Slot, now: number): boolean {
    const f = this.fighters[slot], g = this.g(now);
    return g < f.staggeredUntil || g < f.brokenUntil;
  }

  setBody(slot: Slot, body: Body, at: number, now: number): void {
    const f = this.fighters[slot];
    // While paused, game time is frozen at the pause, so record the change there; dropping it
    // would leave a stale guard in effect after the resume.
    const g = this.g(this.paused ? this.pausedAt : now);
    const last = f.body.at(-1)!;
    const t = Math.max(last.at, Math.min(this.g(at), g));
    const up = (b: Body) => b.guard === 'high' || b.guard === 'full';
    if (!up(body)) f.guardStart = null;
    else if (!up(last.body)) f.guardStart = t;
    f.body.push({ at: t, body: { ...body } });
    let keep = 0;
    while (keep < f.body.length - 1 && f.body[keep + 1].at < g - 2_000) keep++;
    if (keep > 0) f.body.splice(0, keep);
  }

  canPunch(slot: Slot): boolean {
    return !this.paused && this.phase === 'round' && this.fighters[slot].status === 'up';
  }

  /** Throws a punch seen at `at`. Returns false outside a round or while down; tired fighters always throw. */
  punch(slot: Slot, punch: Punch, at: number, now: number, opts: PunchOptions = {}): boolean {
    this.tick(now);
    if (!this.canPunch(slot)) return false;
    const f = this.fighters[slot], d = this.fighters[other(slot)];
    const g = this.g(now);
    const t0 = Math.max(g - RULES.maxPunchAgeMs, Math.min(this.g(at), g));
    const kind = punchKind(punch.type);
    const gassed = f.stamina < RULES.gassedBelow;
    f.stamina = Math.max(0, f.stamina - RULES.punchCost[kind]);
    if (f.stamina === 0) f.exhausted = true;
    f.lastPunchAt = g;
    const ms = opts.ms ?? RULES.travelMs[kind] + (d.opts.bot || f.opts.bot ? 0 : RULES.duelTravelMs);
    const impactAt = t0 + ms;
    let seen: Pending['seen'] = null;
    if (d.opts.bot) {
      // Judged on the picture the attacker had; a defense only just appearing does not count yet.
      // A tracked fist was already measured against that picture.
      const b1 = bodyAt(d.body, t0 - RULES.seenLagMs), b0 = bodyAt(d.body, t0 - 2 * RULES.seenLagMs);
      const m = punch.off ? evades(punch, { ...NEUTRAL, ...punch.off }, NEUTRAL) : evades(punch, NEUTRAL, b0) && evades(punch, NEUTRAL, b1);
      seen = { miss: m, covered: covers(b1.guard, punch) && covers(b0.guard, punch) };
    }
    this.events.push({ e: 'throw', slot, punch, ms: Math.max(0, impactAt - g) });
    this.pending.push({
      attacker: slot, punch, impactAt, lockAt: impactAt - (opts.lockMs ?? ms), gassed, seen,
      resolveAt: seen ? impactAt : impactAt + RULES.settleMs,
    });
    return true;
  }

  tick(now: number): void {
    if (this.paused || this.phase === 'lobby' || this.phase === 'ended') return;
    const g = this.g(now);
    const dt = Math.max(0, g - this.game);
    this.game = g;

    if (this.pending.length > 1) this.pending.sort((a, b) => a.resolveAt - b.resolveAt);
    while (this.pending.length && this.pending[0].resolveAt <= g && !this.ended) {
      this.resolve(this.pending.shift()!);
    }
    if (this.ended) return;

    this.tickFighter(0, g, dt);
    this.tickFighter(1, g, dt);
    if (this.ended) return;

    const someoneDown = this.fighters[0].status !== 'up' || this.fighters[1].status !== 'up';
    if (this.phase === 'round' && someoneDown) return;
    this.clock -= dt;
    while (this.clock <= 0 && !this.ended) {
      if (this.phase === 'countdown' || this.phase === 'break') {
        this.round++;
        this.phase = 'round';
        this.clock += RULES.roundMs;
        this.events.push({ e: 'roundStart', round: this.round });
      } else {
        this.pending = [];
        this.events.push({ e: 'roundEnd', round: this.round });
        if (this.round >= RULES.rounds) this.end(this.decision());
        else {
          this.phase = 'break';
          this.clock += RULES.breakMs;
        }
      }
    }
  }

  private getUpNeed(f: Fighter): number {
    return RULES.getUpHoldMs[Math.min(Math.max(f.knockdowns, 1), 2) - 1];
  }

  private guardHeld(f: Fighter): number {
    return f.guardStart === null ? 0 : Math.max(0, this.game - Math.max(f.guardStart, f.downAt));
  }

  private tickFighter(slot: Slot, g: number, dt: number): void {
    const f = this.fighters[slot];
    const guard = this.bodyOf(slot).guard !== 'none';
    if (f.status === 'down') {
      const elapsed = g - f.downAt;
      if (elapsed >= RULES.countMax * RULES.countStepMs) {
        this.end({ kind: 'ko', winner: other(slot) });
        return;
      }
      const n = Math.floor(elapsed / RULES.countStepMs) + 1;
      if (n !== f.count) {
        f.count = n;
        this.events.push({ e: 'count', slot, n });
      }
      if (this.guardHeld(f) >= this.getUpNeed(f)) {
        const restore = RULES.getUpRestoreHp[Math.min(f.knockdowns, 2) - 1];
        f.status = 'gettingUp';
        f.getUpAt = g;
        f.hp = restore;
        f.stamina = RULES.getUpStamina;
        f.exhausted = false;
        this.events.push({ e: 'getUp', slot });
      }
      return;
    }
    if (f.status === 'gettingUp') {
      if (g - f.getUpAt >= RULES.getUpAnimMs) {
        f.status = 'up';
        f.protectedUntil = f.getUpAt + RULES.getUpAnimMs + RULES.protectAfterGetUpMs;
      }
      return;
    }
    const resting = g - f.lastPunchAt >= RULES.recoverDelayMs;
    const rate = guard ? RULES.guardRecoverPerSec : resting ? RULES.restRecoverPerSec : RULES.recoverPerSec;
    f.stamina = Math.min(RULES.maxStamina, f.stamina + (rate * dt) / 1000);
    if (f.exhausted && f.stamina >= RULES.exhaustedResumeAt) f.exhausted = false;
  }

  private resolve(p: Pending): void {
    if (this.phase !== 'round') return;
    const a = this.fighters[p.attacker];
    const defSlot = other(p.attacker);
    const d = this.fighters[defSlot];
    const land: LandEvent = {
      e: 'land', attacker: p.attacker, punch: p.punch, zone: zoneFor(p.punch), outcome: 'whiff', damage: 0, stagger: false, counter: false, broke: false,
    };
    this.events.push(land);
    if (d.status !== 'up' || p.impactAt < d.protectedUntil || a.status !== 'up') {
      land.miss = 'down';
      return;
    }
    const open = p.impactAt < d.staggeredUntil || p.impactAt < d.brokenUntil;
    const { dodgeGraceMs, guardGraceMs } = RULES;
    const was = bodyAt(d.body, p.lockAt), off = p.punch.off;
    const aim = off ? { ...was, x: was.x + off.x, y: was.y + off.y } : was;
    const miss = p.seen ? p.seen.miss
      : evadedDuring(p.punch, aim, d.body, p.impactAt - dodgeGraceMs, p.impactAt + dodgeGraceMs);
    if (miss && !open) {
      land.outcome = 'dodge';
      land.miss = miss;
      d.counterUntil = p.impactAt + RULES.counterWindowMs;
      return;
    }
    land.counter = p.impactAt <= a.counterUntil;
    const raw = rawDamage(p.punch, p.gassed, land.counter) * (a.opts.power ?? 1) * (d.opts.frailty ?? 1);
    const covered = !open && (p.seen ? p.seen.covered : coveredDuring(p.punch, d.body, p.impactAt - guardGraceMs, p.impactAt + guardGraceMs));
    if (covered) {
      land.outcome = 'block';
      land.damage = round1(raw * RULES.chipFraction);
      d.stamina = Math.max(0, d.stamina - (RULES.blockCost + raw * RULES.blockStaminaPerDamage) * (bodyAt(d.body, p.impactAt).guard === 'full' ? RULES.fullGuardCost : 1));
      if (d.stamina === 0) {
        d.exhausted = true;
        d.brokenUntil = p.impactAt + RULES.guardBreakMs;
        land.broke = true;
      }
    } else {
      land.outcome = 'hit';
      land.damage = round1(raw);
      a.counterUntil = -Infinity;
      if (p.punch.target === 'body') d.stamina = Math.max(0, d.stamina - raw * RULES.bodyStaminaPerDamage);
      else if (raw >= RULES.staggerMinDamage) {
        land.stagger = true;
        d.staggeredUntil = p.impactAt + RULES.staggerMs;
      }
    }
    d.hp = Math.max(0, round1(d.hp - land.damage));
    if (d.hp <= 0) this.knockdown(defSlot);
  }

  private knockdown(slot: Slot): void {
    const f = this.fighters[slot];
    f.knockdowns++;
    this.events.push({ e: 'knockdown', slot, n: f.knockdowns });
    if (f.knockdowns >= RULES.tkoKnockdowns) {
      this.end({ kind: 'tko', winner: other(slot) });
      return;
    }
    f.status = 'down';
    f.downAt = this.game;
    f.count = 0;
    this.pending = this.pending.filter((p) => p.attacker !== slot);
  }

  private decision(): MatchResult {
    const [a, b] = this.fighters;
    if (a.hp !== b.hp) return { kind: 'decision', winner: a.hp > b.hp ? 0 : 1 };
    if (a.knockdowns !== b.knockdowns) return { kind: 'decision', winner: a.knockdowns < b.knockdowns ? 0 : 1 };
    return { kind: 'draw', winner: null };
  }

  private end(result: MatchResult): void {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.paused = false;
    this.result = result;
    this.pending = [];
    this.events.push({ e: 'matchEnd', result });
  }

  drain(): MatchEvent[] {
    if (!this.events.length) return NO_EVENTS;
    const out = this.events;
    this.events = [];
    return out;
  }

  snapshot(): MatchSnapshot {
    const fs = this.fighters.map((f): FighterSnapshot => {
      return {
        hp: f.hp,
        stamina: Math.round(f.stamina * 10) / 10,
        gassed: f.stamina < RULES.gassedBelow,
        exhausted: f.exhausted,
        knockdowns: f.knockdowns,
        status: f.status,
        count: f.status === 'down' ? f.count : 0,
        getUpProgress: f.status === 'down' ? Math.min(1, this.guardHeld(f) / this.getUpNeed(f)) : 0,
        protectedMs: Math.max(0, f.protectedUntil - this.game),
        guardBroken: this.game < f.brokenUntil,
        counterMs: Math.max(0, f.counterUntil - this.game),
      };
    }) as [FighterSnapshot, FighterSnapshot];
    return { phase: this.phase, paused: this.paused, round: this.round, clockMs: Math.max(0, this.clock), fighters: fs, result: this.result };
  }
}
