// The pose model for development pages: one RGBA picture in, joints and a small grey copy out,
// through the same cropping and shrinking code as the game's worker.
import { loadAndCompile, loadLiteRt, Tensor } from '@litertjs/core';
import { cropRgb, fullCrop, nextCrop, toPoints, type Crop } from '../src/tracking/crop.ts';
import { JOINTS, type Joint, type Pt } from '../src/tracking/keypoints.ts';
import { shrink, type Luma } from '../src/tracking/strike-net.ts';

const N = 192;

export async function poseModel(): Promise<{ next(): void; run(px: Uint8Array | Uint8ClampedArray, w: number, h: number): Promise<{ p: Record<Joint, Pt>; luma: Luma }> }> {
  await loadLiteRt('/litert/', { threads: crossOriginIsolated });
  const model = await loadAndCompile('/models/movenet_lightning_int8.tflite', { accelerator: 'wasm', cpuOptions: { numThreads: 2 } });
  const input = new Uint8Array(N * N * 3);
  let crop: Crop | null = null;
  return {
    /** Forgets the last player, for a new clip. */
    next: () => (crop = null),
    async run(px, w, h) {
      const c: Crop = crop ?? fullCrop(w, h);
      cropRgb(px, w, h, w * 4, false, c, N, input);
      const x = new Tensor(input, [1, N, N, 3]);
      const r = await model.run(x);
      const o = Array.isArray(r) ? r[0] : Object.values(r as Record<string, Tensor>)[0];
      const p = toPoints(Float32Array.from(o.toTypedArray() as Float32Array), c, h);
      o.delete();
      x.delete();
      crop = nextCrop(p, w, h, crop);
      return { p, luma: shrink(px, w, h, 1, w * 4, (i) => px[i], 4) };
    },
  };
}

export interface Take {
  name: string;
  fps: number;
  punches: unknown[];
  /** Anything else worth keeping with the clip. */
  info?: Record<string, unknown>;
}

/** Collects the frames of one clip and posts them as <name>.u8 (grey pictures) and <name>.json. */
export class Recorder {
  private lumas: Luma[] = [];
  private pts: number[][] = [];

  add({ p, luma }: { p: Record<Joint, Pt>; luma: Luma }): void {
    this.lumas.push(luma);
    this.pts.push(JOINTS.flatMap((j) => [+p[j].x.toFixed(4), +p[j].y.toFixed(4), +p[j].c.toFixed(2)]));
  }

  async save(url: string, take: Take): Promise<void> {
    const { w, h } = this.lumas[0];
    const all = new Uint8Array(this.lumas.length * w * h);
    this.lumas.forEach((l, i) => all.set(l.data, i * w * h));
    const { info, ...rest } = take;
    await fetch(`${url}${take.name}.u8`, { method: 'POST', body: all });
    await fetch(`${url}${take.name}.json`, { method: 'POST', body: JSON.stringify({ ...rest, ...info, w, h, joints: JOINTS, pts: this.pts }) });
  }
}
