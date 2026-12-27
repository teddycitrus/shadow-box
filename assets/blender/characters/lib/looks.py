"""Small helpers the fighter configs share: hair regions, growth directions and cloth patterns."""
import numpy as np
from . import skin as sk
from .core import smoothstep, unit


def clip01(x):
    return np.clip(x, 0, 1)


def scalp(recede=0.0, temple=0.0, soft=0.006, line=None):
    return lambda c: clip01(sk.scalp_field(c, line, recede, temple) / soft)


def height(lo, hi):
    """0 at canonical height lo, 1 at hi: for fades."""
    return lambda c: smoothstep(c[:, 2] - 0.10 * np.maximum(c[:, 1] + 0.02, 0), lo, hi)


def beard(cheek=0.0, neck=0.0, soft=0.005):
    return lambda c: clip01(sk.beard_field(c, cheek, neck) / soft)


def moustache(soft=0.0025):
    return lambda c: clip01(sk.moustache_field(c) / soft)


def goatee(w=0.026):
    def f(c):
        return clip01(sk.beard_field(c) / 0.004) * clip01((w - np.abs(c[:, 0])) / 0.005) * (c[:, 1] < -0.11)
    return f


def brows(**k):
    return lambda c: sk.brow_field(c, **k)


def times(*fs):
    def f(c):
        r = fs[0](c)
        for g in fs[1:]:
            r = r * g(c)
        return r
    return f


def chest(amount=1.0, belly=1.0):
    """Body hair over the chest, down the middle of the belly."""
    def f(c):
        x, y, z = np.abs(c[:, 0]), c[:, 1], c[:, 2]
        a = np.exp(-((x - 0.045) / 0.050) ** 2 - ((z - 0.435) / 0.050) ** 2) * amount
        a = np.maximum(a, amount * 0.8 * np.exp(-(x / 0.03) ** 2 - ((z - 0.47) / 0.05) ** 2))
        b = np.exp(-(x / (0.018 + 0.05 * belly * smoothstep(-z, -0.33, -0.12))) ** 2) * smoothstep(-z, -0.40, -0.34) * belly
        return clip01(np.maximum(a, b)) * (y < 0.0) * (z < 0.55)
    return f


def limbs(arm=1.0, leg=1.0):
    def f(c):
        x, z = np.abs(c[:, 0]), c[:, 2]
        return clip01(arm * smoothstep(x, 0.30, 0.36) * (z > 0.2) + leg * smoothstep(-z, 0.15, 0.3))
    return f


def down(c):
    d = np.stack([0.25 * np.sign(c[:, 0]), 0 * c[:, 0], -np.ones(len(c))], 1)
    return unit(d)


def chest_flow(c):
    return unit(np.stack([-np.sign(c[:, 0]) * 0.8, 0 * c[:, 0], -0.7 * np.ones(len(c))], 1))


def forward(c):
    """Cropped hair combed forward."""
    d = sk.hair_flow(c)
    d[:, 1] -= 0.7
    return unit(d)


def back(c):
    """Combed straight back and a little out."""
    return unit(np.stack([c[:, 0] * 2.0, np.ones(len(c)), -0.9 * smoothstep(c[:, 1], -0.03, 0.03) - 0.25 * smoothstep(np.abs(c[:, 0]), 0.04, 0.07)], 1))


# ---------------------------------------------------------------- head shapes the target library lacks

def cauliflower(sides=(1,), amount=1.0, seed=1):
    """Battered ears: folds filled in, rim lumped."""
    def f(v, c):
        from . import paint
        v = v.copy()
        n = 13380
        for s in sides:
            x = c[:n, 0] * s
            ear = smoothstep(x, 0.0725, 0.078) * smoothstep(-np.hypot(c[:n, 1] + 0.05, (c[:n, 2] - 0.712) * 0.7), -0.034, -0.028)
            q = c[:n] * [1, 1, 1]
            lump = paint.noise(q, 95, seed, 2)
            top = v[:n, 0][ear > 0.5] * s
            hi = top.max()
            fill = np.maximum(hi * 0.985 - v[:n, 0] * s, 0) * 0.55
            v[:n, 0] += s * ear * amount * (fill * 0.8 + 0.0022 * lump + 0.0012)
            v[:n, 2] += ear * amount * 0.0018 * paint.noise(q, 70, seed + 4, 1)
            v[:n, 1] += ear * amount * 0.0020 * paint.noise(q, 80, seed + 7, 1)
        return v
    return f


def belly(amount=0.05, z0=0.17, height=0.13, hang=0.0):
    """A gut: the front of the abdomen pushed out, love handles, a little hang."""
    def f(v, c):
        v = v.copy()
        n = 13380
        x, y, z = c[:n, 0], c[:n, 1], c[:n, 2]
        arm = smoothstep(np.abs(x), 0.155, 0.19) * smoothstep(z, 0.18, 0.25)
        k = np.exp(-np.abs((z - z0) / np.where(z > z0, height * 1.25, height * 0.85)) ** 2.4) * (1 - arm) * smoothstep(z, -0.02, 0.05)
        front = smoothstep(-y, -0.045, 0.06)
        side = smoothstep(np.abs(x), 0.05, 0.13) * (1 - 0.55 * front)
        v[:n, 1] -= amount * k * front * (1 - 0.30 * (np.abs(x) / 0.13) ** 2)
        v[:n, 0] += np.sign(x) * amount * 0.42 * k * side
        v[:n, 2] -= hang * k * front
        return v
    return f


def broaden(shoulders=0.012, neck=0.0, traps=0.0):
    """Wider shoulders (arms move along with them, joints included), thicker neck and higher trapezius."""
    def f(v, c):
        v = v.copy()
        x, y, z = np.abs(c[:, 0]), c[:, 1], c[:, 2]
        k = smoothstep(x, 0.05, 0.17) * np.maximum(smoothstep(z, 0.18, 0.42), smoothstep(x, 0.17, 0.22)) * (z > 0.05)
        v[:, 0] += np.sign(c[:, 0]) * shoulders * k
        nk = np.exp(-np.abs((z - 0.600) / 0.036) ** 3) * (x < 0.09)
        v[:, 0] *= 1 + neck * nk
        v[:, 1] += np.where(nk > 0.01, (v[:, 1] - 0.0) * neck * 0.6 * nk, 0)
        t = np.exp(-((x - 0.075) / 0.040) ** 2 - ((z - 0.572) / 0.030) ** 2) * smoothstep(y, -0.05, 0.0)
        v[:, 2] += traps * t
        return v
    return f


def scale_head(k=1.05):
    """Small fighters carry a relatively bigger head."""
    def f(v, c):
        v = v.copy()
        o = v[:13380][(c[:13380, 2] > 0.62) & (c[:13380, 2] < 0.64)].mean(0)
        w = smoothstep(c[:, 2], 0.595, 0.640)[:, None]
        return v + (v - o) * (k - 1) * w
    return f


def dome(amount=0.006):
    """A rounder crown for shaved heads."""
    def f(v, c):
        v = v.copy()
        n = 13380
        x, y, z = c[:n, 0], c[:n, 1], c[:n, 2]
        k = smoothstep(z, 0.775, 0.845)
        v[:n, 2] += amount * k * np.exp(-(x / 0.055) ** 2 - ((y + 0.050) / 0.075) ** 2)
        return v
    return f


def chain(*fs):
    def f(v, c):
        for g in fs:
            v = g(v, c)
        return v
    return f


# ---------------------------------------------------------------- cloth patterns

def _p():
    from . import paint
    return paint


def triangles(colors, height=0.055, pitch=0.045, rows=2):
    """Bands of woven triangles above the hem."""
    def f(d, s, col, h, rough):
        p = _p()
        u = s['cols'] * 0.0105 / pitch
        v = (s['hem'] - 0.024) / (height / rows)
        on = (v > 0) & (v < rows)
        k = np.floor(v)
        a = np.abs(((u + 0.5 * k) % 1.0) - 0.5) * 2
        up = a < 1 - (v - k)
        col = np.where((on & up)[:, None], p.srgb(colors[0]), col)
        col = np.where((on & ~up)[:, None], p.srgb(colors[1]), col)
        inn = a < 1 - (v - k) * 1.9 - 0.12
        col = np.where((on & inn & (v - k > 0.10))[:, None], p.srgb(colors[2 % len(colors)]), col)
        for e in range(rows + 1):
            col = np.where((np.abs(v - e) < 0.045)[:, None], p.srgb(colors[-1]), col)
        return col.astype(np.float32), h + on * 0.0003, rough + on * 0.08
    return f


def scales(color, lines, height=0.10, w=0.040):
    """Overlapping wave scales fading up from the hem."""
    def f(d, s, col, h, rough):
        p = _p()
        x, y = s['cols'] * 0.0105, s['hem'] - 0.020
        best = np.full(len(x), -1.0)
        for j in range(12, -2, -1):
            cy = j * w * 0.25
            cx = (np.floor(x / w - 0.5 * (j % 2) + 0.5) + 0.5 * (j % 2)) * w
            r = np.hypot(x - cx, y - cy)
            best = np.where((r < w * 0.52) & (y >= cy - w * 0.0), r / (w * 0.52), best)
        ring = (best * 3.6) % 1.0
        k = (best > 0) * smoothstep(ring, 0.30, 0.36) * smoothstep(height - y, 0, 0.03) * (y > 0)
        k = k * smoothstep(height * (0.72 + 0.28 * np.sin(x * 21)) - y, -0.002, 0.004)
        col = p.mix(col, p.srgb(lines), k)
        return col, h + 0.0002 * k, rough
    return f


def fleece(d, s, col, h, rough):
    """Old sweatshirt cotton: pilled, faded at the folds, with a sweat patch."""
    p = _p()
    n = p.noise(s['p'], 260, 3, 2)
    h = h + 0.00022 * n + 0.0004 * p.noise(s['p'], 70, 5, 2)
    fade = np.clip(p.noise(s['p'], 16, 7, 3) + 0.3, 0, 1)
    col = col * (1 + 0.10 * fade + 0.10 * n)[:, None]
    wet = np.exp(-np.maximum(s['drop'] - 0.02, 0) / 0.05) * np.clip(0.7 + p.noise(s['p'], 30, 9, 2), 0, 1)
    col = p.mix(col, col * 0.62, wet * 0.8)
    return col, h, np.clip(rough + 0.44 - 0.1 * wet, 0, 0.95)
