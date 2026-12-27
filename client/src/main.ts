import './styles.css';
import './ui/fight.css';
import { sound } from './audio/sound.ts';
import { OnlineLink } from './net/online.ts';
import { FIGHTER_IDS, type FighterId } from '../../shared/roster.ts';
import { DemoLink, PracticeLink } from './practice/links.ts';
import type { Level } from './practice/styles.ts';
import type { ArenaId } from './scene/arena.ts';
import { CameraInput, KEY_HELP, KeyInput, type InputSource } from './tracking/input.ts';
import { button, flag, go, h, params } from './ui/dom.ts';
import { practiceSelect } from './ui/setup.ts';
import { startPlayer } from './views/player.ts';
import { startSpectator } from './views/spectator.ts';

const app = document.getElementById('app')!;
const path = location.pathname.replace(/\/+$/, '');

/**
 * Sound is on by default. Browsers only allow audio after a user gesture, so the first click or
 * key press anywhere starts it (unless the player has muted with the toggle first).
 */
let started = false;
async function startSound(): Promise<void> {
  if (started || sound.muted) return;
  started = true;
  await sound.unlock();
  sound.startCrowd();
  if (location.pathname.startsWith('/watch/')) sound.announce('welcome');
}
const firstGesture = (e: Event) => {
  if ((e.target as Element | null)?.closest?.('.soundbtn')) return;
  removeEventListener('pointerdown', firstGesture);
  removeEventListener('keydown', firstGesture);
  void startSound();
};
addEventListener('pointerdown', firstGesture);
addEventListener('keydown', firstGesture);

/** Always-visible sound toggle. */
function soundToggle(): HTMLButtonElement {
  const b = h('button', { class: 'soundbtn', type: 'button' });
  const render = () => {
    b.textContent = sound.muted ? 'Sound off' : 'Sound on';
    b.classList.toggle('on', !sound.muted);
    b.setAttribute('aria-pressed', String(!sound.muted));
  };
  b.addEventListener('click', () => {
    if (!sound.muted) return sound.setMuted(true);
    sound.setMuted(false);
    if (started) void sound.unlock();
    else void startSound();
  });
  sound.onChange(render);
  render();
  return b;
}
document.body.append(soundToggle());

function makeInput(): InputSource {
  const input: InputSource = flag('keys') ? new KeyInput() : new CameraInput();
  input.start().catch((err: unknown) => {
    console.error(err);
    showError(`Could not start the camera (${err instanceof Error ? err.message : String(err)}). Allow camera access over HTTPS, or add ?keys=1 to play with the keyboard.`);
  });
  return input;
}

function showError(msg: string): void {
  app.append(h('div', { class: 'panel error' }, h('p', {}, msg), button('Back to title', () => go('/'), 'ghost')));
}

function howTo(): HTMLElement {
  const close = button('Close', () => el.remove(), 'primary');
  const section = (name: string, ...kids: (HTMLElement | string)[]) => h('section', { class: 'howto-sec' }, h('h3', {}, name), ...kids);
  const el = h('div', { class: 'modal' }, h('div', { class: 'panel howto', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'How to play' },
    h('h2', {}, 'How to play'),
    h('div', { class: 'howto-grid' },
      section('Setup',
        h('ol', { class: 'steps' },
          h('li', {}, 'Put the laptop at chest height and stand 1 to 2 m away.'),
          h('li', {}, 'Light in front of you, not behind you. Turn off low light compensation in your camera settings.'),
          h('li', {}, 'Hands up by your face for a second, then punch the opponent in the face three times.'),
        ),
      ),
      section('Punching',
        h('p', {}, 'Punch at them as fast as you like. The arms on screen are yours: a fist at the height of their head hits the head, a lower one the body.'),
        h('ul', { class: 'moves' },
          h('li', {}, h('b', {}, 'Blocked'), 'Their gloves were there. Go for the other level, or keep at it until the guard breaks.'),
          h('li', {}, h('b', {}, 'Slipped'), 'They moved sideways. A hook catches that.'),
          h('li', {}, h('b', {}, 'Ducked'), 'They went under it. An uppercut catches that.'),
        ),
      ),
      section('Not getting hit',
        h('p', {}, 'The edge of the screen turns red on the side a punch comes from. When the arrows light up, get your head out of the way.'),
        h('ul', { class: 'moves' },
          h('li', {}, h('b', {}, 'Jab, cross'), 'Slip to either side, or duck.'),
          h('li', {}, h('b', {}, 'Hook'), 'Duck.'),
          h('li', {}, h('b', {}, 'Uppercut'), 'Slip to either side.'),
          h('li', {}, h('b', {}, 'Guard'), 'Arms that are not punching cover your head. Crouch to cover the body too. Blocking wears you out.'),
        ),
        h('p', { class: 'note' }, 'Make a punch miss and your next one hits half as hard again.'),
      ),
      section('Rules',
        h('p', {}, 'Three rounds of a minute. Body shots take stamina, and tired punches are weak. At no health you go down: hold your guard to beat the count. Three knockdowns end it.'),
      ),
      section('Keyboard mode (?keys=1)',
        h('div', { class: 'keyhelp' }, ...KEY_HELP.map(([k, v]) => h('div', {}, h('kbd', {}, k), ' ', v))),
      ),
    ),
    h('div', { class: 'row' }, close),
  ));
  el.addEventListener('click', (e) => e.target === el && el.remove());
  el.addEventListener('keydown', (e) => e.key === 'Escape' && el.remove());
  queueMicrotask(() => close.focus());
  return el;
}

function title(): void {
  document.body.classList.add('title-screen');
  const demo = new DemoLink();
  const view = startSpectator(app, demo, { demo: true });
  demo.onPair = (a, b) => view.setPair(a, b);
  view.setPair(...demo.pair);
  const code = h('input', { placeholder: 'CODE', maxlength: '4', class: 'codein', 'aria-label': 'Match code', autocomplete: 'off', spellcheck: 'false' });
  const join = () => {
    const c = code.value.trim().toUpperCase();
    if (/^[A-Z]{4}$/.test(c)) go(`/play/${c}`);
  };
  code.addEventListener('keydown', (e) => e.key === 'Enter' && join());
  app.append(h('div', { class: 'scrim' }, h('i', { class: 'slash red' }), h('i', { class: 'slash blue' }), h('i', { class: 'speed' })), h('div', { class: 'title' },
    h('h1', { 'aria-label': 'Keyboard Warrior' },
      h('span', { class: 't1', 'data-text': 'Keyboard', 'aria-hidden': 'true' }, 'Keyboard'),
      h('span', { class: 't2', 'data-text': 'Warrior', 'aria-hidden': 'true' }, 'Warrior'),
    ),
    h('div', { class: 'menu' },
      button('Create match', () => go('/create'), 'primary'),
      h('div', { class: 'joinrow' }, code, button('Join', join)),
      button('Practice', () => go('/practice')),
      button('How to play', () => app.append(howTo()), 'ghost'),
    ),
  ));
}

/** Says so while there is no connection; a fight that silently stops answering looks broken. */
function watchConnection(link: OnlineLink): void {
  const note = h('div', { class: 'offline', role: 'status' });
  document.body.append(note);
  let was = false;
  let timer = 0;
  link.onConnection = (up) => {
    clearTimeout(timer);
    if (up) {
      was = true;
      note.classList.remove('on');
      return;
    }
    note.textContent = was ? 'Connection lost. Reconnecting...' : 'The server does not answer. Trying again...';
    timer = window.setTimeout(() => note.classList.add('on'), 300);
  };
}

function online(mode: { create: true } | { join: string }): void {
  const input = makeInput();
  const link = new OnlineLink(mode);
  watchConnection(link);
  let view: ReturnType<typeof startPlayer> | null = null;
  link.onJoined = (code, slot) => {
    if (location.pathname !== `/play/${code}`) history.replaceState(null, '', `/play/${code}${location.search}`);
    if (!view) view = startPlayer(app, link, input, { practice: false, code });
    view.setSlot(slot);
  };
  link.onError = (msg) => {
    if (msg.includes('full')) go(`/watch/${(mode as { join: string }).join}`);
    else showError(msg);
  };
}

/** Practice: choose an opponent first, unless the URL already names one. */
function practice(): void {
  const vs = params.get('vs') as FighterId, level = (params.get('level') ?? 'normal') as Level;
  if (!FIGHTER_IDS.includes(vs)) {
    document.body.classList.add('title-screen');
    app.append(practiceSelect((id, l) => go('/practice', { vs: id, level: l })));
    return;
  }
  const arena = params.get('arena') as ArenaId;
  startPlayer(app, new PracticeLink(vs, level), makeInput(), { practice: true, opponent: vs, level, arena: ARENAS.includes(arena) ? arena : undefined });
}

const ARENAS: ArenaId[] = ['grand', 'gym', 'rooftop'];
const m = path.match(/^\/(play|join|watch)\/([A-Za-z]{4})$/);
if (path === '' || path === '/') title();
else if (path === '/practice') practice();
else if (path === '/create') online({ create: true });
else if (m?.[1] === 'play' || m?.[1] === 'join') online({ join: m[2].toUpperCase() });
else if (m?.[1] === 'watch') {
  const link = new OnlineLink({ watch: m[2].toUpperCase() });
  watchConnection(link);
  link.onError = showError;
  startSpectator(app, link, { code: m[2].toUpperCase() });
} else go('/');
