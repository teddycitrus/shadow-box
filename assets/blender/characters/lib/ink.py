"""Tattoos, drawn as functions over the canonical body. Each returns the ink colour and its coverage per texel."""
import math
import numpy as np
from . import paint, sdf, solid
from .core import BI, smoothstep, unit
from .paint import F, noise, srgb


def limb_coords(c, a, b, ref):
    """Metres along the bone from a, and the angle around it (0 at ref)."""
    y = unit(b - a)
    x = unit(np.asarray(ref, float) - y * (np.asarray(ref, float) @ y))
    z = np.cross(y, x)
    e = c - a
    return e @ y, np.arctan2(e @ z, e @ x)


def soft(k, c, age=0.5, seed=1):
    """Old ink: blurred edges and patchy fill."""
    return np.clip(k, 0, 1) * (1 - 0.28 * age * np.clip(noise(c, 160, seed, 3) + 0.35, 0, 1))


def line(d, w):
    return smoothstep(-d, -w - 0.0006, -w + 0.0003)


def knot_band(side='l', s0=0.095, width=0.036, turns=4, ink='#16241f', limb=('shoulder', 'elbow')):
    """Interlaced two strand band around the arm."""
    def fn(h, S, J, c, W, rng):
        a, b = J[f'{limb[0]}_{side}'], J[f'{limb[1]}_{side}']
        s, th = limb_coords(c, a, b, [0, -1, 0])
        part = 'upperarm' if limb[0] == 'shoulder' else 'lowerarm'
        on = W[:, BI[f'{part}_{side}']] > 0.4
        t = th / (2 * math.pi) * turns * 2
        v = (s - s0) / (width / 2)
        k = np.zeros(len(c))
        w = 0.17
        for i in range(2):
            for amp in (0.62,):
                ph = i * math.pi
                y = amp * np.sin(t * math.pi + ph)
                d = np.abs(v - y) / np.sqrt(1 + (amp * math.pi * np.cos(t * math.pi + ph) * 0.35) ** 2)
                over = np.cos(t * math.pi + ph) * np.cos(t * 2 * math.pi) > 0
                edge = (d < w + 0.09) & (d > w)
                fill = d < w
                k = np.where(fill, 0.25, k)
                k = np.where(edge, 1.0, k)
        dia = np.abs(((t + 0.5) % 1) - 0.5) * 2.2 + np.abs(v) * 1.5
        k = np.maximum(k, (dia < 0.34) * 1.0)
        for e in (0.86, 1.02):
            k = np.maximum(k, (np.abs(np.abs(v) - e) < 0.055) * 1.0)
        return srgb(ink), soft(k * on * (np.abs(v) < 1.15), c, 0.4)
    return fn


def decal(shape, origin, up, size, ink='#1a2422', region=None, age=0.4, normal=None, reach=0.09):
    """Projects a drawing onto the skin at a canonical point. shape(u, v) in -1..1 gives coverage."""
    def fn(h, S, J, c, W, rng):
        p = S.snap([origin])[0]
        near = np.linalg.norm(c - p, axis=1) < reach
        hit = S.tree.find_nearest(p.tolist())
        n = np.array(hit[1]) if normal is None else unit(np.asarray(normal, float))
        u_ = unit(np.asarray(up, float) - n * (np.asarray(up, float) @ n))
        r = np.cross(u_, n)
        e = c - p
        k = np.zeros(len(c))
        ok = near & (np.abs(e @ n) < 0.035)
        k[ok] = shape((e[ok] @ r) / size, (e[ok] @ u_) / size)
        return srgb(ink), soft(k, c, age)
    return fn


def triskele(u, v):
    r, a = np.hypot(u, v), np.arctan2(v, u)
    k = np.zeros(len(u))
    for i in range(3):
        cx, cy = 0.46 * math.cos(i * 2.0944 + 1.57), 0.46 * math.sin(i * 2.0944 + 1.57)
        x, y = u - cx, v - cy
        rr, aa = np.hypot(x, y), np.arctan2(y, x) + i * 2.0944
        sp = (rr / 0.42 - (aa / (2 * math.pi)) * 0.36) % 0.36
        k = np.maximum(k, (np.abs(sp - 0.18) < 0.055) * (rr < 0.45))
        k = np.maximum(k, np.abs(rr - 0.46) < 0.022)
    k = np.maximum(k, (np.abs(r - 0.96) < 0.03) | (np.abs(r - 0.88) < 0.012))
    spikes = (r > 0.96) & (r < 1.12) & (np.abs(((a * 24 / (2 * math.pi)) % 1) - 0.5) < (1.12 - r) * 2.6)
    return np.maximum(k, spikes).astype(float)


def poly(pts, n=60):
    return sdf.spline(np.array([(x, y, 0) for x, y in pts], float), n)


def _d(u, v, pts, n=40):
    return sdf.polyline(np.stack([u, v, 0 * u], 1), poly(pts, n))


def swallow(u, v):
    """A diving swallow with a forked tail."""
    d, s = _d(u, v, [(0.55, 0.42), (0.25, 0.22), (-0.05, 0.02), (-0.32, -0.18)])
    k = d < 0.135 * np.sin(np.clip(s / 1.05 * 0.85 + 0.12, 0, 1) * math.pi)
    for pts, w in (([(0.12, 0.12), (0.05, 0.50), (-0.28, 0.78), (-0.78, 0.86)], 0.17), ([(0.12, 0.10), (0.42, -0.10), (0.56, -0.45), (0.50, -0.92)], 0.17),
                   ([(-0.28, -0.14), (-0.55, -0.26), (-0.95, -0.30)], 0.05), ([(-0.28, -0.18), (-0.42, -0.46), (-0.62, -0.78)], 0.05)):
        d, s = _d(u, v, pts)
        L = s.max() + 1e-6
        k = k | (d < w * (1 - s / L) ** 0.8)
    feather = np.abs(np.sin((u * 0.8 - v) * 18)) < 0.22
    cut = feather & (np.hypot(u - 0.2, v - 0.1) > 0.30)
    return (k & ~cut).astype(float)


def anchor(u, v):
    k = np.abs(u) < 0.055
    k &= (v < 0.62) & (v > -0.78)
    k |= np.abs(np.hypot(u, v - 0.74) - 0.12) < 0.042
    k |= (np.abs(v - 0.44) < 0.05) & (np.abs(u) < 0.34)
    r = np.hypot(u, v + 0.18)
    a = np.arctan2(v + 0.18, u)
    k |= (np.abs(r - 0.60) < 0.055) & (a < -0.35) & (a > -2.8)
    for sx in (-1, 1):
        k |= (np.abs(u - sx * 0.60) + np.abs(v + 0.30) * 0.75 < 0.17)
    d, s = _d(u, v, [(0.12, 0.80), (0.36, 0.55), (-0.30, 0.15), (0.34, -0.25), (-0.22, -0.62), (0.06, -0.92)])
    rope = (d < 0.042) & (np.abs(np.sin(s * 30)) > 0.3)
    return (k | rope).astype(float)


def heart_banner(text):
    tm = {}

    def fn(u, v):
        if 'm' not in tm:
            tm['m'] = solid.text_mask(text, None, 96)
        x, y = u * 1.28, v * 1.22 - 0.10
        f = (x * x + y * y - 1) ** 3 - x * x * y ** 3
        k = np.where(f < 0, 0.38 + 0.40 * (np.abs(np.sin((x + y) * 16)) < 0.35), 0.0)
        k = np.where(np.abs(f) < 0.055 * (1 + 2 * np.abs(y)), 1.0, k)
        yb = v + 0.12 + 0.10 * np.cos(u * 2.2)
        ban = (np.abs(yb) < 0.19) & (np.abs(u) < 1.0)
        k = np.where(ban, 0.0, k)
        k = np.where(ban & ((np.abs(np.abs(yb) - 0.17) < 0.025) | (np.abs(np.abs(u) - 0.98) < 0.025)), 1.0, k)
        m = tm['m']
        w = min(1.7, 0.22 * m.shape[1] / m.shape[0])
        k = np.maximum(k, solid.look(m, 0.5 + u / w, 0.5 + yb / 0.22) * ban)
        return k
    return fn


def script(text, aspect=1.0):
    tm = {}

    def fn(u, v):
        if 'm' not in tm:
            tm['m'] = solid.text_mask(text, None, 128)
        m = tm['m']
        w = 2.0
        hh = w * m.shape[0] / m.shape[1] * aspect
        vv = v - 0.10 * u + 0.05 * u * u
        k = solid.look(m, 0.5 + (u - 0.22 * vv) / w, 0.5 + vv / hh)
        under, _ = _d(u, v, [(-0.9, -hh * 0.62 - 0.10), (-0.2, -hh * 0.62 - 0.02), (0.4, -hh * 0.62 + 0.02), (1.0, -hh * 0.62 + 0.16)])
        return np.maximum(k, under < 0.018).astype(float)
    return fn


def star(n=8):
    def fn(u, v):
        r, a = np.hypot(u, v), np.arctan2(v, u)
        t = ((a / (2 * math.pi) * n) % 1.0)
        tri = np.abs(t - 0.5) * 2
        R = 0.38 + 0.60 * (1 - tri) ** 0.9 * 0 + 0.60 * tri ** 2.2
        half = (t > 0.5)
        k = (r < R) * np.where(half, 1.0, 0.22)
        return np.maximum(k, (np.abs(r - R) < 0.03) * 1.0)
    return fn


def vine(side='r', ink='#16241f', limb=('elbow', 'hand'), s0=0.02, s1=0.20):
    """A thorned vine winding up the forearm."""
    def fn(h, S, J, c, W, rng):
        a, b = J[f'{limb[0]}_{side}'], J[f'{limb[1]}_{side}']
        s, th = limb_coords(c, a, b, [0, -1, 0])
        part = 'upperarm' if limb[0] == 'shoulder' else 'lowerarm'
        on = (W[:, BI[f'{part}_{side}']] > 0.35) & (s > s0) & (s < s1)
        t = (s - s0) / 0.085
        r = 0.036
        d = np.abs(((th / (2 * math.pi) - t + 0.5) % 1.0) - 0.5) * 2 * math.pi * r * 0.80
        k = d < 0.0030 + 0.0008 * np.sin(s * 300)
        # Leaves alternate along the stem.
        n = t * 7
        i = np.floor(n)
        f = n - i
        sgn = np.where(i % 2 == 0, 1, -1)
        q = (((th / (2 * math.pi) - t + 0.5) % 1.0) - 0.5) * 2 * math.pi * r * 0.8 * sgn
        lx, ly = q / 0.016, (f - 0.5) / 0.44
        leaf = (lx > 0.05) & (lx < 1) & (np.abs(ly) < 0.75 * np.sin(np.clip(lx, 0, 1) * math.pi) ** 0.8)
        vein = (np.abs(ly) < 0.07) | (np.abs(np.sin(lx * 14 + np.abs(ly) * 5)) < 0.18)
        k = np.where(leaf, np.where(vein, 0.15, 0.85), k)
        return srgb(ink), soft(k * on, c, 0.4)
    return fn
