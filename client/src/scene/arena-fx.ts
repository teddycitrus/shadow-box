import * as THREE from 'three';
import { OUTPUT, noiseTexture, type ArenaUniforms } from './arena-materials.ts';
import { seeded, type CrowdLight } from './arena-crowd.ts';

/** Air: light beams, floating dust, haze and steam. Everything here is additive and moved by the vertex shader. */

export interface Beam {
  from: [number, number, number];
  to: [number, number, number];
  color: number;
  /** Radius at the lamp and at the far end, metres. */
  r0: number;
  r1: number;
  k: number;
  /** Sideways swing of the far end in metres, or which crowd spotlight it follows. */
  swing?: number;
  follow?: 1 | 2;
}

/** All beams of an arena in one draw: camera-facing strips with a soft cross section. */
export function buildBeams(list: Beam[], u: ArenaUniforms, light: CrowdLight): THREE.Mesh {
  const n = list.length;
  const from = new Float32Array(n * 3), to = new Float32Array(n * 3), col = new Float32Array(n * 3), shape = new Float32Array(n * 4);
  const c = new THREE.Color();
  list.forEach((b, i) => {
    from.set(b.from, i * 3);
    to.set(b.to, i * 3);
    c.set(b.color).multiplyScalar(b.k).toArray(col, i * 3);
    shape.set([b.r0, b.r1, b.swing ?? 0, b.follow ?? 0], i * 4);
  });
  const g = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1, 1, 6);
  g.index = quad.index;
  g.setAttribute('position', quad.getAttribute('position'));
  g.setAttribute('aFrom', new THREE.InstancedBufferAttribute(from, 3));
  g.setAttribute('aTo', new THREE.InstancedBufferAttribute(to, 3));
  g.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 3));
  g.setAttribute('aShape', new THREE.InstancedBufferAttribute(shape, 4));
  g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'beams',
    uniforms: { uTime: u.uTime, uGlow: u.uGlow, uNoise: u.uNoise, uSweepA: light.uSweepA, uSweepB: light.uSweepB },
    vertexShader: /* glsl */ `
      attribute vec3 aFrom, aTo, aCol;
      attribute vec4 aShape;
      uniform float uTime;
      uniform vec4 uSweepA, uSweepB;
      varying vec2 vP;
      varying vec3 vCol;
      varying vec3 vW;
      void main() {
        vec3 end = aTo;
        float id = float(gl_InstanceID);
        end.xz += aShape.z * vec2(sin(uTime * 0.37 + id * 2.1), cos(uTime * 0.29 + id * 1.3));
        float on = 1.0;
        if (aShape.w > 0.5) {
          vec4 s = aShape.w < 1.5 ? uSweepA : uSweepB;
          end.xz = s.xy;
          on = min(1.0, s.w);
        }
        float v = position.y + 0.5;
        vec3 axis = end - aFrom;
        vec3 p = aFrom + axis * v;
        vec3 side = normalize(cross(axis, cameraPosition - p));
        p += side * position.x * 2.0 * mix(aShape.x, aShape.y, v);
        vP = vec2(position.x * 2.0, v);
        // Looking along a beam it would smear across the screen, so it fades out instead.
        float along = abs(dot(normalize(axis), normalize(cameraPosition - p)));
        vCol = aCol * on * smoothstep(1.0, 0.75, along);
        vW = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform vec3 uGlow;
      varying vec2 vP;
      varying vec3 vCol;
      varying vec3 vW;
      void main() {
        float x = 1.0 - vP.x * vP.x;
        float a = x * x * pow(1.0 - vP.y, 1.6) * smoothstep(0.0, 0.03, vP.y);
        float d = texture2D(uNoise, vec2(vW.x + vW.z, vW.y) * 0.09 + uTime * vec2(0.012, -0.007)).r;
        gl_FragColor = vec4(vCol * uGlow * a * (0.45 + 0.9 * d), 1.0);
        ${OUTPUT}
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true,
  }));
  m.frustumCulled = false;
  m.name = 'beams';
  return m;
}

/** Specks drifting inside a box. */
export function buildDust(count: number, min: THREE.Vector3, max: THREE.Vector3, color: number, size: number, u: ArenaUniforms): THREE.Points {
  const rnd = seeded(5);
  const pos = new Float32Array(count * 3), ph = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos.set([min.x + rnd() * (max.x - min.x), min.y + rnd() * (max.y - min.y), min.z + rnd() * (max.z - min.z)], i * 3);
    ph[i] = rnd() * 100;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({
    name: 'dust',
    uniforms: { uTime: u.uTime, uGlow: u.uGlow, uColor: { value: new THREE.Color(color) }, uSize: { value: size } },
    vertexShader: /* glsl */ `
      attribute float aPh;
      uniform float uTime, uSize;
      varying float vA;
      void main() {
        vec3 p = position + vec3(sin(uTime * 0.11 + aPh), sin(uTime * 0.07 + aPh * 1.7) * 0.7, cos(uTime * 0.09 + aPh * 2.3)) * 0.6;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uSize * projectionMatrix[1][1] * 540.0 / -mv.z, 1.0, 9.0);
        // Specks glint as they turn.
        vA = (0.25 + 0.75 * pow(0.5 + 0.5 * sin(uTime * 0.9 + aPh * 6.0), 3.0)) * smoothstep(0.5, 1.6, -mv.z);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor, uGlow;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(uColor * uGlow * vA * smoothstep(0.5, 0.05, d), 1.0);
        ${OUTPUT}
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  p.frustumCulled = false;
  p.name = 'dust';
  return p;
}

export interface Puff {
  at: [number, number, number];
  /** Width and height in metres. */
  w: number;
  h: number;
  color: number;
  k: number;
  /** Upward speed of the texture; steam rises, haze only drifts sideways. */
  rise: number;
}

/** Soft camera-facing sheets of moving noise: haze over the stands, steam from roof vents. */
export function buildPuffs(list: Puff[], u: ArenaUniforms): THREE.Mesh {
  const n = list.length;
  const at = new Float32Array(n * 3), size = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const c = new THREE.Color();
  list.forEach((p, i) => {
    at.set(p.at, i * 3);
    size.set([p.w, p.h, p.rise], i * 3);
    c.set(p.color).multiplyScalar(p.k).toArray(col, i * 3);
  });
  const g = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  g.index = quad.index;
  g.setAttribute('position', quad.getAttribute('position'));
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 3));
  g.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 3));
  g.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 3));
  g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'puffs',
    uniforms: { uTime: u.uTime, uGlow: u.uGlow, uNoise: { value: noiseTexture() } },
    vertexShader: /* glsl */ `
      attribute vec3 aAt, aSize, aCol;
      varying vec2 vP;
      varying vec3 vCol;
      varying vec2 vS;
      varying float vRise;
      void main() {
        vec3 f = cameraPosition - aAt;
        vec3 right = normalize(vec3(f.z, 0.0, -f.x));
        vec3 p = aAt + right * position.x * aSize.x + vec3(0.0, position.y * aSize.y, 0.0);
        vP = position.xy * 2.0;
        vRise = aSize.z;
        vS = vec2(position.x * aSize.x + float(gl_InstanceID) * 3.7, position.y * aSize.y) * 0.075;
        // Never wrap the camera in fog.
        vCol = aCol * smoothstep(2.0, 5.0, length(f));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform vec3 uGlow;
      varying vec2 vP;
      varying vec3 vCol;
      varying vec2 vS;
      varying float vRise;
      void main() {
        vec2 q = vS * (1.0 + vRise * 3.0) - uTime * vec2(0.006, vRise * 0.10);
        float d = texture2D(uNoise, q).r * texture2D(uNoise, q * 2.1 + uTime * 0.004).g * 2.2;
        float r = max(0.0, 1.0 - dot(vP, vP));
        gl_FragColor = vec4(vCol * uGlow * r * r * smoothstep(0.12, 0.85, d), 1.0);
        ${OUTPUT}
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true,
  }));
  m.frustumCulled = false;
  m.name = 'puffs';
  return m;
}

/** Soft glows around lamps and signs, in place of a bloom pass. spec: x, y, z, r, g, b, radius per light. */
export function buildHalos(spec: ArrayLike<number>, u: ArenaUniforms): THREE.Points {
  const n = spec.length / 7;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) {
      pos[i * 3 + j] = spec[i * 7 + j];
      col[i * 3 + j] = spec[i * 7 + 3 + j];
    }
    size[i] = spec[i * 7 + 6];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({
    name: 'halos',
    uniforms: { uGlow: u.uGlow },
    vertexShader: /* glsl */ `
      attribute vec3 aCol;
      attribute float aSize;
      varying vec3 vCol;
      void main() {
        vec4 mv = viewMatrix * vec4(position, 1.0);
        // A glow right in front of the lens would white out the picture.
        vCol = aCol * smoothstep(aSize * 0.8, aSize * 2.2, -mv.z);
        gl_Position = projectionMatrix * mv;
        // A little closer than the lamp, so its own housing does not cut the glow.
        gl_Position.z -= 0.008 * gl_Position.w * clamp(aSize / -mv.z, 0.0, 0.3);
        gl_PointSize = min(700.0, 2.0 * aSize * projectionMatrix[1][1] * 540.0 / -mv.z);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uGlow;
      varying vec3 vCol;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float a = (1.0 - d) * (1.0 - d);
        // Hot in the middle, long faint skirt.
        gl_FragColor = vec4(vCol * uGlow * (a * a * a * a * 2.2 + a * a * 0.45 + a * 0.12), 1.0);
        ${OUTPUT}
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  p.frustumCulled = false;
  p.name = 'halos';
  return p;
}
