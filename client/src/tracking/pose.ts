import { JOINTS, type BodyFrame, type Joint, type Pt } from './keypoints.ts';
import type { FromWorker, ToWorker } from './pose-worker.ts';

const BASE = import.meta.env.BASE_URL;
/** Threads for the pose model: two is as fast as four on laptop CPUs and leaves cores for the game. */
const THREADS = 2;
/** How long the worker may take to answer (init includes the runtime and model download). */
const WORKER_TIMEOUT_MS = 60_000;

/**
 * Where camera frames are lost, over the last second. Skipped frames never reached the model (it
 * was still busy with the one before); lost frames went through it but nobody was found.
 */
export interface TrackerHealth {
  /** Frame rate the camera reports it is set to, or null when the browser does not say (or for ?replay=). */
  cameraFps: number | null;
  /** Camera frames delivered (tracked plus skipped). */
  deliveredFps: number;
  trackedFps: number;
  skippedPerSec: number;
  lostPerSec: number;
  detectMs: number;
  /** Time from a frame's capture to its result reaching the page. */
  latencyMs: number;
  threads: number;
  feed: 'track' | 'stream' | 'bitmap' | null;
  /** Manual exposure applied with ?exposure=, in ms, or null for the camera's auto exposure. */
  exposureMs: number | null;
}

type Processor = new (init: { track: MediaStreamTrack; maxBufferSize?: number }) => { readable: ReadableStream<VideoFrame> };
/** Media Capture Image exposure fields, which lib.dom does not type. exposureTime is in 100 us units. */
interface ExposureCaps {
  exposureMode?: string[];
  exposureTime?: { min: number; max: number; step?: number };
}

/** Event times over the last second. */
class Rate {
  private ts: number[] = [];
  add(t: number): void {
    this.ts.push(t);
    if (this.ts.length > 240) this.ts.shift();
  }
  count(now: number): number {
    while (this.ts.length && now - this.ts[0] >= 1000) this.ts.shift();
    return this.ts.length;
  }
}

/** Exposure of the faster camera setting, short enough for 30 pictures a second and less blur, and where the choice is kept. */
const FAST_MS = 20;
const FAST_KEY = 'shadowbox:fastcamera';

/**
 * Webcam plus the pose worker, all assets served locally. URL flags: ?replay=<url> tracks a video
 * file at ?replayRate= (default 1) instead of the camera, ?exposure=<ms> sets a manual exposure.
 */
export class PoseTracker {
  readonly video = document.createElement('video');
  onFrame: (f: BodyFrame | null, now: number) => void = () => {};
  private worker: Worker | null = null;
  private feed: TrackerHealth['feed'] = null;
  private threads = 0;
  private stopped = false;
  /** Bitmap feed: one frame is with the worker, and the newest one waits its turn here. */
  private inFlight = false;
  private waiting: { bitmap: ImageBitmap; t: number } | null = null;
  private presented = -1;
  private lastVideoTime = -1;
  private tracked = new Rate();
  private skipped = new Rate();
  private lost = new Rate();
  private detectMs: number[] = [];
  private latency: number[] = [];
  private lastT = -Infinity;
  private waiters = new Map<FromWorker['type'], { ok: (m: FromWorker) => void; fail: (e: Error) => void }>();
  /** ?replay=: frame times are video time plus this offset, fixed at the first frame. */
  private replay = false;
  private replayOff: number | null = null;
  private exposureMs: number | null = null;
  /** The track whose exposure was set manually, restored to continuous on stop and pagehide. */
  private exposureTrack: MediaStreamTrack | null = null;

  get running(): boolean {
    return this.feed !== null;
  }

  get fps(): number {
    return this.tracked.count(performance.now());
  }

  get health(): TrackerHealth {
    const now = performance.now();
    const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
    const tracked = this.tracked.count(now), skipped = this.skipped.count(now);
    return {
      cameraFps: this.replay ? null : this.track?.getSettings().frameRate ?? null,
      deliveredFps: tracked + skipped,
      trackedFps: tracked,
      skippedPerSec: skipped,
      lostPerSec: this.lost.count(now),
      detectMs: mean(this.detectMs),
      latencyMs: mean(this.latency),
      threads: this.threads,
      feed: this.feed,
      exposureMs: this.exposureMs,
    };
  }

  private get track(): MediaStreamTrack | undefined {
    return (this.video.srcObject as MediaStream | null)?.getVideoTracks()[0];
  }

  async start(): Promise<void> {
    const params = new URLSearchParams(location.search);
    // The model loads while the player answers the camera prompt.
    const ready = this.startWorker();
    ready.catch(() => {});
    this.video.muted = true;
    this.video.playsInline = true;
    const replay = params.get('replay');
    if (replay) {
      const rate = Number(params.get('replayRate') ?? 1);
      this.replay = true;
      this.video.src = replay;
      this.video.loop = params.has('replayLoop');
      this.video.defaultPlaybackRate = this.video.playbackRate = rate > 0 && rate <= 16 ? rate : 1;
      this.video.preload = 'auto';
      await new Promise<void>((ok, fail) => {
        this.video.addEventListener('loadeddata', () => ok(), { once: true });
        this.video.addEventListener('error', () => fail(new Error(`?replay= could not load ${replay}`)), { once: true });
      });
    } else {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 }, facingMode: 'user' },
        audio: false,
      });
      this.video.srcObject = stream;
      const wanted = params.has('exposure') ? Number(params.get('exposure')) : localStorage.getItem(FAST_KEY) ? FAST_MS : 0;
      if (wanted > 0) await this.setExposure(stream.getVideoTracks()[0], wanted);
      await this.video.play();
    }
    const mstp = await ready;
    if (this.stopped) return;
    await this.connect(mstp);
    if (this.replay) await this.video.play();
  }

  private async startWorker(): Promise<boolean> {
    const w = new Worker(new URL('./pose-worker.ts', import.meta.url), { type: 'module' });
    this.worker = w;
    w.onmessage = (e: MessageEvent<FromWorker>) => this.onWorker(e.data);
    w.onerror = (e) => {
      e.preventDefault();
      this.fail(e.message || 'worker script error');
    };
    const m = await this.ask('ready', { type: 'init', base: new URL(BASE, location.href).href, origin: performance.timeOrigin, threads: THREADS });
    this.threads = m.threads;
    return m.mstp;
  }

  /**
   * Picks how camera frames reach the worker, best first: the track itself, a page-side stream of
   * its frames (neither involves the page per frame), or bitmaps of the video element.
   */
  private async connect(workerMstp: boolean): Promise<void> {
    const track = this.track;
    if (track && workerMstp) {
      const clone = track.clone();
      try {
        if ((await this.ask('source', { type: 'track', track: clone }, [clone as unknown as Transferable])).ok) return void (this.feed = 'track');
      } catch {
        // This browser cannot transfer tracks.
        clone.stop();
      }
    }
    const MSTP = (globalThis as { MediaStreamTrackProcessor?: Processor }).MediaStreamTrackProcessor;
    if (track && MSTP) {
      try {
        const { readable } = new MSTP({ track, maxBufferSize: 1 });
        if ((await this.ask('source', { type: 'readable', readable }, [readable as unknown as Transferable])).ok) return void (this.feed = 'stream');
      } catch {
        // Nor streams; bitmaps below.
      }
    }
    this.feed = 'bitmap';
    this.schedule();
  }

  /** Posts a message to the worker and waits for its reply of the given type. */
  private ask<T extends FromWorker['type']>(type: T, msg: ToWorker, transfer: Transferable[] = []): Promise<Extract<FromWorker, { type: T }>> {
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => {
        this.waiters.delete(type);
        fail(new Error(`no ${type} reply within ${WORKER_TIMEOUT_MS} ms`));
      }, WORKER_TIMEOUT_MS);
      this.waiters.set(type, {
        ok: (m) => {
          clearTimeout(timer);
          ok(m as Extract<FromWorker, { type: T }>);
        },
        fail: (e) => {
          clearTimeout(timer);
          fail(e);
        },
      });
      try {
        this.worker!.postMessage(msg, transfer);
      } catch (e) {
        this.waiters.get(type)?.fail(e as Error);
        this.waiters.delete(type);
      }
    });
  }

  private onWorker(m: FromWorker): void {
    if (m.type === 'result') this.result(m);
    else if (m.type === 'error') this.fail(m.message);
    else {
      const w = this.waiters.get(m.type);
      this.waiters.delete(m.type);
      w?.ok(m);
    }
  }

  private fail(why: string): void {
    if (!this.waiters.size) return console.error(`pose worker: ${why}`);
    for (const w of this.waiters.values()) w.fail(new Error(why));
    this.waiters.clear();
  }

  private result(m: Extract<FromWorker, { type: 'result' }>): void {
    if (this.stopped) return;
    const now = performance.now();
    this.inFlight = false;
    this.next();
    for (let i = 0; i < Math.min(m.skipped, 10); i++) this.skipped.add(now);
    this.tracked.add(now);
    this.detectMs.push(m.detectMs);
    this.latency.push(now - m.t);
    if (this.detectMs.length > 30) this.detectMs.shift();
    if (this.latency.length > 30) this.latency.shift();
    // A camera can repeat a timestamp; speeds need time to move forward.
    const t = Math.max(m.t, this.lastT + 1);
    this.lastT = t;
    if (!m.pts) {
      this.lost.add(now);
      return this.onFrame(null, now);
    }
    const p = {} as Record<Joint, Pt>;
    JOINTS.forEach((j, i) => (p[j] = { x: m.pts![i * 3], y: m.pts![i * 3 + 1], c: m.pts![i * 3 + 2] }));
    const n = JOINTS.length * 3;
    const read = (o: number) => ({ p: m.pts![o], straight: m.pts![o + 1], hook: m.pts![o + 2], uppercut: m.pts![o + 3] });
    const aspect = this.video.videoWidth / this.video.videoHeight || undefined;
    this.onFrame(m.pts.length > n ? { t, p, aspect, net: { left: read(n), right: read(n + 4) } } : { t, p, aspect }, now);
  }

  /** Bitmap feed: one copy per new camera frame. */
  private schedule(): void {
    if (this.stopped) return;
    const v = this.video;
    if (typeof v.requestVideoFrameCallback !== 'function') {
      requestAnimationFrame((now) => {
        this.schedule();
        if (v.currentTime === this.lastVideoTime) return;
        this.lastVideoTime = v.currentTime;
        this.send(this.replay ? this.replayTime(v.currentTime, now) : performance.now());
      });
      return;
    }
    v.requestVideoFrameCallback((now, meta) => {
      this.schedule();
      const missed = this.presented >= 0 ? meta.presentedFrames - this.presented - 1 : 0;
      for (let i = 0; i < Math.min(missed, 10); i++) this.skipped.add(now);
      this.presented = meta.presentedFrames;
      if (this.replay) return this.send(this.replayTime(meta.mediaTime, now));
      const cap = meta.captureTime;
      this.send(cap !== undefined && cap <= now + 5 && cap > now - 500 ? cap : meta.presentationTime);
    });
  }

  private send(t: number): void {
    if (!this.worker || this.video.readyState < 2) return;
    createImageBitmap(this.video).then((bitmap) => {
      if (this.stopped) return bitmap.close();
      if (this.waiting) {
        this.waiting.bitmap.close();
        this.skipped.add(performance.now());
      }
      this.waiting = { bitmap, t };
      this.next();
    }, () => {});
  }

  private next(): void {
    const f = this.waiting;
    if (!f || this.inFlight || !this.worker) return;
    this.waiting = null;
    this.inFlight = true;
    this.worker.postMessage({ type: 'frame', bitmap: f.bitmap, t: f.t } satisfies ToWorker, [f.bitmap]);
  }

  /** Replay frame time: video time in ms plus an offset fixed at the first frame, so it does not depend on machine speed. */
  private replayTime(mediaTime: number, now: number): number {
    const t = mediaTime * 1000;
    if (this.replayOff === null || this.replayOff + t < this.lastT - 500) this.replayOff = now - t;
    return this.replayOff + t;
  }

  /** Whether this camera lets a page choose how long it exposes. */
  get canExpose(): boolean {
    const t = this.replay ? undefined : (this.video.srcObject as MediaStream | null)?.getVideoTracks()[0];
    const caps = (t?.getCapabilities?.() ?? {}) as ExposureCaps;
    return !!caps.exposureTime && !!caps.exposureMode?.includes('manual');
  }

  /** True while the exposure is held short. */
  get fast(): boolean {
    return this.exposureMs !== null;
  }

  /**
   * In a dim room a webcam exposes longer than a thirtieth of a second and so delivers fewer pictures.
   * The player can trade brightness for speed; the choice is kept for the next visit.
   */
  async setFast(on: boolean): Promise<void> {
    if (on) {
      await this.setExposure((this.video.srcObject as MediaStream | null)?.getVideoTracks()[0], FAST_MS);
      if (this.fast) localStorage.setItem(FAST_KEY, '1');
    } else {
      localStorage.removeItem(FAST_KEY);
      await this.restoreExposure();
    }
  }

  /**
   * ?exposure=<ms>: a short manual exposure cuts motion blur on fast punches (the image gets darker).
   * Media Capture Image exposureTime is in 100 us units, clamped to what the camera reports.
   */
  private async setExposure(track: MediaStreamTrack | undefined, ms: number): Promise<void> {
    const caps = (track?.getCapabilities?.() ?? {}) as ExposureCaps;
    const range = caps.exposureTime;
    if (!track || !caps.exposureMode?.includes('manual') || !range) {
      console.info('?exposure= ignored: this camera or browser has no manual exposure control');
      return;
    }
    const units = Math.min(range.max, Math.max(range.min, ms * 10));
    try {
      await track.applyConstraints(exposure({ exposureMode: 'manual', exposureTime: units }));
    } catch (e) {
      console.info(`?exposure= ignored: the camera refused it (${String(e)})`);
      return;
    }
    // Unsatisfiable advanced constraints are dropped silently, so check what the camera took.
    const set = track.getSettings() as { exposureMode?: string; exposureTime?: number };
    if (set.exposureMode !== 'manual') {
      console.info('?exposure= ignored: the camera kept its auto exposure');
      return;
    }
    this.exposureMs = (set.exposureTime ?? units) / 10;
    this.exposureTrack = track;
    addEventListener('pagehide', this.restoreExposure);
  }

  /** Puts auto exposure back, since some cameras keep a manual setting for other apps. */
  private restoreExposure = (): Promise<void> | null => {
    const track = this.exposureTrack;
    this.exposureTrack = null;
    this.exposureMs = null;
    removeEventListener('pagehide', this.restoreExposure);
    if (!track || track.readyState === 'ended') return null;
    return track
      .applyConstraints(exposure({ exposureMode: 'continuous' }))
      .catch(() => {});
  };

  stop(): void {
    this.stopped = true;
    this.feed = null;
    const w = this.worker;
    this.worker = null;
    for (const x of this.waiters.values()) x.fail(new Error('stopped'));
    this.waiters.clear();
    if (w) {
      w.onmessage = w.onerror = null;
      w.postMessage({ type: 'stop' } satisfies ToWorker);
      // The worker closes itself on stop; terminate in case it is stuck.
      setTimeout(() => w.terminate(), 1_000);
    }
    const stream = this.video.srcObject as MediaStream | null;
    const end = () => stream?.getTracks().forEach((t) => t.stop());
    const restoring = this.restoreExposure();
    if (restoring) void restoring.finally(end);
    else end();
    if (this.replay) this.video.pause();
  }
}

function exposure(set: { exposureMode: string; exposureTime?: number }): MediaTrackConstraints {
  return { advanced: [set] } as unknown as MediaTrackConstraints;
}
