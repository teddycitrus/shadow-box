// Training data for the strike network: the game's own fighters, filmed from where a webcam stands,
// with motion blur, random rooms, light, distance and camera height. Each clip goes through the real
// pose model and is saved with the exact time of every punch.
//   /dev/synth.html?clips=100&seed=1&save=http://localhost:4600/save/
import * as THREE from 'three';
import { loadAndCompile, loadLiteRt, Tensor } from '@litertjs/core';
import { FIGHTER_IDS, ROSTER } from '../../shared/roster.ts';
import type { Hand, PunchType, Zone } from '../../shared/types.ts';
import { RiggedFighter } from '../src/scene/fighter.ts';
import { cropRgb, fullCrop, nextCrop, toPoints, type Crop } from '../src/tracking/crop.ts';
import { JOINTS } from '../src/tracking/keypoints.ts';
import { handFor } from '../src/tracking/names.ts';
import { shrink } from '../src/tracking/strike-net.ts';

const q = new URLSearchParams(location.search);
const CLIPS = Number(q.get('clips') ?? 4), SAVE = q.get('save'), SHOW = q.has('show');
let seed = Number(q.get('seed') ?? 1) * 7919;
const rnd = () => {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (a: number, b: number) => a + rnd() * (b - a);
const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];

const W = 640, H = 480, SUB = 5, SECS = 12;
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: SHOW });
renderer.setSize(W, H, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.append(renderer.domElement);
const log = (s: string) => (document.getElementById('log')!.textContent = s);

/** Motion blur: several moments within one exposure, added up. */
const one = new THREE.WebGLRenderTarget(W, H, { samples: 2 });
const sum = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType });
const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const add = new THREE.ShaderMaterial({
  uniforms: { t: { value: one.texture }, k: { value: 1 / SUB } }, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false,
  vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform sampler2D t; uniform float k; varying vec2 u; void main() { gl_FragColor = vec4(texture2D(t, u).rgb * k, 1.0); }',
});
const out = new THREE.ShaderMaterial({
  uniforms: { t: { value: sum.texture } }, depthTest: false,
  vertexShader: add.vertexShader, fragmentShader: 'uniform sampler2D t; varying vec2 u; void main() { gl_FragColor = vec4(pow(clamp(texture2D(t, vec2(u.x, 1.0 - u.y)).rgb, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0); }',
});
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), add);
const quadScene = new THREE.Scene();
quadScene.add(quad);
const final = new THREE.WebGLRenderTarget(W, H);
const px = new Uint8Array(W * H * 4);

function room(scene: THREE.Scene): void {
  const col = () => new THREE.Color().setHSL(rnd(), between(0, 0.4), between(0.08, 0.75));
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(9, 5), new THREE.MeshStandardMaterial({ color: col(), roughness: 1 }));
  wall.position.set(0, 1.6, -between(0.8, 3));
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshStandardMaterial({ color: col(), roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(wall, floor);
  for (let i = 0, n = Math.floor(between(3, 16)); i < n; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(between(0.1, 1.2), between(0.1, 1.6), between(0.02, 0.4)), new THREE.MeshStandardMaterial({ color: col(), emissive: rnd() < 0.12 ? col() : 0, roughness: 0.8 }));
    b.position.set(between(-3, 3), between(0, 2.8), wall.position.z + 0.15);
    scene.add(b);
  }
  scene.add(new THREE.HemisphereLight(col().lerp(new THREE.Color(1, 1, 1), 0.7), col(), between(0.3, 2.2)));
  for (let i = 0; i < 2; i++) {
    const l = new THREE.DirectionalLight(new THREE.Color().setHSL(between(0, 0.7), between(0, 0.35), 0.8), between(0.2, 3));
    l.position.set(between(-3, 3), between(1, 4), between(-1.5, 4));
    scene.add(l);
  }
}

const TYPES: PunchType[] = ['jab', 'jab', 'cross', 'cross', 'leftHook', 'rightHook', 'leftUppercut', 'rightUppercut'];
const kind = (t: PunchType) => (t === 'jab' || t === 'cross' ? 'straight' : t.endsWith('Hook') ? 'hook' : 'uppercut');

async function clip(n: number, infer: (x: Uint8Array) => Promise<Float32Array>): Promise<void> {
  const id = pick(FIGHTER_IDS);
  const f = await RiggedFighter.load(id, pick(['red', 'blue'] as const));
  const scene = new THREE.Scene();
  room(scene);
  scene.add(f.object);
  f.object.rotation.y = between(-0.45, 0.45);
  const bare = rnd() < 0.55;
  f.object.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !(m.material as THREE.Material).name?.startsWith('glove')) return;
    // Bare fists: a small glove the colour of skin. Otherwise any glove colour.
    const mat = (m.material as THREE.MeshStandardMaterial).clone();
    mat.color.set(bare ? pick([0xd9a47c, 0xc58f69, 0x8a5a3c, 0x5a3825, 0xe8bfa0]) : new THREE.Color().setHSL(rnd(), between(0, 0.9), between(0.05, 0.9)));
    m.material = mat;
  });
  const hands: THREE.Object3D[] = [];
  f.object.traverse((o) => {
    if (o.name === 'hand_l' || o.name === 'hand_r') hands.push(o);
  });
  const fist = bare ? between(0.5, 0.68) : between(0.85, 1.05);
  const tall = ROSTER[id].height;
  const dist = between(0.85, 2.3), camera = new THREE.PerspectiveCamera(between(42, 58), W / H, 0.03, 30);
  camera.position.set(between(-0.45, 0.45), tall * between(0.5, 0.95), dist);
  camera.lookAt(between(-0.12, 0.12), tall * between(0.7, 0.84), 0);
  camera.rotateZ(between(-0.06, 0.06));
  const fps = pick([30, 30, 30, 30, 25, 20, 15, 60]);
  const shutter = Math.min(0.95, between(0.15, 1.1));

  const punches: { t: number; hand: Hand; type: string; level: string }[] = [];
  let next = between(0.4, 1.2), queue = 0, busyUntil = 0;
  const lively = rnd() < 0.8;
  const act = (t: number) => {
    if (t < next) return;
    const r = rnd();
    if (lively && (queue > 0 || r < 0.62)) {
      if (!queue) queue = Math.floor(between(1, 5));
      queue--;
      const type = pick(TYPES), hand = handFor(type, ROSTER[id].stance), target = rnd() < 0.8 ? 'head' : 'body';
      const ms = between(150, 340);
      const aim = new THREE.Vector3(camera.position.x * between(0.2, 0.9), tall * (target === 'head' ? between(0.82, 0.98) : between(0.6, 0.72)), between(0.55, 0.92));
      f.setDefense({ guard: false, duck: false, slip: 'none' });
      f.punch({ type, hand, target }, ms, aim);
      punches.push({ t: t + ms / 1000, hand, type: kind(type), level: target });
      next = t + ms / 1000 + (queue ? between(0.05, 0.3) : between(0.4, 1.4));
      busyUntil = next;
    } else if (r < 0.8) {
      const d = pick(['guard', 'low', 'duck', 'left', 'right', 'open', 'open'] as const);
      f.setDefense({ guard: d === 'guard', low: d === 'low', duck: d === 'duck', slip: d === 'left' || d === 'right' ? d : 'none' });
      next = t + between(0.3, 1.1);
    } else if (r < 0.9) {
      const zone = pick(['head-left', 'head-right', 'body-left', 'body-right'] as Zone[]);
      f.react({ outcome: rnd() < 0.7 ? 'hit' : 'block', zone, punch: { type: 'cross', hand: 'right', target: zone.startsWith('head') ? 'head' : 'body' }, strength: rnd(), stagger: false });
      next = t + between(0.5, 1.2);
    } else if (!lively || r > 0.96) next = t + Math.min(4, f.perform(pick(['taunt', 'intro', 'win'] as const)));
    else {
      f.setCondition({ hurt: rnd(), tired: rnd(), dazed: 0 });
      next = t + between(0.4, 1.5);
    }
  };

  const frames = Math.round(SECS * fps), dt = 1 / fps;
  const pts: number[][] = [];
  let lw = 0, lh = 0, crop: Crop | null = null;
  const lumas: Uint8Array[] = [];
  const input = new Uint8Array(192 * 192 * 3);
  for (let i = -20; i < frames; i++) {
    const t = i * dt;
    if (i >= 0) act(t);
    renderer.setRenderTarget(sum);
    renderer.clear();
    for (let s = 0; s < SUB; s++) {
      f.update(s ? (dt * shutter) / SUB : dt * (1 - (shutter * (SUB - 1)) / SUB));
      for (const h of hands) h.scale.setScalar(fist);
      if (i < 0) continue;
      renderer.setRenderTarget(one);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(sum);
      renderer.autoClear = false;
      quad.material = add;
      renderer.render(quadScene, flat);
      renderer.autoClear = true;
    }
    if (i < 0) continue;
    quad.material = out;
    renderer.setRenderTarget(final);
    renderer.render(quadScene, flat);
    renderer.readRenderTargetPixels(final, 0, 0, W, H, px);
    if (SHOW) {
      renderer.setRenderTarget(null);
      renderer.render(quadScene, flat);
    }
    const l = shrink(px, W, H, 1, W * 4, (k) => px[k], 4);
    [lw, lh] = [l.w, l.h];
    lumas.push(l.data);
    const c: Crop = crop ?? fullCrop(W, H);
    cropRgb(px, W, H, W * 4, false, c, 192, input);
    const p = toPoints(await infer(input), c, H);
    crop = nextCrop(p, W, H, crop);
    pts.push(JOINTS.flatMap((j) => [+p[j].x.toFixed(4), +p[j].y.toFixed(4), +p[j].c.toFixed(2)]));
  }
  scene.remove(f.object);
  const name = `syn-${q.get('seed') ?? 1}-${n}`;
  if (SAVE) {
    const all = new Uint8Array(lumas.length * lw * lh);
    lumas.forEach((l, i) => all.set(l, i * lw * lh));
    const post = (file: string, body: BodyInit) => fetch(SAVE + file, { method: 'POST', body });
    await post(`${name}.u8`, all);
    await post(`${name}.json`, JSON.stringify({ name, id, fps, w: lw, h: lh, bare, joints: JOINTS, punches: punches.filter((p) => p.t < SECS), pts }));
  }
  log(`${n + 1}/${CLIPS} ${id} ${fps} fps, ${punches.length} punches ${busyUntil ? '' : ''}`);
}

await loadLiteRt('/litert/', { threads: crossOriginIsolated });
const model = await loadAndCompile('/models/movenet_lightning_int8.tflite', { accelerator: 'wasm', cpuOptions: { numThreads: 2 } });
const infer = async (x: Uint8Array): Promise<Float32Array> => {
  const a = new Tensor(x, [1, 192, 192, 3]);
  const r = await model.run(a);
  const o = Array.isArray(r) ? r[0] : Object.values(r as Record<string, Tensor>)[0];
  const v = Float32Array.from(o.toTypedArray() as Float32Array);
  o.delete();
  a.delete();
  return v;
};
for (let n = 0; n < CLIPS; n++) await clip(n, infer);
console.log('BENCH DONE');
