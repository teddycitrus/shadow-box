/**
 * Pose detection off the page's thread and off the GPU: MoveNet Lightning (int8) on the CPU through
 * LiteRT, so drawing the game never delays a camera frame and tracking never delays a drawn one.
 * Camera frames arrive as VideoFrames (a transferred track or a MediaStreamTrackProcessor stream)
 * or as ImageBitmaps posted by the page. The newest frame wins; one still waiting when a newer one
 * arrives is dropped and counted.
 */
import { loadAndCompile, loadLiteRt, Tensor, type CompiledModel } from '@litertjs/core';
import { cropRgb, cropYuv, fullCrop, nextCrop, toPoints, type Crop, type YuvLayout } from './crop.ts';
import { JOINTS, untangle, type Joint, type Pt, type Reading } from './keypoints.ts';
import { compileStrikeNet } from './strike-litert.ts';
import { shrink, StrikeNet, type Luma } from './strike-net.ts';

export type ToWorker =
  /** `base` is the absolute app base URL; `origin` is the page's performance.timeOrigin. */
  | { type: 'init'; base: string; origin: number; threads: number }
  | { type: 'track'; track: MediaStreamTrack }
  | { type: 'readable'; readable: ReadableStream<VideoFrame> }
  /** `t` is already on the page's performance.now() clock. */
  | { type: 'frame'; bitmap: ImageBitmap; t: number }
  | { type: 'stop' };

export type FromWorker =
  | { type: 'ready'; threads: number; mstp: boolean }
  | { type: 'source'; ok: boolean; message?: string }
  /**
   * `pts` holds x, y, confidence per joint in JOINTS order, then the strike network's four numbers
   * for the left and the right hand; null when nobody is in view.
   * `skipped` counts frames dropped unprocessed since the previous result.
   */
  | { type: 'result'; t: number; detectMs: number; skipped: number; pts: Float32Array | null }
  | { type: 'error'; message: string };

interface Scope {
  postMessage(m: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
  importScripts: (...urls: string[]) => void;
  close(): void;
  location: { href: string };
}
type Processor = new (init: { track: MediaStreamTrack; maxBufferSize?: number }) => { readable: ReadableStream<VideoFrame> };

const scope = globalThis as unknown as Scope;
const MSTP = (globalThis as { MediaStreamTrackProcessor?: Processor }).MediaStreamTrackProcessor;

/**
 * LiteRT loads its classic wasm loader with importScripts, which throws in module workers. This
 * stand-in fetches the script synchronously and runs it as global code. The loader starts its
 * threads from what it takes to be its own address, which inside a worker is this module's, so it
 * is told the right one.
 */
scope.importScripts = (...urls: string[]) => {
  for (const url of urls) {
    const x = new XMLHttpRequest();
    x.open('GET', url, false);
    x.send();
    if (x.status < 200 || x.status >= 300) throw new Error(`pose worker: ${url} returned ${x.status}`);
    const src = x.responseText.replace('_scriptName = self.location.href', `_scriptName = ${JSON.stringify(new URL(url, scope.location.href).href)}`);
    (0, eval)(`${src}\n//# sourceURL=${url}`);
  }
};

/** MoveNet Lightning's input size. */
const N = 192;
/** Below this mean confidence of nose and shoulders nobody is in view. */
const MIN_SEEN = 0.25;

let model: CompiledModel | null = null;
let net: StrikeNet | null = null;
let luma: Luma | null = null;
let stopped = false;
let busy = false;
let pending: { img: VideoFrame | ImageBitmap; t: number } | null = null;
let skipped = 0;
let crop: Crop | null = null;
let clockOff = 0;
let capOff = Infinity;
let track: MediaStreamTrack | null = null;
let reader: ReadableStreamDefaultReader<VideoFrame> | null = null;
const input = new Uint8Array(N * N * 3);
let raw = new Uint8Array(0);
let canvas: OffscreenCanvas | null = null;
let small: OffscreenCanvas | null = null;

const post = (m: FromWorker, transfer: Transferable[] = []) => scope.postMessage(m, transfer);
const pageNow = () => performance.now() + clockOff;

function offer(img: VideoFrame | ImageBitmap, t: number): void {
  if (stopped || !model) return img.close();
  if (pending) {
    pending.img.close();
    skipped++;
  }
  pending = { img, t };
  if (!busy) void run();
}

async function run(): Promise<void> {
  busy = true;
  while (pending && !stopped) {
    const { img, t } = pending;
    pending = null;
    try {
      await detect(img, t);
    } catch (e) {
      post({ type: 'error', message: `detect: ${String(e)}` });
    }
  }
  busy = false;
}

/** Copies the crop of a frame into the model's input, reading camera memory directly when the format allows. */
async function fill(img: VideoFrame | ImageBitmap, c: Crop): Promise<void> {
  if ('format' in img && img.format) {
    const f = img.format;
    const size = img.allocationSize();
    if (raw.length < size) raw = new Uint8Array(size);
    const planes = await img.copyTo(raw);
    const w = img.visibleRect?.width ?? img.codedWidth, h = img.visibleRect?.height ?? img.codedHeight;
    if (f === 'NV12') {
      const lay: YuvLayout = { w, h, y: planes[0], u: planes[1], v: { offset: planes[1].offset + 1, stride: planes[1].stride }, uvStep: 2 };
      luma = shrink(raw, w, h, planes[0].offset, planes[0].stride);
      return cropYuv(raw, lay, c, N, input);
    }
    if (f === 'I420' || f === 'I420A') {
      luma = shrink(raw, w, h, planes[0].offset, planes[0].stride);
      return cropYuv(raw, { w, h, y: planes[0], u: planes[1], v: planes[2], uvStep: 1 }, c, N, input);
    }
    if (f.startsWith('RGB') || f.startsWith('BGR')) {
      // Green alone is close enough to brightness.
      luma = shrink(raw, w, h, planes[0].offset + 1, planes[0].stride, (i) => raw[i], 4);
      return cropRgb(raw, w, h, planes[0].stride, f.startsWith('BGR'), c, N, input);
    }
  }
  canvas ??= new OffscreenCanvas(N, N);
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const w = 'displayWidth' in img ? img.displayWidth : img.width, h = 'displayHeight' in img ? img.displayHeight : img.height;
  const k = N / c.s;
  g.fillStyle = '#000';
  g.fillRect(0, 0, N, N);
  g.drawImage(img, -c.x * k, -c.y * k, w * k, h * k);
  cropRgb(g.getImageData(0, 0, N, N).data, N, N, N * 4, false, { x: 0, y: 0, s: N }, N, input);
  // The same for the small grey picture, at twice its size so the averaging is ours.
  const sh = 240, sw = Math.round((w / h) * sh);
  if (small?.width !== sw) small = new OffscreenCanvas(sw, sh);
  const q = small.getContext('2d', { willReadFrequently: true })!;
  q.drawImage(img, 0, 0, sw, sh);
  luma = shrink(q.getImageData(0, 0, sw, sh).data, sw, sh, 1, sw * 4, undefined, 4);
}

async function detect(img: VideoFrame | ImageBitmap, t: number): Promise<void> {
  const t0 = performance.now();
  const w = 'displayWidth' in img ? img.displayWidth : img.width, h = 'displayHeight' in img ? img.displayHeight : img.height;
  let p: Record<Joint, Pt>;
  try {
    const c = crop ?? fullCrop(w, h);
    await fill(img, c);
    p = untangle(toPoints(await infer(), c, h));
    crop = nextCrop(p, w, h, crop);
  } finally {
    img.close();
  }
  const seen = (p.nose.c + p.lShoulder.c + p.rShoulder.c) / 3 >= MIN_SEEN;
  let pts: Float32Array | null = null;
  if (seen) {
    pts = new Float32Array(JOINTS.length * 3 + (net && luma ? 8 : 0));
    JOINTS.forEach((j, i) => pts!.set([p[j].x, p[j].y, p[j].c], i * 3));
    if (net && luma) {
      const r = await net.update(t, p, luma);
      const pack = (x: Reading) => [x.p, x.straight, x.hook, x.uppercut];
      pts.set([...pack(r.left), ...pack(r.right)], JOINTS.length * 3);
    }
  }
  post({ type: 'result', t, detectMs: performance.now() - t0, skipped, pts }, pts ? [pts.buffer] : []);
  skipped = 0;
}

async function infer(): Promise<Float32Array> {
  const x = new Tensor(input, [1, N, N, 3]);
  const res = await model!.run(x);
  const out = Array.isArray(res) ? res[0] : Object.values(res as Record<string, Tensor>)[0];
  const a = Float32Array.from(out.toTypedArray() as Float32Array);
  out.delete();
  x.delete();
  return a;
}

/**
 * Page-clock time of a VideoFrame. Its timestamp is in microseconds on the capture clock; when that
 * already matches performance.now() it is used as is, otherwise it is shifted by the smallest
 * delivery delay seen, which keeps the camera's own frame spacing (speeds depend on it).
 */
function frameTime(tsUs: number, at: number): number {
  const ts = tsUs / 1000;
  if (ts <= at + 5 && ts > at - 500) return ts;
  capOff = Math.min(capOff, at - ts);
  return ts + capOff;
}

async function pump(readable: ReadableStream<VideoFrame>): Promise<void> {
  const r = readable.getReader();
  reader = r;
  try {
    for (;;) {
      const { value, done } = await r.read();
      if (done || stopped) return void value?.close();
      offer(value, frameTime(value.timestamp, pageNow()));
    }
  } catch (e) {
    if (!stopped) post({ type: 'error', message: `frame stream: ${String(e)}` });
  }
}

async function init(base: string, threads: number): Promise<number> {
  const n = globalThis.crossOriginIsolated ? threads : 1;
  await loadLiteRt(`${base}litert/`, { threads: n > 1 });
  model = await loadAndCompile(`${base}models/movenet_lightning_int8.tflite`, { accelerator: 'wasm', cpuOptions: { numThreads: n } });
  const weights = await fetch(`${base}models/strike.bin`);
  if (weights.ok) {
    net = new StrikeNet(await weights.arrayBuffer());
    net.fast = await compileStrikeNet(net.weights);
  }
  // The first runs allocate and warm the caches; do them before the player is watching.
  for (let i = 0; i < 3; i++) await infer();
  return n;
}

scope.onmessage = async (e) => {
  const m = e.data;
  switch (m.type) {
    case 'init':
      clockOff = performance.timeOrigin - m.origin;
      try {
        post({ type: 'ready', threads: await init(m.base, m.threads), mstp: !!MSTP });
      } catch (err) {
        post({ type: 'error', message: `init: ${String(err)}` });
      }
      return;
    case 'track':
      try {
        const proc = new MSTP!({ track: m.track, maxBufferSize: 1 });
        track = m.track;
        post({ type: 'source', ok: true });
        void pump(proc.readable);
      } catch (err) {
        m.track.stop();
        post({ type: 'source', ok: false, message: String(err) });
      }
      return;
    case 'readable':
      post({ type: 'source', ok: true });
      void pump(m.readable);
      return;
    case 'frame':
      offer(m.bitmap, m.t);
      return;
    case 'stop':
      stopped = true;
      pending?.img.close();
      pending = null;
      void reader?.cancel().catch(() => {});
      track?.stop();
      scope.close();
      return;
  }
};
