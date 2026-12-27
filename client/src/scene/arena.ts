import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildBodies, buildCards, buildContacts, buildFlashes, crowdLight, type CrowdLight, type Placement } from './arena-crowd.ts';
import { buildBeams, buildDust, buildHalos, buildPuffs, type Beam, type Puff } from './arena-fx.ts';
import { arenaUniforms, bakedMaterial, makeWet, type ArenaUniforms } from './arena-materials.ts';

/** Half the distance between opposite ropes, metres. */
export const RING_HALF = 3.2;

export type ArenaId = 'grand' | 'gym' | 'rooftop';
/** normal: the fight. knockdown: the house goes dark around the ring. final: last round, hot and golden. */
export type ArenaMood = 'normal' | 'knockdown' | 'final';
/** 0 behind the player, 1 right, 2 behind the opponent, 3 left. */
export type RopeSide = 0 | 1 | 2 | 3;

export interface Arena {
  readonly id: ArenaId;
  readonly group: THREE.Group;
  /** Lights for the fighters; the arena itself is baked and ignores them. The key is the only shadow caster. */
  readonly lights: FighterLights;
  /** Reflections for glossy materials, captured from the finished arena. */
  readonly env: THREE.Texture;
  update(t: number, dt: number): void;
  /** Adds noise and movement to the crowd, 0 to 1. It dies down by itself. */
  excite(k: number): void;
  setMood(m: ArenaMood): void;
  /** Somebody fell or was pushed into the ropes. */
  ropeHit(side: RopeSide, strength?: number): void;
  dispose(): void;
}

export interface FighterLights {
  key: THREE.SpotLight;
  rimA: THREE.DirectionalLight;
  rimB: THREE.DirectionalLight;
  fill: THREE.HemisphereLight;
}

interface LightSpec {
  color: number;
  k: number;
  at: [number, number, number];
}

interface ArenaSpec {
  background: number;
  fog: { color: number; start: number; density: number; max: number };
  key: LightSpec & { angle: number };
  rimA: LightSpec;
  rimB: LightSpec;
  fill: { sky: number; ground: number; k: number };
  env: number;
  crowd: { front: number; frontK: number; frontAt: [number, number, number]; reach: number; rimL: number; rimLK: number; rimR: number; rimRK: number; ambient: number; ambientK: number };
  /** How far moods may recolour the rims, 0 to 1. Low where a rim doubles as light on the fighter's front. */
  moodRims: number;
  /** Whether spotlights roam over the stands. */
  sweeps: boolean;
  flashes: number;
  beams: Beam[];
  puffs: Puff[];
  dust?: { n: number; min: [number, number, number]; max: [number, number, number]; color: number; size: number };
  /** Light that remains in the fighters' shadow; brighter baked light than this gets cut down to it. */
  shade: number;
  /** Material that gets wet reflections, and the box its surroundings stand on. */
  wet?: { mats: string[]; min: [number, number, number]; max: [number, number, number]; at: [number, number, number] };
}

const SPECS: Record<ArenaId, ArenaSpec> = {
  grand: {
    background: 0x05060d,
    fog: { color: 0x111836, start: 6, density: 0.036, max: 0.6 },
    key: { color: 0xfff0dc, k: 190, at: [0.7, 7.2, 2.4], angle: 0.52 },
    rimA: { color: 0xff3a48, k: 3.2, at: [-4.5, 3.6, -4.2] },
    rimB: { color: 0x4a86ff, k: 3.6, at: [4.6, 3.8, -4.0] },
    fill: { sky: 0xb8c4e8, ground: 0x8a7a68, k: 1.25 },
    env: 0.55,
    crowd: { front: 0xffe2c0, frontK: 1.7, frontAt: [0, 5.5, 0], reach: 8.5, rimL: 0x3f63ff, rimLK: 0.42, rimR: 0xc23cff, rimRK: 0.3, ambient: 0x5a6cb0, ambientK: 0.055 },
    shade: 0xa09c9c,
    moodRims: 1,
    sweeps: true,
    flashes: 90,
    beams: [],
    puffs: [],
  },
  gym: {
    background: 0x15110d,
    fog: { color: 0x8a7458, start: 3, density: 0.03, max: 0.3 },
    key: { color: 0xffd9a4, k: 330, at: [-7.4, 4.6, -1.2], angle: 0.34 },
    rimA: { color: 0xffe6c4, k: 1.1, at: [2.2, 3.4, 4.6] },
    rimB: { color: 0xbcd6ff, k: 1.3, at: [4.0, 3.2, -4.0] },
    fill: { sky: 0xd8dfe8, ground: 0x9a7f60, k: 1.5 },
    env: 0.6,
    crowd: { front: 0xffe0b4, frontK: 1.3, frontAt: [-20, 11, 1], reach: 60, rimL: 0xffdca8, rimLK: 0.5, rimR: 0xbcd6ff, rimRK: 0.35, ambient: 0xc9c4b8, ambientK: 0.34 },
    shade: 0x9aa0ac,
    moodRims: 0.22,
    sweeps: false,
    flashes: 0,
    beams: [],
    puffs: [],
    dust: { n: 170, min: [-7.5, -0.2, -6.5], max: [3.5, 3.6, 4], color: 0xffdfae, size: 0.014 },
  },
  rooftop: {
    background: 0x070a16,
    fog: { color: 0x1a1428, start: 8, density: 0.02, max: 0.5 },
    key: { color: 0xffe2bc, k: 150, at: [1.8, 6.0, 3.0], angle: 0.55 },
    rimA: { color: 0xff3f8e, k: 3.4, at: [-4.4, 2.8, -4.2] },
    rimB: { color: 0x37b8ff, k: 3.4, at: [4.8, 3.2, -3.6] },
    fill: { sky: 0x8f9cd0, ground: 0x7a6a78, k: 1.0 },
    env: 0.7,
    crowd: { front: 0xffd8b0, frontK: 0.95, frontAt: [0, 4.5, 0], reach: 9, rimL: 0xff4f9a, rimLK: 0.5, rimR: 0x40b4ff, rimRK: 0.5, ambient: 0x6a6fa8, ambientK: 0.12 },
    shade: 0x6c6680,
    moodRims: 1,
    sweeps: false,
    flashes: 14,
    beams: [],
    puffs: [],
    wet: { mats: ['roof'], min: [-9.5, -0.7, -9.5], max: [9.5, 14, 9.5], at: [0, 1.4, 0] },
  },
};

/** Extra air per arena, tuned against the baked geometry. */
function dressAir(): void {
  const grand = SPECS.grand;
  for (const [x, z, c] of [[-4.1, -4.1, 0xffe6c8], [4.1, -4.1, 0xffe6c8], [-4.1, 4.1, 0xffe6c8], [4.1, 4.1, 0xffe6c8], [0, -4.3, 0xfff2e0], [0, 4.3, 0xfff2e0]] as const) {
    grand.beams.push({ from: [x, 7.0, z], to: [x * 0.25, 0, z * 0.25], color: c, r0: 0.16, r1: 1.5, k: 0.085 });
  }
  for (const [x, z, c, s] of [[-7, -12, 0x3a5cff, 1.6], [7, -12, 0xff2e58, 1.6], [-3.4, -19.5, 0x9a4dff, 2.2], [3.4, -19.5, 0x3a8cff, 2.2]] as const) {
    grand.beams.push({ from: [x, 9.5, z], to: [x * 0.8, -1, z * 0.62], color: c, r0: 0.12, r1: 1.3, k: 0.12, swing: s });
  }
  grand.beams.push({ from: [-6, 11, -6], to: [0, 0, 0], color: 0xdfe8ff, r0: 0.12, r1: 1.7, k: 0.1, follow: 1 });
  grand.beams.push({ from: [6, 11, 6], to: [0, 0, 0], color: 0xdfe8ff, r0: 0.12, r1: 1.7, k: 0.1, follow: 2 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.5;
    grand.puffs.push({ at: [Math.sin(a) * 11, 3.2, Math.cos(a) * 11], w: 15, h: 6.5, color: 0x5a74d8, k: 0.055, rise: 0 });
  }
  const roof = SPECS.rooftop;
  roof.puffs.push(
    { at: [-6.3, 1.7, -6.6], w: 1.9, h: 3.4, color: 0xc7a9d8, k: 0.16, rise: 1 },
    { at: [7.0, 1.6, 2.4], w: 1.6, h: 3.0, color: 0xc7b0c8, k: 0.12, rise: 1 },
  );
}
dressAir();

const files = new Map<string, Promise<unknown>>();
/** Shared by every arena on the page: people and their textures load once. */
function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  let p = files.get(key) as Promise<T> | undefined;
  if (!p) {
    p = load();
    files.set(key, p);
    p.catch(() => files.delete(key));
  }
  return p;
}

interface People {
  color: THREE.Texture;
  shade: THREE.Texture;
  skin: THREE.Texture;
  models: Map<string, THREE.BufferGeometry>;
}

function loadPeople(): Promise<People> {
  return once('people', async () => {
    const tex = async (f: string, flipY = true) => {
      const t = await new THREE.TextureLoader().loadAsync(`/arenas/${f}`);
      t.flipY = flipY;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 2;
      return t;
    };
    const [color, shade, skin, gltf] = await Promise.all([
      tex('crowd_color.webp'), tex('crowd_shade.webp'), tex('people_skin.webp', false), new GLTFLoader().loadAsync('/arenas/people.glb'),
    ]);
    const models = new Map<string, THREE.BufferGeometry>();
    gltf.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) models.set(o.name, o.geometry as THREE.BufferGeometry);
    });
    return { color, shade, skin, models };
  });
}

/** Metres around the middle of the ring that the shadow map covers. */
const SHADOW_REACH = 2.1;

/** The same four lights in every arena, so swapping arenas never recompiles the fighters' shaders. */
function lightRig(id: ArenaId): FighterLights {
  const s = SPECS[id];
  const key = new THREE.SpotLight(s.key.color, s.key.k, 0, s.key.angle, 0.6, 2);
  key.position.set(...s.key.at);
  key.target.position.set(0, 0.6, -0.2);
  key.castShadow = true;
  key.shadow.mapSize.set(512, 512);
  key.shadow.camera.near = 2;
  key.shadow.camera.far = 14;
  // three spreads five dithered taps over the radius. Past one texel the dither shows as dots on skin, so the
  // softness comes from the texel instead: about 8 mm, with the map covering the fighters and not the whole ring.
  key.shadow.focus = Math.atan(SHADOW_REACH / key.position.distanceTo(key.target.position)) / s.key.angle;
  key.shadow.radius = 1;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.03;
  const rim = (l: LightSpec) => {
    const d = new THREE.DirectionalLight(l.color, l.k);
    d.position.set(...l.at);
    d.target.position.set(0, 1.1, 0);
    return d;
  };
  return { key, rimA: rim(s.rimA), rimB: rim(s.rimB), fill: new THREE.HemisphereLight(s.fill.sky, s.fill.ground, s.fill.k) };
}

function rigObjects(l: FighterLights): THREE.Object3D[] {
  return [l.key, l.key.target, l.rimA, l.rimA.target, l.rimB, l.rimB.target, l.fill];
}

/** Local matrices are computed once; nothing in the arena moves on the CPU. */
function freeze(o: THREE.Object3D): void {
  o.traverse((c) => {
    c.updateMatrix();
    c.matrixAutoUpdate = false;
  });
}

/**
 * Loads one arena, puts it in the scene with its lights and reflections, and returns its controls.
 * `clear` runs right before it appears, to take away whatever stood in for it.
 */
export async function loadArena(id: ArenaId, scene: THREE.Scene, renderer: THREE.WebGLRenderer, clear?: () => void): Promise<Arena> {
  const spec = SPECS[id];
  const [gltf, people] = await Promise.all([new GLTFLoader().loadAsync(`/arenas/${id}.glb`), loadPeople()]);
  const u = arenaUniforms(spec.fog.color, spec.fog.start, spec.fog.density, spec.fog.max);
  const light = crowdLight();
  const group = new THREE.Group();
  group.name = `arena-${id}`;
  const own: { dispose(): void }[] = [];
  const wetMats: THREE.ShaderMaterial[] = [];
  let seats: number[] = [];
  let bodies: Placement[] = [];
  let halos: number[] = [];

  const meshes: THREE.Mesh[] = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (o.userData.crowd) seats = o.userData.crowd as number[];
    if (o.userData.halos) halos = o.userData.halos as number[];
    if (o.userData.people) bodies = JSON.parse(o.userData.people as string) as Placement[];
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  for (const m of meshes) {
    const src = m.material as THREE.MeshStandardMaterial;
    // Primitives of one Blender object arrive as siblings named after it.
    const kind = (['sway', 'rope', 'receive', 'emit'] as const).find((k) => m.name.startsWith(k) || m.parent?.name.startsWith(k)) ?? 'static';
    const mat = bakedMaterial(src, kind, u, spec.shade);
    m.applyMatrix4(m.parent!.matrixWorld);
    m.material = mat;
    m.receiveShadow = kind === 'receive';
    if (kind === 'sway' || kind === 'rope') m.frustumCulled = false;
    m.renderOrder = mat.transparent ? 2 : kind === 'receive' ? 0 : 1;
    if (spec.wet?.mats.includes(mat.name)) wetMats.push(mat);
    group.add(m);
    own.push(m.geometry, mat, ...[src.map, src.emissiveMap].filter((t): t is THREE.Texture => !!t));
    src.dispose();
  }

  if (seats.length) {
    const cards = buildCards(seats, people, u, light);
    cards.renderOrder = 1;
    group.add(cards);
    own.push(cards.geometry, cards.material as THREE.Material);
  }
  if (bodies.length) {
    const b = buildBodies(people.models, people.skin, bodies, u, light);
    group.add(b);
    own.push(b.geometry, b.material as THREE.Material);
  }
  // Seated rows hide their own floor; people on their feet and ringside need grounding.
  const feet = bodies.flatMap(([, x, y, z]) => [x, y, z, 0.55]);
  for (let i = 0; i < seats.length; i += 4) if (seats[i + 3]) feet.push(seats[i], seats[i + 1], seats[i + 2], 0.45);
  if (feet.length) {
    const c = buildContacts(feet);
    c.renderOrder = 2;
    group.add(c);
    own.push(c.geometry, c.material as THREE.Material);
  }
  const spots: THREE.Vector3[] = [];
  for (let i = 0; i < seats.length; i += 4) spots.push(new THREE.Vector3(seats[i], seats[i + 1] + (seats[i + 3] ? 1.62 : 1.3), seats[i + 2]));
  const flashes = spec.flashes && spots.length ? buildFlashes(spots, spec.flashes, 11) : null;
  const air: THREE.Object3D[] = [];
  if (spec.beams.length) air.push(buildBeams(spec.beams, u, light));
  if (spec.puffs.length) air.push(buildPuffs(spec.puffs, u));
  if (halos.length) air.push(buildHalos(halos, u));
  if (spec.dust) {
    const d = spec.dust;
    air.push(buildDust(d.n, new THREE.Vector3(...d.min), new THREE.Vector3(...d.max), d.color, d.size, u));
  }
  for (const o of [...air, ...(flashes ? [flashes.object] : [])]) {
    o.renderOrder = 3;
    const m = o as THREE.Mesh;
    own.push(m.geometry, m.material as THREE.Material);
  }

  // Crowd light levels; update() scales them with the mood.
  const front = new THREE.Color(spec.crowd.front).multiplyScalar(spec.crowd.frontK);
  const rimL = new THREE.Color(spec.crowd.rimL).multiplyScalar(spec.crowd.rimLK);
  const rimR = new THREE.Color(spec.crowd.rimR).multiplyScalar(spec.crowd.rimRK);
  light.uAmbient.value.set(spec.crowd.ambient).multiplyScalar(spec.crowd.ambientK);
  light.uFrontAt.value.set(...spec.crowd.frontAt);
  light.uReach.value = spec.crowd.reach;
  light.uFront.value.copy(front);
  light.uRimL.value.copy(rimL);
  light.uRimR.value.copy(rimR);

  freeze(group);
  group.updateMatrixWorld(true);

  // One look around from the middle of the ring gives the fighters their reflections and the wet roof its mirror.
  const cube = new THREE.WebGLCubeRenderTarget(spec.wet ? 512 : 256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const at = new THREE.Vector3(...(spec.wet?.at ?? [0, 1.3, 0]));
  const probe = new THREE.CubeCamera(0.3, 200, cube);
  probe.position.copy(at);
  probe.updateMatrixWorld(true);
  const clearColor = renderer.getClearColor(new THREE.Color()), clearAlpha = renderer.getClearAlpha();
  renderer.setClearColor(spec.background, 1);
  probe.update(renderer, group as unknown as THREE.Scene);
  renderer.setClearColor(clearColor, clearAlpha);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTarget = pmrem.fromCubemap(cube.texture);
  pmrem.dispose();
  own.push(envTarget);
  if (spec.wet) {
    for (const m of wetMats) makeWet(m, { env: cube.texture, min: new THREE.Vector3(...spec.wet.min), max: new THREE.Vector3(...spec.wet.max), at });
    own.push(cube);
  } else cube.dispose();
  for (const o of [...air, ...(flashes ? [flashes.object] : [])]) group.add(o);

  const lights = lightRig(id);
  const rig = rigObjects(lights);
  const base = { key: lights.key.intensity, rimA: lights.rimA.intensity, rimB: lights.rimB.intensity, fill: lights.fill.intensity };
  const rimAColor = lights.rimA.color.clone(), rimBColor = lights.rimB.color.clone();
  const gold = new THREE.Color(0xffb43a), alarm = new THREE.Color(0xff1e24);

  // Compiled against the lights already in the scene, which are the same four, then swapped within one frame.
  await renderer.compileAsync(group, new THREE.PerspectiveCamera(), scene).catch(() => undefined);
  clear?.();
  scene.add(group, ...rig);
  scene.background = new THREE.Color(spec.background);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = spec.env;
  scene.fog = null;

  let mood: ArenaMood = 'normal';
  /** How far each mood has faded in. */
  const mix = { knockdown: 0, final: 0 };
  let excitement = 0;
  /** Where the roaming spotlights are on their paths; runs faster when the crowd is loud. */
  let roam = 0;
  const rope = Array.from({ length: 4 }, () => ({ x: 0, v: 0 }));
  const tint = new THREE.Color();
  const fog = u.uFogColor.value.clone();

  const arena: Arena = {
    id,
    group,
    lights,
    env: envTarget.texture,
    update(t, dt) {
      u.uTime.value = t % 3600;
      excitement *= Math.exp(-dt * 0.55);
      const e = Math.min(1, excitement + mix.final * 0.16 + mix.knockdown * 0.35);
      light.uExcite.value += (e - light.uExcite.value) * Math.min(1, dt * 6);
      for (const m of ['knockdown', 'final'] as const) mix[m] += ((mood === m ? 1 : 0) - mix[m]) * Math.min(1, dt * (mood === m ? 3 : 1.4));
      const { knockdown: kd, final: fin } = mix;

      // Knockdown: the house drops away around a lit ring and the rims pulse red. Final: hot and golden.
      const room = (1 - 0.6 * kd) * (1 + 0.12 * fin);
      u.uLight.value.setRGB(room * (1 + 0.14 * fin + 0.22 * kd), room * (1 - 0.02 * fin - 0.08 * kd), room * (1 - 0.18 * fin));
      u.uRing.value.setRGB(1 + 0.04 * fin, 1 - 0.03 * kd, 1 + 0.02 * kd - 0.07 * fin);
      u.uGlow.value.setRGB(1 + 0.25 * fin - 0.45 * kd, 1 + 0.12 * fin - 0.62 * kd, 1 - 0.05 * fin - 0.55 * kd);
      const pulse = 0.5 + 0.5 * Math.sin(t * 5.2);
      lights.key.intensity = base.key * (1 + 0.05 * fin);
      const mr = spec.moodRims;
      lights.rimA.color.copy(rimAColor).lerp(gold, fin * 0.75 * mr).lerp(alarm, kd * 0.9 * mr);
      lights.rimB.color.copy(rimBColor).lerp(gold, fin * 0.45 * mr).lerp(alarm, kd * 0.75 * mr);
      lights.rimA.intensity = base.rimA * (1 + mr * (0.5 * fin + kd * (0.4 + 0.8 * pulse)));
      lights.rimB.intensity = base.rimB * (1 + mr * (0.35 * fin + kd * (0.4 + 0.8 * (1 - pulse))));
      lights.fill.intensity = base.fill * (1 - 0.4 * kd);
      light.uFront.value.copy(front).multiplyScalar((1 - 0.62 * kd) * (1 + 0.25 * light.uExcite.value));
      light.uRimL.value.copy(rimL).lerp(tint.copy(gold).multiplyScalar(spec.crowd.rimLK * 2), fin * 0.8).lerp(tint.copy(alarm).multiplyScalar(spec.crowd.rimLK * 1.3), kd * 0.85).multiplyScalar(1 + 0.4 * light.uExcite.value);
      light.uRimR.value.copy(rimR).lerp(tint.copy(gold).multiplyScalar(spec.crowd.rimRK * 2), fin * 0.55).lerp(tint.copy(alarm).multiplyScalar(spec.crowd.rimRK * 1.6), kd * 0.85);
      u.uFogColor.value.copy(fog).lerp(tint.setRGB(0.05, 0.028, 0.008), fin * 0.45).lerp(tint.setRGB(0.028, 0.002, 0.004), kd * 0.8 * (spec.wet || spec.sweeps ? 1 : 0.3));

      if (spec.sweeps) {
        roam += dt * (1 + 1.4 * light.uExcite.value);
        const on = 0.18 + 0.7 * light.uExcite.value + 0.25 * fin;
        const a = roam * 0.23, b = roam * 0.19 + 2.4;
        light.uSweepA.value.set(Math.sin(a) * 13, Math.cos(a * 0.8) * 13, 3.2, on);
        light.uSweepB.value.set(Math.sin(b) * 13, Math.cos(b * 0.9) * 13, 3.2, on);
      }
      if (flashes) {
        flashes.excite.value = light.uExcite.value;
        flashes.update(t, dt);
      }
      // Each rope side is a damped spring; the shader spreads its travel along the rope.
      const h = Math.min(dt, 1 / 30);
      rope.forEach((r, i) => {
        r.v += (-420 * r.x - 7.5 * r.v) * h;
        r.x += r.v * h;
        u.uRope.value[i] = r.x;
      });
    },
    excite(k) {
      excitement = Math.min(1.1, excitement + k);
    },
    setMood(m) {
      mood = m;
    },
    ropeHit(side, strength = 1) {
      rope[side].v += 4.2 * strength;
    },
    dispose() {
      scene.remove(group, ...rig);
      if (scene.environment === envTarget.texture) scene.environment = null;
      lights.key.shadow.dispose();
      for (const o of own) o.dispose();
    },
  };
  group.userData.excite = (k: number) => arena.excite(k);
  arena.update(0, 0.016);
  return arena;
}

export interface ArenaSlot {
  update(t: number): void;
  /** Resolves with the real arena once it has replaced the placeholder. */
  readonly ready: Promise<Arena>;
  /** The arena on screen, null while the placeholder stands in. */
  readonly arena: Arena | null;
}

/**
 * Synchronous entry for Stage: puts a dark lit canvas in the scene at once and swaps the arena in when
 * it has loaded. The renderer is picked up from the first frame.
 */
export function buildArena(scene: THREE.Scene, id: ArenaId = 'grand'): ArenaSlot {
  const spec = SPECS[id];
  scene.background = new THREE.Color(spec.background);
  const hold = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(7.9, 7.9), new THREE.MeshStandardMaterial({ color: 0x4a4a4e, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  const rig = lightRig(id);
  const { key } = rig;
  hold.add(floor, ...rigObjects(rig));
  scene.add(hold);

  let arena: Arena | null = null;
  let last = 0;
  const before = scene.onBeforeRender;
  const ready = new Promise<Arena>((resolve, reject) => {
    scene.onBeforeRender = (renderer, ...rest) => {
      scene.onBeforeRender = before;
      before.call(scene, renderer, ...rest);
      // Out of the running frame: loading renders the reflection cube.
      setTimeout(() => {
        const clear = () => {
          scene.remove(hold);
          floor.geometry.dispose();
          floor.material.dispose();
          key.shadow.dispose();
        };
        loadArena(id, scene, renderer as THREE.WebGLRenderer, clear).then((a) => {
          arena = a;
          resolve(a);
        }, reject);
      }, 0);
    };
  });
  // The placeholder stays usable if a file is missing.
  ready.catch((e: unknown) => console.error('arena failed to load', e));
  return {
    ready,
    get arena() {
      return arena;
    },
    update(t) {
      const dt = Math.min(0.05, Math.max(0, t - last));
      last = t;
      arena?.update(t, dt);
    },
  };
}

/** Reaches the arena through the scene, for callers that only hold the scene. */
export function exciteCrowd(scene: THREE.Scene, k: number): void {
  scene.traverse((o) => (o.userData as { excite?: (k: number) => void }).excite?.(k));
}

export type { ArenaUniforms, CrowdLight };
