"""Texture painting on texels: every texel knows its 3D place, so patterns are written in space, not in UV."""
import math
import os
import bpy
import numpy as np
from .core import unit, smoothstep

F = np.float32


def srgb(h):
    """Linear RGB of a '#rrggbb' colour."""
    h = h.lstrip('#')
    return to_linear(np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], F) / 255)


def _lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((np.maximum(c, 0) + 0.055) / 1.055) ** 2.4).astype(F)


_L = np.linspace(0, 1, 4097, dtype=F)
_TO_LIN = _lin(_L)
_TO_SRGB = np.where(_L ** 2 <= 0.0031308, _L ** 2 * 12.92, 1.055 * np.maximum(_L, 1e-9) ** (2 / 2.4) - 0.055).astype(F)


def to_linear(c):
    """sRGB to linear through a table; exact enough for 8 bit colour."""
    c = np.asarray(c, F)
    return _TO_LIN[(np.clip(c, 0, 1) * 4096 + 0.5).astype(np.int16)] if c.size > 100 else _lin(c)


def to_srgb(c):
    return _TO_SRGB[(np.sqrt(np.clip(np.asarray(c, F), 0, 1)) * 4096 + 0.5).astype(np.int16)]


def mix(a, b, t):
    t = np.asarray(t, F)
    if np.ndim(a) > 1 and t.ndim == 1:
        t = t[:, None]
    return a * (1 - t) + b * t


# ---------------------------------------------------------------- images

def load_image(path):
    """(h, w, 4) float array in file values, row 0 at the bottom (v = 0)."""
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = 'Non-Color'
    w, h = img.size
    a = np.empty(w * h * 4, F)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(h, w, 4)


def to_image(name, a, srgb_space=False):
    """Blender image (packed) from an (h, w, 3 or 4) array in file values."""
    h, w = a.shape[:2]
    out = np.ones((h, w, 4), F)
    out[..., :a.shape[2]] = np.clip(a, 0, 1)
    img = bpy.data.images.new(name, w, h, alpha=a.shape[2] == 4)
    img.colorspace_settings.name = 'sRGB' if srgb_space else 'Non-Color'
    img.pixels.foreach_set(out.ravel())
    img.pack()
    return img


def sample(img, uv):
    """Bilinear lookup with clamping."""
    h, w = img.shape[:2]
    x = np.clip(uv[:, 0] * w - 0.5, 0, w - 1.001)
    y = np.clip(uv[:, 1] * h - 0.5, 0, h - 1.001)
    x0, y0 = x.astype(np.int32), y.astype(np.int32)
    fx, fy = (x - x0)[:, None].astype(F), (y - y0)[:, None].astype(F)
    x1, y1 = np.minimum(x0 + 1, w - 1), np.minimum(y0 + 1, h - 1)
    return (img[y0, x0] * (1 - fx) + img[y0, x1] * fx) * (1 - fy) + (img[y1, x0] * (1 - fx) + img[y1, x1] * fx) * fy


def tile(img, uv):
    h, w = img.shape[:2]
    return sample(np.pad(img, ((0, 1), (0, 1)) + ((0, 0),) * (img.ndim - 2), mode='wrap'),
                  np.stack([(uv[:, 0] % 1) * w / (w + 1) + 0.5 / (w + 1), (uv[:, 1] % 1) * h / (h + 1) + 0.5 / (h + 1)], 1))


def blur(a, r):
    """Gaussian-like blur of an image (three box passes), edges clamped."""
    if r < 0.5:
        return a
    a = a.astype(F)
    n = max(1, int(round(r)))
    for _ in range(3):
        for ax in (0, 1):
            p = np.concatenate([np.repeat(a.take([0], ax), n + 1, ax), a, np.repeat(a.take([-1], ax), n, ax)], ax)
            c = np.cumsum(p, ax, dtype=np.float64)
            L = a.shape[ax]
            a = ((c.take(range(2 * n + 1, 2 * n + 1 + L), ax) - c.take(range(0, L), ax)) / (2 * n + 1)).astype(F)
    return a


# ---------------------------------------------------------------- noise

_VOL = None


def _volume(n=128, cells=16):
    """A tileable block of gradient noise; lookups are far cheaper than hashing per point."""
    global _VOL
    if _VOL is None:
        rng = np.random.default_rng(77)
        g = rng.normal(size=(cells, cells, cells, 3))
        g /= np.linalg.norm(g, axis=-1, keepdims=True)
        t = np.arange(n) * cells / n
        i = t.astype(int)
        f = t - i
        u = f * f * f * (f * (f * 6 - 15) + 10)
        out = np.zeros((n, n, n))
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    G = g[np.ix_((i + dx) % cells, (i + dy) % cells, (i + dz) % cells)]
                    d = G[..., 0] * (f - dx)[:, None, None] + G[..., 1] * (f - dy)[None, :, None] + G[..., 2] * (f - dz)[None, None, :]
                    w = [u if k else 1 - u for k in (dx, dy, dz)]
                    out += d * w[0][:, None, None] * w[1][None, :, None] * w[2][None, None, :]
        _VOL = (out * 1.55).astype(F)
    return _VOL


def noise(p, freq=1.0, seed=0, octaves=1, gain=0.5):
    """Gradient noise, about -1 to 1."""
    V = _volume()
    n = V.shape[0]
    flat = V.ravel()
    out = np.zeros(len(p), F)
    amp, tot = 1.0, 0.0
    rng = np.random.default_rng(seed + 1000)
    for o in range(octaves):
        # Each octave gets its own offset and a turn, so the block's repeat never lines up.
        off = rng.random(3) * n
        R = np.linalg.qr(rng.normal(size=(3, 3)))[0].astype(F)
        for s in range(0, len(p), 500000):
            q = (np.asarray(p[s:s + 500000], F) @ R) * F(freq * 2 ** o * 8) + off.astype(F)
            i = np.floor(q).astype(np.int32)
            f = q - i
            i0, i1 = i & (n - 1), (i + 1) & (n - 1)
            x0, x1 = i0[:, 0] * n * n, i1[:, 0] * n * n
            y0, y1 = i0[:, 1] * n, i1[:, 1] * n
            z0, z1 = i0[:, 2], i1[:, 2]
            fx, fy, fz = f[:, 0], f[:, 1], f[:, 2]
            c00 = flat[x0 + y0 + z0] * (1 - fz) + flat[x0 + y0 + z1] * fz
            c01 = flat[x0 + y1 + z0] * (1 - fz) + flat[x0 + y1 + z1] * fz
            c10 = flat[x1 + y0 + z0] * (1 - fz) + flat[x1 + y0 + z1] * fz
            c11 = flat[x1 + y1 + z0] * (1 - fz) + flat[x1 + y1 + z1] * fz
            out[s:s + 500000] += amp * ((c00 * (1 - fy) + c01 * fy) * (1 - fx) + (c10 * (1 - fy) + c11 * fy) * fx)
        tot += amp
        amp *= gain
    return out / tot


def cells_tile(size, n, seed, jitter=0.9):
    """Tileable cellular pattern: (distance to nearest, distance to second nearest, id) in cell units."""
    rng = np.random.default_rng(seed)
    pts = (np.stack(np.meshgrid(np.arange(n), np.arange(n), indexing='ij'), -1) + 0.5 + jitter * (rng.random((n, n, 2)) - 0.5))
    ids = rng.random((n, n))
    y, x = np.meshgrid((np.arange(size) + 0.5) / size * n, (np.arange(size) + 0.5) / size * n, indexing='ij')
    d1 = np.full((size, size), 9.0)
    d2 = np.full((size, size), 9.0)
    cid = np.zeros((size, size))
    iy, ix = y.astype(int), x.astype(int)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cy, cx = iy + dy, ix + dx
            p = pts[cy % n, cx % n]
            oy, ox = p[..., 0] + (cy - cy % n), p[..., 1] + (cx - cx % n)
            d = np.hypot(oy - y, ox - x)
            near = d < d1
            d2 = np.where(near, d1, np.minimum(d2, d))
            cid = np.where(near, ids[cy % n, cx % n], cid)
            d1 = np.where(near, d, d1)
    return d1.astype(F), d2.astype(F), cid.astype(F)


# ---------------------------------------------------------------- texels

class Texels:
    """The covered texels of a UV-mapped triangle mesh in one size x size image."""

    def __init__(self, v, tris, uv, size, grow=0.75):
        """tris: (m, 3) vertex indices, uv: (m, 3, 2)."""
        self.size = size
        self.tris = np.asarray(tris)
        self.uvt = np.asarray(uv, np.float64)
        self.v = np.asarray(v, np.float64)
        idx = np.full((size, size), -1, np.int32)
        b0 = np.zeros((size, size), F)
        b1 = np.zeros((size, size), F)
        best = np.full((size, size), -9.0, F)
        P = self.uvt * size
        lo = np.maximum(np.floor(P.min(1) - 1), 0).astype(int)
        hi = np.minimum(np.ceil(P.max(1) + 1), size).astype(int)
        for t in range(len(P)):
            (ax, ay), (bx, by), (cx, cy) = P[t]
            den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(den) < 1e-9:
                continue
            x0, y0 = lo[t]
            x1, y1 = hi[t]
            if x1 <= x0 or y1 <= y0:
                continue
            xs = np.arange(x0, x1) + 0.5
            ys = (np.arange(y0, y1) + 0.5)[:, None]
            w0 = ((by - cy) * (xs - cx) + (cx - bx) * (ys - cy)) / den
            w1 = ((cy - ay) * (xs - cx) + (ax - cx) * (ys - cy)) / den
            w2 = 1 - w0 - w1
            # Margin in pixels along each edge normal, so charts overlap their borders by a fraction of a texel.
            m = np.minimum(np.minimum(w0 * abs(den) / math.hypot(bx - cx, by - cy), w1 * abs(den) / math.hypot(ax - cx, ay - cy)),
                           w2 * abs(den) / math.hypot(ax - bx, ay - by))
            cur = best[y0:y1, x0:x1]
            ok = (m > -grow) & (np.minimum(m, 0) > np.minimum(cur, 0) + (idx[y0:y1, x0:x1] >= 0) * 1e-6)
            if not ok.any():
                continue
            cur[ok] = m[ok]
            idx[y0:y1, x0:x1][ok] = t
            b0[y0:y1, x0:x1][ok] = w0[ok]
            b1[y0:y1, x0:x1][ok] = w1[ok]
        self.flat = np.nonzero(idx.ravel() >= 0)[0]
        self.tri = idx.ravel()[self.flat]
        w0, w1 = b0.ravel()[self.flat], b1.ravel()[self.flat]
        w = np.clip(np.stack([w0, w1, 1 - w0 - w1], 1), 0, 1)
        self.w = (w / w.sum(1, keepdims=True)).astype(F)
        self.n = len(self.flat)
        self.idx = idx
        a, b, c = (self.v[self.tris[:, i]] for i in range(3))
        e1, e2 = b - a, c - a
        d1, d2 = self.uvt[:, 1] - self.uvt[:, 0], self.uvt[:, 2] - self.uvt[:, 0]
        n = np.cross(e1, e2)
        n2 = np.maximum((n * n).sum(1, keepdims=True), 1e-20)
        g1, g2 = np.cross(e2, n) / n2, np.cross(n, e1) / n2
        self.gu = g1 * d1[:, :1] + g2 * d2[:, :1]
        self.gv = g1 * d1[:, 1:] + g2 * d2[:, 1:]

    def interp(self, a):
        a = np.asarray(a, F)
        t = self.tris[self.tri]
        w = self.w if a.ndim > 1 else self.w
        if a.ndim == 1:
            return a[t[:, 0]] * w[:, 0] + a[t[:, 1]] * w[:, 1] + a[t[:, 2]] * w[:, 2]
        return a[t[:, 0]] * w[:, :1] + a[t[:, 1]] * w[:, 1:2] + a[t[:, 2]] * w[:, 2:3]

    def corner(self, a):
        """Interpolates per corner data (m, 3, k)."""
        a = np.asarray(a, F)[self.tri]
        return (a * self.w[:, :, None]).sum(1)

    def uv(self):
        y, x = np.divmod(self.flat, self.size)
        return np.stack([(x + 0.5) / self.size, (y + 0.5) / self.size], 1).astype(F)

    def _fill(self, pad):
        """For every texel within pad of a chart, the covered texel to copy from."""
        s = self.size
        src = np.full(s * s, -1, np.int32)
        src[self.flat] = np.arange(self.n, dtype=np.int32)
        src = src.reshape(s, s)
        for i in range(pad):
            p = np.pad(src, 1, constant_values=-1)
            new = src
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)) + (((1, 1), (1, -1), (-1, 1), (-1, -1)) if i % 2 else ()):
                new = np.where(new < 0, p[1 + dy:1 + dy + s, 1 + dx:1 + dx + s], new)
            src = new
        return src.ravel()

    def image(self, a, pad=12, fill=None):
        """Scatters texel values into an image and bleeds them outward past the chart borders."""
        a = np.asarray(a, F)
        k = 1 if a.ndim == 1 else a.shape[1]
        s = self.size
        if not hasattr(self, 'src'):
            self.src = self._fill(12)
            self.ok = np.nonzero(self.src >= 0)[0]
        img = np.empty((s * s, k), F)
        img[:] = a.reshape(-1, k).mean(0) if fill is None else np.asarray(fill, F)
        img[self.ok] = a.reshape(-1, k)[self.src[self.ok]]
        return img.reshape(s, s) if a.ndim == 1 else img.reshape(s, s, k)

    def height_grad(self, h):
        """World gradient of a height field given per texel (metres)."""
        img = self.image(h)
        s = self.size
        du = np.zeros_like(img)
        dv = np.zeros_like(img)
        du[:, 1:-1] = (img[:, 2:] - img[:, :-2]) * (s / 2)
        dv[1:-1] = (img[2:] - img[:-2]) * (s / 2)
        du, dv = du.ravel()[self.flat], dv.ravel()[self.flat]
        return du[:, None] * self.gu[self.tri] + dv[:, None] * self.gv[self.tri]

    def tangent_normal(self, N, n):
        """Encodes world normals n against the interpolated normals N the way three.js decodes them."""
        N = unit(N)
        T, B = self.gu[self.tri], self.gv[self.tri]
        T = T - N * (N * T).sum(1, keepdims=True)
        B = B - N * (N * B).sum(1, keepdims=True)
        s = 1 / np.sqrt(np.maximum(np.maximum((T * T).sum(1), (B * B).sum(1)), 1e-20))[:, None]
        T, B = T * s, B * s
        tt, bb, tb = (T * T).sum(1), (B * B).sum(1), (T * B).sum(1)
        nt, nb = (n * T).sum(1), (n * B).sum(1)
        det = np.maximum(tt * bb - tb * tb, 1e-6)
        x, y = (nt * bb - nb * tb) / det, (nb * tt - nt * tb) / det
        z = np.maximum((n * N).sum(1), 0.08)
        c = unit(np.stack([x, y, z], 1))
        return (c * 0.5 + 0.5).astype(F)


def splat(size, uv, val, img=None):
    """Adds soft dots at uv positions; val: (n,) weights. Returns the accumulated flat image."""
    img = np.zeros(size * size, F) if img is None else img
    x, y = uv[:, 0].astype(F) * size - 0.5, uv[:, 1].astype(F) * size - 0.5
    x0, y0 = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
    fx, fy = x - x0, y - y0
    ok = (x0 >= 0) & (y0 >= 0) & (x0 < size - 1) & (y0 < size - 1)
    base = (y0 * size + x0)[ok]
    fx, fy, val = fx[ok], fy[ok], np.asarray(val, F)[ok]
    i = np.concatenate([base, base + 1, base + size, base + size + 1])
    w = np.concatenate([(1 - fx) * (1 - fy) * val, fx * (1 - fy) * val, (1 - fx) * fy * val, fx * fy * val])
    return img + np.bincount(i, weights=w, minlength=size * size).astype(F)


def discs(size, uv, radius, val, dots=10):
    """Soft filled discs; radius in pixels per disc."""
    k = np.arange(dots)
    a = k * 2.39996
    o = np.sqrt((k + 0.3) / dots)[None, :, None] * np.stack([np.cos(a), np.sin(a)], 1)[None]
    u = uv[:, None] + o * (np.asarray(radius) / size).reshape(-1, 1, 1)
    return splat(size, u.reshape(-1, 2), np.repeat(val, dots))


def scatter(v, tris, density, count, rng):
    """Random points on a mesh. density: per vertex weight. Returns triangle ids and barycentrics."""
    a, b, c = v[tris[:, 0]], v[tris[:, 1]], v[tris[:, 2]]
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1) * density[tris].mean(1)
    t = rng.choice(len(tris), count, p=area / area.sum())
    r1, r2 = np.sqrt(rng.random(count)), rng.random(count)
    return t, np.stack([1 - r1, r1 * (1 - r2), r1 * r2], 1)


def poly_dist(p, pts):
    from .sdf import polyline
    return polyline(p, pts)
