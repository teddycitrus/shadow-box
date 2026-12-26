import * as THREE from 'three';
import { covers, evades } from '../../../shared/hit.ts';
import { isStraight, punchKind } from '../../../shared/rules.ts';
import { NEUTRAL, type Body, type LandEvent, type Punch, type Target } from '../../../shared/types.ts';
import { h } from './dom.ts';

const v = new THREE.Vector3();
const JAB: Punch = { type: 'jab', hand: 'left', target: 'head' };

/** Puts an element at a world position. Returns false when the point is behind the camera. */
function place(el: HTMLElement, p: THREE.Vector3, cam: THREE.Camera, w: number, ht: number): boolean {
  v.copy(p).project(cam);
  if (v.z > 1) return false;
  el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * ht}px)`;
  return true;
}

export type Answer = 'open' | 'blocked' | 'away';

/** What a punch at `target` thrown now would meet. */
export function answer(target: Target, foe: Body): Answer {
  const p = { ...JAB, target };
  if (covers(foe.guard, p)) return 'blocked';
  return evades(p, NEUTRAL, foe) ? 'away' : 'open';
}

/** Sits on the opponent where the next punch goes, and shows whether it would get through. */
export class Reticle {
  readonly root = h('div', { class: 'reticle', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'));
  private pos = new THREE.Vector3();
  private fresh = true;
  private shown = '';

  update(on: boolean, target: Target, a: Answer, at: THREE.Vector3, cam: THREE.Camera, dt: number): void {
    const cls = on ? `reticle on ${target} ${a}` : 'reticle';
    if (cls !== this.shown) this.root.className = this.shown = cls;
    if (!on) return void (this.fresh = true);
    if (this.fresh) this.pos.copy(at);
    else this.pos.lerp(at, 1 - Math.exp(-dt * 22));
    this.fresh = false;
    place(this.root, this.pos, cam, innerWidth, innerHeight);
  }
}

/** Words at the point of contact, so every punch says what became of it. */
export class Words {
  readonly root = h('div', { class: 'words', 'aria-hidden': 'true' });
  private pool: HTMLElement[] = [];

  say(text: string, kind: string, at: THREE.Vector3, cam: THREE.Camera): void {
    const el = this.pool.pop() ?? h('div', { class: 'word' }, h('b'));
    const b = el.firstElementChild as HTMLElement;
    b.textContent = text;
    b.className = kind;
    if (!place(el, at, cam, innerWidth, innerHeight)) return void this.pool.push(el);
    this.root.append(el);
    b.onanimationend = () => {
      el.remove();
      this.pool.push(el);
    };
  }
}

/** The word for how a punch ended, from the attacker's side (`mine`) or the defender's. Plain hits need none. */
export function wordFor(ev: LandEvent, mine: boolean): { text: string; kind: string } | null {
  if (ev.broke) return { text: 'Guard broken', kind: 'broke' };
  if (ev.outcome === 'block') return { text: 'Blocked', kind: 'block' };
  if (ev.outcome === 'dodge') return { text: ev.miss === 'duck' ? 'Ducked' : 'Slipped', kind: mine ? 'miss' : 'good' };
  if (ev.outcome === 'whiff') return mine ? { text: 'Down', kind: 'miss' } : null;
  if (ev.counter) return { text: 'Counter', kind: 'counter' };
  if (ev.stagger) return { text: 'Staggered', kind: 'counter' };
  return null;
}

const DODGE: Record<'straight' | 'hook' | 'uppercut', string> = { straight: 'side down', hook: 'down', uppercut: 'side' };

/**
 * Warns of an incoming punch: a ring that closes as it arrives, on the side it comes from, with
 * arrows for the moves that make it miss, or a shield where only a crouched guard helps. It lights up when the punch stops following the head,
 * which is the moment to move.
 */
export class Cue {
  private ring = h('i', { class: 'cue-ring' });
  readonly root = h('div', { class: 'cue', 'aria-hidden': 'true' }, this.ring, h('i', { class: 'arrow left' }), h('i', { class: 'arrow right' }), h('i', { class: 'arrow down' }), h('i', { class: 'shield' }));
  private at: { from: number; to: number; lock: number } | null = null;

  constructor(private lockMs: number, private arrows: boolean) {}

  show(p: Punch, ms: number, now: number): void {
    const kind = isStraight(p.type) ? 'straight' : (punchKind(p.type) as 'hook' | 'uppercut');
    const ways = p.target === 'body' ? (kind === 'hook' ? 'shell' : 'side') : DODGE[kind];
    // Their right hand comes from the left of the player's screen.
    this.root.className = `cue on ${kind} ${p.target} from-${p.hand === 'right' ? 'left' : 'right'} ${this.arrows ? ways : ''}`;
    this.at = { from: now, to: now + ms, lock: now + ms - this.lockMs };
  }

  hide(): void {
    if (!this.at) return;
    this.at = null;
    this.root.className = 'cue';
  }

  update(now: number): void {
    const a = this.at;
    if (!a) return;
    if (now > a.to + 60) return this.hide();
    const k = Math.min(1, Math.max(0, (now - a.from) / (a.to - a.from)));
    this.ring.style.transform = `scale(${(2.1 - 1.1 * k).toFixed(3)})`;
    this.root.classList.toggle('now', now >= a.lock);
  }
}
