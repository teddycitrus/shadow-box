import * as THREE from 'three';

export type SparkKind = 'hit' | 'heavy' | 'block';

export interface SparkOptions {
  /** hit (default for warm colours), heavy, or block (default for blue colours). */
  kind?: SparkKind;
  /** Extra size multiplier on top of the kind's default. */
  scale?: number;
  /** Way the punch was travelling, in world space. Sweat flies on from there. */
  dir?: THREE.Vector3;
  /** 0 to 1, share of the drops that are blood. */
  blood?: number;
}

/** Hook a Stage installs on its scene so sparks can trigger camera kick and flash. */
export type HitFxHook = (kind: SparkKind) => void;

const CAPACITY = 512;

/** Flight with drag has a closed form, so the GPU moves every drop and the CPU only writes new ones. */
const VERT = /* glsl */ `
  uniform float uNow;
  attribute vec3 aFrom, aVel;
  /** birth, life, size, kind: 0 drop, 1 mist, 2 flash */
  attribute vec4 aLife;
  attribute vec4 aTint;
  varying vec2 vP;
  varying vec4 vTint;
  varying float vKind;
  void main() {
    float age = uNow - aLife.x, u = age / aLife.y;
    vP = position.xy;
    vKind = aLife.w;
    vTint = aTint;
    if (u < 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float drag = aLife.w > 0.5 ? 6.0 : 2.2;
    vec3 fall = vec3(0.0, aLife.w > 0.5 ? 0.25 : -9.8, 0.0) / drag;
    float e = exp(-drag * age);
    vec3 at = aFrom + (aVel - fall) * (1.0 - e) / drag + fall * age;
    vec3 v = (aVel - fall) * e + fall;
    vec4 mv = viewMatrix * vec4(at, 1.0);
    // Pulled toward the eye so the spray is not buried in the face it comes from.
    mv.z += 0.1;
    float size = aLife.z;
    if (aLife.w < 0.5) {
      vec2 flat2 = (viewMatrix * vec4(v, 0.0)).xy;
      float sp = length(flat2);
      vec2 along = sp > 0.01 ? flat2 / sp : vec2(0.0, 1.0);
      mv.xy += along * position.y * size * (1.0 + sp * 1.7) + vec2(along.y, -along.x) * position.x * size;
      vTint.a *= 1.0 - u * u;
    } else if (aLife.w < 1.5) {
      mv.xy += position.xy * size * (0.45 + 1.5 * (1.0 - exp(-4.0 * u)));
      vTint.a *= (1.0 - u) * (1.0 - u) * smoothstep(0.0, 0.08, u);
    } else {
      mv.xy += position.xy * size * (0.75 + 0.5 * u);
      vTint.a *= 1.0 - u;
    }
    gl_Position = projectionMatrix * mv;
  }`;

const FRAG = /* glsl */ `
  varying vec2 vP;
  varying vec4 vTint;
  varying float vKind;
  void main() {
    float r = length(vP);
    if (vKind < 0.5) {
      // A bead of water: bright core, thin edge.
      float a = smoothstep(1.0, 0.25, r) * vTint.a;
      gl_FragColor = vec4(vTint.rgb * a + vec3(0.5) * smoothstep(0.5, 0.0, r) * vTint.a * vTint.b, a * mix(0.85, 0.25, vTint.b));
    } else if (vKind < 1.5) {
      float a = smoothstep(1.0, 0.0, r + 0.12 * sin(vP.x * 7.0 + vTint.r * 40.0) * sin(vP.y * 6.0)) * vTint.a;
      gl_FragColor = vec4(vTint.rgb * a, a);
    } else {
      float a = exp(-r * r * 5.5) * smoothstep(1.0, 0.7, r) * vTint.a;
      gl_FragColor = vec4(vTint.rgb * a, 0.0);
    }
  }`;

const tmp = new THREE.Vector3();
const spread = new THREE.Vector3();

/** What a punch throws off: a blink of light, sweat, a breath of mist, and dust from leather on a block. */
export class Sparks {
  readonly object = new THREE.Group();
  /** When true, spawning also asks the owning Stage for a small camera kick / flash. */
  autoFx = true;
  private geo = new THREE.InstancedBufferGeometry();
  private attr: Record<'aFrom' | 'aVel' | 'aLife' | 'aTint', THREE.InstancedBufferAttribute>;
  private mat = new THREE.ShaderMaterial({
    uniforms: { uNow: { value: 0 } }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  private mesh: THREE.Mesh;
  private next = 0;
  private now = 0;
  private lastEnd = 0;

  constructor() {
    const quad = new THREE.PlaneGeometry(2, 2);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    const make = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * n), n).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.attr = { aFrom: make(3), aVel: make(3), aLife: make(4), aTint: make(4) };
    (this.attr.aLife.array as Float32Array).fill(-10);
    for (const [k, a] of Object.entries(this.attr)) this.geo.setAttribute(k, a);
    this.geo.instanceCount = CAPACITY;
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    // Drawn once with nothing in it, so the first hit does not wait for the driver.
    this.lastEnd = 0.5;
    this.object.add(this.mesh);
  }

  private put(at: THREE.Vector3, v: THREE.Vector3, life: number, size: number, kind: number, r: number, g: number, b: number, a: number): void {
    const i = this.next;
    this.next = (i + 1) % CAPACITY;
    this.attr.aFrom.setXYZ(i, at.x, at.y, at.z);
    this.attr.aVel.setXYZ(i, v.x, v.y, v.z);
    this.attr.aLife.setXYZW(i, this.now, life, size, kind);
    this.attr.aTint.setXYZW(i, r, g, b, a);
    this.lastEnd = Math.max(this.lastEnd, this.now + life);
  }

  spawn(at: THREE.Vector3, color = 0xffd27a, count = 30, opts: SparkOptions = {}): void {
    const c = new THREE.Color(color);
    const kind: SparkKind = opts.kind ?? (c.b > c.r ? 'block' : 'hit');
    const heavy = kind === 'heavy', block = kind === 'block';
    const S = opts.scale ?? 1;
    const blood = opts.blood ?? (heavy ? 0.1 : 0);
    const R = Math.random;

    // Contact: two or three frames of light, enough to mark the spot.
    this.put(at, tmp.set(0, 0, 0), 0.05, S * (heavy ? 0.2 : block ? 0.1 : 0.13), 2, 1, 0.94, 0.84, heavy ? 0.42 : block ? 0.18 : 0.24);

    const drops = Math.round((block ? 0.3 : heavy ? 2.6 : 1.1) * count);
    for (let i = 0; i < drops; i++) {
      spread.randomDirection();
      if (opts.dir) spread.addScaledVector(opts.dir, 1.1).normalize();
      // Up and out sideways, away from the face.
      spread.y = spread.y * 0.75 + 0.35;
      const speed = (0.5 + 3.6 * R() * R() + (heavy ? 1.6 * R() : 0)) * (block ? 0.5 : 1);
      spread.multiplyScalar(speed);
      const big = R() * R();
      if (R() < blood) this.put(at, spread, 0.35 + 0.35 * R(), S * (0.0028 + 0.004 * big), 0, 0.3, 0.012, 0.01, 0.95);
      else this.put(at, spread, 0.25 + 0.4 * R(), S * (0.0022 + 0.0042 * big), 0, 0.62, 0.68, 0.74, 0.35 + 0.5 * R());
    }
    const mist = block ? 3 : heavy ? 7 : 3;
    for (let i = 0; i < mist; i++) {
      spread.randomDirection().multiplyScalar(heavy ? 0.9 : 0.45);
      if (opts.dir) spread.addScaledVector(opts.dir, 0.8);
      spread.y += 0.15;
      const tone = block ? 0.4 : 0.6;
      this.put(at, spread, (heavy ? 0.45 : 0.3) + 0.2 * R(), S * (heavy ? 0.13 : 0.085) * (0.7 + 0.6 * R()), 1, tone, tone * (block ? 0.93 : 1), tone * (block ? 0.85 : 1.03), (heavy ? 0.17 : 0.11) * (0.6 + 0.5 * R()));
    }
    for (const a of Object.values(this.attr)) a.needsUpdate = true;
    this.mesh.visible = true;

    if (this.autoFx) {
      let root: THREE.Object3D = this.object;
      while (root.parent) root = root.parent;
      (root.userData.hitFx as HitFxHook | undefined)?.(kind);
    }
  }

  update(dt: number): void {
    this.now += dt;
    this.mat.uniforms.uNow.value = this.now;
    if (this.now > this.lastEnd) this.mesh.visible = false;
  }
}
