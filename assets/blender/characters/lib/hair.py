"""Hair, beards, brows and lashes: strand cards, fuzzy shells and braids, all rooted on the skin so they follow the face."""
import math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from . import paint, sdf
from .core import BI, BONES, N_BODY, smoothstep, unit
from .glb import Part, sharpen_edge, vertex_normals
from .kit import clip_part
from .paint import F, mix, noise, srgb
from .skin import ASSETS

# Atlas cells: long clumps along the top, one big square for the fuzzy shells, and on the right beard clumps, a braid, lashes.
SHELL = (0, 0, 0.75, 0.75)
CELLS = {'straight': [(i / 8, 0.75, (i + 1) / 8, 1.0) for i in range(8)], 'thin': [(i / 8, 0.75, (i + 1) / 8, 1.0) for i in range(5, 8)],
         'coarse': [(0.75 + i / 16, 0.5, 0.75 + (i + 1) / 16, 0.75) for i in range(4)]}
BRAID, LASH = (0.75, 0.25, 1.0, 0.5), (0.75, 0, 1.0, 0.25)


def strands(w, h, n, rng, width=1.3, wave=0.0, spread=0.12, short=0.6, conv=0.6, start=0.2, waves=1.4, locks=5, gap=0.0):
    """One cell of hair growing from row 0 upward: (coverage, shade, slope across).

    Strands gather in a few locks. Each lock has its own length, bend and tone and narrows to a point, which is what the
    eye reads from a metre away; single strands are too fine to see there."""
    cov = np.zeros((h, w), F)
    shade = np.zeros((h, w), F)
    nx = np.zeros((h, w), F)
    y = np.arange(h)
    t = (y + 0.5) / h
    c0 = (np.arange(locks) + 0.5 + rng.uniform(-0.3, 0.3, locks)) / locks * 0.76 + 0.12
    half = rng.uniform(0.75, 1.25, locks) * 0.42 / locks * (1.35 - gap)
    top = rng.uniform(short, 0.985, locks)
    top[rng.integers(locks)] = 0.985
    lean = rng.normal(0, spread, locks)
    tone = (rng.permutation(locks) + rng.random(locks)) / locks
    ph = rng.uniform(0, 6.28, locks)
    which = rng.integers(0, locks, n)
    # Locks are drawn one after the other, so the later ones lie on top.
    for j in rng.permutation(locks):
        for i in np.nonzero(which == j)[0]:
            o = rng.uniform(-1, 1)
            L = top[j] * rng.uniform(0.80, 1.0) * (1 - 0.18 * o * o)
            t0 = rng.uniform(0, start)
            s = t / L
            q = np.clip(s, 0, 1)
            x = 0.5 + (c0[j] - 0.5) * (1 - conv * q ** 1.3) + lean[j] * q ** 1.7 + o * half[j] * (1 - 0.88 * q ** 1.5) + wave * np.sin(q * waves * 6.28 + ph[j] + 0.5 * o) * np.sqrt(q)
            x = x * w
            wd = width * rng.uniform(0.7, 1.2) * np.clip((1 - s) / 0.55, 0, 1) ** 0.7 * np.clip((t - t0) / 0.10, 0, 1)
            ok = (s <= 1) & (t >= t0) & (x > 2) & (x < w - 3)
            ys, xs, ws = y[ok], x[ok], wd[ok]
            sh = np.clip(tone[j] * 0.75 + 0.25 * rng.random(), 0, 0.999)
            base = np.floor(xs).astype(int)
            for k in range(-2, 3):
                c = base + k
                d = c + 0.5 - xs
                a = np.clip(ws + 0.45 - np.abs(d), 0, 1)
                m = (a > 0) & (c >= 0) & (c < w)
                yy, cc, aa = ys[m], c[m], a[m]
                on = aa > 0.4
                shade[yy[on], cc[on]] = sh
                nx[yy[on], cc[on]] = np.clip(o * 0.75 + 0.35 * d[m][on], -1, 1)
                cov[yy, cc] = np.maximum(cov[yy, cc], aa)
    return cov, shade, nx


def fuzz(s, kind, rng, n):
    """The shell square: short hairs lying away from the crown at its centre (or tight curls). Alpha is each hair's reach."""
    reach = np.zeros(s * s, F)
    shade, nx, ny = np.zeros(s * s, F), np.zeros(s * s, F), np.zeros(s * s, F)
    p = rng.random((n, 2)) * s
    d = p - s / 2
    a = np.arctan2(d[:, 1], d[:, 0]) + rng.normal(0, 0.30, n)
    # Neighbouring hairs clump and turn together.
    q = np.c_[p / s, np.zeros(n)]
    a += noise(q, 14, 4, 2) * 0.9
    tall = np.clip(rng.random(n) * 0.75 + 0.25 + 0.3 * noise(q, 40, 6, 2), 0.12, 1)
    o = np.argsort(tall)
    p, a, tall = p[o], a[o], tall[o]
    sh = rng.random(n)
    turn = np.zeros(n)
    steps = 18
    ln = rng.uniform(0.7, 1.2, n) * s / 768
    if kind == 'curl':
        a = rng.uniform(0, 2 * math.pi, n)
        turn = rng.choice([-1, 1], n) * rng.uniform(0.28, 0.5, n)
        ln *= 0.75
    for i in range(steps):
        c, si = np.cos(a), np.sin(a)
        f = 1 - i / steps
        for k in (-1, 0, 1):
            x, y = p[:, 0] - si * k * 0.7, p[:, 1] + c * k * 0.7
            xi, yi = x.astype(int), y.astype(int)
            ok = (xi >= 0) & (yi >= 0) & (xi < s) & (yi < s)
            j = (yi * s + xi)[ok]
            v = tall[ok] * (1.0 if k == 0 else 0.72) * (0.55 + 0.45 * f)
            reach[j] = np.maximum(reach[j] * 0.6, v)
            shade[j] = sh[ok]
            nx[j], ny[j] = (-si * k)[ok], (c * k)[ok]
        p = p + np.stack([c, si], 1) * ln[:, None]
        a = a + turn
    r = lambda z: z.reshape(s, s)
    return r(reach), r(shade), r(nx), r(ny)


def atlas(d, size=1024, seed=1):
    """Colour (with alpha) and normal maps for one fighter's hair."""
    rng = np.random.default_rng(seed)
    rgba = np.zeros((size, size, 4), F)
    nrm = np.tile(np.array([0.5, 0.5, 1.0], F), (size, size, 1))
    pal = [srgb(c) for c in d['colors']]
    root = srgb(d.get('root', d['colors'][0])) if d.get('root') else None

    def tint(sh, t, dark):
        i = np.clip((sh * len(pal)).astype(int), 0, len(pal) - 1)
        c = np.stack(pal)[i]
        c = c * (0.55 + 0.80 * ((sh * 7.31) % 1.0))[..., None]
        if root is not None:
            k = smoothstep(t, d.get('root_to', 0.35) - 0.2, d.get('root_to', 0.35) + 0.15)
            c = root * (1 - k)[..., None] + c * k[..., None]
        k = d.get('root_shade', 0.30) if dark is None else dark
        return c * (k + (1 - k) * smoothstep(t, 0.02, 0.55))[..., None]

    def put(cell, cov, sh, nx, t, dark=None):
        x0, y0 = int(cell[0] * size), int(cell[1] * size)
        h, w = cov.shape
        c = tint(sh, t, dark)
        # Colour bleeds past the strands so mip levels do not fringe.
        m = cov > 0.35
        fill = c[m].mean(0) if m.any() else pal[0]
        c = np.where(m[..., None], c, fill)
        for _ in range(4):
            c = np.where(m[..., None], c, paint.blur(c, 1))
        rgba[y0:y0 + h, x0:x0 + w, :3] = c
        rgba[y0:y0 + h, x0:x0 + w, 3] = cov
        n = np.stack([nx * 0.95, np.zeros_like(nx), np.ones_like(nx)], -1)
        nrm[y0:y0 + h, x0:x0 + w] = unit(n) * 0.5 + 0.5
    k = size / 1024
    for i, cell in enumerate(CELLS['straight']):
        w, h = int(size / 8), int(size / 4)
        cov, sh, nx = strands(w, h, [120, 110, 96, 84, 64, 46, 32, 18][i], rng, 1.25 * k, d.get('wave', 0.02), 0.10, 0.55, [0.62, 0.58, 0.52, 0.46, 0.4, 0.3, 0.2, 0.1][i], 0.22, 1.4, [6, 5, 6, 5, 5, 4, 4, 3][i], [0, 0, 0.1, 0.1, 0.2, 0.3, 0.4, 0.5][i])
        put(cell, cov, sh, nx, np.repeat(((np.arange(h) + 0.5) / h)[:, None], w, 1))
    for i, cell in enumerate(CELLS['coarse']):
        w, h = int(size / 16), int(size / 4)
        cov, sh, nx = strands(w, h, [46, 40, 32, 24][i], rng, 1.05 * k, d.get('beard_wave', 0.05), 0.10, 0.5, [0.45, 0.4, 0.3, 0.2][i], 0.32, 1.2, [4, 4, 3, 3][i], [0, 0.1, 0.2, 0.3][i])
        put(cell, cov, sh, nx, np.repeat(((np.arange(h) + 0.5) / h)[:, None], w, 1), d.get('beard_root', 0.55))

    s = int(size * 0.75)
    reach, shade, nx, ny = fuzz(s, d.get('shell', 'stub'), rng, d.get('shell_count', 34000))
    c = np.stack(pal)[np.clip((shade * len(pal)).astype(int), 0, len(pal) - 1)] * (0.45 + 0.9 * ((shade * 7.31) % 1.0))[..., None] * (0.45 + 0.65 * reach)[..., None]
    rgba[:s, :s, :3], rgba[:s, :s, 3] = c, reach
    nrm[:s, :s] = unit(np.stack([nx * 0.8, ny * 0.8, np.ones_like(nx)], -1)) * 0.5 + 0.5
    s = size // 4
    yy, xx = np.meshgrid(np.arange(s) / s, np.arange(s) / s, indexing='ij')
    q = np.stack([xx.ravel(), yy.ravel(), 0 * xx.ravel()], 1)
    wob = noise(q, 26, 3, 2).reshape(s, s)

    # Braid cell: one plait seen from outside, three strands crossing, repeating along v.
    t, x = yy * 4, xx * 2 - 1
    best = np.zeros((s, s))
    shd = np.zeros((s, s))
    for j in range(3):
        ph = t * math.pi + j * 2 * math.pi / 3
        cx, z = 0.42 * np.sin(ph), 0.5 + 0.5 * np.cos(2 * ph)
        r = 0.55
        b = np.sqrt(np.clip(1 - ((x - cx) / r) ** 2, 0, 1)) * (0.45 + 0.55 * z)
        along = np.cos(ph)
        fib = 0.5 + 0.5 * np.sin((x - cx) * 38 + along * 9 + wob * 3)
        up = b > best
        best = np.where(up, b, best)
        shd = np.where(up, fib, shd)
    gy, gx = np.gradient(best)
    c = pal[0] * (0.35 + 0.8 * best * (0.6 + 0.4 * shd))[..., None]
    if 'braid_thread' in d:
        c = np.where((np.abs(t - 2.0) < 0.10)[..., None], srgb(d['braid_thread']), c)
    rgba[s:2 * s, 3 * s:, :3], rgba[s:2 * s, 3 * s:, 3] = c, 1
    nrm[s:2 * s, 3 * s:] = unit(np.stack([-gx * 9 + 0.18 * (shd - 0.5), -gy * 9, np.ones_like(gx)], -1)) * 0.5 + 0.5

    la = paint.load_image(ASSETS + '/eyelashes/eyelashes01/eyelashes01.png')
    f = max(1, la.shape[0] // s)
    a = la[..., 3][:s * f, :s * f].reshape(s, f, s, f).mean((1, 3))
    a = np.clip(a * 1.7, 0, 1)
    rgba[:s, 3 * s:, :3] = srgb(d.get('lash', '#120c0a'))
    rgba[:s, 3 * s:, 3] = a
    return rgba, nrm


class Scalp:
    """Actual head surface with lookups back to canonical space."""

    def __init__(self, h, S):
        self.h, self.S = h, S
        self.v = h.v[:N_BODY]
        w = h.weights[:N_BODY]
        ok = (w[:, BI['head']] + w[:, BI['neck_01']]) > 0.2
        cu = S.uvt.mean(1)
        sock = (cu[:, 0] < 0.155) & (cu[:, 1] > 0.545) & (cu[:, 1] < 0.635)
        self.ids = np.nonzero(ok[h.tris].all(1) & S.outer & ~sock)[0]
        self.tree = BVHTree.FromPolygons(self.v.tolist(), h.tris[self.ids].tolist())

    def near(self, p):
        co, _, fi, dist = self.tree.find_nearest(Vector(p))
        t = self.ids[fi]
        a, b, c = self.v[self.h.tris[t]]
        co = np.array(co)
        n = np.cross(b - a, c - a)
        d = n @ n
        u1 = np.cross(c - b, co - b) @ n / d
        u2 = np.cross(a - c, co - c) @ n / d
        w = np.clip(np.array([u1, u2, 1 - u1 - u2]), 0, 1)
        return t, w / w.sum(), co

    def at(self, arr, t, w):
        return (arr[self.h.tris[t]] * np.reshape(w, (*np.shape(t), 3, 1))).sum(-2)


def spread(S, field, spacing, rng, tries=9000):
    """Evenly spread roots where field > 0 (a function of canonical points)."""
    t, w, p = S.points(lambda c: (field(c) > 0).astype(F), tries, rng)
    grid = {}
    keep = []
    sp = spacing
    for i, q in enumerate(p):
        k = tuple((q // sp).astype(int))
        if any(np.linalg.norm(p[j] - q) < sp for a in range(-1, 2) for b in range(-1, 2) for c in range(-1, 2) for j in grid.get((k[0] + a, k[1] + b, k[2] + c), ())):
            continue
        grid.setdefault(k, []).append(i)
        keep.append(i)
    return t[keep], w[keep], p[keep]


def cards(sc, spec, rng):
    """Strand cards. spec: field, spacing, length, width, flow, lift, follow, cells, segs, tint."""
    h, S = sc.h, sc.S
    t, w, p = spread(S, spec['field'], spec['spacing'], rng, spec.get('tries', 9000))
    seg = spec.get('segs', 2)
    n0 = unit(sc.at(h.n, t, w))
    p0 = sc.at(sc.v, t, w)
    fl = spec['flow'](p)
    L = spec['length'](p) if callable(spec['length']) else np.full(len(p), spec['length'])
    lift = spec['lift'](p) if callable(spec.get('lift')) else np.full(len(p), spec.get('lift', 0.4))
    cells = [c for k in spec['cells'] for c in (CELLS[k] if isinstance(k, str) else [k])]
    V, N, UV, Q, W, C, root = [], [], [], [], [], [], []
    k = h.scale
    follow = spec.get('follow')
    # Neighbours lean the same way: direction and lift wander smoothly over the head, only a little per card.
    cl = spec.get('clump', 0.0)
    wander = np.stack([noise(p, spec.get('clump_size', 34), 40 + j, 2) for j in range(3)], 1) * cl
    lift = lift + noise(p, spec.get('clump_size', 34), 47, 2) * cl * 0.5
    for i in range(len(p)):
        d = fl[i] + wander[i] + rng.normal(0, spec.get('mess', 0.18), 3)
        n = n0[i]
        d = unit(d - n * (d @ n))
        a = lift[i] + rng.normal(0, spec.get('lift_mess', 0.10))
        g = unit(d * math.cos(a) + n * math.sin(a))
        ln = L[i] * k * rng.uniform(1 - spec.get('vary', 0.22), 1 + spec.get('vary', 0.22))
        wd = spec['width'] * k * rng.uniform(0.75, 1.25)
        q = p0[i] - n * 0.0012
        pts, nn = [q], [n]
        hgt = 0.0
        for s in range(seg):
            f = (s + 1) / seg
            if follow:
                q = q + d * ln / seg
                ti, wi, co = sc.near(q)
                m = unit(sc.at(h.n, ti, wi))
                target = follow(f) * k
                q = co + m * target
                cp = sc.at(S.c, ti, wi)
                d = spec['flow'](cp[None])[0] * 0.7 + d * 0.5
                d = unit(d - m * (d @ m))
                nn.append(m)
            else:
                g = unit(g + d * spec.get('curve', 0.25) / seg + np.array([0, 0, -1.0]) * spec.get('gravity', 0.0) / seg)
                q = q + g * ln / seg
                nn.append(n)
            pts.append(q)
        pts, nn = np.array(pts), np.array(nn)
        cell = cells[rng.integers(len(cells))]
        u0, v0, u1, v1 = cell
        eps = 1.5 / 1024
        if rng.random() < 0.5:
            u0, u1 = u1 - eps, u0 + eps
        else:
            u0, u1 = u0 + eps, u1 - eps
        base = len(V) * 0 + sum(len(x) for x in V)
        roll = rng.normal(0, spec.get('roll', 0.35))
        sha = spec['tint'](p[i]) if 'tint' in spec else 1.0
        sha = sha * rng.uniform(0.82, 1.12)
        for s in range(seg + 1):
            di = unit(pts[min(s + 1, seg)] - pts[max(s - 1, 0)])
            sd = unit(np.cross(di, nn[s]))
            sd = unit(sd * math.cos(roll) + np.cross(di, sd) * math.sin(roll))
            f = s / seg
            hw = wd * 0.5 * (1.0 - spec.get('taper', 0.25) * f)
            up = np.cross(sd, di)
            up = up if up @ nn[s] > 0 else -up
            m = unit(nn[s] * 0.72 + up * 0.28 + di * 0.12)
            V.append(np.stack([pts[s] - sd * hw, pts[s] + sd * hw]))
            N.append(np.stack([unit(m - sd * 0.30), unit(m + sd * 0.30)]))
            vv = v0 + eps + (v1 - v0 - 2 * eps) * (f if not spec.get('stub') else spec['stub'] * f)
            UV.append([(u0, vv), (u1, vv)])
            C.append([[sha] * 3 + [1.0]] * 2)
            root += [i, i]
        for s in range(seg):
            b = base + s * 2
            Q.append((b, b + 1, b + 3, b + 2))
    V, N, UV, C = np.concatenate(V), np.concatenate(N), np.array(UV).reshape(-1, 2), np.array(C).reshape(-1, 4)
    root = np.array(root)
    return finish('Hair', h, V, np.array(Q), UV, N, C, t[root], w[root], sc)


def finish(name, h, V, Q, UV, N, C, t, w, sc, bones=None):
    W = np.zeros((len(V), len(BONES)))
    if bones is None:
        W[:, BI['head']] = 1
    else:
        W[:] = sc.at(h.weights[:N_BODY], t, w)
    part = Part(name, 'hair', V, Q, UV, W, n=N, color=np.clip(C, 0, 1))
    # Face the triangles the way their normals point.
    a, b, c = (V[part.t[:, i]] for i in range(3))
    fn = np.cross(b - a, c - a)
    flip = (fn * N[part.t].mean(1)).sum(1) < 0
    part.t[flip] = part.t[flip][:, ::-1]
    part.uv[flip] = part.uv[flip][:, ::-1]
    for k, d in h.morph_all.items():
        dv = sc.at(d[:N_BODY], t, w)
        if np.abs(dv).max() > 2e-5:
            part.morphs[k] = (dv, np.zeros_like(dv))
    return part


def shells(sc, full, spec):
    """Copies of the skin lifted in steps; each layer keeps only the hairs that reach it."""
    h, S = sc.h, sc.S
    c = S.c
    f = spec['field'](c)
    hw = h.weights[:N_BODY]
    f = np.where(hw[:, BI['head']] + hw[:, BI['neck_01']] > 0.5, f, -1)
    base = Part.__new__(Part)
    base.__dict__.update(full.__dict__)
    base.name, base.material = 'Hair', 'hair'
    used = np.zeros(N_BODY, bool)
    used[full.t[h.used[full.src]].ravel()] = True
    ok = h.used[full.src] & S.outer
    base = Part.subset(base, ok)
    ids = np.unique(full.t[ok])
    base.attrs = {'c': c[ids], 'on': (f[ids] > -1).astype(float)}
    base = sharpen_edge(base, spec['field'], 1)
    base = clip_part(base, np.where(base.attrs['on'] > 0.5, spec['field'](base.attrs['c']), -1.0))
    base.attrs['f'] = spec['field'](base.attrs['c'])
    cell = spec.get('cell', SHELL)
    out = []
    p = base.attrs['c']
    d = p - np.array([0, -0.055, 0.745])
    r = np.arccos(np.clip(unit(d)[:, 2], -1, 1)) / 2.45
    a = np.arctan2(d[:, 0], -d[:, 1])
    e = 2 / 1024
    uv = np.stack([0.5 + 0.5 * r * np.sin(a), 0.5 + 0.5 * r * np.cos(a)], 1)
    uv = np.stack([cell[0] + e + uv[:, 0] * (cell[2] - cell[0] - 2 * e), cell[1] + e + uv[:, 1] * (cell[3] - cell[1] - 2 * e)], 1)
    L = spec['length'](p) if callable(spec['length']) else np.full(len(p), spec['length'])
    n = spec.get('layers', 4)
    for i in range(n):
        q = Part.__new__(Part)
        q.__dict__.update(base.__dict__)
        t = (i + 0.5) / n
        lift = L * t * h.scale
        q.v = base.v + base.n * lift[:, None] + spec.get('lean', np.zeros(3)) * (lift * t)[:, None]
        q.uv = uv[base.t]
        edge = smoothstep(base.attrs['f'], 0, spec.get('soft', 0.012))
        need = spec.get('dense', 0.30) + (1 - spec.get('dense', 0.30)) * t
        al = np.clip(0.42 / np.maximum(need, 0.05), 0, 1) * (0.35 + 0.65 * edge)
        sh = (0.55 + 0.45 * t) * spec.get('tint', 1.0)
        q.color = np.stack([np.full(len(p), sh)] * 3 + [al], 1)
        q.attrs = {}
        out.append(q)
    return out


def lashes(h, d):
    """Eyelashes on the base mesh's own lash strips."""
    path = ASSETS + '/eyelashes/eyelashes01/eyelashes01.obj'
    vt, f, ft = [], [], []
    with open(path) as fh:
        for line in fh:
            p = line.split()
            if not p:
                continue
            if p[0] == 'vt':
                vt.append((float(p[1]), float(p[2])))
            elif p[0] == 'f':
                a = [x.split('/') for x in p[1:5]]
                f.append([int(x[0]) - 1 for x in a])
                ft.append([int(x[1]) - 1 for x in a])
    ids = []
    with open(path.replace('.obj', '.mhclo')) as fh:
        on = False
        for line in fh:
            p = line.split()
            if on and p and p[0].isdigit():
                ids.append(int(p[0]))
            on = on or (p[:1] == ['verts'])
    ids, f = np.array(ids), np.array(f)
    uv = np.array(vt)[np.array(ft)]
    uv = np.stack([LASH[0] + uv[..., 0] * 0.25, LASH[1] + uv[..., 1] * 0.25], -1)
    v = h.v[ids].copy()
    # Trim them: full length lashes read as mascara on most faces.
    for s in (-1, 1):
        m = v[:, 0] * s > 0
        e = h.v[14598:14670] if s > 0 else h.v[14670:14742]
        c = (e.min(0) + e.max(0)) / 2
        r = np.linalg.norm(v[m] - c, axis=1)
        r0 = r.min()
        v[m] = c + (v[m] - c) * ((r0 + (r - r0) * d.get('lash_len', 0.6)) / r)[:, None]
    if d.get('lash_len', 0.6) < 0.8:
        ez = (h.v[14598:14670, 2].min() + h.v[14598:14670, 2].max()) / 2
        up = v[f][:, :, 2].mean(1) > ez + 0.0005
        f, uv = f[up], uv[up]
    w = np.zeros((len(v), len(BONES)))
    w[:, BI['head']] = 1
    p = Part('Lashes', 'hair', v, f, uv, w, color=np.ones((len(v), 4)))
    p.n = unit(p.n * 0.2 + [0, -1, 0.35])
    for k, dv in h.morph_all.items():
        if np.abs(dv[ids]).max() > 2e-5:
            p.morphs[k] = (dv[ids], np.zeros_like(v))
    return p


def tube(path, rad, sides, cell, repeat, up, h, sc, squash=0.75, tint=1.0, t=None, w=None, cap=True):
    """A braid: an oval tube whose texture repeats in whole plaits."""
    path = np.asarray(path)
    n = len(path)
    V, N, UV, C = [], [], [], []
    for i in range(n):
        d = unit(path[min(i + 1, n - 1)] - path[max(i - 1, 0)])
        u = up[i] - d * (up[i] @ d)
        u = unit(u)
        s = np.cross(d, u)
        r = rad(i / (n - 1))
        for reps in (0, 1):
            for k in range(sides + 1):
                a = -math.pi / 2 + math.pi * 2 * k / sides
                o = s * math.sin(a) + u * math.cos(a) * squash
                V.append(path[i] + o * r)
                N.append(unit(s * math.sin(a) * squash + u * math.cos(a)))
                e = 2 / 1024
                uu = abs(((k / sides * 2) % 2) - 1)
                vv = (i * repeat / (n - 1)) % 1.0
                if reps == 0 and i > 0 and vv < 1e-6:
                    vv = 1.0
                UV.append((cell[0] + e + (cell[2] - cell[0] - 2 * e) * uu, cell[1] + e + (cell[3] - cell[1] - 2 * e) * vv))
                C.append((tint, tint, tint, 1))
    m = sides + 1
    Q = []
    for i in range(n - 1):
        a, b = (i * 2 + 1) * m, (i * 2 + 2) * m
        for k in range(sides):
            Q.append((a + k, a + k + 1, b + k + 1, b + k))
    V, N = np.array(V), np.array(N)
    W = np.zeros((len(V), len(BONES)))
    W[:, BI['head']] = 1
    p = Part('Braid', 'hair', V, np.array(Q), np.array(UV), W, n=N, color=np.array(C))
    a, b, c = (V[p.t[:, i]] for i in range(3))
    flip = (np.cross(b - a, c - a) * N[p.t].mean(1)).sum(1) < 0
    p.t[flip] = p.t[flip][:, ::-1]
    p.uv[flip] = p.uv[flip][:, ::-1]
    return p
