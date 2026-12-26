import * as THREE from 'three';

/** Small procedural textures and materials shared by the arena, the sparks and the gloves. */

let glow: THREE.CanvasTexture | null = null;

/** Round soft glow for lamps and particles. */
export function glowTexture(): THREE.CanvasTexture {
  if (glow) return glow;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  glow = new THREE.CanvasTexture(c);
  glow.colorSpace = THREE.SRGBColorSpace;
  return glow;
}

let grain: THREE.DataTexture | null = null;

/** Tileable leather creases as a height map, for bump mapping. */
export function leatherTexture(): THREE.DataTexture {
  if (grain) return grain;
  const S = 128, cells = 14;
  let seed = 11;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const pts = Array.from({ length: cells * cells }, () => [rand(), rand()]);
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const gx = (x / S) * cells, gy = (y / S) * cells;
      let near = 9, next = 9;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const cx = Math.floor(gx) + i, cy = Math.floor(gy) + j;
          const [px, py] = pts[((cy + cells) % cells) * cells + ((cx + cells) % cells)];
          const d = Math.hypot(cx + px - gx, cy + py - gy);
          if (d < near) [near, next] = [d, near];
          else if (d < next) next = d;
        }
      }
      // High in the middle of a cell, low along the crease between two.
      data.fill(255 * Math.min(1, (next - near) * 2.2), (y * S + x) * 4, (y * S + x) * 4 + 3);
      data[(y * S + x) * 4 + 3] = 255;
    }
  }
  grain = new THREE.DataTexture(data, S, S);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.magFilter = THREE.LinearFilter;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.needsUpdate = true;
  return grain;
}
