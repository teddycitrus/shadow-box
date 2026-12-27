"""Packs the spectator renders into two WebP atlases.

python assets/blender/arenas/crowd_atlas.py <renders dir> client/public/arenas

crowd_color: colour with occlusion, alpha is the cut-out. crowd_shade: front, back left and back right
light in RGB, alpha is where the shirt tint goes. one row per frame, one column per person.
"""
import math
import os
import sys

import numpy as np
from PIL import Image

SRC, OUT = sys.argv[1:3]
COLS, ROWS, PEOPLE, FRAMES = 21, 8, 21, 8
W, H = 128, 256


def load(i, f, n):
    p = f'{SRC}/p{i:02d}_{f}_{n}.png'
    return Image.open(p if os.path.exists(p) else f'{SRC}/p{i:02d}_0_{n}.png').convert('RGBA')


def bleed(rgb, a):
    """Pushes edge colours outward so filtering never pulls in black."""
    h, w = a.shape
    acc, aw = np.zeros_like(rgb), np.zeros_like(a)
    for s in (2, 4, 8, 16, 32, 64):
        g = lambda x: np.asarray(Image.fromarray(x.astype('f'), 'F').resize((w // s, h // s), Image.BOX).resize((w, h), Image.BILINEAR))
        k = 30.0 ** -math.log2(s)
        acc += np.stack([g(rgb[..., c] * a) for c in range(3)], -1) * k
        aw += g(a) * k
    fill = acc / np.maximum(aw, 1e-12)[..., None]
    return rgb * a[..., None] + fill * (1 - a[..., None])


have = [i for i in range(PEOPLE) if os.path.exists(f'{SRC}/p{i:02d}_5_m.png')]
color = np.zeros((ROWS * H, COLS * W, 4))
shade = np.zeros_like(color)
for i in range(PEOPLE):
    src = i if i in have else have[i % len(have)]
    for f in range(FRAMES):
        x, y = i * W, f * H
        px = {k: np.asarray(load(src, f, k).resize((W * 2, H * 2)), float) / 255 for k in 'alm'}
        al = px['a'][..., 3]
        small = lambda q: np.asarray(Image.fromarray(q.astype('f'), 'F').resize((W, H), Image.BOX))
        A = small(al)
        rgb = {}
        for k in 'al':
            pre = np.stack([small(px[k][..., c] * al) for c in range(3)], -1)
            un = pre / np.maximum(A, 1e-3)[..., None]
            rgb[k] = bleed(np.clip(un, 0, 1), np.clip(A, 0, 1))
        M = small(px['m'][..., 0] * al) / np.maximum(A, 1e-3)
        # Same mean front light for everybody, whatever energy a frame was rendered with.
        solid = A > .9
        front = rgb['l'][..., 0] ** 2.2
        rgb['l'][..., 0] = np.clip(front * .36 / max(front[solid].mean(), .05), 0, 1) ** (1 / 2.2)
        # Thin alpha survives mip levels better slightly fattened.
        color[y:y + H, x:x + W] = np.dstack([rgb['a'], np.clip(A * 1.08, 0, 1)])
        shade[y:y + H, x:x + W] = np.dstack([rgb['l'], np.clip(M, 0, 1)])
os.makedirs(OUT, exist_ok=True)
for name, a, q in (('crowd_color', color, 84), ('crowd_shade', shade, 78)):
    p = f'{OUT}/{name}.webp'
    Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('uint8'), 'RGBA').save(p, quality=q, method=6, exact=True, alpha_quality=80)
    print(p, a.shape, os.path.getsize(p) // 1024, 'KB', len(have), 'people')
