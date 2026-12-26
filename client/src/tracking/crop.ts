import { JOINTS, type Joint, type Pt } from './keypoints.ts';

/** MoveNet's 17 COCO keypoints that the game uses. */
export const COCO: Record<Joint, number> = {
  nose: 0, lEar: 3, rEar: 4, lShoulder: 5, rShoulder: 6, lElbow: 7, rElbow: 8, lWrist: 9, rWrist: 10, lHip: 11, rHip: 12,
};

/** A square region of the frame, in pixels. It may reach past the edges (filled with black). */
export interface Crop {
  x: number;
  y: number;
  s: number;
}

/** The whole frame, centred in a square. */
export function fullCrop(w: number, h: number): Crop {
  const s = Math.max(w, h);
  return { x: (w - s) / 2, y: (h - s) / 2, s };
}

/**
 * Where to look in the next frame: a square around the player with room for an outstretched arm on
 * every side, following smoothly so the keypoints do not jitter with the crop. Null means the
 * player is not clearly there and the whole frame should be searched.
 */
export function nextCrop(p: Record<Joint, Pt>, w: number, h: number, prev: Crop | null): Crop | null {
  if (p.nose.c < 0.2 || p.lShoulder.c < 0.2 || p.rShoulder.c < 0.2) return null;
  const cx = ((p.lShoulder.x + p.rShoulder.x) / 2) * h, cy = ((p.lShoulder.y + p.rShoulder.y) / 2) * h;
  const sw = Math.hypot(p.lShoulder.x - p.rShoulder.x, p.lShoulder.y - p.rShoulder.y) * h;
  const neck = Math.hypot(p.nose.x * h - cx, p.nose.y * h - cy);
  // Shoulders overlap when the body turns; the head's distance keeps the size steady.
  const s = Math.max(h * 0.6, Math.min(Math.max(w, h), Math.max(sw, neck * 1.25) * 4));
  const want = { x: cx - s / 2, y: cy - s * 0.42, s };
  if (!prev) return want;
  const k = 0.35;
  return { x: prev.x + (want.x - prev.x) * k, y: prev.y + (want.y - prev.y) * k, s: prev.s + (want.s - prev.s) * k };
}

/** Model output (y, x, score per keypoint, 0 to 1 within the crop) as image points in frame heights. */
export function toPoints(out: ArrayLike<number>, c: Crop, h: number): Record<Joint, Pt> {
  const p = {} as Record<Joint, Pt>;
  for (const j of JOINTS) {
    const i = COCO[j] * 3;
    p[j] = { x: (c.x + out[i + 1] * c.s) / h, y: (c.y + out[i] * c.s) / h, c: out[i + 2] };
  }
  return p;
}

/**
 * Crops and scales a planar YUV 4:2:0 frame to an n x n RGB image, averaging a 2 x 2 patch per
 * output pixel. Done by hand so a camera frame never touches the GPU.
 */
export function cropYuv(src: Uint8Array, lay: YuvLayout, c: Crop, n: number, out: Uint8Array): void {
  const { w, h, y: py, u: pu, v: pv, uvStep } = lay;
  const step = c.s / n, half = step / 2;
  let o = 0;
  for (let j = 0; j < n; j++) {
    const fy = c.y + (j + 0.25) * step, y0 = fy | 0, y1 = (fy + half) | 0;
    const rowIn = fy >= 0 && y1 < h;
    const r0 = py.offset + y0 * py.stride, r1 = py.offset + y1 * py.stride;
    const cu = pu.offset + (y0 >> 1) * pu.stride, cv = pv.offset + (y0 >> 1) * pv.stride;
    for (let i = 0; i < n; i++) {
      const fx = c.x + (i + 0.25) * step, x0 = fx | 0, x1 = (fx + half) | 0;
      if (!rowIn || fx < 0 || x1 >= w) {
        out[o++] = 0;
        out[o++] = 0;
        out[o++] = 0;
        continue;
      }
      const l = (src[r0 + x0] + src[r0 + x1] + src[r1 + x0] + src[r1 + x1]) * 0.291 - 18.6;
      const x2 = (x0 >> 1) * uvStep;
      const u = src[cu + x2] - 128, v = src[cv + x2] - 128;
      const r = l + 1.596 * v, g = l - 0.392 * u - 0.813 * v, b = l + 2.017 * u;
      out[o++] = r < 0 ? 0 : r > 255 ? 255 : r;
      out[o++] = g < 0 ? 0 : g > 255 ? 255 : g;
      out[o++] = b < 0 ? 0 : b > 255 ? 255 : b;
    }
  }
}

interface Plane {
  offset: number;
  stride: number;
}

export interface YuvLayout {
  w: number;
  h: number;
  y: Plane;
  u: Plane;
  v: Plane;
  /** Bytes between neighbouring chroma samples: 1 for I420, 2 for NV12. */
  uvStep: 1 | 2;
}

/** Same as cropYuv for packed RGBA or BGRA pixels. */
export function cropRgb(src: Uint8Array | Uint8ClampedArray, w: number, h: number, stride: number, bgr: boolean, c: Crop, n: number, out: Uint8Array): void {
  const step = c.s / n, half = step / 2;
  const ri = bgr ? 2 : 0, bi = bgr ? 0 : 2;
  let o = 0;
  for (let j = 0; j < n; j++) {
    const fy = c.y + (j + 0.25) * step, y0 = fy | 0, y1 = (fy + half) | 0;
    const rowIn = fy >= 0 && y1 < h;
    for (let i = 0; i < n; i++) {
      const fx = c.x + (i + 0.25) * step, x0 = fx | 0, x1 = (fx + half) | 0;
      if (!rowIn || fx < 0 || x1 >= w) {
        out[o++] = 0;
        out[o++] = 0;
        out[o++] = 0;
        continue;
      }
      const a = y0 * stride + x0 * 4, b = y0 * stride + x1 * 4, d = y1 * stride + x0 * 4, e = y1 * stride + x1 * 4;
      out[o++] = (src[a + ri] + src[b + ri] + src[d + ri] + src[e + ri]) >> 2;
      out[o++] = (src[a + 1] + src[b + 1] + src[d + 1] + src[e + 1]) >> 2;
      out[o++] = (src[a + bi] + src[b + bi] + src[d + bi] + src[e + bi]) >> 2;
    }
  }
}
