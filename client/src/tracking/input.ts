import { NEUTRAL, type Body, type Hand, type Punch, type PunchType, type Stance, type Target } from '../../../shared/types.ts';
import { Calibrator, framingCheck, looksLikeGuard, type CalibrationStatus } from './calibration.ts';
import type { BodyFrame } from './keypoints.ts';
import { handFor, Namer, punchType } from './names.ts';
import { PoseTracker, type TrackerHealth } from './pose.ts';
import { BodyReader, measureStance, type Read, type Stance2D } from './reader.ts';
import { SessionLog } from './session.ts';
import type { P2 } from './strike.ts';

export interface InputTick {
  /** Capture time of the frame this came from, in performance.now() milliseconds. */
  t: number;
  body: Body;
  /** Where a punch thrown now goes. */
  aim: Target;
  /** Hands that just started a strike, before the punch has a name. */
  launched: Hand[];
  /** Named punches; `at` is when the strike was seen, `speed` in shoulder widths per second. */
  punches: (Punch & { at: number; speed: number })[];
  /** Wrists relative to the head, in shoulder widths (x toward the player's own left, y up), or null. */
  hands: Record<Hand, P2> | null;
}

export interface InputSource {
  readonly kind: 'camera' | 'keys';
  stance: Stance;
  readonly calibrated: boolean;
  readonly status: CalibrationStatus | null;
  readonly frame: BodyFrame | null;
  readonly video: HTMLVideoElement | null;
  /** Camera and tracking frame rates, or null without a camera. */
  readonly health: TrackerHealth | null;
  /** One line for ?debug=1. */
  readonly stats: string;
  onTick: (t: InputTick) => void;
  start(): Promise<void>;
  recalibrate(): void;
}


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
  private aims = new WeakMap<object, Target>();
  private last: Read | null = null;
  /** Dev-only session recording, enabled with ?debug=1 on the Vite dev server. */
  readonly log: SessionLog | null = import.meta.env.DEV && new URLSearchParams(location.search).get('debug') === '1' ? new SessionLog() : null;

  get calibrated(): boolean {
    return this.reader !== null;
  }

  get video(): HTMLVideoElement {
    return this.tracker.video;
  }

  get health(): TrackerHealth | null {
    return this.tracker.running ? this.tracker.health : null;
  }

  get stats(): string {
    if (!this.tracker.running) return 'loading';
    const h = this.tracker.health, b = this.last?.body;
    const head = b ? `head ${b.x.toFixed(2)} ${b.y.toFixed(2)} guard ${b.guard} aim ${this.last!.aim}` : '';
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
  }

  private handle(f: BodyFrame | null): void {
    this.frame = f;
    if (f) this.log?.frame(f);
    if (!this.reader) {
      this.status = this.calibrator.update(f);
      // Test clips show no guard hold; take the first well framed picture instead.
      if (REPLAY && f && !framingCheck(f)) this.status = { stage: 'done', stance: measureStance([f]) };
      if (this.status.stage === 'done') this.begin(this.status.stance);
      if (f) this.onTick({ t: f.t, body: { ...NEUTRAL, guard: looksLikeGuard(f) ? 'high' : 'none' }, aim: 'head', launched: [], punches: [], hands: null });
      return;
    }
    // Losing the player for a moment keeps the last known position; nothing new can be said.
    if (!f) return;
    const r = this.reader.update(f);
    this.last = r;
    // The aim is fixed when the punch starts, so crouching out of it does not redirect it.
    for (const s of r.strikes) this.aims.set(s, r.aim);
    const punches = this.namer.update(f, r.strikes, this.reader.strikes.scale).map(({ strike, kind }) => ({
      type: punchType(kind, strike.hand, this.stance), hand: strike.hand, target: this.aims.get(strike) ?? 'head', at: strike.t, speed: strike.speed,
    }));
    for (const p of punches) this.log?.mark(f.t, 'punch', p);
    this.onTick({ t: f.t, body: r.body, aim: r.aim, launched: r.strikes.map((s) => s.hand), punches, hands: r.hands });
  }

  private begin(stance: Stance2D): void {
    this.reader = new BodyReader(stance);
    this.namer = new Namer();
    this.log?.mark(this.frame?.t ?? 0, 'calibrated', stance);
  }
}

const PUNCH_KEYS: Record<string, PunchType> = {
  KeyJ: 'jab', KeyK: 'cross', KeyU: 'leftHook', KeyI: 'rightHook', KeyN: 'leftUppercut', KeyM: 'rightUppercut',
};

export const KEY_HELP = [
  ['J', 'Jab'], ['K', 'Cross'], ['U / I', 'Left / right hook'], ['N / M', 'Left / right uppercut'],
  ['S (hold)', 'Duck, and aim at the body'], ['Space (hold)', 'High guard'], ['A / D (hold)', 'Slip left / right'],
] as const;

/** ?keys=1: every punch and defense from the keyboard, no camera. */
export class KeyInput implements InputSource {
  readonly kind = 'keys';
  stance: Stance = 'orthodox';
  readonly calibrated = true;
  readonly status = null;
  readonly frame = null;
  readonly video = null;
  readonly health = null;
  readonly stats = 'keyboard';
  onTick: (t: InputTick) => void = () => {};
  private held = new Set<string>();
  private queue: InputTick['punches'] = [];
  private free: Record<Hand, number> = { left: 0, right: 0 };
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

  private get aim(): Target {
    return this.y > 0.3 ? 'body' : 'head';
  }

  private throw(type: PunchType): void {
    const hand = handFor(type, this.stance);
    const now = performance.now();
    if (now < this.free[hand]) return;
    this.free[hand] = now + 220;
    this.queue.push({ type, hand, target: this.aim, at: now, speed: 12 });
  }

  private tick(): void {
    const h = this.held;
    const tx = h.has('KeyA') ? 0.75 : h.has('KeyD') ? -0.75 : 0;
    const ty = h.has('KeyS') || h.has('ArrowDown') ? 0.75 : 0;
    this.x += (tx - this.x) * 0.22;
    this.y += (ty - this.y) * 0.22;
    const punches = this.queue;
    this.queue = [];
    this.onTick({
      t: performance.now(), body: { x: this.x, y: this.y, guard: !h.has('Space') ? 'none' : this.aim === 'body' ? 'full' : 'high' }, aim: this.aim,
      launched: punches.map((p) => p.hand), punches, hands: null,
    });
  }
}
