import * as THREE from 'three';

/**
 * The picture through the player's eyes. The scene is drawn once into a multisampled target and one
 * full-screen pass puts everything on top. The target holds finished (tone mapped) colours: 8 bits a
 * channel are enough for them, and blending looks the same as straight on the canvas.
 */

/** What the pass shows this frame, 0 to 1 unless noted. Stage fills it in. */
export interface Look {
  hurt: number;
  tired: number;
  dazed: number;
  /** Pulse of the heartbeat, and the breath from -1 to 1. */
  heart: number;
  breath: number;
  /** Swelling around the player's own left and right eye. */
  swellL: number;
  swellR: number;
  /** Rush of blur toward the edges after a hard hit. */
  rush: number;
  /** The one or two white frames of a hard hit. */
  white: number;
  flash: number;
  flashColor: THREE.Color;
}

export function freshLook(): Look {
  return { hurt: 0, tired: 0, dazed: 0, heart: 0, breath: 0, swellL: 0, swellR: 0, rush: 0, white: 0, flash: 0, flashColor: new THREE.Color(1, 1, 1) };
}

const QUAD_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Shared by both passes: where the edges close in and where swollen flesh covers the view. */
const MASKS = /* glsl */ `
  uniform float uHurt, uTired, uDazed, uHeart, uBreath, uTime;
  uniform vec2 uSwell;
  varying vec2 vUv;
  // Brow and cheek swell toward each other from the outer side, like an eye closing.
  float lid(vec2 c, float side, float k) {
    if (k < 0.004) return 0.0;
    vec2 p = vec2(c.x * side, c.y);
    float wob = 0.035 * sin(p.y * 5.0 + side * 2.0) + 0.03 * sin(p.x * 6.3 + 1.0);
    float brow = length((p - vec2(1.3, 1.5)) / vec2(1.25, 1.0)) - (0.42 + 0.9 * k);
    float cheek = length((p - vec2(1.5, -1.35)) / vec2(1.05, 0.9)) - (0.36 + 0.82 * k);
    float h = clamp(0.5 + 0.5 * (cheek - brow) / 0.5, 0.0, 1.0);
    float d = mix(cheek, brow, h) - 0.5 * h * (1.0 - h) + wob;
    return smoothstep(0.24, -0.3, d) * min(1.0, k * 4.0);
  }
  float tunnel(float edge) {
    float inner = mix(1.3, 0.6, uHurt) - 0.12 * uHeart * uHurt - 0.1 * uDazed;
    return smoothstep(inner, inner + 0.66, edge);
  }
  float edgeOf(vec2 c) { return length(c * vec2(0.86, 0.94)); }`;

/**
 * The full picture. WORN adds blur and swelling, BATTERED also drops, double vision, smear and rush.
 * Variants rather than ifs: D3D turns ifs on uniforms into "do both", which made every frame pay for
 * all 18 texture reads.
 */
const FRAG = /* glsl */ `
  uniform sampler2D uScene, uBloom, uSmear, uLens;
  uniform vec2 uTexel, uGhost;
  uniform float uAspect, uDouble, uSmearK, uBloomK, uRush, uWhite, uFlash, uSeed;
  uniform vec3 uFlashColor;
  ${MASKS}
  // Four turned taps of a small mip: a round blur without the blocks of a single tap.
  vec3 soft(vec2 uv, float lod) {
    vec3 s = textureLod(uScene, uv, 0.0).rgb;
    if (lod > 0.15) {
      vec2 a = uTexel * exp2(lod) * vec2(0.62, 0.26), b = uTexel * exp2(lod) * vec2(-0.26, 0.62);
      float l = max(0.0, lod - 0.35);
      vec3 round4 = 0.25 * (textureLod(uScene, uv + a, l).rgb + textureLod(uScene, uv - a, l).rgb + textureLod(uScene, uv + b, l).rgb + textureLod(uScene, uv - b, l).rgb);
      s = mix(s, round4, min(1.0, (lod - 0.15) / 0.5));
    }
    return s;
  }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec2 c = vUv * 2.0 - 1.0;
    float edge = edgeOf(c);
    vec2 uv = vUv;
    float close = tunnel(edge);
    #ifdef BATTERED
      vec4 drop = texture2D(uLens, vUv);
      drop.a = 1.0 - drop.a;
      uv -= (drop.rg - 0.5) * vec2(0.24 / uAspect, 0.24);
    #endif
    #ifdef WORN
      float flesh = max(lid(c, -1.0, uSwell.x), lid(c, 1.0, uSwell.y));
      float lod = 2.6 * uHurt * smoothstep(0.55, 1.15, edge) + 1.8 * uDazed * smoothstep(0.35, 1.1, edge)
        + 0.9 * uTired * max(0.0, -uBreath) * smoothstep(0.45, 1.1, edge) + 4.2 * smoothstep(0.02, 0.6, flesh);
      #ifdef BATTERED
        lod += 1.1 * drop.a;
        uv -= uGhost * 0.35;
      #endif
      vec3 col = soft(uv, lod);
    #else
      vec3 col = textureLod(uScene, uv, 0.0).rgb;
    #endif
    #ifdef BATTERED
      col = mix(col, textureLod(uScene, uv + uGhost, lod + 1.1).rgb, uDouble * mix(0.3, 0.46, smoothstep(0.2, 0.8, edge)));
      vec2 d = (vUv - 0.5) * uRush * 0.16 * smoothstep(0.1, 0.9, edge);
      float l = lod + 1.8 * uRush * smoothstep(0.1, 0.8, edge);
      col = mix(col, 0.5 * (textureLod(uScene, uv - d * 0.5, l).rgb + textureLod(uScene, uv - d * 1.1, l).rgb), 0.8 * smoothstep(0.0, 0.3, uRush));
      col = mix(col, texture2D(uSmear, uv).rgb, // The middle stays sharp enough to read the next punch.
        uSmearK * mix(0.14, 0.6, smoothstep(0.15, 0.95, edge)));
    #endif

    vec3 b = textureLod(uBloom, uv, 0.7).rgb * 0.8 + textureLod(uBloom, uv, 2.8).rgb * 1.35;
    b *= uBloomK * (1.0 + 0.45 * uDazed);
    col = 1.0 - (1.0 - min(col, 1.0)) * (1.0 - min(b, 0.9));

    // Drops: dark where they curve away, one small glint toward the lamps, blood stains what is behind.
    #ifdef BATTERED
      vec2 n = (drop.rg - 0.5) * 2.0 / max(0.05, drop.a);
      float rim = smoothstep(0.25, 0.95, length(n));
      col *= 1.0 - 0.42 * (1.0 - drop.b) * rim * drop.a;
      col = mix(col, col * vec3(0.42, 0.028, 0.022) + vec3(0.022, 0.0, 0.0), (0.8 + 0.2 * rim) * drop.b);
      col += vec3(1.0, 0.97, 0.92) * 0.5 * smoothstep(0.22, 0.05, distance(n, vec2(-0.2, 0.34))) * drop.a * (1.0 - 0.6 * drop.b);
    #endif

    // Film: a little contrast, cool shadows, warm highlights.
    float luma = dot(col, vec3(0.3, 0.59, 0.11));
    col = mix(col, col * col * (3.0 - 2.0 * col), 0.16 + 0.22 * uHurt);
    float shade = 1.0 - min(1.0, luma);
    col += shade * shade * shade * shade * vec3(0.003, 0.005, 0.01);
    col *= mix(vec3(1.0), vec3(1.02, 1.0, 0.965), luma);

    // Colour drains from the edges in; the middle keeps enough to read the opponent.
    float drain = uHurt * mix(0.5, 0.85, smoothstep(0.15, 0.9, edge)) + 0.3 * uDazed;
    col = mix(vec3(luma), col, 1.03 - 0.8 * min(1.0, drain));
    col *= mix(vec3(1.0), vec3(1.08, 0.97, 0.86), uHurt * 0.8);
    col *= 1.0 + uTired * 0.05 * uBreath - 0.04 * uHurt * uHeart;

    col *= 1.0 - 0.3 * smoothstep(0.65, 1.45, edge);
    vec3 deep = vec3(0.085, 0.008, 0.007) * uHurt * (0.45 + 0.75 * uHeart);
    col = mix(col, deep, close * mix(0.2, 0.93, max(uHurt, 0.4 * uDazed)));
    #ifdef WORN
    vec3 skin = mix(vec3(0.2, 0.066, 0.052), vec3(0.075, 0.02, 0.018), smoothstep(0.3, 1.0, flesh));
    col = mix(col, skin * (0.75 + 0.5 * luma), 0.94 * smoothstep(0.12, 0.85, flesh));
    #endif

    col += uFlashColor * uFlash * (0.28 * uFlash * uFlash + 0.4 * smoothstep(0.35, 1.1, edge));
    // Overexposed rather than fogged: bright things burn out first.
    col = mix(col * (1.0 + 5.0 * uWhite), vec3(1.0, 0.975, 0.94), uWhite * uWhite);
    col += (hash(gl_FragCoord.xy + uSeed) - 0.5) * 0.022 * (1.0 - 0.6 * luma);
    gl_FragColor = vec4(col, 1.0);
  }`;

/** Lowest quality: no blur, so only edges, flesh, colour and flashes. */
const LITE_FRAG = /* glsl */ `
  uniform sampler2D uScene;
  uniform float uWhite, uFlash;
  uniform vec3 uFlashColor;
  ${MASKS}
  void main() {
    vec2 c = vUv * 2.0 - 1.0;
    float edge = edgeOf(c);
    vec3 col = texture2D(uScene, vUv).rgb;
    float luma = dot(col, vec3(0.3, 0.59, 0.11));
    col = mix(vec3(luma), col, 1.0 - 0.55 * uHurt - 0.2 * uDazed);
    vec3 deep = vec3(0.085, 0.008, 0.007) * uHurt * (0.45 + 0.75 * uHeart);
    col = mix(col, deep, tunnel(edge) * mix(0.2, 0.93, max(uHurt, 0.4 * uDazed)));
    float flesh = max(lid(c, -1.0, uSwell.x), lid(c, 1.0, uSwell.y));
    col = mix(col, vec3(0.12, 0.036, 0.03), 0.94 * smoothstep(0.12, 0.85, flesh));
    col += uFlashColor * uFlash * (0.28 * uFlash * uFlash + 0.4 * smoothstep(0.35, 1.1, edge));
    col = mix(col * (1.0 + 5.0 * uWhite), vec3(1.0, 0.975, 0.94), uWhite * uWhite);
    gl_FragColor = vec4(col, 1.0);
  }`;

const COPY_FRAG = /* glsl */ `
  uniform sampler2D uScene;
  varying vec2 vUv;
  void main() { gl_FragColor = vec4(texture2D(uScene, vUv).rgb, 1.0); }`;

const BRIGHT_FRAG = /* glsl */ `
  uniform sampler2D uScene;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    vec2 o = uTexel * 3.0;
    vec3 s = textureLod(uScene, vUv + o, 1.5).rgb + textureLod(uScene, vUv - o, 1.5).rgb
      + textureLod(uScene, vUv + vec2(o.x, -o.y), 1.5).rgb + textureLod(uScene, vUv + vec2(-o.x, o.y), 1.5).rgb;
    s *= 0.25;
    float l = max(s.r, max(s.g, s.b));
    gl_FragColor = vec4(s * smoothstep(0.88, 1.0, l), 1.0);
  }`;

const SMEAR_FRAG = /* glsl */ `
  uniform sampler2D uScene, uPrev;
  uniform float uKeep;
  varying vec2 vUv;
  void main() { gl_FragColor = mix(textureLod(uScene, vUv, 2.0), texture2D(uPrev, vUv), uKeep); }`;

const LENS_VERT = /* glsl */ `
  attribute vec4 aBox;
  attribute vec4 aLook;
  varying vec2 vP;
  varying vec4 vLook;
  void main() {
    vP = position.xy;
    vLook = aLook;
    gl_Position = vec4(aBox.xy + position.xy * aBox.zw, 0.0, 1.0);
  }`;

/** rg: how the drop bends the view, b: blood, a: what is left uncovered. */
const LENS_FRAG = /* glsl */ `
  varying vec2 vP;
  varying vec4 vLook;
  void main() {
    vec2 p = vP;
    float a;
    vec2 n;
    if (vLook.z > 0.5) {
      // Wet track behind a running drop.
      a = (1.0 - smoothstep(0.35, 1.0, abs(p.x))) * smoothstep(-1.0, -0.8, p.y) * (1.0 - smoothstep(-0.2, 1.0, p.y)) * 0.3;
      n = vec2(p.x * 0.5, 0.0);
    } else {
      // Heavier at the bottom, and never quite round.
      p *= 1.14;
      p.x *= 1.0 + 0.3 * smoothstep(-0.2, 1.1, p.y);
      float w = atan(p.y, p.x);
      float r = length(p) * (1.0 + 0.07 * sin(w * 2.0 + vLook.w * 6.28) + 0.04 * sin(w * 3.0 + vLook.w * 19.0));
      a = 1.0 - smoothstep(0.78, 1.0, r);
      n = p * r;
    }
    a *= vLook.x;
    gl_FragColor = vec4((0.5 + 0.5 * n) * a, vLook.y * a, a);
  }`;

interface Drop {
  x: number;
  y: number;
  /** Where its wet track starts. */
  top: number;
  r: number;
  v: number;
  /** Seconds until it sticks or lets go. */
  turn: number;
  running: boolean;
  age: number;
  life: number;
  blood: number;
  seed: number;
}

const MAX_DROPS = 40;

/** Sweat and blood on the lens: a few drops that stick, run and dry up. */
class LensDrops {
  readonly scene = new THREE.Scene();
  private drops: Drop[] = [];
  private box: THREE.InstancedBufferAttribute;
  private look: THREE.InstancedBufferAttribute;
  private geo = new THREE.InstancedBufferGeometry();

  constructor() {
    const quad = new THREE.PlaneGeometry(2, 2);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    this.box = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DROPS * 8), 4);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DROPS * 8), 4);
    this.geo.setAttribute('aBox', this.box);
    this.geo.setAttribute('aLook', this.look);
    this.geo.instanceCount = 0;
    const mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      vertexShader: LENS_VERT, fragmentShader: LENS_FRAG, depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      // Starts at 1 and shrinks: three multiplies the clear colour by its alpha, so it cannot start at 0.
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    }));
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  get active(): boolean {
    return this.drops.length > 0;
  }

  /** `side` -1 left, 1 right, 0 anywhere. Drops land away from the middle, where the opponent is. */
  splash(count: number, side: number, blood: number): void {
    for (let i = 0; i < count && this.drops.length < MAX_DROPS; i++) {
      const s = side !== 0 && Math.random() < 0.8 ? side : Math.random() < 0.5 ? -1 : 1;
      const y = 0.95 - Math.pow(Math.random(), 1.4) * 1.5;
      const x = s * (0.97 - Math.pow(Math.random(), 1.5) * (y > 0.6 ? 0.8 : 0.42));
      const big = Math.random(), red = Math.random() < blood;
      this.drops.push({
        x, y, top: y, r: (0.008 + 0.028 * Math.pow(big, 2.2)) * (red ? 0.8 : 1), v: 0, turn: 0.1 + Math.random() * 0.8, running: false,
        age: 0, life: 2.2 + Math.random() * 2.6, blood: red ? 0.75 + 0.25 * Math.random() : 0, seed: Math.random(),
      });
    }
  }

  clear(): void {
    this.drops.length = 0;
    this.geo.instanceCount = 0;
  }

  update(dt: number, aspect: number): void {
    const box = this.box.array as Float32Array, look = this.look.array as Float32Array;
    let n = 0;
    const put = (x: number, y: number, rx: number, ry: number, a: number, blood: number, track: number, seed: number) => {
      box.set([x, y, rx, ry], n * 4);
      look.set([a, blood, track, seed], n * 4);
      n++;
    };
    this.drops = this.drops.filter((d) => {
      d.age += dt;
      if (d.age > d.life) return false;
      d.turn -= dt;
      if (d.turn <= 0) {
        // Big drops let go and run, small ones mostly stay.
        d.running = !d.running && Math.random() < d.r * 30;
        d.turn = d.running ? 0.15 + Math.random() * 0.5 : 0.2 + Math.random() * 0.9;
      }
      d.v += ((d.running ? 0.2 + d.r * 14 : 0) - d.v) * Math.min(1, dt * (d.running ? 5 : 11));
      d.y -= d.v * dt;
      d.x += Math.sin(d.y * 21 + d.seed * 40) * d.v * dt * 0.12;
      if (d.running) d.r *= 1 - 0.35 * dt;
      const a = Math.min(1, d.age / 0.05) * Math.min(1, (d.life - d.age) / 1.1);
      const ran = d.top - d.y;
      if (ran > d.r * 1.5) put(d.x, (d.top + d.y) / 2, (d.r * 0.45) / aspect, ran / 2, a, d.blood, 1, 0);
      put(d.x, d.y, d.r / aspect, d.r * (1 + Math.min(0.9, d.v * 0.9)), a, d.blood, 0, d.seed);
      return true;
    });
    this.geo.instanceCount = n;
    this.box.needsUpdate = this.look.needsUpdate = true;
  }
}

type Uniforms = Record<string, THREE.IUniform>;

function pass(fragmentShader: string, uniforms: Uniforms, extra: THREE.ShaderMaterialParameters = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD_VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
}

const small = (w: number, h: number, mips = false) => new THREE.WebGLRenderTarget(w, h, {
  depthBuffer: false, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
});

export class Post {
  bloom = 0.5;
  /** 0 to 1 over every effect of condition and impact. */
  intensity = 1;
  /** No smear, double image, rush or white-out. */
  calm = false;
  readonly look = freshLook();
  private target: THREE.WebGLRenderTarget;
  private bright = small(8, 8, true);
  private smear = [small(8, 8), small(8, 8)];
  private smearing = false;
  private lens = small(640, 360);
  private drops = new LensDrops();
  private quad = new THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>(new THREE.PlaneGeometry(2, 2));
  private quadScene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private masks: Uniforms = {
    uHurt: { value: 0 }, uTired: { value: 0 }, uDazed: { value: 0 }, uHeart: { value: 0 }, uBreath: { value: 0 }, uTime: { value: 0 },
    uSwell: { value: new THREE.Vector2() }, uWhite: { value: 0 }, uFlash: { value: 0 }, uFlashColor: { value: new THREE.Color() },
  };
  /** Calm, worn and battered. */
  private main: [THREE.ShaderMaterial, THREE.ShaderMaterial, THREE.ShaderMaterial];
  private u: Uniforms;
  private lite: THREE.ShaderMaterial;
  private copy: THREE.ShaderMaterial;
  private on = true;
  private lensWet = true;
  private brightMat: THREE.ShaderMaterial;
  private smearMat: THREE.ShaderMaterial;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.target = new THREE.WebGLRenderTarget(8, 8, {
      samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.SRGBColorSpace, resolveDepthBuffer: false,
    });
    // Makes three tone map and encode into this target exactly as it does for the canvas.
    (this.target as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    // The texture and the multisampled buffer must agree for the resolve, and the colours are encoded already.
    this.target.texture.internalFormat = 'RGBA8';
    const scene = { value: this.target.texture }, texel = { value: new THREE.Vector2() };
    this.u = {
      ...this.masks, uScene: scene, uTexel: texel, uBloom: { value: this.bright.texture }, uSmear: { value: null }, uLens: { value: this.lens.texture },
      uGhost: { value: new THREE.Vector2() }, uAspect: { value: 1 }, uDouble: { value: 0 }, uSmearK: { value: 0 }, uBloomK: { value: 0 },
      uRush: { value: 0 }, uSeed: { value: 0 },
    };
    this.main = [pass(FRAG, this.u), pass(FRAG, this.u, { defines: { WORN: 1 } }), pass(FRAG, this.u, { defines: { WORN: 1, BATTERED: 1 } })];
    this.lite = pass(LITE_FRAG, { ...this.masks, uScene: scene });
    this.copy = pass(COPY_FRAG, { uScene: scene });
    this.brightMat = pass(BRIGHT_FRAG, { uScene: scene, uTexel: texel });
    this.smearMat = pass(SMEAR_FRAG, { uScene: scene, uPrev: { value: null }, uKeep: { value: 0 } });
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    // Compiled now, not in the middle of the first hard hit.
    for (const m of [...this.main, this.lite, this.copy, this.brightMat, this.smearMat]) {
      this.quad.material = m;
      renderer.compile(this.quadScene, this.cam);
    }
    renderer.compile(this.drops.scene, this.cam);
  }

  /** False on the lowest quality: no blur, bloom or drops, and only a copy while nothing is going on. */
  get full(): boolean {
    return this.on;
  }

  set full(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    const t = this.target.texture;
    t.generateMipmaps = on;
    t.minFilter = on ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    // Rebuilt with or without its small copies on the next frame.
    this.target.dispose();
  }

  splash(count: number, side: number, blood: number): void {
    if (this.on) this.drops.splash(Math.round(count * this.intensity), side, blood);
  }

  clear(): void {
    this.drops.clear();
    this.smearing = false;
  }

  /** `w` and `h` in device pixels. */
  setSize(w: number, h: number): void {
    this.target.setSize(w, h);
    this.bright.setSize(Math.max(8, w >> 3), Math.max(8, h >> 3));
    for (const s of this.smear) s.setSize(Math.max(8, w >> 2), Math.max(8, h >> 2));
    this.smearing = false;
    this.u.uTexel.value.set(1 / w, 1 / h);
    this.u.uAspect.value = w / h;
  }

  private draw(mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = mat;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quadScene, this.cam);
  }

  /** Frames until every pass is drawn once. */
  private cold = 3;

  /**
   * Compiling a program is not enough: the driver finishes the job on the first draw, 40 ms in the
   * middle of the first hard hit. So every pass is drawn once while the fight is still loading; the
   * normal picture of the same frame covers it.
   */
  private rehearse(): void {
    this.draw(this.brightMat, this.bright);
    this.draw(this.smearMat, this.smear[1]);
    this.renderer.setRenderTarget(this.lens);
    this.renderer.render(this.drops.scene, this.cam);
    this.lensWet = true;
    for (const m of [...this.main, this.lite, this.copy]) this.draw(m, null);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, dt: number, t: number): void {
    const r = this.renderer, l = this.look, k = this.intensity, m = this.masks, u = this.u;
    const lively = this.calm ? 0 : k;
    m.uHurt.value = l.hurt * k;
    m.uTired.value = l.tired * k;
    m.uDazed.value = l.dazed * k;
    m.uHeart.value = l.heart;
    m.uBreath.value = l.breath;
    m.uTime.value = t % 1000;
    m.uSwell.value.set(l.swellL * k, l.swellR * k);
    m.uWhite.value = l.white * lively;
    m.uFlash.value = l.flash * (this.calm ? 0.35 : 1) * k;
    m.uFlashColor.value.copy(l.flashColor);

    const auto = r.autoClear;
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    r.autoClear = false;
    if (!this.on) {
      const any = m.uHurt.value + m.uDazed.value + m.uSwell.value.x + m.uSwell.value.y + m.uWhite.value + m.uFlash.value;
      this.draw(any > 0.01 ? this.lite : this.copy, null);
      r.autoClear = auto;
      return;
    }
    if (this.cold > 0 && --this.cold === 0) this.rehearse();
    if (this.bloom > 0) this.draw(this.brightMat, this.bright);
    u.uBloomK.value = this.bloom;

    const smear = l.dazed * lively;
    if (smear > 0.02) {
      this.smearMat.uniforms.uPrev.value = this.smear[0].texture;
      // Frame-rate independent trail of about a quarter of a second.
      this.smearMat.uniforms.uKeep.value = this.smearing ? Math.exp(-dt / (0.07 + 0.2 * smear)) : 0;
      this.draw(this.smearMat, this.smear[1]);
      this.smear.reverse();
      u.uSmear.value = this.smear[0].texture;
    }
    this.smearing = smear > 0.02;
    u.uSmearK.value = this.smearing ? Math.min(1, smear * 1.1) : 0;
    u.uDouble.value = Math.min(1, smear * 1.6);
    // The second image drifts around the first, never locked to one side.
    u.uGhost.value.set(Math.sin(t * 1.9) * 0.017 + Math.sin(t * 0.7) * 0.01, Math.sin(t * 1.3 + 1) * 0.009).multiplyScalar(Math.min(1, smear * 1.4));
    u.uRush.value = l.rush * lively;
    u.uSeed.value = (t * 61.7) % 97;

    const drops = this.drops.active;
    if (drops) this.drops.update(dt, u.uAspect.value);
    if (drops || this.lensWet) {
      // Once more after the last drop, to leave it clean.
      this.lensWet = drops;
      r.getClearColor(clearColor);
      const alpha = r.getClearAlpha();
      r.setRenderTarget(this.lens);
      r.setClearColor(LENS_CLEAR, 1);
      r.clear(true, false, false);
      if (drops) r.render(this.drops.scene, this.cam);
      r.setClearColor(clearColor, alpha);
    }

    const worn = m.uHurt.value + m.uDazed.value + m.uTired.value + m.uSwell.value.x + m.uSwell.value.y > 0.01;
    const battered = drops || this.smearing || u.uRush.value > 0;
    this.draw(this.main[battered ? 2 : worn ? 1 : 0], null);
    r.autoClear = auto;
  }

  dispose(): void {
    for (const x of [this.target, this.bright, this.lens, ...this.smear, ...this.main, this.lite, this.copy, this.brightMat, this.smearMat]) x.dispose();
  }
}

const clearColor = new THREE.Color();
const LENS_CLEAR = new THREE.Color(0.5, 0.5, 0);
