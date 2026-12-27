"""Body geometry: skin parts, eyes, teeth, expression morphs and ambient occlusion."""
import glob
import gzip
import math
import os
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from .core import BI, BONES, N_BODY, body_faces, smoothstep, unit
from .glb import Part, vertex_normals, tri

# Where the eye and the teeth live in the skin atlas (u0, v0, size), a corner the body layout leaves free.
EYE_UV = (0.775, 0.845, 0.145)
TEETH_UV = (0.575, 0.895, 0.185, 0.1)
# A point on the mouth lining.
LINING_UV = (0.84, 0.05)

# Expression morphs as MakeHuman face units.
EXPR = {
    'mouthOpen': {'mouth-open': 1.05, 'mouth-part-later': 0.35, 'nose-left-dilatation': 0.4, 'nose-right-dilatation': 0.4, 'eyebrows-left-inner-up': 0.3, 'eyebrows-right-inner-up': 0.3},
    'blink': {'eye-left-closure': 1.0, 'eye-right-closure': 1.0},
    'pain': {'eye-left-closure': 0.72, 'eye-right-closure': 0.72, 'eyebrows-left-down': 0.9, 'eyebrows-right-down': 0.9, 'eyebrows-left-inner-up': 0.5, 'eyebrows-right-inner-up': 0.5,
             'nose-compression': 0.8, 'nose-left-elevation': 0.6, 'nose-right-elevation': 0.6, 'mouth-retraction': 0.8, 'mouth-part-later': 0.9, 'mouth-open': 0.22, 'neck-platysma': 0.8},
    'snarl': {'eyebrows-left-down': 1.0, 'eyebrows-right-down': 1.0, 'nose-left-elevation': 0.8, 'nose-right-elevation': 0.8, 'nose-compression': 0.5, 'mouth-upward-retraction': 0.7,
              'mouth-part-later': 0.5, 'mouth-open': 0.12, 'eye-left-slit': 0.35, 'eye-right-slit': 0.35},
    'smile': {'mouth-corner-puller': 1.0, 'mouth-part-later': 0.35, 'mouth-elevation': 0.35, 'eye-left-slit': 0.35, 'eye-right-slit': 0.35},
}


def targets_dir():
    from bl_ext.user_default.mpfb.services.locationservice import LocationService
    return LocationService.get_mpfb_data('targets')


def load_target(path, n):
    op = gzip.open if path.endswith('.gz') else open
    d = np.zeros((n, 3))
    with op(path, 'rt') as f:
        for line in f:
            p = line.split()
            if len(p) == 4 and not p[0].startswith('#'):
                x, y, z = float(p[1]), float(p[2]), float(p[3])
                d[int(p[0])] = (x * 0.1, -z * 0.1, y * 0.1)
    return d


def expressions(h, race):
    """Morph name to per vertex offsets over the whole base mesh."""
    n = len(h.v)
    base = os.path.join(targets_dir(), 'expression', 'units')
    cache = {}
    out = {}
    for name, units in EXPR.items():
        d = np.zeros((n, 3))
        for u, w in units.items():
            if u not in cache:
                cache[u] = sum(k * load_target(os.path.join(base, r, u + '.target.gz'), n) for r, k in race.items() if k > 0) * h.scale
            d += w * cache[u]
        out[name] = d
    nv = vertex_normals(h.v[:N_BODY], h.tris)
    c = h.basis
    # An open jaw pushes the lining of the mouth out through lean cheeks: hold its deeper part in.
    cu = h.quv.mean(1)
    lining = np.unique(h.q[(cu[:, 1] < 0.14) & (cu[:, 0] > 0.757)])
    hold = 0.30 * smoothstep(c[lining, 1], -0.142, -0.118)
    for name, d in out.items():
        x = h.v[lining, 0] + d[lining, 0]
        d[lining, 0] -= x * hold * min(1.0, np.abs(d[lining, 2]).max() / 0.012)
    for side, s in (('swellL', 1), ('swellR', -1)):
        # A shut, puffed eye and a lump on the cheekbone.
        d = cache[f'eye-{"left" if s > 0 else "right"}-closure'] * 0.62
        x = c[:N_BODY, 0] * s
        z, y = c[:N_BODY, 2], c[:N_BODY, 1]
        face = smoothstep(-y, 0.07, 0.11)
        lump = lambda cx, cz, rx, rz: np.exp(-((x - cx) / rx) ** 2 - ((z - cz) / rz) ** 2) * face
        amt = 0.0062 * lump(0.040, 0.716, 0.016, 0.009) + 0.0050 * lump(0.040, 0.7435, 0.017, 0.007) + 0.0055 * lump(0.049, 0.703, 0.016, 0.014)
        out[side] = d.copy()
        out[side][:N_BODY] += nv * amt[:, None] * h.scale
    return out


def closed_loops(h):
    q, uv = body_faces(h.obj)
    b = q.max(1) < N_BODY
    return q[b], uv[b]


def limb_param(v, a, b):
    ab = b - a
    return ((v - a) @ ab) / (ab @ ab)


def build_skin(h, cut, race):
    """Skin parts: head (with morphs) and body, with hidden faces removed. `cut` holds the kit's borders."""
    q, uv = closed_loops(h)
    h.q, h.quv = q, uv
    h.tris = tri(q)[0]
    v = h.v[:N_BODY]
    w = h.weights[:N_BODY]
    n = vertex_normals(v, h.tris)
    h.n = n
    morphs = {}
    for k, d in expressions(h, race).items():
        dv = d[:N_BODY]
        morphs[k] = (dv, vertex_normals(v + dv, h.tris) - n)
    h.morph_all = {k: d for k, d in expressions(h, race).items()}
    hide = np.zeros(N_BODY, bool)
    for s in 'lr':
        t = limb_param(v, h.head[f'lowerarm_{s}'], h.head[f'hand_{s}'])
        arm = w[:, BI[f'hand_{s}']] + w[:, BI[f'lowerarm_{s}']] > 0.5
        L = np.linalg.norm(h.head[f'hand_{s}'] - h.head[f'lowerarm_{s}'])
        hide |= arm & (t > 1 - cut['glove'] / L)
        leg = w[:, BI[f'calf_{s}']] + w[:, BI[f'foot_{s}']] + w[:, BI[f'ball_{s}']] > 0.5
        hide |= leg & (v[:, 2] < cut['boot'])
    pel = v[:, 2] < cut['waist']
    hide |= pel & (v[:, 2] > cut['hem'])
    if 'top' in cut:
        hide |= cut['top'](h)
    vis = ~hide[q].all(1)
    # The linings behind the eyeballs are never seen.
    cu = uv.mean(1)
    vis &= ~((cu[:, 0] < 0.155) & (cu[:, 1] > 0.545) & (cu[:, 1] < 0.635))
    h.used = vis
    full = Part('Skin', 'skin', v, q, uv, w, n=n, morphs=morphs)
    vis = np.concatenate([vis, vis])
    headw = w[:, BI['head']] + w[:, BI['neck_01']]
    moved = np.max([np.linalg.norm(d, axis=1) for d, _ in morphs.values()], 0) > 2e-5
    head = moved[full.t].any(1) | (headw[full.t].min(1) > 0.6)
    return full, full.subset(vis & head, 'Head'), full.subset(vis & ~head, 'Body', morphs=[])


def drop_hidden(h, full, trunk, hidden):
    """The body part again, without the faces a garment covers."""
    keep = h.used & ~hidden[h.q].all(1)
    h.used = keep
    v = keep[full.src]
    w = h.weights[:N_BODY]
    moved = np.max([np.linalg.norm(d, axis=1) for d, _ in full.morphs.values()], 0) > 2e-5
    head = moved[full.t].any(1) | ((w[:, BI['head']] + w[:, BI['neck_01']])[full.t].min(1) > 0.6)
    return full.subset(v & ~head, 'Body', morphs=[])


def eye_geometry(h, s):
    lo, hi = (14598, 14670) if s == 'l' else (14670, 14742)
    e = h.v[lo:hi]
    c = (e.min(0) + e.max(0)) / 2
    r = (e.max(0) - e.min(0)).mean() / 2
    return c, r


def build_eyes(h):
    parts = []
    seg = 16
    for s in 'lr':
        c, r = eye_geometry(h, s)
        iris = math.asin(min(0.0063 / r, 0.8))
        rings = np.array([0, 0.35, 0.7, 1.0, 1.18, 1.6, 2.2, 3.0]) * iris
        v, uv = [], []
        for i, th in enumerate(rings):
            bulge = 1 + 0.060 * max(0.0, math.cos(min(th / (iris * 1.18), 1) * math.pi / 2)) ** 1.0
            for k in range(seg):
                ph = 2 * math.pi * k / seg
                d = np.array([math.sin(th) * math.cos(ph), -math.cos(th), math.sin(th) * math.sin(ph)])
                v.append(c + d * r * bulge)
                rr = 0.5 * th / rings[-1]
                sx = 1 if s == 'l' else -1
                uv.append((EYE_UV[0] + EYE_UV[2] * (0.5 + sx * rr * math.cos(ph)), EYE_UV[1] + EYE_UV[2] * (0.5 + rr * math.sin(ph))))
        q = []
        for i in range(len(rings) - 1):
            for k in range(seg):
                a, b = i * seg + k, i * seg + (k + 1) % seg
                q.append((a, a + seg, b + seg, b))
        q = np.array(q)
        w = np.zeros((len(v), len(BONES)))
        w[:, BI['head']] = 1
        p = Part('Eye', 'skin', np.array(v), q, np.array(uv), w)
        # The pole ring collapses; its normals point along the gaze.
        p.n[:seg] = (0, -1, 0)
        ok = np.array([len({tuple(np.round(p.v[i], 7)) for i in t}) == 3 for t in p.t])
        p.t, p.uv, p.src = p.t[ok], p.uv[ok], p.src[ok]
        p.attrs['iris'] = np.repeat(rings / iris, seg)
        parts.append(p)
    h.eye_iris = 1 / 3.0
    return parts


def build_teeth(h, guard):
    """Upper and lower arches from the base mesh helpers, which already follow the jaw in the mouth targets."""
    from .core import body_faces as bf
    q, _ = bf(h.obj)
    parts = []
    for k, (lo, hi) in enumerate(((15060, 15128), (14992, 15060))):
        f = q[(q.min(1) >= lo) & (q.max(1) < hi)] - lo
        v = h.v[lo:hi].copy()
        c = v.mean(0)
        ang = np.arctan2(v[:, 0] - 0, -(v[:, 1] - v[:, 1].max()))
        t = tri(f)[0]
        n = vertex_normals(v, t)
        # The helper arches hide behind the lips; real ones show when the mouth opens.
        v = v + (np.array([0, -0.0016, -0.0042]) if k == 0 else np.array([0, -0.0006, -0.0006])) * h.scale
        if guard and k == 0:
            v = v + n * 0.0012
        zr = (v[:, 2] - v[:, 2].min()) / np.ptp(v[:, 2])
        u0, v0, su, sv = TEETH_UV
        uv = np.stack([u0 + su * (0.5 + 0.48 * ang / max(abs(ang).max(), 1e-6)), v0 + sv * (0.5 * k + 0.02 + 0.46 * zr)], 1)
        w = np.zeros((len(v), len(BONES)))
        w[:, BI['head']] = 1
        p = Part('Teeth', 'skin', v, f, uv, w)
        for name, d in h.morph_all.items():
            dv = d[lo:hi]
            p.morphs[name] = (dv, vertex_normals(v + dv, p.t) - p.n)
        # The backs of the teeth take the dark of the mouth, or light from behind the head makes them glow.
        fn = np.cross(p.v[p.t[:, 1]] - p.v[p.t[:, 0]], p.v[p.t[:, 2]] - p.v[p.t[:, 0]])
        out_ = np.stack([p.v[:, 0], p.v[:, 1] - p.v[:, 1].max(), 0 * p.v[:, 0]], 1)[p.t].mean(1)
        p.uv[((fn * out_).sum(1) <= 0) | (np.abs(unit(fn)[:, 2]) > 0.75)] = LINING_UV
        parts.append(p)
    return parts


def bvh(parts):
    v = np.concatenate([p.v for p in parts])
    off = np.cumsum([0] + [len(p.v) for p in parts])
    t = np.concatenate([p.t + o for p, o in zip(parts, off)])
    return BVHTree.FromPolygons(v.tolist(), t.tolist())


def hemisphere(n, seed=3):
    i = np.arange(n) + 0.5
    r = np.sqrt(i / n)
    ph = i * 2.399963
    return np.stack([r * np.cos(ph), r * np.sin(ph), np.sqrt(1 - r * r)], 1)


def vertex_ao(tree, v, n, rays=40, reach=0.35, bias=0.0015):
    """Cosine weighted openness per vertex, 0 to 1. Far hits count less."""
    H = hemisphere(rays)
    out = np.empty(len(v))
    up = np.where(np.abs(n[:, 2:3]) < 0.9, [[0, 0, 1.0]], [[1.0, 0, 0]])
    x = unit(np.cross(up, n))
    y = np.cross(n, x)
    for i in range(len(v)):
        o = Vector(v[i] + n[i] * bias)
        d = H @ np.stack([x[i], y[i], n[i]])
        acc = 0.0
        for k in range(rays):
            hit = tree.ray_cast(o, Vector(d[k]), reach)
            if hit[3] is None:
                acc += 1
            else:
                acc += (hit[3] / reach) ** 1.5 * 0.9
        out[i] = acc / rays
    return out
