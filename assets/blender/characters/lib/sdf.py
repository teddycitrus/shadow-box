"""Signed distance modelling: shapes, smooth blends and a surface extractor. All distances in metres."""
import numpy as np


def length(p):
    return np.sqrt((p * p).sum(-1))


def ellipsoid(p, c, r):
    q = (p - np.asarray(c)) / np.asarray(r)
    k0 = length(q)
    k1 = length(q / np.asarray(r))
    return k0 * (k0 - 1.0) / np.maximum(k1, 1e-9)


def capsule(p, a, b, ra, rb=None):
    a, b = np.asarray(a, float), np.asarray(b, float)
    rb = ra if rb is None else rb
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return length(p - a - t[..., None] * ab) - (ra + (rb - ra) * t)


def rbox(p, c, half, r):
    q = np.abs(p - np.asarray(c)) - (np.asarray(half) - r)
    return length(np.maximum(q, 0)) + np.minimum(q.max(-1), 0) - r


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def polyline(p, pts):
    """Distance to a polyline and the arc length of the closest point."""
    pts = np.asarray(pts, float)
    best = np.full(p.shape[:-1], 1e9)
    arc = np.zeros(p.shape[:-1])
    s0 = 0.0
    for a, b in zip(pts[:-1], pts[1:]):
        ab = b - a
        L = np.linalg.norm(ab)
        t = np.clip(((p - a) @ ab) / max(ab @ ab, 1e-12), 0, 1)
        d = length(p - a - t[..., None] * ab)
        m = d < best
        best = np.where(m, d, best)
        arc = np.where(m, s0 + t * L, arc)
        s0 += L
    return best, arc


def spline(pts, n=48, closed=False):
    """Catmull-Rom curve through the points."""
    P = np.asarray(pts, float)
    m = len(P)
    if closed:
        idx = lambda i: P[i % m]
        segs = m
    else:
        ext = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
        idx = lambda i: ext[i + 1]
        segs = m - 1
    out = []
    for u in np.linspace(0, segs, n, endpoint=not closed):
        i = min(int(u), segs - 1)
        t = u - i
        a, b, c, d = idx(i - 1), idx(i), idx(i + 1), idx(i + 2)
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(out)


def surface(f, lo, hi, step, project=2):
    """Surface nets over a box. f takes (n, 3) points and returns distances. Returns vertices and quads."""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    n = np.ceil((hi - lo) / step).astype(int) + 1
    ax = [lo[i] + np.arange(n[i]) * step for i in range(3)]
    G = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3).astype(np.float32)
    vals = f(G).reshape(n)
    s = vals < 0
    c = np.stack([s[dx:n[0] - 1 + dx, dy:n[1] - 1 + dy, dz:n[2] - 1 + dz]
                  for dx in (0, 1) for dy in (0, 1) for dz in (0, 1)])
    mixed = c.any(0) & ~c.all(0)
    cells = np.argwhere(mixed)
    ids = np.full(mixed.shape, -1)
    ids[tuple(cells.T)] = np.arange(len(cells))
    acc = np.zeros((len(cells), 3))
    cnt = np.zeros(len(cells))
    corner = [(dx, dy, dz) for dx in (0, 1) for dy in (0, 1) for dz in (0, 1)]
    cv = np.stack([vals[cells[:, 0] + a, cells[:, 1] + b, cells[:, 2] + d] for a, b, d in corner], 1)
    for i, a in enumerate(corner):
        for j, b in enumerate(corner):
            if j <= i or sum(abs(x - y) for x, y in zip(a, b)) != 1:
                continue
            m = (cv[:, i] < 0) != (cv[:, j] < 0)
            t = cv[m, i] / (cv[m, i] - cv[m, j])
            acc[m] += np.asarray(a) + t[:, None] * (np.asarray(b) - np.asarray(a))
            cnt[m] += 1
    v = lo + (cells + acc / cnt[:, None]) * step
    quads = []
    for axis in range(3):
        u, w = (axis + 1) % 3, (axis + 2) % 3
        sl0 = [slice(None)] * 3
        sl1 = [slice(None)] * 3
        sl0[axis], sl1[axis] = slice(0, -1), slice(1, None)
        ch = s[tuple(sl0)] != s[tuple(sl1)]
        e = np.argwhere(ch)
        ok = (e[:, u] > 0) & (e[:, w] > 0) & (e[:, u] < n[u] - 1) & (e[:, w] < n[w] - 1)
        e = e[ok]
        inside = s[tuple(e.T)]
        def cell(du, dw):
            k = e.copy()
            k[:, u] -= du
            k[:, w] -= dw
            return ids[tuple(k.T)]
        q = np.stack([cell(1, 1), cell(0, 1), cell(0, 0), cell(1, 0)], 1)
        q[~inside] = q[~inside][:, ::-1]
        quads.append(q)
    for _ in range(project):
        g = grad(f, v, step * 0.25)
        v -= f(v)[:, None] * g / np.maximum((g * g).sum(1, keepdims=True), 1e-6)
    return v, np.concatenate(quads)


TETRA = np.array([(1, 1, 1), (1, -1, -1), (-1, 1, -1), (-1, -1, 1)], np.float32)


def grad(f, p, e=1e-4):
    """Gradient from four samples."""
    g = np.zeros_like(p)
    for k in TETRA:
        g += f(p + (k * e).astype(p.dtype))[:, None] * k
    return g / (4 * e)


def threaded(f, chunk=60000, threads=3):
    """Runs a point function over chunks on a few threads."""
    from concurrent.futures import ThreadPoolExecutor
    pool = ThreadPoolExecutor(threads)

    def g(p):
        if len(p) <= chunk:
            return f(p)
        parts = list(pool.map(f, [p[i:i + chunk] for i in range(0, len(p), chunk)]))
        if isinstance(parts[0], dict):
            return {k: np.concatenate([q[k] for q in parts]) for k in parts[0]}
        return np.concatenate(parts)
    return g
