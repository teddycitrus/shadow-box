import { NEUTRAL, type Body, type Hand, type PunchType, type Stance, type Target } from '../../../shared/types.ts';
import { ArmWatch, type ArmLook } from './arm-look.ts';
import { ArmSolver, WARM_UP, type P3 } from './arms3d.ts';
import { Calibrator, framingCheck, looksLikeGuard, type CalibrationStatus } from './calibration.ts';
import type { BodyFrame } from './keypoints.ts';
import { handFor, Namer, punchType } from './names.ts';
import { PoseTracker, type TrackerHealth } from './pose.ts';
import { BodyReader, measureStance, type Read, type Stance2D } from './reader.ts';
import { SessionLog } from './session.ts';

export interface Thrown {
  type: PunchType;
  hand: Hand;
  /** When the strike was seen. */
  at: number;
  /** Shoulder widths per second. */
  speed: number;
  /** Where the fist went, in metres from the eyes, for a tracked arm. */
  fist: P3 | null;
  /** Head or body, for a key press. */
  target: Target;
  /** Travel toward the midline and up in shoulder widths, for a tracked arm. */
  swing: [dx: number, dy: number] | null;
}

/** A hand that just left for a punch, before it has a name. */
export interface Launched {
  hand: Hand;
  /** A first guess; the certain name follows with the punch. */
  type: PunchType;
  /** Capture time of the frame that showed it. */
  at: number;
  /** Travel so far in shoulder widths, toward the midline and up, and the speed in shoulder widths per second. */
  dx: number;
  dy: number;
  speed: number;
  /** Where the fist is, in metres from the eyes, for a tracked arm. */
  fist: P3 | null;
  /** Head or body, for a key press. */
  target: Target;
}

export interface InputTick {
  /** Capture time of the frame this came from, in performance.now() milliseconds. */
  t: number;
  body: Body;
  launched: Launched[];
  /** Hands really held up by the face; a body in guard only needs hands that are not out. */
  handsUp: boolean;
  punches: Thrown[];
  arms: Record<Hand, ArmLook>;
}

export interface InputSource {
  readonly kind: 'camera' | 'keys';
  stance: Stance;
  readonly calibrated: boolean;
  readonly status: CalibrationStatus | null;
  /** Punches at the opponent's face still needed to learn the player's height and reach. */
  readonly warmUp: number;
  readonly frame: BodyFrame | null;
  readonly video: HTMLVideoElement | null;
  /** Camera and tracking frame rates, or null without a camera. */
  readonly health: TrackerHealth | null;
  /** One line for ?debug=1. */
  readonly stats: string;
  onTick: (t: InputTick) => void;
  start(): Promise<void>;
  recalibrate(): void;
  /** Ends the warm-up with what has been learned so far. */
  skipWarmUp(): void;
  /** The camera's shutter: null when it cannot be chosen or there is no need to, else whether it is held short. */
  readonly fastCamera: boolean | null;
  setFastCamera(on: boolean): void;
}

/** Not seen for this long, a player counts as out of sight (ms). */
const LOST_MS = 300;
/** Below this many pictures a second fast punches start to fall between two of them. */
const SLOW_FPS = 25;

const REPLAY = typeof location !== 'undefined' && new URLSearchParams(location.search).has('replay');

export class CameraInput implements InputSource {
  readonly kind = 'camera';
  stance: Stance = 'orthodox';
  status: CalibrationStatus | null = null;
  frame: BodyFrame | null = null;
  onTick: (t: InputTick) => void = () => {};
  private tracker = new PoseTracker();
  private calibrator = new Calibrator();
  private reader: BodyReader | null = null;
  private namer = new Namer();
  private solver = new ArmSolver();
  private watch = new ArmWatch();
  private last: Read | null = null;
  private healthAt = 0;
  private away = false;
  /** Dev-only session recording, enabled with ?debug=1 on the Vite dev server. */
  readonly log: SessionLog | null = import.meta.env.DEV && new URLSearchParams(location.search).get('debug') === '1' ? new SessionLog() : null;

  get calibrated(): boolean {
    return this.reader !== null;
  }

  get warmUp(): number {
    return REPLAY ? 0 : WARM_UP - this.solver.warm;
  }

  get video(): HTMLVideoElement {
    return this.tracker.video;
  }

  get fastCamera(): boolean | null {
    if (!this.tracker.running || !this.tracker.canExpose) return null;
    const fps = this.tracker.health.deliveredFps;
    return this.tracker.fast || (fps > 0 && fps < SLOW_FPS) ? this.tracker.fast : null;
  }

  setFastCamera(on: boolean): void {
    void this.tracker.setFast(on);
  }

  get health(): TrackerHealth | null {
    return this.tracker.running ? this.tracker.health : null;
  }

  get stats(): string {
    if (!this.tracker.running) return 'loading';
    const h = this.tracker.health, b = this.last?.body;
    const head = b ? `head ${b.x.toFixed(2)} ${b.y.toFixed(2)} guard ${b.guard} rise ${this.solver.rise.toFixed(2)} reach ${this.solver.reach.rest.toFixed(2)}-${this.solver.reach.full.toFixed(2)}` : '';
    return `${h.feed} x${h.threads} ${h.trackedFps}/${h.deliveredFps} fps, ${h.detectMs.toFixed(0)} ms, behind ${h.latencyMs.toFixed(0)} ms, skipped ${h.skippedPerSec}, lost ${h.lostPerSec} ${head}`;
  }

  async start(): Promise<void> {
    // Dev server only: lets scripted checks feed synthetic poses instead of the webcam.
    if (import.meta.env.DEV) (globalThis as { __input?: CameraInput }).__input = this;
    this.tracker.onFrame = (f) => this.handle(f);
    await this.tracker.start();
  }

  recalibrate(): void {
    this.calibrator.reset();
    this.reader = null;
    this.last = null;
    this.solver = new ArmSolver();
    this.watch = new ArmWatch();
  }

  skipWarmUp(): void {
    this.solver.settle();
  }

  /** A player who is out of sight for longer than a blink stands in guard where they were last seen. */
  private gone(now: number): void {
    if (!this.last || this.away || now - this.last.t < LOST_MS) return;
    this.away = true;
    this.watch = new ArmWatch();
    const { x, y } = this.last.body;
    this.onTick({ t: now, body: { x, y, guard: 'high' }, handsUp: false, launched: [], punches: [], arms: { left: AT_HOME, right: AT_HOME } });
  }

  private handle(f: BodyFrame | null): void {
    this.frame = f;
    if (f) this.log?.frame(f);
    if (!this.reader) {
      this.status = this.calibrator.update(f);
      // Test clips show no guard hold; take the first well framed picture instead.
      if (REPLAY && f && !framingCheck(f)) this.status = { stage: 'done', stance: measureStance([f]) };
      if (this.status.stage === 'done') this.begin(this.status.stance);
      if (f) {
        const up = looksLikeGuard(f);
        this.onTick({ t: f.t, body: { ...NEUTRAL, guard: up ? 'high' : 'none' }, handsUp: up, launched: [], punches: [], arms: this.watch.update(f.t, this.solver.update(f), this.solver.reach, []) });
      }
      return;
    }
    // Losing the player for a moment keeps the last known position; nothing new can be said.
    if (!f) return this.gone(performance.now());
    this.away = false;
    const r = this.reader.update(f);
    this.last = r;
    for (const s of r.strikes) this.solver.threw(s.t);
    const at = this.solver.update(f);
    const arms = this.watch.update(f.t, at, this.solver.reach, r.strikes);
    // A hand that is not out is home, and the gloves on screen are up: so is the guard.
    const guard = !this.watch.home(f.t) ? 'none' : r.crouched ? 'full' : 'high';
    const named = this.namer.update(f, at, r.strikes, this.reader.strikes.scale);
    const launched = r.strikes.map((s): Launched => ({
      hand: s.hand, type: punchType(this.namer.guess(s), s.hand, this.stance), at: s.t, dx: s.dx, dy: s.dy, speed: s.speed, fist: this.solver.peek(s.hand, s.startT), target: 'head',
    }));
    const punches = named.map(({ strike, kind }): Thrown => ({
      type: punchType(kind, strike.hand, this.stance), hand: strike.hand, target: 'head', at: strike.t, speed: strike.speed,
      fist: this.solver.fist(strike.hand, strike.startT), swing: [strike.dx, strike.dy],
    }));
    for (const p of punches) this.log?.mark(f.t, 'punch', p);
    this.onTick({ t: f.t, body: { ...r.body, guard }, handsUp: r.body.guard !== 'none', launched, punches, arms });
    const h = this.log && f.t > this.healthAt ? this.health : null;
    if (h) {
      this.healthAt = f.t + 2_000;
      this.log!.mark(f.t, 'health', h);
    }
  }

  private begin(stance: Stance2D): void {
    this.reader = new BodyReader(stance);
    this.namer = new Namer();
    // Measured from here on: before, the player was still walking into place.
    this.solver = new ArmSolver();
    this.watch = new ArmWatch();
    this.log?.mark(this.frame?.t ?? 0, 'calibrated', stance);
  }
}

const PUNCH_KEYS: Record<string, PunchType> = {
  KeyJ: 'jab', KeyK: 'cross', KeyU: 'leftHook', KeyI: 'rightHook', KeyN: 'leftUppercut', KeyM: 'rightUppercut',
};

/** The movement a player would make on camera for each punch, in shoulder widths: toward the midline and up. */
const KEY_SWING: Record<string, [number, number]> = { straight: [0.3, 0.35], Hook: [1.3, 0.2], Uppercut: [0.2, 1.5] };
/** As long as a tracked arm takes to be home again. */
const KEY_ARM_OUT_MS = 360;
const AT_HOME: ArmLook = { out: 0, side: 0, up: 0, elbow: 0.5 };

export const KEY_HELP = [
  ['J', 'Jab'], ['K', 'Cross'], ['U / I', 'Left / right hook'], ['N / M', 'Left / right uppercut'],
  ['S (hold)', 'Duck, and punch at the body'], ['Space (hold)', 'Get up from the canvas'], ['A / D (hold)', 'Slip left / right'],
] as const;

/** ?keys=1: every punch and defense from the keyboard, no camera. */
export class KeyInput implements InputSource {
  readonly kind = 'keys';
  stance: Stance = 'orthodox';
  readonly calibrated = true;
  readonly warmUp = 0;
  readonly status = null;
  readonly frame = null;
  readonly video = null;
  readonly health = null;
  readonly fastCamera = null;
  readonly stats = 'keyboard';
  onTick: (t: InputTick) => void = () => {};
  private held = new Set<string>();
  private queue: InputTick['punches'] = [];
  private free: Record<Hand, number> = { left: 0, right: 0 };
  private out = -Infinity;
  private x = 0;
  private y = 0;

  async start(): Promise<void> {
    addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.code === 'Space') e.preventDefault();
      if (e.repeat) return;
      this.held.add(e.code);
      const type = PUNCH_KEYS[e.code];
      if (type) this.throw(type);
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    addEventListener('blur', () => this.held.clear());
    setInterval(() => this.tick(), 1000 / 60);
  }

  recalibrate(): void {}
  skipWarmUp(): void {}
  setFastCamera(): void {}

  private get low(): boolean {
    return this.y > 0.3;
  }

  private throw(type: PunchType): void {
    const hand = handFor(type, this.stance);
    const now = performance.now();
    if (now < this.free[hand]) return;
    this.free[hand] = now + 220;
    this.queue.push({ type, hand, target: this.low ? 'body' : 'head', at: now, speed: 12, fist: null, swing: null });
    this.out = now;
  }

  private tick(): void {
    const h = this.held;
    const tx = h.has('KeyA') ? 0.75 : h.has('KeyD') ? -0.75 : 0;
    const ty = h.has('KeyS') || h.has('ArrowDown') ? 0.75 : 0;
    this.x += (tx - this.x) * 0.22;
    this.y += (ty - this.y) * 0.22;
    const punches = this.queue;
    this.queue = [];
    const now = performance.now(), home = now - this.out > KEY_ARM_OUT_MS, some = () => (Math.random() - 0.5) * 0.3;
    this.onTick({
      t: now, body: { x: this.x, y: this.y, guard: !home ? 'none' : this.low ? 'full' : 'high' }, handsUp: h.has('Space'),
      launched: punches.map(({ type, hand, speed, target }): Launched => {
        const [dx, dy] = KEY_SWING[type.replace(/^(left|right)/, '')] ?? KEY_SWING.straight;
        return { hand, type, at: now, dx: dx + some(), dy: dy + some(), speed, fist: null, target };
      }),
      punches, arms: { left: AT_HOME, right: AT_HOME },
    });
  }
}
