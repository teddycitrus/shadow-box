import * as THREE from 'three';
import { buildArena, type ArenaId, type ArenaMood, type ArenaSlot } from './arena.ts';
import { vitals } from './condition.ts';
import type { Condition } from './contracts.ts';
import { FrameGovernor, HeadPredictor, LEVELS, Spring } from './motion.ts';
import { Post } from './post.ts';
import type { HitFxHook } from './sparks.ts';

/** Metres the view moves per shoulder width of real head movement, sideways and down. */
export const HEAD_GAIN = { x: 0.34, y: 0.4 };
/** Share of the head's movement the point looked at follows. 1 slides past the opponent, 0 keeps staring at it. */
const LOOK_FOLLOW = { x: 0.42, y: 0.55 };
/** Radians the view tilts per shoulder width when slipping. */
const LEAN = 0.075;
const MAX_PIXEL_RATIO = 1.75;
const DEG = Math.PI / 180;

export interface Impact {
  /** Side of the picture it happens on: -1 left, 1 right. For a punch taken, the side of the player's face. */
  side: -1 | 0 | 1;
  /** 1 rises under the chin, 0 level with the face, -1 to the body. */
  up: number;
  /** 0 (a tap) to 1 (the hardest punch in the game). */
  strength: number;
  kind: 'taken' | 'landed' | 'blocked' | 'dodged';
}

export interface StageOptions {
  arena?: ArenaId;
  /** Stage owns the camera: it composes it from cameraBase, the head, the breath and impacts. */
  firstPerson?: boolean;
}

/** Renderer, scene, arena, camera and the frame loop shared by every view. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.05, 100);
  readonly arena: ArenaSlot;
  /** First person only: where the player stands and looks. The view changes it in place. */
  readonly cameraBase = { position: new THREE.Vector3(0, 1.6, 0.62), target: new THREE.Vector3(0, 1.45, -0.62) };
  /** The player's real head offset in shoulder widths: x toward the player's own left, y down. */
  readonly head = { x: 0, y: 0 };
  /** How far the player has stepped in behind a punch, and how far they want to, metres. */
  readonly step = { now: 0, goal: 0, v: 0 };
  /** Speed of the world: 1 normally, near 0 in a hit-stop. Already in the dt that updaters get. */
  timeScale = 1;
  private readonly firstPerson: boolean;
  private readonly post: Post;
  private readonly governor = new FrameGovernor();
  private readonly predictor = new HeadPredictor();
  private readonly debug = new URLSearchParams(location.search).get('debug') === '1';
  private updaters: ((dt: number, t: number) => void)[] = [];
  private last = performance.now();
  private clock = this.last / 1000;
  private mood: ArenaMood = 'normal';
  private intensity = 1;
  private calm: boolean;
  private lastTrack = 0;

  // Impact on the player's own view.
  private yaw = new Spring(3.4, 0.72);
  private pitch = new Spring(3.4, 0.72);
  private roll = new Spring(3, 0.68);
  private shove = { x: new Spring(3.2, 0.9), y: new Spring(3, 0.85), z: new Spring(3.4, 0.9) };
  private lens = new Spring(4, 0.85);
  private rattle = 0;
  private rattleT = 0;
  private rush = 0;
  private whiteK = 0;
  private whiteAge = 9;
  private swell = { l: 0, r: 0, goalL: 0, goalR: 0 };
  private kickK = 0;
  private flashDecay = 6;

  /** Current dip in speed: it holds, then eases back. `debt` is the time the world has fallen behind. */
  private dip = { to: 1, hold: 0, ease: 0, left: 0 };
  private debt = 0;

  private right = new THREE.Vector3();
  private ahead = new THREE.Vector3();
  private look = new THREE.Vector3();
  private turn = new THREE.Quaternion();
  private euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private savedPos = new THREE.Vector3();

  constructor(private host: HTMLElement, opts: StageOptions = {}) {
    this.firstPerson = opts.firstPerson ?? false;
    // Everything is drawn into Post's multisampled target; antialiasing the canvas as well costs 1 ms for nothing.
    this.renderer = new THREE.WebGLRenderer({ antialias: false, depth: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    host.appendChild(this.renderer.domElement);
    // The scene root never moves; leaving it static lets unchanged subtrees skip world matrix updates.
    this.scene.matrixAutoUpdate = false;
    this.arena = buildArena(this.scene, opts.arena);
    this.arena.ready.then((a) => a.setMood(this.mood), () => undefined);
    this.scene.add(this.camera);
    this.post = new Post(this.renderer);

    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.calm = this.post.calm = reduced.matches;
    reduced.addEventListener('change', (e) => (this.calm = this.post.calm = e.matches));

    // Sparks look this up, so views that only spawn sparks still get a small kick and flash.
    const hook: HitFxHook = (kind) => {
      if (this.firstPerson) return;
      if (kind === 'heavy') {
        this.kick(1);
        this.flash(0xfff0d0, 0.45);
      } else this.kick(kind === 'hit' ? 0.4 : 0.15);
    };
    this.scene.userData.hitFx = hook;

    addEventListener('resize', () => this.resize());
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  onUpdate(fn: (dt: number, t: number) => void): void {
    this.updaters.push(fn);
  }

  /** The player's own state. Without a call the picture stays clean. */
  setCondition(c: Condition): void {
    const l = this.post.look;
    l.hurt = c.hurt;
    l.tired = c.tired;
    l.dazed = c.dazed;
    vitals.set(c);
  }

  /** How strong picture effects and camera impacts are, 0 to 1. */
  setIntensity(k: number): void {
    this.intensity = this.post.intensity = Math.min(1, Math.max(0, k));
  }

  /** Eyes back to normal: call at the start of a new fight. */
  resetDamage(): void {
    this.swell = { l: 0, r: 0, goalL: 0, goalR: 0 };
    this.post.clear();
  }

  setMood(m: ArenaMood): void {
    this.mood = m;
    this.arena.arena?.setMood(m);
  }

  /** The tracker's health once a second. Skipped camera frames cost punches, so the picture gives way. */
  setTracking(h: { skippedPerSec: number; detectMs: number }): void {
    const now = performance.now();
    if (now - this.lastTrack < 800) return;
    this.lastTrack = now;
    if (this.governor.track(h.skippedPerSec, h.detectMs)) this.applyQuality();
  }

  /** Something hit, or just missed. Moves the view, the picture and the speed of the world. */
  impact({ side, up, strength, kind }: Impact): void {
    const s = Math.min(1, Math.max(0, strength));
    const k = this.intensity * (this.calm ? 0.25 : 1);
    const l = this.post.look;
    if (kind === 'taken') {
      const body = up < -0.3;
      const hard = Math.max(0, s - 0.45) / 0.55;
      // Heavier punches swing the head further and it takes longer to come back.
      this.yaw.hz = this.pitch.hz = 4.4 - 1.5 * s;
      this.roll.hz = 3.8 - 1.2 * s;
      if (!body) {
        this.yaw.push(side * (1.6 + 10.5 * s) * DEG * k);
        this.roll.push(side * (1.2 + 6.5 * s) * DEG * k);
        this.pitch.push((1.2 + 2.6 * s + up * 9.5 * s) * DEG * k);
        this.shove.x.push(-side * 0.055 * s * k);
        this.shove.z.push((0.02 + 0.085 * s) * k);
        this.shove.y.push(Math.max(0, up) * 0.05 * s * k);
      } else {
        // The body folds over the punch.
        this.pitch.push(-(2 + 7.5 * s) * DEG * k);
        this.roll.push(side * 3.2 * s * DEG * k);
        this.shove.y.push(-(0.03 + 0.09 * s) * k);
        this.shove.z.push(-0.05 * s * k);
        if (s > 0.5) this.shove.x.push(-side * 0.03 * k);
      }
      this.lens.push(5 * hard * k);
      this.rattle = Math.max(this.rattle, (0.12 + 0.75 * s * s) * k);
      this.rush = Math.max(this.rush, body ? 0.45 * hard : 0.15 * s + 0.95 * hard);
      // At most one white-out a second: quick repeats are dangerous for some people.
      if (!body && s > 0.55 && this.whiteAge > 1) {
        this.whiteK = 0.35 + 0.5 * hard;
        this.whiteAge = 0;
      }
      if (!body && side !== 0) {
        const add = 0.36 * Math.pow(s, 1.5);
        if (side < 0) this.swell.goalL = Math.min(0.9, this.swell.goalL + add);
        else this.swell.goalR = Math.min(0.9, this.swell.goalR + add);
      }
      if (s > 0.3) this.post.splash(2 + 13 * s * s, side, body ? 0 : Math.max(0, s - 0.35) * 0.7 + l.hurt * 0.35);
      if (s > 0.55 && !this.calm) this.slow(0.3, 0.05 + 0.06 * hard, 0.16);
      vitals.exhale();
      if (body && s > 0.45) vitals.wind(0.5 + 0.7 * s);
    } else if (kind === 'landed') {
      this.shove.z.push(-(0.012 + 0.05 * s) * k);
      this.lens.push(-(0.8 + 3.2 * s) * k);
      this.yaw.push(-side * 0.8 * s * DEG * k);
      this.rattle = Math.max(this.rattle, 0.1 + 0.3 * s * s);
      this.slow(0.04, 0.025 + 0.075 * s, 0.03 + 0.09 * s);
    } else if (kind === 'blocked') {
      this.shove.z.push((0.012 + 0.035 * s) * k);
      this.pitch.push((0.5 + 1.6 * s) * DEG * k);
      this.roll.push(side * 1.2 * s * DEG * k);
      this.rattle = Math.max(this.rattle, (0.12 + 0.35 * s) * k);
    } else {
      this.lens.push(2.2 * k);
      this.roll.push(-side * 1.6 * DEG * k);
      this.rush = Math.max(this.rush, 0.22);
      if (!this.calm) this.slow(0.5, 0.07, 0.16);
    }
  }

  /**
   * Short punch-in and shake on top of whatever the view set, for views that own the camera.
   * strength 0..1 (light jab about 0.3, big hit 1); repeated calls keep the strongest.
   */
  kick(strength = 0.5): void {
    this.kickK = Math.min(1.5, Math.max(this.kickK, strength));
  }

  /** Full-screen flash, strongest at the edges. strength 0..1, fades in about 0.2 s. */
  flash(color: THREE.ColorRepresentation = 0xffffff, strength = 0.6): void {
    const l = this.post.look;
    if (strength < l.flash) return;
    l.flash = Math.min(1, strength);
    this.flashDecay = 5 + (1 - l.flash) * 6;
    l.flashColor.set(color);
  }

  /** Slows the world to `to` for `hold` seconds, then eases back over `ease`. A deeper dip wins. */
  private slow(to: number, hold: number, ease: number): void {
    if (this.dip.left > this.dip.ease && this.dip.to < to) return;
    this.dip = { to, hold, ease, left: hold + ease };
  }

  private stepTime(dt: number): void {
    const d = this.dip;
    if (d.left > 0) {
      const u = d.left > d.ease ? 0 : 1 - d.left / d.ease;
      this.timeScale = d.to + (1 - d.to) * u * u * (3 - 2 * u);
      d.left -= dt;
    } else {
      // Run a touch fast until the lost time is made up, so animation stays in step with the match clock.
      this.timeScale = 1 + Math.min(0.15, this.debt * 3);
    }
    this.debt = Math.min(0.3, Math.max(0, this.debt + (1 - this.timeScale) * dt));
  }

  private resize(): void {
    const w = this.host.clientWidth || innerWidth, h = this.host.clientHeight || innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyQuality();
  }

  private applyQuality(): void {
    const w = this.host.clientWidth || innerWidth, h = this.host.clientHeight || innerHeight;
    const q = LEVELS[this.governor.level];
    const ratio = Math.min(devicePixelRatio, MAX_PIXEL_RATIO) * q.scale;
    this.post.full = q.post;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h);
    this.post.setSize(this.renderer.domElement.width, this.renderer.domElement.height);
    if (this.debug && this.governor.why) console.info(`quality ${this.governor.level} (${Math.round(q.scale * 100)}%${q.post ? '' : ', no effects'}): ${this.governor.why}`);
  }

  private frame(): void {
    const now = performance.now();
    const ms = now - this.last;
    const dt = Math.min(0.05, ms / 1000);
    this.last = now;
    if (this.governor.frame(ms)) this.applyQuality();
    this.stepTime(dt);
    const scaled = dt * this.timeScale;
    this.clock += scaled;
    vitals.update(dt);
    this.arena.update(now / 1000);
    for (const u of this.updaters) u(scaled, this.clock);

    this.stepImpact(dt, now / 1000);
    if (this.firstPerson) {
      this.compose(dt, now / 1000);
      this.post.render(this.scene, this.camera, dt, now / 1000);
    } else this.renderKicked(dt, now / 1000);
    this.post.look.flash *= Math.exp(-dt * this.flashDecay);
    if (this.post.look.flash < 0.01) this.post.look.flash = 0;
  }

  /** Fades everything an impact started. Runs in real time, so a hit-stop does not hold the shake. */
  private stepImpact(dt: number, t: number): void {
    const l = this.post.look;
    for (const s of [this.yaw, this.pitch, this.roll, this.shove.x, this.shove.y, this.shove.z, this.lens]) s.update(dt);
    this.rattle *= Math.exp(-dt * 13);
    this.rattleT = t;
    this.rush *= Math.exp(-dt * 6.5);
    l.rush = this.rush > 0.01 ? this.rush : 0;
    // Two frames at 60 Hz, never more than 36 ms on a faster screen.
    l.white = this.whiteAge < 0.012 ? this.whiteK : this.whiteAge < 0.03 ? this.whiteK * 0.4 : 0;
    this.whiteAge += dt;
    const w = this.swell, k = 1 - Math.exp(-dt / 1.4);
    w.l += (w.goalL - w.l) * k;
    w.r += (w.goalR - w.r) * k;
    l.swellL = w.l;
    l.swellR = w.r;
    l.heart = vitals.heart;
    l.breath = vitals.breath;
  }

  private compose(dt: number, t: number): void {
    const cam = this.camera, base = this.cameraBase, l = this.post.look, p = this.predictor;
    p.update(t, dt, this.head.x, this.head.y);
    this.right.subVectors(base.target, base.position).cross(cam.up).normalize();
    // Own left is the left of the picture.
    const hx = -p.x * HEAD_GAIN.x, hy = -p.y * HEAD_GAIN.y;
    cam.position.copy(base.position).addScaledVector(this.right, hx);
    cam.position.y = Math.max(0.12, cam.position.y + hy);
    this.look.copy(base.target).addScaledVector(this.right, hx * LOOK_FOLLOW.x);
    this.look.y += hy * LOOK_FOLLOW.y;

    // In quickly with the punch, back out in time with the arm.
    const st = this.step, w = Math.PI * 2 * (st.goal > st.now ? 4.5 : 2.2), e = Math.exp(-w * dt), d = st.now - st.goal, n = (st.v + w * d) * dt;
    st.now = st.goal + (d + n) * e;
    st.v = (st.v - w * n) * e;
    cam.position.addScaledVector(this.ahead.subVectors(base.target, base.position).setY(0).normalize(), st.now);

    const lively = this.intensity * (this.calm ? 0.2 : 1);
    // Chest and shoulders lift the head a little with every breath, more when out of it.
    cam.position.y += (0.003 + 0.013 * l.tired) * l.breath * lively;
    cam.lookAt(this.look);

    // Two sines that never line up read as a rattle without a random jump every frame.
    const r = this.rattle * 1.5 * DEG;
    const daze = l.dazed * lively * DEG;
    this.euler.set(
      this.pitch.x + r * Math.sin(this.rattleT * 151) + (0.12 + 0.5 * l.tired) * l.breath * lively * DEG + daze * 1.3 * Math.sin(t * 1.5),
      this.yaw.x + r * Math.sin(this.rattleT * 173 + 1) + daze * 1.6 * Math.sin(t * 1.05 + 2),
      this.roll.x + p.x * LEAN + r * 0.7 * Math.sin(this.rattleT * 131 + 2) + daze * 2.4 * Math.sin(t * 0.85),
    );
    cam.quaternion.multiply(this.turn.setFromEuler(this.euler));
    cam.translateX(this.shove.x.x);
    cam.translateZ(this.shove.z.x);
    cam.position.y = Math.max(0.12, cam.position.y + this.shove.y.x);
    const zoom = 1 / (1 + this.lens.x / 62);
    if (Math.abs(cam.zoom - zoom) > 1e-5) {
      cam.zoom = zoom;
      cam.updateProjectionMatrix();
    }
  }

  /** The view placed the camera: add the kick for this frame only and put it back. */
  private renderKicked(dt: number, t: number): void {
    const cam = this.camera, k = this.kickK * this.intensity * (this.calm ? 0.25 : 1);
    const kicking = k > 0.002;
    if (kicking) {
      this.savedPos.copy(cam.position);
      cam.zoom = 1 + k * 0.05;
      cam.updateProjectionMatrix();
      cam.translateX(Math.sin(t * 151) * k * 0.012);
      cam.translateY(Math.sin(t * 173) * k * 0.012);
      cam.updateMatrixWorld();
    }
    this.post.render(this.scene, cam, dt, t);
    if (kicking) {
      cam.position.copy(this.savedPos);
      cam.zoom = 1;
      cam.updateProjectionMatrix();
      this.kickK *= Math.exp(-dt * 11);
    } else this.kickK = 0;
  }
}
