/**
 * Dev page for the feel of a fight: condition, impacts, the player's arms and sound.
 * Not part of the build: vite only bundles index.html.
 *
 *   npm run dev, then /dev/feel.html
 *
 *   ?arena=gym|grand|rooftop   ?foe=reed (a fighter id, or "dummy")
 *   ?bare=1     picture only
 *   ?manual=1   time stands still until feel.step(ms) is called, for frame strips
 */
import * as THREE from 'three';
import type { FighterId } from '../../shared/roster.ts';
import type { Outcome, Punch, PunchType, Target, Zone } from '../../shared/types.ts';
import { punchKind, RULES } from '../../shared/rules.ts';
import { sound } from '../src/audio/sound.ts';
import type { ArenaId } from '../src/scene/arena.ts';
import { vitals } from '../src/scene/condition.ts';
import type { Condition, Fighter3D } from '../src/scene/contracts.ts';
import { RiggedFighter } from '../src/scene/fighter.ts';
import { FirstPersonArms, Sparks } from '../src/scene/fp.ts';
import { Stage, type Impact } from '../src/scene/stage.ts';

const q = new URLSearchParams(location.search);
const view = document.getElementById('view')!, panel = document.getElementById('panel')!, status = document.getElementById('status')!;
document.body.classList.toggle('bare', q.has('bare'));

let fake = 1000;
const manual = q.has('manual');
if (manual) performance.now = () => fake;

const stage = new Stage(view, { arena: (q.get('arena') as ArenaId | null) ?? 'gym', firstPerson: true });
const arms = new FirstPersonArms();
stage.camera.add(arms.object);
const sparks = new Sparks();
stage.scene.add(sparks.object);
stage.cameraBase.position.set(0, 1.6, 0.54);
stage.cameraBase.target.set(0, 1.45, -0.62);
if (manual) stage.renderer.setAnimationLoop(null);

// ---------------------------------------------------------------- opponent

interface Foe {
  update(dt: number): void;
  punch(p: Punch, ms: number, at: THREE.Vector3): void;
  hit(zone: Zone, strength: number, punch: Punch): void;
  condition(c: Condition): void;
}

/** A jointed dummy in a guard, for when the fighter files are not there. */
function dummy(): Foe {
  const g = new THREE.Group();
  g.position.z = -0.62;
  stage.scene.add(g);
  const skin = new THREE.MeshStandardMaterial({ color: 0x8a5a40, roughness: 0.55 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x1a49c4, roughness: 0.4 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x15151a, roughness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x120c0a, roughness: 0.4 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    p.add(o);
    return o;
  };
  const body = new THREE.Group();
  g.add(body);
  add(new THREE.CapsuleGeometry(0.17, 0.32, 8, 20), skin, body, 0, 1.2, 0).scale.set(1.15, 1, 0.75);
  add(new THREE.CylinderGeometry(0.17, 0.24, 0.4, 20), cloth, body, 0, 0.82, 0);
  for (const s of [-1, 1]) add(new THREE.CapsuleGeometry(0.075, 0.6, 6, 14), skin, body, s * 0.12, 0.4, 0);
  const head = new THREE.Group();
  head.position.set(0, 1.6, 0.03);
  body.add(head);
  add(new THREE.SphereGeometry(0.105, 24, 20), skin, head, 0, 0, 0).scale.set(0.88, 1.15, 1);
  for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.014, 10, 8), dark, head, s * 0.036, 0.02, 0.095);
  add(new THREE.BoxGeometry(0.045, 0.008, 0.02), dark, head, 0, -0.055, 0.09);
  const fists = [-1, 1].map((s) => ({ s, mesh: add(new THREE.SphereGeometry(0.075, 20, 16), glove, body, s * 0.11, 1.48, 0.2), t: 9, ms: 200, to: new THREE.Vector3() }));
  let t = 0, snap = 0, snapV = 0, side = 1;
  return {
    update(dt) {
      t += dt;
      snapV += (-160 * snap - 16 * snapV) * dt;
      snap += snapV * dt;
      body.position.set(Math.sin(t * 1.7) * 0.03, Math.abs(Math.sin(t * 3.4)) * 0.015, 0);
      head.rotation.set(-0.3 * snap, side * 0.7 * snap, 0);
      head.position.x = side * 0.09 * snap;
      for (const f of fists) {
        f.t += dt * 1000;
        const u = f.t < f.ms ? Math.pow(f.t / f.ms, 1.6) : Math.max(0, 1 - (f.t - f.ms) / 260);
        f.mesh.position.set(f.s * 0.11, 1.48, 0.2).lerp(f.to, u);
      }
    },
    punch(p, ms, at) {
      const f = fists[p.hand === 'left' ? 1 : 0];
      f.t = 0;
      f.ms = ms;
      f.to.copy(at).sub(g.position).setZ(at.z - g.position.z - 0.08);
    },
    hit(zone, strength) {
      side = zone.endsWith('left') ? -1 : 1;
      snapV += 4 + 14 * strength;
    },
    condition() {},
  };
}

let foe: Foe = dummy();

/** The real fighter, once its files are there. */
async function realFoe(id: FighterId): Promise<void> {
  const f: Fighter3D = await RiggedFighter.load(id, 'blue');
  f.object.position.z = -0.62;
  stage.scene.children.filter((o) => o.position.z === -0.62).forEach((o) => stage.scene.remove(o));
  stage.scene.add(f.object);
  foe = {
    update: (dt) => f.update(dt),
    punch: (p, ms, at) => f.punch(p, ms, at),
    hit: (zone, strength, punch) => f.react({ outcome: 'hit', zone, punch, strength, stagger: strength > 0.85 }),
    condition: (c) => f.setCondition(c),
  };
}
const ready = q.get('foe') === 'dummy' ? Promise.resolve() : realFoe((q.get('foe') ?? 'reed') as FighterId).catch((e: unknown) => console.info('no fighter, using the dummy:', String(e)));

/** Ropes, lamps and a crowd of dots, when the arena files are not there. */
function set(): void {
  const g = new THREE.Group();
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 8.4, 7.2) }), rope = new THREE.MeshStandardMaterial({ color: 0xc8c8d0, roughness: 0.5 });
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.22, 20), lamp);
    m.position.set((i - 4) * 1.5, 4.6 + (i % 2) * 0.5, -8);
    g.add(m);
  }
  for (const y of [0.45, 0.8, 1.15, 1.5]) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 8, 8), rope);
    m.rotation.z = Math.PI / 2;
    m.position.set(0, y, -3.2);
    g.add(m);
  }
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshStandardMaterial({ roughness: 0.9 }), 420);
  const m4 = new THREE.Matrix4(), c = new THREE.Color();
  for (let i = 0; i < 420; i++) {
    const row = Math.floor(i / 42);
    heads.setMatrixAt(i, m4.makeTranslation(((i % 42) - 20.5) * 0.42 + (row % 2) * 0.2, 0.5 + row * 0.35, -5 - row * 0.7));
    heads.setColorAt(i, c.setHSL(Math.random(), 0.25, 0.12 + 0.3 * Math.random()));
  }
  g.add(heads);
  stage.scene.add(g);
}
stage.arena.ready.catch(set);

// ---------------------------------------------------------------- what can happen

const me: Condition = { hurt: 0, tired: 0, dazed: 0 };
const them: Condition = { hurt: 0, tired: 0, dazed: 0 };
/** Dazed from the slider stays, dazed from a hit fades. */
let daze = 0;

function hand(type: PunchType): Punch['hand'] {
  return type === 'jab' || type.startsWith('left') ? 'left' : 'right';
}

/** The player throws; the outcome is known when it arrives. */
function throwPunch(type: PunchType, target: Target, outcome: Outcome, strength = 0.4): void {
  const p: Punch = { type, hand: hand(type), target };
  const ms = RULES.travelMs[punchKind(type)];
  const at0 = new THREE.Vector3(0, target === 'head' ? 1.56 : 1.15, -0.5), k = punchKind(type);
  arms.throw(p.hand, { dx: k === 'hook' ? 1.3 : 0.3, dy: k === 'uppercut' ? 1.5 : 0.3, speed: 8 + 10 * strength }, at0);
  sound.breathOut(0.4 + 0.6 * strength);
  after(80, () => arms.settle(p.hand, type, at0));
  after(ms, () => {
    arms.contact(outcome, p.hand);
    const side = p.hand === 'left' ? -1 : 1;
    sound.hit({ kind: punchKind(type), target, strength, outcome, pan: side * 0.25, taken: false });
    if (outcome !== 'hit' && outcome !== 'block') return;
    const at = new THREE.Vector3(side * -0.03, target === 'head' ? 1.6 : 1.2, -0.5);
    sparks.spawn(at, outcome === 'hit' ? 0xffd27a : 0x9fc6ff, outcome === 'hit' ? 30 : 12, { kind: outcome === 'block' ? 'block' : strength > 0.55 ? 'heavy' : 'hit' });
    stage.impact({ side, up: 0, strength: outcome === 'hit' ? strength : 0.2, kind: outcome === 'hit' ? 'landed' : 'blocked' });
    if (outcome === 'hit') foe.hit(p.hand === 'left' ? `${target}-right` : `${target}-left`, strength, p);
  });
}

/** The opponent throws at the player. */
function takePunch(type: PunchType, target: Target, kind: Impact['kind'], strength: number): void {
  const p: Punch = { type, hand: hand(type), target };
  const side = p.hand === 'right' ? -1 : 1;
  const ms = RULES.travelMs[punchKind(type)];
  const at = stage.camera.position.clone();
  if (target === 'body') at.y -= 0.45;
  at.z -= 0.12;
  if (kind === 'dodged') at.x += side * 0.28;
  foe.punch(p, ms, at);
  after(ms, () => landOnMe(type, target, kind, strength));
}

function landOnMe(type: PunchType, target: Target, kind: Impact['kind'], strength: number): void {
  const side = hand(type) === 'right' ? -1 : 1;
  const k = punchKind(type);
  sound.hit({ kind: k, target, strength, outcome: kind === 'taken' ? 'hit' : kind === 'blocked' ? 'block' : 'dodge', pan: side * 0.7, taken: true });
  stage.impact({ side, up: k === 'uppercut' ? 1 : target === 'body' ? -0.6 : 0.1, strength, kind });
  if (kind === 'taken' && target === 'head' && strength > 0.45) daze = Math.min(1, daze + (strength - 0.4) * 1.5);
}

let timers: { at: number; fn: () => void }[] = [];
const after = (ms: number, fn: () => void) => void timers.push({ at: performance.now() + ms, fn });

stage.onUpdate((dt) => {
  const now = performance.now();
  const due = timers.filter((x) => x.at <= now);
  timers = timers.filter((x) => x.at > now);
  due.forEach((x) => x.fn());
  daze = Math.max(0, daze - dt / 4);
  const c = { ...me, dazed: Math.max(me.dazed, daze) };
  stage.setCondition(c);
  arms.setCondition(c);
  stage.step.goal = arms.stepIn(stage.step.now);
  sound.setCondition(c);
  sound.setOpponent(them);
  foe.condition(them);
  foe.update(dt);
  arms.update(dt);
  sparks.update(dt);
  const l = (n: number) => n.toFixed(2);
  status.textContent = `heart ${vitals.beatsPerMinute.toFixed(0)}  breath ${vitals.breathsPerMinute.toFixed(0)}  time ${l(stage.timeScale)}  dazed ${l(c.dazed)}`;
});

// ---------------------------------------------------------------- panel

function section(title: string, ...els: HTMLElement[]): void {
  const h = document.createElement('h2');
  h.textContent = title;
  const row = document.createElement('div');
  row.className = 'row';
  row.append(...els);
  panel.append(h, row);
}

function button(text: string, fn: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = text;
  b.onclick = fn;
  return b;
}

function slider(text: string, min: number, max: number, value: number, fn: (v: number) => void): HTMLElement {
  const l = document.createElement('label'), i = document.createElement('input'), o = document.createElement('span');
  Object.assign(i, { type: 'range', min: String(min), max: String(max), step: '0.01', value: String(value) });
  o.textContent = value.toFixed(2);
  i.oninput = () => {
    o.textContent = (+i.value).toFixed(2);
    fn(+i.value);
  };
  l.append(text, i, o);
  l.style.width = '100%';
  return l;
}

section('Sound', button('Turn on', () => void sound.unlock().then(() => sound.startCrowd())), button('Mute', () => sound.setMuted(!sound.muted)));
section('You', ...(['hurt', 'tired', 'dazed'] as const).map((k) => slider(k, 0, 1, 0, (v) => (me[k] = v))));
section('Opponent', slider('tired', 0, 1, 0, (v) => (them.tired = v)));
section('Picture', slider('intensity', 0, 1, 1, (v) => stage.setIntensity(v)), button('Heal eyes', () => stage.resetDamage()));
section('Head', slider('sideways', -1, 1, 0, (v) => (stage.head.x = v)), slider('down', 0, 1.2, 0, (v) => (stage.head.y = v)));
const TYPES: PunchType[] = ['jab', 'cross', 'leftHook', 'rightHook', 'leftUppercut', 'rightUppercut'];
for (const [name, s] of [['light', 0.25], ['medium', 0.5], ['hardest', 1]] as const) section(`Taken, ${name}`, ...TYPES.map((t) => button(t, () => takePunch(t, 'head', 'taken', s))), button('body', () => takePunch('rightHook', 'body', 'taken', s)));
section('Taken, stopped', button('blocked', () => takePunch('cross', 'head', 'blocked', 0.4)), button('slipped', () => takePunch('cross', 'head', 'dodged', 0.4)), button('ducked hook', () => takePunch('leftHook', 'head', 'dodged', 0.6)));
for (const target of ['head', 'body'] as const) section(`Throw, ${target}`, ...TYPES.map((t) => button(t, () => throwPunch(t, target, 'hit', t === 'jab' ? 0.2 : 0.55))));
section('Throw, other', button('big cross', () => throwPunch('cross', 'head', 'hit', 1)), button('blocked cross', () => throwPunch('cross', 'head', 'block')), button('missed cross', () => throwPunch('cross', 'head', 'dodge')), button('missed hook', () => throwPunch('leftHook', 'head', 'dodge')));
let broken = false;
const brokenBtn = button('Guard broken', () => {
  arms.setBroken((broken = !broken));
  brokenBtn.classList.toggle('on', broken);
});
section('Arms', brokenBtn, button('Blocked hit', () => arms.absorb(0.6)));

// ---------------------------------------------------------------- for scripts

const feel = {
  stage, arms, sparks, sound, vitals, me, them, ready, throwPunch, takePunch, landOnMe,
  /** ?manual=1: advances the clock and draws that frame. */
  step(ms = 1000 / 60) {
    fake += ms;
    (stage as unknown as { frame(): void }).frame();
  },
};
export type Feel = typeof feel;
(globalThis as { feel?: Feel }).feel = feel;
