import * as THREE from 'three';
import { FOG_PARS, OUTPUT, type ArenaUniforms } from './arena-materials.ts';
import { glowTexture } from './fx.ts';

/**
 * Spectators. Distant people are instanced cards cut from an atlas of rendered humans; people at
 * ringside are low-poly meshes merged into one draw. Both use the same three lights (front, back left,
 * back right), so a mood change moves the whole crowd together.
 */

export interface CrowdLight {
  /** Light from the ring onto faces. */
  uFront: { value: THREE.Color };
  uRimL: { value: THREE.Color };
  uRimR: { value: THREE.Color };
  uAmbient: { value: THREE.Color };
  /** Where the front light comes from, for the 3D people. */
  uFrontAt: { value: THREE.Vector3 };
  /** Distance in metres at which the front light has dropped to half. */
  uReach: { value: number };
  /** Two roaming spotlights on the stands: xz centre, radius, strength. */
  uSweepA: { value: THREE.Vector4 };
  uSweepB: { value: THREE.Vector4 };
  /** 0 calm to 1 on their feet. */
  uExcite: { value: number };
}

export function crowdLight(): CrowdLight {
  return {
    uFront: { value: new THREE.Color(1, 1, 1) },
    uRimL: { value: new THREE.Color(1, 1, 1) },
    uRimR: { value: new THREE.Color(1, 1, 1) },
    uAmbient: { value: new THREE.Color(0.1, 0.1, 0.1) },
    uFrontAt: { value: new THREE.Vector3(0, 5, 0) },
    uReach: { value: 8 },
    uSweepA: { value: new THREE.Vector4() },
    uSweepB: { value: new THREE.Vector4() },
    uExcite: { value: 0 },
  };
}

/** Atlas layout written by crowd_atlas.py. */
const PEOPLE = 21;
/** Rows: sit, lean, clap open, clap shut, cheer, film, stand, arms folded. */
const ROWS = 8;
/** Card size in metres and the height of its lower edge above the seat's floor. */
const CARD_W = 1;
const CARD_H = 2;
const CARD_Y = 0.32;

const SHIRTS = [0x8c1d22, 0x23407c, 0x1c1d22, 0xd8d4c8, 0x35523c, 0x6d6f76, 0xb98a2e, 0x4a2c5e, 0x2c6f7a, 0xa9512c, 0x15161a, 0xe8e4da, 0x552127, 0x3a4356];

/** Deterministic random so the same people sit in the same seats every time. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const LIGHT_PARS = /* glsl */ `
  uniform vec3 uFront, uRimL, uRimR, uAmbient;
  uniform float uReach;
  uniform vec4 uSweepA, uSweepB;
  float sweep(vec4 s, vec2 p) {
    vec2 d = (p - s.xy) / s.z;
    return s.w * exp(-dot(d, d) * 2.0);
  }
  float reach(vec2 p) {
    float d = length(p) / uReach;
    return 1.0 / (1.0 + d * d);
  }`;

const CARD_VERT = /* glsl */ `
  attribute vec3 aAt;
  attribute vec4 aWho;  // person, flip, scale, phase
  attribute vec4 aTint; // shirt colour, 1 when this person always stands
  uniform float uTime;
  uniform float uExcite;
  varying vec2 vUv;
  varying vec2 vCell;
  varying vec3 vTint;
  varying vec2 vAt;
  varying float vDist;
  float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  void main() {
    float ph = aWho.w;
    // Everyone re-decides what to do every two seconds or so, at their own moment.
    float beat = floor(uTime * 0.55 + ph * 7.0);
    float mood = hash(beat * 1.31 + ph * 53.0);
    float bold = hash(ph * 91.0);
    float e = uExcite;
    float up = step(mood, e * (0.35 + 0.75 * bold));
    float clapping = step(mood, 0.10 + e * 1.3) * (1.0 - up);
    float phone = step(0.93 - 0.10 * e, hash(ph * 17.0)) * (1.0 - up);
    float frame = step(0.6, hash(floor(uTime * 0.12 + ph * 5.0) + ph));
    frame = mix(frame, 2.0 + step(0.5, fract(uTime * (3.2 + bold) + ph)), clapping);
    frame = mix(frame, 5.0, phone);
    frame = mix(frame, 4.0, up);
    // People on their feet have their own calm poses.
    if (aTint.w > 0.5 && frame < 3.5) frame = 6.0 + step(0.62, bold);
    vCell = vec2(aWho.x, floor(frame + 0.5));
    // Each pose gets only the part of its cell it fills. Empty card pixels were most of the crowd's cost.
    vec2 fill = frame < 3.5 ? vec2(0.82, 0.58) : frame < 4.5 ? vec2(0.91, 0.95) : vec2(0.71, 0.79);
    vec2 q = vec2(0.5 + position.x * fill.x, (position.y + 0.5) * fill.y);
    vUv = vec2(aWho.y > 0.5 ? 1.0 - q.x : q.x, q.y);
    vTint = aTint.rgb;
    vec3 at = aAt;
    float hop = up * abs(sin(uTime * (6.0 + 2.0 * bold) + ph * 20.0)) * 0.10 * e;
    vec3 f = cameraPosition - at;
    vec3 right = normalize(vec3(f.z, 0.0, -f.x));
    float sway = sin(uTime * (0.7 + bold) + ph * 30.0) * 0.012 * (1.0 + 3.0 * e);
    vec3 p = at + right * ((q.x - 0.5) * ${CARD_W}.0 * aWho.z + sway * q.y * 2.0);
    p.y += (${CARD_Y} + q.y * ${CARD_H}.0) * aWho.z + hop;
    // From straight above a card looks like somebody lying down; the overhead camera folds those away.
    p = mix(p, at, smoothstep(0.85, 0.95, f.y / max(0.1, length(f.xz))));
    vAt = at.xz;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    vDist = length(mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;

const CARD_FRAG = /* glsl */ `
  uniform sampler2D uColor;
  uniform sampler2D uShade;
  varying vec2 vUv;
  varying vec2 vCell;
  varying vec3 vTint;
  varying vec2 vAt;
  varying float vDist;
  ${LIGHT_PARS}
  ${FOG_PARS}
  void main() {
    vec2 uv = vec2((vCell.x + 0.008 + vUv.x * 0.984) / ${PEOPLE}.0, 1.0 - (vCell.y + 1.0 - (0.004 + vUv.y * 0.992)) / ${ROWS}.0);
    vec4 a = texture2D(uColor, uv);
    // Sharpened coverage: crisp edges with multisampling, no sorting needed.
    float cover = clamp((a.a - 0.5) / max(fwidth(a.a), 0.001) + 0.5, 0.0, 1.0);
    if (cover < 0.05) discard;
    vec4 s = texture2D(uShade, uv);
    vec3 c = a.rgb * mix(vec3(1.0), vTint, s.a);
    float beam = sweep(uSweepA, vAt) + sweep(uSweepB, vAt);
    // The front pass was rendered dim to keep its shading; 2.2 brings it back to full light.
    vec3 l = uAmbient + uFront * s.r * 2.2 * (reach(vAt) + beam * 1.6) + (uRimL * s.g + uRimR * s.b) * 1.4;
    // Knees sink into the row in front.
    l *= smoothstep(-0.06, 0.26, vUv.y);
    gl_FragColor = vec4(haze(c * l, vDist), cover);
    ${OUTPUT}
  }`;

export interface Crowd {
  object: THREE.Object3D;
  update(t: number, dt: number): void;
}

export interface CrowdTextures {
  color: THREE.Texture;
  shade: THREE.Texture;
}

/** seats: x, y, z, kind (1 stands all the time) per person. */
export function buildCards(seats: ArrayLike<number>, tex: CrowdTextures, u: ArenaUniforms, light: CrowdLight): THREE.Mesh {
  const n = seats.length / 4;
  const rnd = seeded(41);
  // Nearest first: the ring is in the middle, so inner rows hide outer ones and early depth rejects them.
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.hypot(seats[a * 4], seats[a * 4 + 2]) - Math.hypot(seats[b * 4], seats[b * 4 + 2]));
  const at = new Float32Array(n * 3), who = new Float32Array(n * 4), tint = new Float32Array(n * 4);
  const c = new THREE.Color();
  let last = -1;
  order.forEach((s, i) => {
    at.set([seats[s * 4] + (rnd() - 0.5) * 0.08, seats[s * 4 + 1], seats[s * 4 + 2] + (rnd() - 0.5) * 0.06], i * 3);
    let p = Math.floor(rnd() * PEOPLE);
    if (p === last) p = (p + 1 + Math.floor(rnd() * (PEOPLE - 1))) % PEOPLE;
    last = p;
    who.set([p, rnd() < 0.5 ? 1 : 0, 0.94 + rnd() * 0.12, rnd()], i * 4);
    c.setHex(SHIRTS[Math.floor(rnd() * SHIRTS.length)]);
    const v = 1.15 + rnd() * 0.5;
    tint.set([c.r * v + 0.015, c.g * v + 0.015, c.b * v + 0.015, seats[s * 4 + 3]], i * 4);
  });
  const g = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  g.index = quad.index;
  g.setAttribute('position', quad.getAttribute('position'));
  g.setAttribute('uv', quad.getAttribute('uv'));
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 3));
  g.setAttribute('aWho', new THREE.InstancedBufferAttribute(who, 4));
  g.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 4));
  g.instanceCount = n;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'crowd-cards',
    uniforms: { ...u, ...light, uColor: { value: tex.color }, uShade: { value: tex.shade } },
    vertexShader: CARD_VERT,
    fragmentShader: CARD_FRAG,
    alphaToCoverage: true,
    side: THREE.DoubleSide,
  }));
  mesh.frustumCulled = false;
  mesh.name = 'crowd-cards';
  return mesh;
}

const BODY_VERT = /* glsl */ `
  attribute vec3 aPose;  // offset to the second pose
  attribute vec4 aTint;  // shirt colour, phase
  attribute float aRate; // how lively this pose is
  uniform float uTime;
  uniform float uExcite;
  uniform vec3 uFrontAt;
  varying vec2 vUv;
  varying vec3 vTint;
  varying vec3 vL;
  varying vec2 vAt;
  varying float vDist;
  void main() {
    vUv = uv;
    vTint = aTint.rgb;
    float ph = aTint.w * 40.0;
    float w = mix(0.55, 7.5, clamp(aRate * uExcite * 1.4, 0.0, 1.0));
    // Mostly still, with a short move now and then; clappers speed up with the fight.
    float k = 0.5 - 0.5 * cos(uTime * w + ph);
    k = mix(smoothstep(0.55, 1.0, k), k, clamp(aRate * uExcite * 2.0, 0.0, 1.0));
    vec3 p = position + aPose * k;
    p.x += sin(uTime * 0.8 + ph) * 0.004 * p.y;
    vec3 l = normalize(uFrontAt - p);
    vec3 toEye = normalize(cameraPosition - p);
    vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), toEye));
    vec3 back = normalize(vec3(0.0, 0.55, 0.0) - vec3(toEye.x, 0.0, toEye.z));
    vL = vec3(max(0.0, dot(normal, l) * 0.8 + 0.2),
              pow(max(0.0, dot(normal, normalize(back + side * 0.9))), 1.5),
              pow(max(0.0, dot(normal, normalize(back - side * 0.9))), 1.5));
    vAt = p.xz;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    vDist = length(mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;

const BODY_FRAG = /* glsl */ `
  uniform sampler2D uSkin;
  varying vec2 vUv;
  varying vec3 vTint;
  varying vec3 vL;
  varying vec2 vAt;
  varying float vDist;
  ${LIGHT_PARS}
  ${FOG_PARS}
  void main() {
    vec4 a = texture2D(uSkin, vUv);
    vec3 c = a.rgb * mix(vec3(1.0), vTint, a.a);
    vec3 l = uAmbient * 1.6 + uFront * vL.x * reach(vAt) * 1.1 + uRimL * vL.y * 0.8 + uRimR * vL.z * 0.8;
    gl_FragColor = vec4(haze(c * l, vDist), 1.0);
    ${OUTPUT}
  }`;

/** A placed 3D person as the arena files list them: model, x, y, z, turn in radians, tint seed. */
export type Placement = [string, number, number, number, number, number];

/** How lively each model's second pose is when the crowd gets loud. */
const RATE: Record<string, number> = { clap: 1, fan: 0.8, watch: 0.35, lean: 0.25 };

/** Bakes every placement into one geometry: one draw call for all people at ringside. */
export function buildBodies(models: Map<string, THREE.BufferGeometry>, skin: THREE.Texture, list: Placement[], u: ArenaUniforms, light: CrowdLight): THREE.Mesh {
  let verts = 0, idx = 0;
  for (const [name] of list) {
    const g = models.get(name);
    if (!g) throw new Error(`arena: no crowd model ${name}`);
    verts += g.getAttribute('position').count;
    idx += g.index!.count;
  }
  const pos = new Float32Array(verts * 3), nor = new Float32Array(verts * 3), pose = new Float32Array(verts * 3);
  const uv = new Float32Array(verts * 2), tint = new Float32Array(verts * 4), rate = new Float32Array(verts);
  const index = new Uint32Array(idx);
  const v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  const rnd = seeded(97);
  let at = 0, ia = 0;
  for (const [name, x, y, z, turn, seed] of list) {
    const g = models.get(name)!;
    const P = g.getAttribute('position'), N = g.getAttribute('normal'), D = g.getAttribute('_pose'), U = g.getAttribute('uv');
    const phase = rnd();
    c.setHex(SHIRTS[Math.floor(Math.abs(seed)) % SHIRTS.length]);
    const lively = RATE[name.split('_')[0]] ?? 0.2;
    for (let i = 0; i < P.count; i++) {
      const o = at + i;
      v.fromBufferAttribute(P, i).applyAxisAngle(up, turn).add({ x, y, z }).toArray(pos, o * 3);
      v.fromBufferAttribute(N, i).applyAxisAngle(up, turn).toArray(nor, o * 3);
      v.fromBufferAttribute(D, i).applyAxisAngle(up, turn).toArray(pose, o * 3);
      uv[o * 2] = U.getX(i);
      uv[o * 2 + 1] = U.getY(i);
      tint.set([c.r * 1.5 + 0.02, c.g * 1.5 + 0.02, c.b * 1.5 + 0.02, phase], o * 4);
      rate[o] = lively;
    }
    const I = g.index!;
    for (let i = 0; i < I.count; i++) index[ia + i] = I.getX(i) + at;
    at += P.count;
    ia += I.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aPose', new THREE.BufferAttribute(pose, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aTint', new THREE.BufferAttribute(tint, 4));
  g.setAttribute('aRate', new THREE.BufferAttribute(rate, 1));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'crowd-bodies',
    uniforms: { ...u, ...light, uSkin: { value: skin } },
    vertexShader: BODY_VERT,
    fragmentShader: BODY_FRAG,
  }));
  mesh.frustumCulled = false;
  mesh.name = 'crowd-bodies';
  return mesh;
}

/** Soft dark spots under people, who are not part of the bake. spots: x, y, z, radius each. */
export function buildContacts(spots: number[]): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  g.index = quad.index;
  g.setAttribute('position', quad.getAttribute('position'));
  g.setAttribute('aSpot', new THREE.InstancedBufferAttribute(new Float32Array(spots), 4));
  g.instanceCount = spots.length / 4;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'contacts',
    vertexShader: /* glsl */ `
      attribute vec4 aSpot;
      varying vec2 vP;
      void main() {
        vP = position.xz;
        gl_Position = projectionMatrix * viewMatrix * vec4(aSpot.xyz + vec3(position.x * aSpot.w, 0.025, position.z * aSpot.w), 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vP;
      void main() {
        float k = max(0.0, 1.0 - dot(vP, vP));
        gl_FragColor = vec4(0.0, 0.0, 0.0, 0.72 * k * k);
      }`,
    transparent: true,
    depthWrite: false,
  }));
  mesh.frustumCulled = false;
  mesh.name = 'contacts';
  return mesh;
}

/** Phone screens held up in the stands and camera flashes, brighter and more often when the crowd is loud. */
export function buildFlashes(spots: THREE.Vector3[], count: number, seed: number): Crowd & { excite: { value: number } } {
  const rnd = seeded(seed);
  const n = Math.min(count, spots.length);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
  const level = new Float32Array(n), steady = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = spots[Math.floor(rnd() * spots.length)];
    pos.set([s.x, s.y, s.z], i * 3);
    steady[i] = rnd() < 0.45 ? 0.16 + rnd() * 0.22 : 0;
    size[i] = steady[i] ? 0.13 : 0.55;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const m = new THREE.ShaderMaterial({
    name: 'crowd-flashes',
    uniforms: { map: { value: glowTexture() } },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float aSize;
      varying vec3 vCol;
      void main() {
        vCol = color;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = color.r > 0.004 ? min(90.0, aSize * projectionMatrix[1][1] * 540.0 / -mv.z) : 0.0;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      varying vec3 vCol;
      void main() {
        gl_FragColor = vec4(vCol * texture2D(map, gl_PointCoord).a, 1.0);
        ${OUTPUT}
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(g, m);
  points.frustumCulled = false;
  points.name = 'crowd-flashes';
  const excite = { value: 0 };
  return {
    object: points,
    excite,
    update(t, dt) {
      const rate = 0.05 + excite.value * 2.4;
      const decay = Math.exp(-dt * 11);
      for (let i = 0; i < n; i++) {
        if (steady[i]) {
          // A lit phone: more of them come on as the noise rises.
          const on = excite.value * 1.3 + 0.35 > (i * 0.618) % 1 ? steady[i] * (0.8 + 0.2 * Math.sin(t * 0.9 + i)) : 0;
          level[i] += (on - level[i]) * Math.min(1, dt * 3);
        } else {
          level[i] *= decay;
          if (rnd() < rate * dt) level[i] = 2.2;
        }
        const v = level[i];
        col[i * 3] = v * 0.92;
        col[i * 3 + 1] = v * 0.97;
        col[i * 3 + 2] = v;
      }
      g.getAttribute('color').needsUpdate = true;
    },
  };
}
