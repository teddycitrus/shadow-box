"""Boots, socks, wraps, sleeves and tops."""
import math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from . import paint, sdf, solid
from .cache import cached, digest
from .core import BI, BONES, N_BODY, smoothstep, unit
from .glb import Part, vertex_normals
from .paint import F, mix, noise, srgb
from .trunks import body_weights, put, seam, section


class Boot:
    """High boxing boot around the fighter's left foot and calf. Local frame: x outward, y to the toes, z up."""

    def __init__(self, h, d):
        self.d = d
        s = 'l'
        an, ball = h.head['foot_l'], h.head['ball_l']
        y = unit(np.array([ball[0] - an[0], ball[1] - an[1], 0]))
        x = np.array([-y[1], y[0], 0])
        x = x if x[0] > 0 else -x
        self.O = np.array([an[0], an[1], 0])
        self.R = np.stack([x, y, [0, 0, 1.0]], 1)
        w = h.weights[:N_BODY]
        ft = (w[:, BI['foot_l']] + w[:, BI['ball_l']]) > 0.6
        fv = (h.v[:N_BODY][ft] - self.O) @ self.R
        self.y0, self.y1 = fv[:, 1].min() - 0.004, fv[:, 1].max() + 0.004
        self.k = (self.y1 - self.y0) / 0.275
        self.cx = float(np.median(fv[(fv[:, 1] > self.y1 - 0.10)][:, 0]))
        self.top = d.get('top', 0.28)
        # Leg outline from just above the ankle up, with room for a sock.
        leg = w[:, BI['calf_l']] + w[:, BI['foot_l']] > 0.4
        zs = np.linspace(0.105, self.top + 0.05, 9)
        self.zs = zs.astype(F)
        cs, rs = [], []
        for z in zs:
            c, r = section(h, z, leg, None, 48)
            c3 = (np.array([c[0], c[1], 0]) - self.O) @ self.R
            # Angles in the local frame: 0 forward, turning outward.
            a = np.arange(48) * 2 * math.pi / 48
            dirs = np.stack([np.sin(a), np.cos(a), 0 * a], 1) @ self.R.T
            wa = np.arctan2(dirs[:, 0], -dirs[:, 1]) % (2 * math.pi)
            g = np.interp(wa, np.arange(49) * 2 * math.pi / 48, np.append(r, r[0]))
            g = g * 0.75 + g.mean() * 0.25
            cs.append(c3[:2])
            rs.append(g + 0.0055)
        self.cs, self.rs = np.array(cs, F), np.array(rs, F)
        self.curve = None
        f = self.f
        pts = []
        ylo = self.y1 - 0.098 * self.k
        for yy in np.linspace(ylo, 0.055, 7):
            pts.append((yy, self._root(lambda t: f(np.array([[self.cx * 0.5, yy, t]], F))[0], 0.19, 0.02)))
        for zz in np.linspace(0.135, self.top, 9):
            c = np.array([np.interp(zz, zs, self.cs[:, i]) for i in (0, 1)])
            pts.append((self._root(lambda t: f(np.array([[c[0], c[1] + t, zz]], F))[0], 0.14, 0.0) + c[1], zz))
        self.curve = sdf.spline(np.array(pts), 40).astype(F)
        self.s = np.append(0, np.cumsum(np.linalg.norm(np.diff(self.curve, axis=0), axis=1)))

    @staticmethod
    def _root(g, a, b):
        for _ in range(24):
            m = (a + b) / 2
            if g(m) > 0:
                a = m
            else:
                b = m
        return (a + b) / 2

    def footprint(self, p):
        k, y0, y1, cx = self.k, self.y0, self.y1, self.cx
        P = [(cx * 0.1, y0 + 0.036 * k, 0.0345 * k), (cx * 0.4 + 0.004, (y0 + y1) / 2 - 0.01, 0.0295 * k), (cx * 0.9 + 0.002, y1 - 0.088 * k, 0.0465 * k), (cx * 0.8 - 0.004, y1 - 0.046 * k, 0.0410 * k)]
        P = sdf.spline(np.array(P), 9)
        best = np.full(len(p), 9, F)
        for a, b in zip(P[:-1], P[1:]):
            ab = b[:2] - a[:2]
            t = np.clip(((p[:, :2] - a[:2]) @ ab) / (ab @ ab), 0, 1)
            e = p[:, :2] - a[:2] - t[:, None] * ab
            best = np.minimum(best, np.hypot(e[:, 0], e[:, 1]) - (a[2] + t * (b[2] - a[2])))
        return best.astype(F)

    def shaft(self, p):
        z = np.clip(p[:, 2], self.zs[0], self.zs[-1])
        i = np.clip(np.searchsorted(self.zs, z) - 1, 0, len(self.zs) - 2)
        f = ((z - self.zs[i]) / (self.zs[i + 1] - self.zs[i]))[:, None]
        c = self.cs[i] * (1 - f) + self.cs[i + 1] * f
        e = p[:, :2] - c
        a = (np.arctan2(e[:, 0], e[:, 1]) / (2 * math.pi) * 48) % 48
        j = np.floor(a).astype(int) % 48
        g = a - np.floor(a)
        j1 = (j + 1) % 48
        r = (self.rs[i, j] * (1 - g) + self.rs[i, j1] * g) * (1 - f[:, 0]) + (self.rs[i + 1, j] * (1 - g) + self.rs[i + 1, j1] * g) * f[:, 0]
        rr = np.hypot(e[:, 0], e[:, 1])
        return rr - r, np.arctan2(e[:, 0], e[:, 1]), rr

    def f(self, p):
        p = np.asarray(p, F)
        k, y0, y1, cx = self.k, self.y0, self.y1, self.cx
        heel = sdf.ellipsoid(p, (cx * 0.1, y0 + 0.037 * k, 0.052), (0.034 * k, 0.037 * k, 0.056))
        mid = sdf.capsule(p, (cx * 0.3, y0 + 0.05 * k, 0.050), (cx * 0.8, y1 - 0.085 * k, 0.036), 0.036 * k, 0.034 * k)
        toe = sdf.ellipsoid(p, (cx * 0.85, y1 - 0.060 * k, 0.030), (0.0455 * k, 0.060 * k, 0.0335))
        inst = sdf.capsule(p, (0, 0.012, 0.108), (cx * 0.6, y1 - 0.105 * k, 0.050), 0.040 * k, 0.031 * k)
        sh, _, rr = self.shaft(p)
        zt = self.top
        sh = sdf.smax(sh, p[:, 2] - zt, 0.006)
        sh = np.maximum(sh, 0.085 - p[:, 2])
        d = sdf.smin(sdf.smin(heel, mid, 0.02), toe, 0.022)
        d = sdf.smin(d, inst, 0.022)
        d = sdf.smin(d, sh, 0.026)
        d = sdf.smax(d, 0.011 - p[:, 2], 0.004)
        fp = self.footprint(p)
        q = np.stack([fp - 0.0005 + 0.004, np.abs(p[:, 2] - 0.0075) - 0.0075 + 0.004], 1)
        sole = np.hypot(np.maximum(q[:, 0], 0), np.maximum(q[:, 1], 0)) + np.minimum(q.max(1), 0) - 0.004
        # Sole curls up a little at the toe.
        d = sdf.smin(d, sole, 0.0025)
        return d

    def detail(self, q, n):
        g = self.d
        p = q
        N = len(p)
        sh, th, rr = self.shaft(p)
        z = p[:, 2]
        dist, s = sdf.polyline(p[:, 1:], self.curve) if False else self._curve(p[:, 1:])
        S = self.s[-1]
        x = p[:, 0] - np.interp(z, self.zs, self.cs[:, 0]) * smoothstep(z, 0.08, 0.14) - self.cx * 0.6 * smoothstep(-z, -0.14, -0.08)
        ax = np.abs(x)
        front = (dist < 0.022) & (n[:, 1] + n[:, 2] > -0.2)
        col = np.tile(srgb(g['color']), (N, 1)).astype(F)
        acc = srgb(g['accent'])
        h = np.zeros(N, F)
        rough = np.full(N, g.get('rough', 0.46), F)
        sole = z < 0.0135
        upper = ~sole

        def fill(m, c, r=None):
            nonlocal col, rough
            m = np.clip(m, 0, 1).astype(F)
            col = mix(col, np.broadcast_to(c, col.shape), m)
            if r is not None:
                rough = mix(rough, r, m)
        yy = p[:, 1]
        k, y0, y1 = self.k, self.y0, self.y1
        # Overlay panels: heel counter, toe cap, collar, side bars.
        edges = []
        hc = np.hypot((yy - (y0 + 0.012)) / 1.0, (z - 0.010) / 1.25) - 0.075 * k
        tc = (y1 - 0.066 * k + 0.35 * np.maximum(z - 0.03, 0)) - yy
        cl = self.top - 0.030 - z
        if g.get('toe', True):
            edges.append((tc, 'toe'))
        edges.append((hc, 'heel'))
        edges.append((cl, 'collar'))
        for e, nm in edges:
            m = smoothstep(-e, -0.0005, 0.0005) * upper
            fill(m, acc if nm in g.get('accents', ('heel', 'collar')) else srgb(g['color']) * 0.85, 0.40)
            h += m * 0.0007
            seam(h, col, np.where(upper, e + 0.0028, 1), r=0.0007, amt=0.0002, along=z * 1.0 + yy * 1.0, off=0.0, dark=0.1, thread=srgb(g.get('thread', '#ddd8cc')))
        bars = g.get('bars', 2)
        for i in range(bars):
            c0 = 0.105 + i * 0.034
            e = np.abs((z - c0) - 0.55 * (np.abs(th) - 1.6) * 0.045) - 0.0085
            m = smoothstep(-e, -0.0006, 0.0006) * smoothstep(np.abs(th), 0.95, 0.98) * smoothstep(-np.abs(th), -2.5, -2.47) * upper * (z > 0.075)
            fill(m, srgb(g.get('bar', g['accent'])), 0.35)
            h += m * 0.0006
        # Tongue and laces.
        gap = 0.0085 + 0.0045 * s / S
        tong = front & (ax < gap) & (s > 0.004) & (s < S - 0.001) & upper
        fill(tong, srgb(g.get('tongue', g['color'])) * 0.8, 0.7)
        h -= np.where(front & upper, smoothstep(gap - ax, -0.0008, 0.0012), 0) * 0.0016
        lap = front & upper & (ax < gap + 0.017)
        h += lap * 0.0006
        seam(h, col, np.where(front & upper, ax - gap - 0.0165, 1), r=0.0008, amt=0.0002, along=s, off=0.0, dark=0.12, thread=srgb(g.get('thread', '#ddd8cc')))
        rows = int(S / 0.0195)
        ss = np.linspace(0.010, S - 0.010, rows)
        lh = np.zeros(N, F)
        lace = np.zeros(N, F)
        al = np.zeros(N, F)
        xs = np.stack([x, s, 0 * x], 1)
        for i in range(rows):
            ex = 0.0145 + 0.0045 * ss[i] / S
            for sx in (-1, 1):
                dd = np.hypot(x - sx * ex, s - ss[i])
                eye = front & (dd < 0.0032)
                fill(eye, srgb('#a5a7ab'), 0.28)
                h += np.where(front, np.exp(-((dd - 0.0026) / 0.0008) ** 2), 0) * 0.0006
                if i < rows - 1:
                    ex2 = 0.0145 + 0.0045 * ss[i + 1] / S
                    segs = [((sx * ex, ss[i]), (-sx * ex2, ss[i + 1]))]
                    for a, b in segs:
                        dl, t = sdf.polyline(xs, [(a[0], a[1], 0), (b[0], b[1], 0)])
                        r = 0.0027
                        k_ = np.sqrt(np.clip(1 - (dl / r) ** 2, 0, 1)) * (0.0019 + (0.0009 if sx > 0 else 0) * np.sin(np.clip(t / 0.034, 0, 1) * math.pi))
                        up = k_ > lh
                        lh = np.where(up, k_, lh)
                        al = np.where(up, t, al)
                        lace = np.maximum(lace, smoothstep(-dl, -r, -r * 0.85))
        lace = lace * front * upper
        fill(lace, srgb(g.get('lace', '#f0eee6')), 0.8)
        h = np.where(lace > 0.5, lh + 0.00010 * np.sin(al / 0.0012 * math.pi), h)
        # Fabric between the panels, creases at the ankle and the toe break.
        other = np.stack([th * 0.05, z, yy], 1)
        h += 0.00006 * np.sin(z / 0.0014 * math.pi) * np.sin((th * 0.05 + yy) / 0.0014 * math.pi) * upper
        ank = np.exp(-((z - 0.115) / 0.035) ** 2) * smoothstep(yy, -0.02, 0.03) + np.exp(-((yy - (y1 - 0.095 * k)) / 0.016) ** 2) * (z > 0.035) + 0.35
        cr = noise(np.stack([x * 0.4, (yy + z * 0.3), z * 1.4], 1), 42, 5, 2)
        h += cr * 0.0016 * ank * upper
        fine = noise(p, 60, 6, 3)
        col = col * (1 + 0.06 * fine)[:, None]
        # Sole.
        fill(sole, srgb(g.get('sole', '#e6e0d2')), 0.62)
        h += sole * (0.0004 * np.sin(z / 0.0021 * math.pi)) * (n[:, 2] > -0.6)
        tread = sole & (n[:, 2] < -0.6)
        h -= tread * 0.0012 * (np.sin(yy / 0.004 * math.pi) > 0.3)
        h -= np.exp(-((z - 0.0145) / 0.0009) ** 2) * 0.0008
        dirt = np.clip(noise(p, 35, 9, 3) * 0.6 + 0.35 * np.exp(-z / 0.02), 0, 1) * g.get('dirt', 0.35)
        col = mix(col, col * 0.55 + srgb('#6d6358') * 0.2, dirt)
        inner = (rr < 0.95 * np.maximum(rr - sh, 1e-3)) & (z > self.top - 0.03) & (n[:, 2] < 0.3) & (sh < -0.003)
        fill(inner, srgb('#1a1819'), 0.9)
        return dict(h=h, col=np.clip(col, 0.004, 1), mask=np.ones(N, F), rough=np.clip(rough, 0.15, 1))

    def _curve(self, yz):
        best = np.full(len(yz), 9, F)
        arc = np.zeros(len(yz), F)
        C, S = self.curve, self.s
        for i in range(len(C) - 1):
            ab = C[i + 1] - C[i]
            t = np.clip(((yz - C[i]) @ ab) / (ab @ ab), 0, 1)
            e = yz - C[i] - t[:, None] * ab
            d = np.hypot(e[:, 0], e[:, 1])
            m = d < best
            best = np.where(m, d, best)
            arc = np.where(m, S[i] + t * (S[i + 1] - S[i]), arc)
        return best, arc


def model_boot(b, res, tris):
    f = sdf.threaded(b.f)
    lo = np.array([-0.085, b.y0 - 0.02, -0.004])
    hi = np.array([0.095, b.y1 + 0.02, b.top + 0.012])
    v, q = sdf.surface(f, lo, hi, 0.0075)
    # Leave the shaft open where the leg enters.
    v, t = solid.decimate(v, q, int(tris * 1.06))
    v = solid.project(f, v, 2)
    c = v[t].mean(1)
    sh, _, _ = b.shaft(c.astype(F))
    lid = (c[:, 2] > b.top - 0.0035) & (sh < -0.007)
    t = t[~lid]
    used, inv = np.unique(t, return_inverse=True)
    v, t = v[used], inv.reshape(-1, 3)
    n = unit(sdf.grad(f, v, 0.0012))
    p = Part('Boot', 'kit', v, t, np.zeros((len(t), 3, 2)), None, n=n)
    p.uv = solid.unwrap(v, t, margin=0.008)
    return p, solid.bake(p, f, b.detail, res)


def boots(h, d, box, size, tris=1050):
    """Both boots (the right one mirrored) and their maps, painted into the atlas box."""
    b = Boot(h, d)
    side = min(box[2] - box[0], box[3] - box[1])
    res = int(side * size)
    key = digest(('sdf.py', 'solid.py', 'kit.py'), sorted(d.items()), np.round(b.rs, 4), np.round(b.cs, 4), b.y0, b.y1, res, tris)
    p, (rgba, nrm, orm) = cached('boot', key, lambda: model_boot(b, res, tris))
    v, n, t = p.v, p.n, p.t
    W = b.O + v @ b.R.T
    w = body_weights(h, W, ['calf_l', 'foot_l', 'ball_l'])
    e = np.unique(np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1), axis=0)
    for _ in range(3):
        acc = np.zeros_like(w)
        cnt = np.zeros(len(w))
        for x, y in ((0, 1), (1, 0)):
            np.add.at(acc, e[:, x], w[e[:, y]])
            np.add.at(cnt, e[:, x], 1)
        w = 0.5 * w + 0.5 * acc / cnt[:, None]
    p.v, p.n, p.w = W, n @ b.R.T, w
    p.uv = p.uv * side + [box[0], box[1]]
    r = mirror(p)
    x0, y0 = int(box[0] * size), int(box[1] * size)

    def painter(B, N, O, ao=None):
        B[y0:y0 + res, x0:x0 + res] = rgba[..., :3]
        N[y0:y0 + res, x0:x0 + res] = nrm
        O[y0:y0 + res, x0:x0 + res] = orm
    return [p, r], painter


def mirror(p):
    """The same part on the other side of the body."""
    r = Part.__new__(Part)
    r.__dict__.update(p.__dict__)
    r.v = p.v * [-1, 1, 1]
    r.n = p.n * [-1, 1, 1]
    r.t, r.uv = p.t[:, ::-1], p.uv[:, ::-1]
    w = p.w.copy()
    for i, b in enumerate(BONES):
        if b[-2:] in ('_l', '_r'):
            w[:, BI[b[:-1] + ('r' if b[-1] == 'l' else 'l')]] = p.w[:, i]
    r.w = w
    return r


def sleeve(h, a, b, t0, t1, off, box, allow, rows=3, seg=18, tree=None, flare=0.0, name='Sleeve', tuck=None):
    """A band around a limb from a to b between the fractions t0 and t1, `off` metres above the skin.
    From the fraction `tuck` on it lies flat, so it disappears into the boot."""
    if tree is None:
        w = h.weights[:N_BODY][:, [BI[x] for x in allow]].sum(1)
        ok = w > 0.35
        fs = [list(map(int, f)) for f in h.tris if ok[f].all()]
        tree = BVHTree.FromPolygons(h.v[:N_BODY].tolist(), fs)
    y = unit(b - a)
    x = unit(np.cross(y, [0, 1, 0.2]))
    z = np.cross(x, y)
    L = np.linalg.norm(b - a)
    v, uv = [], []
    ts = np.linspace(t0, t1, rows)
    if tuck is not None and t0 < tuck < t1:
        ts = np.unique(np.concatenate([np.linspace(t0, tuck, max(rows - 1, 2)), [tuck + 0.012, t1]]))
    ts = np.concatenate([[t0], ts, [t1]])
    for i, t in enumerate(ts):
        end = i in (0, len(ts) - 1)
        for k in range(seg + 1):
            an = 2 * math.pi * k / seg
            d = x * math.sin(an) - z * math.cos(an)
            o = a + (b - a) * t
            hit = tree.ray_cast(Vector(o), Vector(d), 0.2)
            r = hit[3] if hit[3] is not None else 0.05
            r = r + (off if not end else -0.002) * (0.15 if tuck is not None and t > tuck and not end else 1) + flare * (t - t0) / (t1 - t0)
            v.append(o + d * r)
            uv.append((box[0] + (box[2] - box[0]) * k / seg, box[1] + (box[3] - box[1]) * i / (len(ts) - 1)))
    m = seg + 1
    q = np.array([(i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j) for i in range(len(ts) - 1) for j in range(seg)])
    v = np.array(v)
    p = Part(name, 'kit', v, q, np.array(uv), None)
    if ((p.n * (v - a - np.outer((v - a) @ y, y))).sum(1)).mean() < 0:
        q = q[:, ::-1]
        p = Part(name, 'kit', v, q, np.array(uv), None)
    # Weld the normals across the closing seam.
    for i in range(len(ts)):
        n = unit(p.n[i * m] + p.n[i * m + seg])
        p.n[i * m] = p.n[i * m + seg] = n
    p.w = body_weights(h, v, allow)
    for i in range(len(ts)):
        p.w[i * m + seg] = p.w[i * m]
    p.box = box
    return p


def paint_band_part(p, size, fn):
    """Painter for a sleeve: fn(u, t, part) gives colour, height and roughness."""
    def painter(B, N, O, ao):
        T = paint.Texels(p.v, p.t, p.uv, size)
        uv = T.uv()
        b = p.box
        u, t = (uv[:, 0] - b[0]) / (b[2] - b[0]), (uv[:, 1] - b[1]) / (b[3] - b[1])
        col, h, rough = fn(u, t)
        n = unit(T.interp(p.n))
        a = np.clip(T.interp(ao), 0, 1)
        put(B, N, O, T, col * (0.4 + 0.6 * a)[:, None], T.tangent_normal(n, unit(n - T.height_grad(h))), a, rough)
    return painter


def cotton(color, stripes=(), rib=26, wrap=False, dirt=0.15, seed=3):
    """Socks (ribbed, striped) and hand wraps (crossed bands)."""
    def fn(u, t):
        n = len(u)
        col = np.tile(srgb(color), (n, 1)).astype(F)
        for (a, b, c) in stripes:
            col = mix(col, srgb(c), ((t > a) & (t < b)).astype(F))
        q = np.stack([np.cos(u * 2 * math.pi), np.sin(u * 2 * math.pi), t * 0.8], 1)
        if wrap:
            w = (t * 3.2 + u * 2) % 1.0
            h = 0.0007 * w + 0.00012 * noise(q * [1, 1, 6], 12, seed, 3)
            col = col * (1 - 0.35 * np.exp(-(np.minimum(w, 1 - w) / 0.05) ** 2))[:, None]
        else:
            h = 0.0005 * np.abs(np.sin(u * rib * math.pi * 2)) + 0.0006 * noise(q * [1, 1, 3], 4, seed, 2)
        col = col * (1 - dirt * np.clip(noise(q, 5, seed + 2, 3) + 0.3, 0, 1))[:, None]
        return col, h.astype(F), np.full(n, 0.85, F)
    return fn


def clip_part(p, field):
    """Cuts the part along field = 0 and keeps the positive side; new vertices sit exactly on the line."""
    t = p.t
    f = field[t]
    pos = f > 0
    cnt = pos.sum(1)
    v = [p.v]
    extra = {}
    base = len(p.v)
    tris, uvs = [t[cnt == 3]], [p.uv[cnt == 3]]
    news = []

    def cut(a, b):
        key = (min(a, b), max(a, b))
        if key not in extra:
            k = field[key[0]] / (field[key[0]] - field[key[1]])
            extra[key] = base + len(news)
            news.append((key[0], key[1], k))
        return extra[key]
    for i in np.nonzero((cnt == 1) | (cnt == 2))[0]:
        tt, uu, ps = t[i], p.uv[i], pos[i]
        lone = int(np.nonzero(ps == (cnt[i] == 1))[0][0])
        a, b, c = tt[lone], tt[(lone + 1) % 3], tt[(lone + 2) % 3]
        ua, ub, uc = uu[lone], uu[(lone + 1) % 3], uu[(lone + 2) % 3]
        kab = field[a] / (field[a] - field[b])
        kac = field[a] / (field[a] - field[c])
        mab, mac = cut(a, b), cut(a, c)
        uab, uac = ua + (ub - ua) * kab, ua + (uc - ua) * kac
        if cnt[i] == 1:
            tris.append(np.array([[a, mab, mac]]))
            uvs.append(np.array([[ua, uab, uac]]))
        else:
            tris.append(np.array([[mab, b, c], [mab, c, mac]]))
            uvs.append(np.array([[uab, ub, uc], [uab, uc, uac]]))
    A = np.array([(a, b) for a, b, _ in news], int).reshape(-1, 2)
    K = np.array([k for _, _, k in news])

    def lerp(x):
        k = K.reshape(-1, *[1] * (np.ndim(x) - 1))
        return np.concatenate([x, x[A[:, 0]] * (1 - k) + x[A[:, 1]] * k]) if len(news) else x
    q = Part.__new__(Part)
    q.name, q.material = p.name, p.material
    q.v, q.n, q.w = lerp(p.v), unit(lerp(p.n)), lerp(p.w) if p.w is not None else None
    q.t, q.uv = np.concatenate(tris), np.concatenate(uvs)
    q.morphs = {k: (lerp(d), lerp(dn)) for k, (d, dn) in p.morphs.items()}
    q.color, q.attrs, q.src = None, {k: lerp(a) for k, a in p.attrs.items()}, np.zeros(len(q.t), int)
    return q.subset(np.ones(len(q.t), bool))


def shell(h, full, field, off, box, uvbox, name='Top', loose=None):
    """A garment cut from the body surface: the region field > 0, lifted by off metres and hemmed inward."""
    p = Part.__new__(Part)
    p.__dict__.update(full.__dict__)
    p.name, p.material, p.morphs, p.attrs = name, 'kit', {}, {'c': h.basis[:N_BODY]}
    p = clip_part(p, field)
    lift = off if loose is None else off + loose(p.attrs['c'], p.n)
    p.v = p.v + p.n * np.reshape(lift, (-1, 1))
    u0, v0, u1, v1 = uvbox
    s = min((box[2] - box[0]) / (u1 - u0), (box[3] - box[1]) / (v1 - v0))
    p.uv = (p.uv - [u0, v0]) * s + [box[0], box[1]]
    # Turn the open edge under.
    e = np.concatenate([p.t[:, [0, 1]], p.t[:, [1, 2]], p.t[:, [2, 0]]])
    eu = np.concatenate([p.uv[:, [0, 1]], p.uv[:, [1, 2]], p.uv[:, [2, 0]]])
    key = np.sort(e, 1)
    _, inv, cnt = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    rim = cnt[inv.ravel()] == 1
    e, eu = e[rim], eu[rim]
    ids = np.unique(e)
    nid = {i: len(p.v) + k for k, i in enumerate(ids)}
    inn = p.v[ids] - p.n[ids] * (np.reshape(lift, -1)[ids][:, None] + 0.004 if np.ndim(lift) else lift + 0.004)
    p.v = np.concatenate([p.v, inn])
    p.n = np.concatenate([p.n, p.n[ids]])
    p.w = np.concatenate([p.w, p.w[ids]])
    p.attrs['c'] = np.concatenate([p.attrs['c'], p.attrs['c'][ids]])
    q1 = np.array([[b, a, nid[a]] for a, b in e])
    q2 = np.array([[b, nid[a], nid[b]] for a, b in e])
    p.t = np.concatenate([p.t, q1, q2])
    p.uv = np.concatenate([p.uv, np.stack([eu[:, 1], eu[:, 0], eu[:, 0]], 1), np.stack([eu[:, 1], eu[:, 0], eu[:, 1]], 1)])
    p.src = np.zeros(len(p.t), int)
    return p
