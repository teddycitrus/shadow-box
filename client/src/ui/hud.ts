import { RULES } from '../../../shared/rules.ts';
import type { FighterSnapshot, MatchResult, MatchSnapshot, Slot, Zone } from '../../../shared/types.ts';
import { clockTick } from './announce.ts';
import { h, setText, setWidth } from './dom.ts';

const fmt = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Top bar (HP, stamina, round clock), centre banners, referee count and hit feedback. */
export class Hud {
  readonly root = h('div', { class: 'hud' });
  private bars: { hp: HTMLElement; hpGhost: HTMLElement; st: HTMLElement; stNum: HTMLElement; kd: HTMLElement; box: HTMLElement; name: HTMLElement; lastHp: number }[] = [];
  private names: [string, string];
  private clock = h('div', { class: 'clock' }, '1:00');
  private round = h('div', { class: 'round' }, `Round 1 of ${RULES.rounds}`);
  private pips = h('div', { class: 'pips', 'aria-hidden': 'true' }, ...Array.from({ length: RULES.rounds }, () => h('i')));
  private banner = h('div', { class: 'banner' });
  private count = h('div', { class: 'count' });
  private sub = h('div', { class: 'subline' });
  private caption = h('div', { class: 'caption' });
  private counterFill = h('i');
  private counter = h('div', { class: 'counter' }, h('b', {}, 'Counter'), this.counterFill);
  private zones = h('div', { class: 'zones' });
  private snap: MatchSnapshot | null = null;
  private snapAt = 0;
  private bannerTimer = 0;
  private captionTimer = 0;

  constructor(names: [string, string]) {
    this.names = [...names];
    const side = (i: 0 | 1) => {
      const hp = h('div', { class: 'fill hp' });
      const hpGhost = h('div', { class: 'fill ghost' });
      const st = h('div', { class: 'fill st' });
      const kd = h('span', { class: 'kd' });
      const name = h('span', {}, names[i]);
      const stNum = h('span', { class: 'stnum' }, '100');
      const box = h('div', { class: `side ${i ? 'blue' : 'red'}` },
        h('div', { class: 'plate' },
          h('div', { class: 'bar hpbar' }, hpGhost, hp),
        ),
        h('div', { class: 'name' }, h('span', { class: 'plate-name' }, name), kd),
        h('div', { class: 'strow' },
          h('div', { class: 'bar stbar' }, st),
          h('div', { class: 'stlabel' }, h('span', {}, 'Stamina'), stNum),
        ),
      );
      this.bars.push({ hp, hpGhost, st, stNum, kd, box, name, lastHp: RULES.maxHp });
      return box;
    };
    for (const z of ['head-left', 'head-right', 'body-left', 'body-right'] as Zone[]) this.zones.append(h('i', { 'data-zone': z }));
    this.root.append(
      h('div', { class: 'topbar' }, side(0), h('div', { class: 'center' }, h('div', { class: 'kobadge', 'aria-hidden': 'true' }, 'KO'), this.clock, this.round, this.pips), side(1)),
      this.banner, this.count, this.sub, this.caption, this.counter, this.zones,
    );
  }

  /** Shows how long the counter window stays open, or hides it at 0. */
  setCounter(ms: number): void {
    this.counter.classList.toggle('on', ms > 0);
    if (ms > 0) this.counterFill.style.transform = `scaleX(${Math.min(1, ms / RULES.counterWindowMs).toFixed(2)})`;
  }

  /** True while the match is paused (late joiners learn this from the snapshot). */
  paused = false;

  hideBanner(): void {
    clearTimeout(this.bannerTimer);
    this.banner.classList.remove('on');
  }

  setNames(names: [string, string]): void {
    this.names = [...names];
    this.bars.forEach((b, i) => (b.name.textContent = names[i]));
  }

  setState(s: MatchSnapshot): void {
    this.snap = s;
    this.snapAt = performance.now();
    s.fighters.forEach((f, i) => this.setFighter(i as Slot, f));
    setText(this.round, s.phase === 'break' ? `Round ${s.round + 1} next` : s.phase === 'countdown' ? 'Get ready' : `Round ${Math.max(1, s.round)} of ${RULES.rounds}`);
    [...this.pips.children].forEach((p, i) => p.classList.toggle('on', s.phase !== 'lobby' && i < Math.max(1, s.round)));
    if (s.paused && !this.paused) this.show('Paused', 0);
    else if (!s.paused && this.paused && this.banner.textContent === 'Paused') this.hideBanner();
    this.paused = s.paused;
    const downIdx = s.phase === 'ended' ? -1 : s.fighters.findIndex((f) => f.status === 'down');
    const down = downIdx >= 0 ? s.fighters[downIdx] : undefined;
    const n = down ? String(down.count) : '';
    if (n && n !== this.count.textContent) this.retrigger(this.count, 'slam');
    setText(this.count, n);
    this.count.classList.toggle('on', !!down);
    this.count.classList.toggle('red', downIdx === 0);
    this.count.classList.toggle('blue', downIdx === 1);
  }

  private setFighter(i: Slot, f: FighterSnapshot): void {
    const b = this.bars[i];
    const hp = (f.hp / RULES.maxHp) * 100;
    setWidth(b.hp, `${hp}%`);
    setWidth(b.hpGhost, `${hp}%`);
    if (f.hp < b.lastHp) this.retrigger(b.box, 'hit');
    b.lastHp = f.hp;
    setWidth(b.st, `${(f.stamina / RULES.maxStamina) * 100}%`);
    setText(b.stNum, f.guardBroken ? 'GUARD BROKEN' : f.exhausted ? 'EXHAUSTED' : f.gassed ? 'GASSED' : String(Math.round(f.stamina)));
    b.box.classList.toggle('gassed', f.gassed);
    b.box.classList.toggle('exhausted', f.exhausted || f.guardBroken);
    b.box.classList.toggle('low', hp <= 25);
    setText(b.kd, f.knockdowns ? 'KD '.repeat(f.knockdowns).trim() : '');
    b.kd.classList.toggle('on', f.knockdowns > 0);
  }

  /** Call every frame to run the clock between server updates. */
  tick(): void {
    const s = this.snap;
    if (!s) return;
    const running = !s.paused && s.phase !== 'ended' && s.phase !== 'lobby' && !(s.phase === 'round' && s.fighters.some((f) => f.status !== 'up'));
    const ms = running ? s.clockMs - (performance.now() - this.snapAt) : s.clockMs;
    setText(this.clock, s.phase === 'lobby' ? fmt(RULES.roundMs) : fmt(Math.max(0, ms)));
    this.clock.classList.toggle('low', s.phase === 'round' && ms < 10_000);
    if (this.audible) clockTick(Math.max(0, ms), s.phase);
  }

  /** Set false for the silent title-screen demo. */
  audible = true;

  show(text: string, ms = 1400, kind = ''): void {
    const kids: HTMLElement[] = [h('span', { class: 'bt', 'data-text': text }, text)];
    let side = '';
    if (kind.startsWith('result')) {
      const [r, b] = this.names;
      side = text.startsWith(`${r} `) ? 'red' : text.startsWith(`${b} `) ? 'blue' : 'draw';
      const winner = side === 'red' ? 0 : side === 'blue' ? 1 : -1;
      const ko = / (ko|tko)\b/.test(kind);
      const perfect = winner >= 0 && (ko || / decision\b/.test(kind)) && this.bars[winner].lastHp >= RULES.maxHp;
      const stamp = perfect ? 'Perfect' : ko ? 'K.O.' : '';
      if (stamp) kids.unshift(h('span', { class: 'stamp', 'data-text': stamp, 'aria-hidden': 'true' }, stamp));
    }
    this.banner.replaceChildren(...kids);
    this.banner.className = 'banner';
    void this.banner.offsetWidth;
    this.banner.className = `banner on ${kind} ${side}`.trim();
    clearTimeout(this.bannerTimer);
    if (ms > 0) this.bannerTimer = window.setTimeout(() => this.banner.classList.remove('on'), ms);
  }

  /**
   * Draws all the big lettering once, too faint to see. The first time a browser paints such letters
   * takes it 50 to 80 ms each, which would otherwise be the first second of the fight.
   */
  rehearse(): void {
    const line = (kind: string, text: string) => h('div', { class: `banner on ${kind}` }, h('span', { class: 'bt', 'data-text': text }, text));
    const word = (kind: string) => h('div', { class: 'word' }, h('b', { class: kind }, kind));
    const all = h('div', { class: 'rehearsal', 'aria-hidden': 'true' },
      line('round', 'Round 1'), line('fight', 'Fight!'), line('down', 'Down!'), line('time', 'Time'),
      h('div', { class: 'banner on result ko red' }, h('span', { class: 'stamp', 'data-text': 'K.O.' }, 'K.O.'), h('span', { class: 'bt', 'data-text': 'KO' }, 'KO')),
      h('div', { class: 'count on red' }, '1'), ...['block', 'miss', 'good', 'counter', 'broke'].map(word),
    );
    this.root.append(all);
    setTimeout(() => all.remove(), 2_500);
  }

  setSub(text: string): void {
    setText(this.sub, text);
    this.sub.classList.toggle('on', !!text);
  }

  say(text: string): void {
    this.caption.textContent = text;
    this.caption.classList.add('on');
    clearTimeout(this.captionTimer);
    this.captionTimer = window.setTimeout(() => this.caption.classList.remove('on'), 2600);
  }

  /** Restarts a one-shot CSS animation class. */
  private retrigger(el: HTMLElement, cls: string): void {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  marker(zone: Zone, kind: 'hit' | 'block'): void {
    const el = this.zones.querySelector<HTMLElement>(`[data-zone="${zone}"]`)!;
    el.className = '';
    void el.offsetWidth;
    el.className = kind;
  }
}

export function resultText(r: MatchResult, names: [string, string]): string {
  if (r.winner === null) return 'Draw';
  const how = { ko: 'by knockout', tko: 'by technical knockout', decision: 'on points', forfeit: 'by forfeit', draw: '' }[r.kind];
  const who = names[r.winner];
  return `${who} ${who === 'You' ? 'win' : 'wins'} ${how}`;
}
