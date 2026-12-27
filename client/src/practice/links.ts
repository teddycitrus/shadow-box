import { Match } from '../../../shared/match.ts';
import { FIGHTER_IDS, type FighterId } from '../../../shared/roster.ts';
import type { Body, Punch, Slot, Stance } from '../../../shared/types.ts';
import { noopHandlers, type MatchLink } from '../net/link.ts';
import { Bot } from './bot.ts';
import type { Level } from './styles.ts';

/** Runs a match in the browser against a bot in the blue corner. */
export class PracticeLink implements MatchLink {
  readonly slot: Slot = 0;
  handlers = noopHandlers();
  private match!: Match;
  private bot!: Bot;
  private lastState = 0;

  constructor(readonly opponent: FighterId, readonly level: Level) {
    this.fresh();
    setInterval(() => this.tick(), 1000 / 60);
  }

  private fresh(): void {
    this.match = new Match([{}, Bot.options(this.opponent, this.level)]);
    this.bot = new Bot(this.match, 1, this.opponent, this.level);
    this.bot.onWindup = (w) => this.handlers.windup(1, w.punch, w.ms);
    this.bot.onCancel = () => this.handlers.cancel(1);
  }

  /** Bots judge a punch when it is thrown. */
  launch(): void {}

  punch(p: Punch, at: number): void {
    this.match.punch(0, p, at, performance.now());
    this.flush();
  }

  body(b: Body, at: number): void {
    this.match.setBody(0, b, at, performance.now());
  }

  ready(ready: boolean, calibrated: boolean, stance: Stance, fighter: FighterId): void {
    this.handlers.lobby([
      { connected: true, calibrated, ready, stance, fighter },
      { connected: true, calibrated: true, ready: true, stance: 'orthodox', fighter: this.opponent },
    ], 0);
    if (!ready || !calibrated) return;
    if (this.match.ended) this.fresh();
    if (this.match.phase === 'lobby') this.match.start(performance.now());
  }

  private tick(): void {
    const now = performance.now();
    this.match.tick(now);
    this.bot.update(now);
    this.handlers.body(1, this.bot.body);
    this.flush();
    if (now - this.lastState > 50) {
      this.lastState = now;
      this.handlers.state(this.match.snapshot(), null);
    }
  }

  private flush(): void {
    for (const e of this.match.drain()) {
      this.bot.event(e, performance.now());
      this.handlers.event(e);
    }
  }
}

/** Bot against bot, for the title screen backdrop. A new pair comes in when a match ends. */
export class DemoLink implements MatchLink {
  readonly slot = null;
  handlers = noopHandlers();
  onPair: (a: FighterId, b: FighterId) => void = () => {};
  pair: [FighterId, FighterId] = ['ortega', 'reed'];
  private match!: Match;
  private bots!: [Bot, Bot];
  private endedAt = 0;

  constructor() {
    this.fresh();
    setInterval(() => this.tick(), 1000 / 60);
  }

  private fresh(): void {
    const ids = [...FIGHTER_IDS].sort(() => Math.random() - 0.5);
    this.pair = [ids[0], ids[1]];
    this.endedAt = 0;
    this.match = new Match([Bot.options(ids[0], 'normal'), Bot.options(ids[1], 'normal')]);
    this.bots = [new Bot(this.match, 0, ids[0]), new Bot(this.match, 1, ids[1])];
    this.bots.forEach((b, i) => {
      b.onWindup = (w) => this.handlers.windup(i as Slot, w.punch, w.ms);
      b.onCancel = () => this.handlers.cancel(i as Slot);
    });
    this.match.start(performance.now());
    this.onPair(...this.pair);
  }

  launch(): void {}
  punch(): void {}
  body(): void {}
  ready(): void {}

  private tick(): void {
    const now = performance.now();
    if (this.match.ended) {
      this.endedAt ||= now;
      if (now - this.endedAt > 6_000) this.fresh();
    }
    this.match.tick(now);
    this.bots.forEach((b, i) => {
      b.update(now);
      this.handlers.body(i as Slot, b.body);
    });
    for (const e of this.match.drain()) {
      for (const b of this.bots) b.event(e, now);
      this.handlers.event(e);
    }
    this.handlers.state(this.match.snapshot(), null);
  }
}
