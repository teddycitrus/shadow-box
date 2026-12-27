import * as THREE from 'three';

/**
 * Materials for the baked arenas. Every static surface is tiled colour times vertex colour times a
 * baked lightmap, so the picture is fully lit while the shader does two texture reads.
 */

/** Values every arena shader reads. One object per arena, shared by reference between its materials. */
export interface ArenaUniforms {
  uTime: { value: number };
  /** Gain on the baked light of the room; moods tint and dim it. */
  uLight: { value: THREE.Color };
  /** The same for the ring itself (canvas, posts, pads, ropes), which stays lit when the house goes dark. */
  uRing: { value: THREE.Color };
  /** Gain on lamps, screens and neon. */
  uGlow: { value: THREE.Color };
  uFogColor: { value: THREE.Color };
  /** x: distance where haze starts, y: density per metre, z: most it may cover. */
  uFog: { value: THREE.Vector3 };
  /** Current sideways displacement of each rope side, metres: behind the player, right, behind the opponent, left. */
  uRope: { value: Float32Array };
  uNoise: { value: THREE.Texture };
}

export function arenaUniforms(fog: number, start: number, density: number, max: number): ArenaUniforms {
  return {
    uTime: { value: 0 },
    uLight: { value: new THREE.Color(1, 1, 1) },
    uRing: { value: new THREE.Color(1, 1, 1) },
    uGlow: { value: new THREE.Color(1, 1, 1) },
    uFogColor: { value: new THREE.Color(fog) },
    uFog: { value: new THREE.Vector3(start, density, max) },
    uRope: { value: new Float32Array(4) },
    uNoise: { value: noiseTexture() },
  };
}

let noise: THREE.DataTexture | null = null;

/** Tileable value noise, four octaves in r and a second independent field in g. Shared, never disposed. */
export function noiseTexture(): THREE.DataTexture {
  if (noise) return noise;
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  let seed = 7;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const field = () => {
    const out = new Float32Array(S * S);
    let amp = 0.5;
    for (let cells = 8; cells <= 64; cells *= 2) {
      const g = Float32Array.from({ length: cells * cells }, rand);
      const step = S / cells;
      for (let y = 0; y < S; y++) {
        const fy = y / step, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
        for (let x = 0; x < S; x++) {
          const fx = x / step, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
          const at = (i: number, j: number) => g[((j + cells) % cells) * cells + ((i + cells) % cells)];
          const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
          const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
          out[y * S + x] += (a + (b - a) * sy) * amp;
        }
      }
      amp *= 0.5;
    }
    return out;
  };
  const a = field(), b = field();
  for (let i = 0; i < S * S; i++) data.set([Math.min(255, a[i] * 272), Math.min(255, b[i] * 272), 0, 255], i * 4);
  noise = new THREE.DataTexture(data, S, S);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.needsUpdate = true;
  return noise;
}

export const FOG_PARS = /* glsl */ `
  uniform vec3 uFogColor;
  uniform vec3 uFog;
  vec3 haze(vec3 c, float d) {
    return mix(c, uFogColor, uFog.z * (1.0 - exp(-max(0.0, d - uFog.x) * uFog.y)));
  }`;

export const OUTPUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

const VERT = /* glsl */ `
  attribute vec2 uv1;
  attribute vec4 color;
  #ifdef MOVE_SWAY
    attribute vec3 _pivot;
    attribute vec2 _sway;
  #endif
  #ifdef MOVE_ROPE
    attribute vec3 _pivot;
    attribute vec2 _sway;
    uniform float uRope[4];
  #endif
  uniform float uTime;
  varying vec2 vUv;
  varying vec2 vLm;
  varying vec3 vCol;
  varying float vDist;
  #ifdef WORLD
    varying vec3 vWorld;
  #endif
  #ifdef RECEIVE
    #include <common>
    #include <shadowmap_pars_vertex>
  #endif
  void main() {
    vUv = uv;
    vLm = uv1;
    vCol = color.rgb;
    vec3 p = position;
    #ifdef MOVE_SWAY
      vec3 r = p - _pivot;
      vec2 a = _sway.x * vec2(sin(uTime * 1.35 + _sway.y), 0.6 * cos(uTime * 1.1 + _sway.y * 1.7));
      p.xz += a * r.y;
      p.y += dot(a, a) * 0.5 * -r.y;
    #endif
    #ifdef MOVE_ROPE
      int side = int(_pivot.x + 0.5);
      float push = uRope[side] * _sway.x * (0.7 + 0.15 * _pivot.y);
      vec2 n = side == 0 ? vec2(0.0, 1.0) : side == 1 ? vec2(1.0, 0.0) : side == 2 ? vec2(0.0, -1.0) : vec2(-1.0, 0.0);
      p.xz += n * push;
      p.y += abs(push) * 0.12 * sin(uTime * 31.0 + _sway.y) + 0.0016 * _sway.x * sin(uTime * 1.9 + _sway.y);
    #endif
    vec4 worldPosition = modelMatrix * vec4(p, 1.0);
    vec4 mvPosition = viewMatrix * worldPosition;
    gl_Position = projectionMatrix * mvPosition;
    vDist = length(mvPosition.xyz);
    #ifdef WORLD
      vWorld = worldPosition.xyz;
    #endif
    #ifdef RECEIVE
      vec3 transformedNormal = normalMatrix * vec3(0.0, 1.0, 0.0);
      #include <shadowmap_vertex>
    #endif
  }`;

const LIT_FRAG = /* glsl */ `
  uniform sampler2D map;
  uniform sampler2D lightMap;
  uniform float uScale;
  uniform float uSelf;
  uniform vec3 uLight;
  varying vec2 vUv;
  varying vec2 vLm;
  varying vec3 vCol;
  varying float vDist;
  #ifdef RECEIVE
    uniform vec3 uShadow;
    #include <common>
    #include <packing>
    #include <lights_pars_begin>
    #include <shadowmap_pars_fragment>
    #include <shadowmask_pars_fragment>
  #endif
  ${FOG_PARS}
  #ifdef WET
    uniform samplerCube uEnv;
    uniform sampler2D uNoise;
    uniform vec3 uBoxMin;
    uniform vec3 uBoxMax;
    uniform vec3 uBoxAt;
    uniform float uTime;
    varying vec3 vWorld;
    // Where a ray from the floor meets the box of surroundings, as a direction from the box centre.
    vec3 boxed(vec3 p, vec3 r) {
      vec3 a = (uBoxMax - p) / r, b = (uBoxMin - p) / r;
      vec3 m = max(a, b);
      return p + r * min(min(m.x, m.y), m.z) - uBoxAt;
    }
  #endif
  void main() {
    vec4 t = texture2D(map, vUv);
    vec3 lm = texture2D(lightMap, vLm).rgb * uScale * uLight;
    #ifdef RECEIVE
      // Shadows cut strong light down to what the room has left, so they fade out where it is dim anyway.
      lm = mix(min(lm * 0.74, uShadow * uLight), lm, getShadowMask());
    #endif
    vec3 c = t.rgb * vCol * (lm + uSelf * uLight);
    #ifdef WET
      vec2 q = vWorld.xz;
      float n = texture2D(uNoise, q * 0.055).r * 0.65 + texture2D(uNoise, q * 0.21 + 0.3).g * 0.35;
      float pool = smoothstep(0.44, 0.54, n);
      vec3 v = normalize(vWorld - cameraPosition);
      // Damp felt scatters, standing water mirrors with a slow ripple.
      vec2 rip = (texture2D(uNoise, q * 0.9 + uTime * vec2(0.03, 0.02)).rg - 0.5) * 0.05;
      vec2 grit = (texture2D(uNoise, q * 5.3).rg - 0.5) * 0.22;
      vec3 nrm = normalize(vec3(mix(grit, rip, pool), 1.0).xzy);
      vec3 r = reflect(v, nrm);
      r.y = max(r.y, 0.03);
      // Stronger than real water at steep angles, or the pools vanish from eye height.
      float c1 = 1.0 - max(0.0, dot(-v, nrm));
      float f = mix(0.05 + 0.6 * c1 * c1 * c1 * c1, 0.20 + 0.8 * c1 * c1 * c1, pool);
      float blur = mix(3.4, 0.8, pool);
      // Signs smear into vertical streaks on wet ground, so the taps spread in height only.
      vec3 s = textureLod(uEnv, boxed(vWorld, r), blur).rgb * 0.4;
      s += textureLod(uEnv, boxed(vWorld, normalize(vec3(r.x, r.y * 1.7, r.z))), blur + 0.7).rgb * 0.3;
      s += textureLod(uEnv, boxed(vWorld, normalize(vec3(r.x, r.y * 0.55, r.z))), blur + 0.7).rgb * 0.3;
      c *= mix(0.85, 0.4, pool);
      c += s * f * mix(1.0, 1.9, pool);
    #endif
    gl_FragColor = vec4(haze(c, vDist), t.a);
    ${OUTPUT}
  }`;

const GLOW_FRAG = /* glsl */ `
  uniform sampler2D map;
  uniform float uK;
  uniform float uTime;
  uniform float uScroll;
  uniform vec3 uGlow;
  varying vec2 vUv;
  varying vec3 vCol;
  varying float vDist;
  ${FOG_PARS}
  float hash(float n) { return fract(sin(n * 91.7) * 43758.5453); }
  void main() {
    vec2 uv = vUv;
    float k = uK;
    #ifdef SCROLL
      // Four strips share the texture; odd ones run the other way.
      float row = floor(uv.y * 4.0);
      uv.x += uTime * uScroll * (mod(row, 2.0) < 0.5 ? 1.0 : -1.0);
    #endif
    #ifdef SCREEN
      // The lower and upper pictures trade places every nine seconds with a bar wipe.
      float w = fract(uTime / 9.0);
      float s = mod(floor(uTime / 9.0) + step(1.0 - w * 12.0, fract(uv.x * 1.0)), 2.0);
      uv.y = fract(uv.y + 0.5 * s);
      k *= 0.94 + 0.06 * sin(uTime * 7.0 + uv.y * 40.0);
    #endif
    #ifdef NEON
      // Each sign has its own cell in the atlas; one of them has a bad transformer.
      float cell = floor(vUv.y * 3.99) * 4.0 + floor(vUv.x * 3.99);
      float beat = floor(uTime * 14.0);
      float bad = step(0.90, hash(cell + 3.0)) * step(0.55, hash(floor(uTime * 0.7) + cell));
      k *= 1.0 - 0.75 * bad * step(0.45, hash(beat + cell)) - 0.04 * hash(beat * 1.3 + cell);
    #endif
    vec3 c = texture2D(map, uv).rgb * vCol * k * uGlow;
    #ifdef ADD
      gl_FragColor = vec4(c * exp(-max(0.0, vDist - uFog.x) * uFog.y * 0.6), 1.0);
    #else
      gl_FragColor = vec4(haze(c, vDist * 0.7), 1.0);
    #endif
    ${OUTPUT}
  }`;

const SHAFT_FRAG = /* glsl */ `
  uniform sampler2D uNoise;
  uniform float uTime;
  uniform float uK;
  uniform vec3 uGlow;
  varying vec2 vUv;
  varying vec3 vCol;
  varying float vDist;
  varying vec3 vWorld;
  void main() {
    // Sheets of sunlight: soft edges, fading with length, drifting dust, invisible when seen edge on.
    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    float face = abs(dot(n, normalize(cameraPosition - vWorld)));
    float edge = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
    float along = smoothstep(0.0, 0.05, vUv.x) * pow(1.0 - vUv.x, 1.4);
    float d = texture2D(uNoise, vec2(vUv.x * 1.3 - uTime * 0.008, vUv.y * 0.6 + uTime * 0.012)).r;
    float bars = 0.72 + 0.28 * sin(vUv.y * 37.0);
    // Sheets end above the canvas; a hard cut there gives the trick away.
    bars *= smoothstep(0.05, 1.3, vWorld.y);
    // Cameras over on the window side stand among the sheets and would see all of them stacked up.
    along *= smoothstep(-6.6, -4.4, cameraPosition.x);
    gl_FragColor = vec4(vCol * uGlow * uK * edge * along * bars * (0.35 + d) * smoothstep(0.05, 0.5, face) * smoothstep(0.5, 6.0, vDist), 1.0);
    ${OUTPUT}
  }`;

const WHITE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
WHITE.needsUpdate = true;

export interface WetSetup {
  env: THREE.CubeTexture;
  min: THREE.Vector3;
  max: THREE.Vector3;
  at: THREE.Vector3;
}

/** Material name without the number Blender adds to duplicates. */
export function materialName(m: THREE.Material): string {
  return m.name.replace(/\.\d+$/, '');
}

type Kind = 'static' | 'sway' | 'rope' | 'receive' | 'emit';

/**
 * Replaces the glTF stand-in materials. The baker stores the lightmap in the emissive slot (uv 1) and
 * its scale in extras.lm; emissives carry their brightness in extras.k.
 */
export function bakedMaterial(src: THREE.MeshStandardMaterial, kind: Kind, u: ArenaUniforms, shade: number): THREE.ShaderMaterial {
  const name = materialName(src);
  const map = src.map ?? WHITE;
  if (src.map) src.map.anisotropy = 4;
  const base = { ...u, map: { value: map } };
  if (kind === 'emit') {
    const k = { value: (src.userData.k as number | undefined) ?? 1 };
    const shaft = name === 'add_shaft';
    const add = shaft || name === 'em_neon' || name.startsWith('add_');
    const defines: Record<string, string> = {};
    if (name === 'em_led') defines.SCROLL = '';
    if (name === 'em_screen') defines.SCREEN = '';
    if (name === 'em_neon') defines.NEON = '';
    if (add) defines.ADD = '';
    if (shaft) defines.WORLD = '';
    return new THREE.ShaderMaterial({
      name,
      defines,
      uniforms: { ...base, uK: k, uScroll: { value: 0.03 } },
      vertexShader: VERT,
      fragmentShader: shaft ? SHAFT_FRAG : GLOW_FRAG,
      side: shaft || add ? THREE.DoubleSide : THREE.FrontSide,
      transparent: add,
      depthWrite: !add,
      blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
      forceSinglePass: true,
    });
  }
  const lm = src.emissiveMap ?? WHITE;
  const defines: Record<string, string> = {};
  if (kind === 'sway') defines.MOVE_SWAY = '';
  if (kind === 'rope') defines.MOVE_ROPE = '';
  const receive = kind === 'receive';
  if (receive) defines.RECEIVE = '';
  const cloth = kind === 'rope' || name === 'signs' || name === 'apron';
  return new THREE.ShaderMaterial({
    name,
    defines,
    uniforms: {
      ...(receive ? THREE.UniformsUtils.clone(THREE.UniformsLib.lights) : {}),
      ...base,
      uLight: receive || kind === 'rope' ? u.uRing : u.uLight,
      lightMap: { value: lm },
      uScale: { value: (src.userData.lm as number | undefined) ?? 1 },
      // The apron is backlit vinyl; the lamps above the ring never reach it.
      uSelf: { value: name === 'apron' ? 0.3 : 0 },
      uShadow: { value: new THREE.Color(shade) },
    },
    vertexShader: VERT,
    fragmentShader: LIT_FRAG,
    lights: receive,
    transparent: src.transparent,
    depthWrite: !src.transparent,
    side: cloth ? THREE.DoubleSide : THREE.FrontSide,
  });
}

/** Turns a baked floor wet: box projected reflections from a cube captured once after loading. */
export function makeWet(m: THREE.ShaderMaterial, wet: WetSetup): void {
  Object.assign(m.defines, { WET: '', WORLD: '' });
  Object.assign(m.uniforms, { uEnv: { value: wet.env }, uBoxMin: { value: wet.min }, uBoxMax: { value: wet.max }, uBoxAt: { value: wet.at } });
  m.needsUpdate = true;
}
