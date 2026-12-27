import { FIGHTER_IDS, ROSTER, type FighterId } from '../../../shared/roster.ts';
import type { LobbyPlayer, Slot, Stance } from '../../../shared/types.ts';
import type { Level } from '../practice/styles.ts';
import { WARM_UP } from '../tracking/arms3d.ts';
import { KEY_HELP, type InputSource } from '../tracking/input.ts';
import { button, go, h, setText, setWidth } from './dom.ts';

const LEVEL_NAMES: Record<Level, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
/** The warm-up can be skipped after this long. */
const SKIP_AFTER_MS = 12_000;
const BEATEN_KEY = 'shadowbox:beaten';

/** Opponents beaten in practice, with the hardest level each was beaten on. */
export function beaten(): Partial<Record<FighterId, Level>> {
  try {
    return JSON.parse(localStorage.getItem(BEATEN_KEY) ?? '{}') as Partial<Record<FighterId, Level>>;
  } catch {
    return {};
  }
}

export function markBeaten(id: FighterId, level: Level): void {
  const b = beaten();
  const rank = (l?: Level) => (l ? ['easy', 'normal', 'hard'].indexOf(l) : -1);
  if (rank(level) > rank(b[id])) localStorage.setItem(BEATEN_KEY, JSON.stringify({ ...b, [id]: level }));
}

export function fighterCard(id: FighterId, on: boolean, onPick: (id: FighterId) => void, note = ''): HTMLElement {
  const f = ROSTER[id];
  const el = h('button', { class: `fighter${on ? ' on' : ''}`, type: 'button', 'aria-pressed': String(on), style: `--main:${f.colors.main};--trim:${f.colors.trim}` },
    h('img', { src: `/fighters/${id}.webp`, alt: '', loading: 'lazy', width: '160', height: '200' }),
    h('b', {}, f.short),
    note ? h('span', {}, note) : null,
  );
  el.addEventListener('click', () => onPick(id));
  return el;
}

/** Fighter grid. Calls back with the new choice and redraws itself. */
export function fighterGrid(initial: FighterId, onPick: (id: FighterId) => void, notes: Partial<Record<FighterId, string>> = {}): HTMLElement {
  const el = h('div', { class: 'fighters', role: 'group' });
  const draw = (cur: FighterId) => el.replaceChildren(...FIGHTER_IDS.map((id) => fighterCard(id, id === cur, (x) => {
    draw(x);
    onPick(x);
  }, notes[id])));
  draw(initial);
  return el;
}

/** Opponent and level choice for practice; starting puts the choice in the URL. */
export function practiceSelect(onStart: (vs: FighterId, level: Level) => void): HTMLElement {
  let vs: FighterId = (localStorage.getItem('shadowbox:vs') as FighterId) ?? 'moretti';
  if (!FIGHTER_IDS.includes(vs)) vs = 'moretti';
  let level = (localStorage.getItem('shadowbox:level') as Level) ?? 'easy';
  if (!(level in LEVEL_NAMES)) level = 'easy';
  const won = beaten();
  const notes = Object.fromEntries(Object.entries(won).map(([id, l]) => [id, `Beaten on ${LEVEL_NAMES[l!].toLowerCase()}`]));
  const levels = h('div', { class: 'levels', role: 'group' });
  const draw = () => levels.replaceChildren(...(Object.keys(LEVEL_NAMES) as Level[]).map((l) => {
    const b = button(LEVEL_NAMES[l], () => {
      level = l;
      draw();
    }, l === level ? 'on' : 'ghost');
    b.setAttribute('aria-pressed', String(l === level));
    return b;
  }));
  draw();
  return h('div', { class: 'panel select' },
    h('h2', {}, 'Choose your opponent'),
    fighterGrid(vs, (id) => (vs = id), notes),
    levels,
    h('div', { class: 'row' }, button('Fight', () => {
      localStorage.setItem('shadowbox:vs', vs);
      localStorage.setItem('shadowbox:level', level);
      onStart(vs, level);
    }, 'primary'), button('Back', () => go('/'), 'ghost')),
  );
}

export interface SetupOptions {
  practice: boolean;
  code?: string;
  title: string;
  onReady(ready: boolean, stance: Stance, fighter: FighterId): void;
}

/** The panel before a match: camera framing, guard hold, stance, invite links, ready. */
export class Setup {
  readonly root: HTMLElement;
  private status = h('div', { class: 'calib-msg' }, 'Starting camera...');
  private fill = h('i');
  private players = h('div', { class: 'players' });
  private readyBtn: HTMLButtonElement;
  private stance: Stance = (localStorage.getItem('shadowbox:stance') as Stance) === 'southpaw' ? 'southpaw' : 'orthodox';
  private fighter: FighterId;
  private ready = false;
  private was: boolean | null = null;
  private shutter: HTMLButtonElement;
  private skip: HTMLButtonElement;
  private warmSince = 0;
  private shutterAt = 0;
  /** Set once by hand or by finishing the warm-up, so stepping back to the laptop is never needed. */
  private auto = true;

  constructor(private input: InputSource, private opts: SetupOptions) {
    const saved = localStorage.getItem('shadowbox:fighter') as FighterId;
    this.fighter = FIGHTER_IDS.includes(saved) ? saved : 'ortega';
    input.stance = this.stance;
    this.readyBtn = button('Ready', () => this.setReady(!this.ready), 'primary');
    const label = () => `Stance: ${this.stance === 'orthodox' ? 'Orthodox' : 'Southpaw'}`;
    const stanceBtn = button(label(), () => {
      this.stance = input.stance = this.stance === 'orthodox' ? 'southpaw' : 'orthodox';
      localStorage.setItem('shadowbox:stance', this.stance);
      stanceBtn.textContent = label();
      this.send();
    });
    const camera = input.kind === 'camera';
    // Offered when a dim room makes the camera slow and the camera lets a page do something about it.
    this.shutter = button('Faster camera', () => {
      input.setFastCamera(!input.fastCamera);
      this.shutterAt = performance.now() + 1_500;
    });
    this.shutter.hidden = true;
    this.skip = button('Start without', () => input.skipWarmUp(), 'ghost');
    this.skip.hidden = true;
    this.root = h('div', { class: 'panel lobby' },
      h('h2', {}, opts.title),
      opts.code ? this.share(opts.code) : null,
      h('div', { class: 'calib' }, this.status, h('div', { class: 'progress' }, this.fill), this.skip),
      opts.practice ? null : this.players,
      opts.practice ? null : fighterGrid(this.fighter, (id) => {
        this.fighter = id;
        localStorage.setItem('shadowbox:fighter', id);
        this.send();
      }),
      h('div', { class: 'row' }, stanceBtn, camera ? button('Recalibrate', () => {
        input.recalibrate();
        this.auto = true;
        this.setReady(false);
      }) : null, this.shutter),
      h('div', { class: 'row ready-row' }, this.readyBtn),
      camera
        ? h('p', { class: 'hint' }, 'Laptop at chest height, 1 to 2 m away, light in front of you. Stand as you would fight.')
        : h('div', { class: 'keyhelp' }, ...KEY_HELP.map(([k, v]) => h('div', {}, h('kbd', {}, k), ' ', v))),
      button('Back to title', () => go('/'), 'ghost'),
    );
  }

  private share(code: string): HTMLElement {
    const row = (label: string, path: string) => {
      const url = `${location.origin}${path}`;
      const copy = button('Copy', () => {
        void navigator.clipboard.writeText(url);
        copy.textContent = 'Copied';
        setTimeout(() => (copy.textContent = 'Copy'), 1500);
      });
      return h('div', { class: 'copyrow' }, h('span', {}, label), h('code', { class: 'linkpath', title: url }, path), copy);
    };
    return h('div', { class: 'share' }, h('div', { class: 'code' }, code), row('Opponent', `/join/${code}`), row('Viewers', `/watch/${code}`));
  }

  setReady(on: boolean): void {
    this.ready = on;
    this.send();
  }

  private send(): void {
    this.readyBtn.textContent = this.ready && !this.opts.practice ? 'Waiting...' : 'Ready';
    this.readyBtn.classList.toggle('on', this.ready);
    this.opts.onReady(this.ready, this.stance, this.fighter);
  }

  lobby(ps: [LobbyPlayer | null, LobbyPlayer | null], spectators: number, me: Slot): void {
    this.players.replaceChildren(...ps.map((p, i) => {
      const st = !p ? 'waiting to join' : !p.connected ? 'disconnected' : p.ready ? 'ready' : p.calibrated ? 'set, not ready' : 'calibrating';
      return h('div', { class: `pl ${i ? 'blue' : 'red'} ${p?.ready ? 'ok' : ''}` },
        h('i', { class: 'corner' }, i ? 'Blue' : 'Red'), h('b', {}, i === me ? 'You' : 'Opponent'), h('span', {}, p ? `${ROSTER[p.fighter].short}, ${st}` : st));
    }), spectators ? h('div', { class: 'spec' }, `${spectators} watching`) : '');
  }

  /** Call every frame: follows the calibration and enables Ready. */
  update(): void {
    const { input } = this;
    const now = performance.now();
    if (now >= this.shutterAt) {
      this.shutterAt = now + 1_000;
      const fast = input.fastCamera;
      this.shutter.hidden = fast === null;
      setText(this.shutter, fast ? 'Normal camera' : 'Faster camera');
    }
    const seen = input.calibrated, left = input.warmUp;
    const good = seen && left === 0;
    const s = input.status;
    // The opponent has to be in full view to be punched at.
    this.root.classList.toggle('warm', seen && !good);
    document.body.classList.toggle('warming', seen && !good);
    // A way out when the punches are not recognized.
    if (!seen || good) this.warmSince = now;
    this.skip.hidden = now - this.warmSince < SKIP_AFTER_MS;
    if (input.kind === 'keys') setText(this.status, 'Keyboard mode');
    else if (good) setText(this.status, 'Set');
    else if (seen) setText(this.status, `Punch at the face: ${left} to go`);
    else if (s && 'message' in s) setText(this.status, s.message);
    setWidth(this.fill, `${good ? 100 : seen ? Math.round((1 - left / WARM_UP) * 100) : s?.stage === 'hold' ? Math.round(s.progress * 100) : 0}%`);
    this.readyBtn.toggleAttribute('disabled', !good);
    if (good === this.was) return;
    this.was = good;
    if (!good) this.ready = false;
    else if (input.kind === 'camera' && this.auto) {
      this.auto = false;
      this.ready = true;
    }
    this.send();
  }
}
