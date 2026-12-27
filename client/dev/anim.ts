/**
 * Dev page for checking fighter animation. Not part of the build: vite only bundles index.html.
 *
 *   npm run dev, then /dev/anim.html
 *
 * Film mode draws strips of frames for review, one row per script:
 *   /dev/anim.html?film=reed:punch.jab.left.head.180;byrne:guard&times=0,0.1,0.2&view=eye
 * Floor check: /dev/anim.html?floor prints how far each body is from the mat while lying and standing.
 * A script is a fighter, a colon, and steps joined by commas. A step is an action, optionally with @seconds.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { FIGHTER_IDS, ROSTER, type FighterId } from '../../shared/roster.ts';
import type { Hand, Punch, PunchType, Target, Zone } from '../../shared/types.ts';
import { BONES, CLIPS, PARENT } from '../src/scene/fighter-anim.ts';
import { FighterMorphs, type FighterModel } from '../src/scene/fighter-assets.ts';
import { RiggedFighter, loadClips } from '../src/scene/fighter.ts';

const q = new URLSearchParams(location.search);
const view = document.getElementById('view')!;
const panel = document.getElementById('panel')!;
const status = document.getElementById('status')!;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb9bbc0);
scene.add(new THREE.HemisphereLight(0xffffff, 0x777788, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.4);
sun.position.set(1.5, 3, 2.5);
scene.add(sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 60), new THREE.MeshStandardMaterial({ color: 0x8d9097, roughness: 1 }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
const dot = new THREE.Mesh(new THREE.SphereGeometry(0.025), new THREE.MeshBasicMaterial({ color: 0xffd000 }));
dot.visible = false;
scene.add(dot);

/** Sticks on the clips' own skeleton, for fighters whose file is not there yet. */
async function plainModel(): Promise<FighterModel> {
  const { restT, restR } = await loadClips();
  const root = new THREE.Group();
  const bones: Record<string, THREE.Bone> = {};
  const skin = new THREE.MeshStandardMaterial({ color: 0xb98a6c, roughness: 0.8 });
  const glove = new THREE.MeshStandardMaterial({ color: 0xb3121d, roughness: 0.5 });
  BONES.forEach((name, i) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.fromArray(restT, i * 3);
    b.quaternion.fromArray(restR, i * 4);
    bones[name] = b;
    const p: number = PARENT[i];
    const parent = p < 0 ? root : bones[BONES[p]];
    parent.add(b);
    const len = b.position.length();
    if (p > 1 && len > 0.02) {
      const stick = new THREE.Mesh(new THREE.CapsuleGeometry(/thigh|calf|spine/.test(BONES[p]) ? 0.05 : 0.035, len), skin);
      stick.position.copy(b.position).multiplyScalar(0.5);
      stick.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.position.clone().normalize());
      parent.add(stick);
    }
    if (name === 'head' || name.startsWith('hand')) {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(name === 'head' ? 0.11 : 0.075, 20, 14), name === 'head' ? skin : glove);
      ball.position.y = 0.09;
      b.add(ball);
    }
  });
  return { scene: root, skeleton: new THREE.Skeleton(Object.values(bones)), bones, morphs: new FighterMorphs(root), setGloveColor: (c) => glove.color.set(c) };
}

async function fighter(id: FighterId): Promise<RiggedFighter> {
  if (!q.has('sticks')) {
    try {
      return await RiggedFighter.load(id, 'red');
    } catch (e) {
      console.warn(`${id}: drawing sticks`, e);
    }
  }
  return new RiggedFighter(id, 'red', await plainModel(), await loadClips());
}

const TRAVEL: Record<string, number> = { jab: 180, cross: 220, Hook: 260, Uppercut: 280 };
const travelOf = (t: PunchType) => TRAVEL[t] ?? TRAVEL[t.replace(/^(left|right)/, '')];
const target = new THREE.Vector3();

/** Runs one action given as dotted words, for buttons and film scripts alike. */
function run(f: RiggedFighter, step: string): void {
  const [what, a, b, c, d] = step.split('.');
  switch (what) {
    case 'punch':
    case 'windup': {
      const p: Punch = { type: a as PunchType, hand: b as Hand, target: c as Target };
      const ms = Number(d ?? travelOf(p.type));
      if (what === 'windup') f.windup(p, ms);
      else {
        // Where a player's head or ribs are in the first-person view.
        target.set(p.type.endsWith('Hook') ? (p.hand === 'left' ? 0.08 : -0.08) : 0, c === 'body' ? 1.15 : 1.56, 1.1);
        f.object.localToWorld(target);
        dot.position.copy(target);
        dot.visible = true;
        f.punch(p, ms, target);
      }
      break;
    }
    case 'clip': f.playClip(a); break;
    case 'hit':
    case 'block':
      f.react({ outcome: what, zone: a as Zone, punch: { type: b as PunchType, hand: 'right', target: a.startsWith('head') ? 'head' : 'body' }, strength: Number(c ?? 3) / 10, stagger: d === 'stagger' });
      break;
    case 'guard': f.setDefense({ guard: true, duck: false, slip: 'none' }); break;
    case 'low': f.setDefense({ guard: false, low: true, duck: false, slip: 'none' }); break;
    case 'full': f.setDefense({ guard: true, low: true, duck: false, slip: 'none' }); break;
    case 'duck': f.setDefense({ guard: false, duck: true, slip: 'none' }); break;
    case 'slip': f.setDefense({ guard: false, duck: false, slip: a as 'left' | 'right' }); break;
    case 'open': f.setDefense({ guard: false, duck: false, slip: 'none' }); break;
    case 'down': f.knockdown((a ?? 'head-left') as Zone); break;
    case 'up': f.getUp(); break;
    case 'perform': f.perform(a as 'intro' | 'taunt' | 'win' | 'lose'); break;
    case 'tired': f.setCondition({ hurt: 0, tired: Number(a ?? 10) / 10, dazed: 0 }); break;
    case 'hurt': f.setCondition({ hurt: Number(a ?? 10) / 10, tired: 0.3, dazed: 0 }); break;
    case 'dazed': f.setCondition({ hurt: 0.5, tired: 0.2, dazed: 1 }); break;
    case 'lean': f.setLean(Number(a) / 10, Number(b) / 10); break;
    case 'reset': f.reset(); break;
    case 'idle': break;
    default: throw new Error(`unknown step ${step}`);
  }
}

if (q.has('film')) void film();
else if (q.has('floor')) void floorCheck();
else void live();

// ---------------------------------------------------------------- film strips

async function film(): Promise<void> {
  document.body.classList.add('film');
  const rows = q.get('film')!.split(';').map((r) => r.split(':'));
  const times = (q.get('times') ?? '0,0.1,0.2,0.3,0.4,0.5,0.7,0.9').split(',').map(Number);
  const views = (q.get('view') ?? 'front,side').split(',');
  const cw = Number(q.get('w') ?? 150), ch = Number(q.get('h') ?? 230);
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(cw * times.length * views.length, ch * rows.length);
  r.setScissorTest(true);
  view.append(r.domElement);
  const eye = new THREE.PerspectiveCamera(62, cw / ch, 0.05, 50);
  const zoom = Number(q.get('zoom') ?? 1);
  const hh = 1.08 / zoom, hw = (hh * cw) / ch;
  const flat = new THREE.OrthographicCamera(-hw, hw, hh, -hh, 0.1, 60);
  for (let i = 0; i < rows.length; i++) {
    const f = await fighter(rows[i][0] as FighterId);
    scene.add(f.object);
    dot.visible = false;
    const steps = (rows[i][1] ?? 'idle').split(',').map((s) => ({ at: Number(s.split('@')[1] ?? 0), what: s.split('@')[0] }));
    const warm = Number(q.get('warm') ?? 1);
    for (let k = 0; k < warm * 60; k++) f.update(1 / 60);
    let t = 0;
    let done = 0;
    for (let j = 0; j < times.length; j++) {
      const until = times[j];
      for (;;) {
        while (done < steps.length && steps[done].at <= t + 1e-6) run(f, steps[done++].what);
        const dt = Math.min(1 / 60, until - t);
        if (dt <= 1e-6) break;
        f.update(dt);
        t += dt;
      }
      views.forEach((v, n) => {
        let cam: THREE.Camera = flat;
        const y = Number(q.get('y') ?? 1);
        if (v === 'eye') {
          eye.position.set(0, 1.6, 1.24);
          eye.lookAt(0, 1.45, 0);
          cam = eye;
        } else if (v === 'front') {
          flat.position.set(0, y, 20);
          flat.rotation.set(0, 0, 0);
        } else {
          const s = v === 'left' ? 1 : -1;
          flat.position.set(20 * s, y, Number(q.get('z') ?? 0.4));
          flat.rotation.set(0, (Math.PI / 2) * s, 0);
        }
        const x = (n * times.length + j) * cw, yy = (rows.length - 1 - i) * ch;
        r.setViewport(x, yy, cw - 2, ch - 2);
        r.setScissor(x, yy, cw - 2, ch - 2);
        r.render(scene, cam);
      });
    }
    scene.remove(f.object);
  }
  document.title = 'done';
}

/** Lowest skin point in cm, per fighter and pose. STYLES.lie takes the lying ones. */
async function floorCheck(): Promise<void> {
  const v = new THREE.Vector3();
  const lines: string[] = [];
  for (const id of FIGHTER_IDS) {
    const f = await fighter(id);
    scene.add(f.object);
    const low = (skip?: RegExp) => {
      let y = 9, by = '';
      f.object.updateWorldMatrix(true, true);
      f.object.traverse((o) => {
        const m = o as THREE.SkinnedMesh;
        if (!m.isSkinnedMesh) return;
        const { skinIndex, skinWeight } = m.geometry.attributes;
        for (let i = 0; i < m.geometry.attributes.position.count; i += 13) {
          let k = 0;
          for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, k)) k = j;
          const bone = m.skeleton.bones[skinIndex.getComponent(i, k)].name;
          if (skip?.test(bone)) continue;
          const h = m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld).y;
          if (h < y) {
            y = h;
            by = bone;
          }
        }
      });
      return `${(y * 100).toFixed(1)} (${by})`;
    };
    const row: string[] = [id];
    for (let k = 0; k < 60; k++) f.update(1 / 60);
    row.push(`stand ${low()}`);
    for (const c of ['down_back', 'down_front']) {
      f.reset();
      f.playClip(c);
      for (let k = 0; k < 120; k++) f.update(1 / 60);
      row.push(`${c} ${low()} trunk ${low(/arm|hand|calf|foot|ball|head/)}`);
    }
    lines.push(row.join('  '));
    scene.remove(f.object);
  }
  status.textContent = lines.join('\n');
  console.warn(lines.join('\n'));
  document.title = 'done';
}

// ---------------------------------------------------------------- live page

async function live(): Promise<void> {
  const r = new THREE.WebGLRenderer({ antialias: true });
  r.setPixelRatio(Math.min(2, devicePixelRatio));
  view.prepend(r.domElement);
  const cam = new THREE.PerspectiveCamera(40, 1, 0.05, 50);
  cam.position.set(0, 1.4, 4);
  const orbit = new OrbitControls(cam, r.domElement);
  orbit.target.set(0, 1, 0);
  const size = () => {
    r.setSize(view.clientWidth, view.clientHeight);
    cam.aspect = view.clientWidth / view.clientHeight;
    cam.updateProjectionMatrix();
  };
  addEventListener('resize', size);
  size();

  let f = await fighter('reed');
  scene.add(f.object);
  let speed = 1, paused = false, cost = 0, held = '';
  const cond = { hurt: 0, tired: 0, dazed: 0 };
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = ''): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    e.textContent = text;
    return e;
  };
  const group = (title: string, items: [string, () => void][]) => {
    const row = el('div');
    row.className = 'row';
    for (const [name, fn] of items) {
      const b = el('button', name);
      b.onclick = fn;
      row.append(b);
    }
    panel.append(el('h2', title), row);
    return row;
  };
  const slider = (name: string, min: number, max: number, value: number, fn: (v: number) => void) => {
    const l = el('label', name), i = el('input'), o = el('span', String(value));
    Object.assign(i, { type: 'range', min: String(min), max: String(max), step: '0.01', value: String(value) });
    i.oninput = () => {
      o.textContent = i.value;
      fn(Number(i.value));
    };
    l.append(i, o);
    panel.append(l);
  };

  const pick = el('select');
  for (const id of FIGHTER_IDS) pick.append(new Option(ROSTER[id].name, id, id === 'reed', id === 'reed'));
  pick.onchange = async () => {
    scene.remove(f.object);
    f = await fighter(pick.value as FighterId);
    f.setCondition(cond);
    scene.add(f.object);
  };
  panel.append(pick);
  group('View', [
    ['Front', () => cam.position.set(0, 1.4, 4)], ['Side', () => cam.position.set(-4, 1.2, 0)], ['Behind', () => cam.position.set(0, 1.6, -4)],
    ['Player', () => {
      cam.position.set(0, 1.6, 1.24);
      orbit.target.set(0, 1.45, 0);
    }],
    ['Pause', () => (paused = !paused)], ['Step', () => {
      paused = true;
      f.update(1 / 60);
    }],
  ]);
  slider('Speed', 0.05, 1.5, 1, (v) => (speed = v));
  for (const k of ['tired', 'hurt', 'dazed'] as const) slider(k, 0, 1, 0, (v) => {
    cond[k] = v;
    f.setCondition(cond);
  });
  slider('Lean x', -1.2, 1.2, 0, (v) => f.setLean(v, 0));
  const types: [string, PunchType, Hand][] = [['Jab', 'jab', 'left'], ['Cross', 'cross', 'right'], ['Left hook', 'leftHook', 'left'], ['Right hook', 'rightHook', 'right'], ['Left upper', 'leftUppercut', 'left'], ['Right upper', 'rightUppercut', 'right']];
  const swap = (h: Hand): Hand => (h === 'left' ? 'right' : 'left');
  const hand = (t: PunchType, h: Hand) => (ROSTER[f.id].stance === 'southpaw' && (t === 'jab' || t === 'cross') ? swap(h) : h);
  for (const t of ['head', 'body'] as const) {
    group(`Punches, ${t}`, types.map(([n, p, h]) => [n, () => run(f, `punch.${p}.${hand(p, h)}.${t}`)]));
  }
  group('With wind-up', types.map(([n, p, h]) => [n, () => {
    run(f, `windup.${p}.${hand(p, h)}.head.500`);
    setTimeout(() => run(f, `punch.${p}.${hand(p, h)}.head`), 500);
  }]));
  const defense = group('Held defense', ['guard', 'low', 'full', 'duck', 'slip.left', 'slip.right'].map((s) => [s, () => {
    held = held === s ? '' : s;
    run(f, held || 'open');
    for (const b of defense.children) b.classList.toggle('on', b.textContent === held);
  }]));
  const zones: Zone[] = ['head-left', 'head-right', 'body-left', 'body-right'];
  group('Light hit', zones.map((z) => [z, () => run(f, `hit.${z}.jab.3`)]));
  group('Heavy hit', zones.map((z) => [z, () => run(f, `hit.${z}.rightHook.8`)]));
  group('More', [
    ['Uppercut hit', () => run(f, 'hit.head-left.rightUppercut.5')], ['Stagger', () => run(f, 'hit.head-left.cross.9.stagger')],
    ['Block left', () => run(f, 'block.head-left.cross.5')], ['Block right', () => run(f, 'block.head-right.jab.5')], ['Block body', () => run(f, 'block.body-left.cross.5')],
    ['Knockdown', () => run(f, 'down.head-left')], ['Body KO', () => run(f, 'down.body-left')], ['Get up', () => run(f, 'up')],
    ['Intro', () => run(f, 'perform.intro')], ['Taunt', () => run(f, 'perform.taunt')], ['Win', () => run(f, 'perform.win')], ['Lose', () => run(f, 'perform.lose')], ['Reset', () => run(f, 'reset')],
  ]);
  const names = new Map<string, string[]>();
  for (const [n, c] of Object.entries(CLIPS)) names.set(c.group, [...(names.get(c.group) ?? []), n]);
  for (const [g, list] of names) group(g, list.map((n) => [n.slice(g.length + 1) || n, () => f.playClip(n)]));

  let last = performance.now();
  r.setAnimationLoop((now) => {
    const dt = Math.min(0.05, (now - last) / 1000) * speed;
    last = now;
    if (!paused) {
      const t0 = performance.now();
      f.update(dt);
      cost += (performance.now() - t0 - cost) * 0.03;
    }
    orbit.update();
    r.render(scene, cam);
    status.textContent = `${f.status}\n${cost.toFixed(3)} ms per update`;
  });
}
