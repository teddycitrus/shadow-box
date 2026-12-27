"""Skin texture: photo base, grading, hair shadow, scars, freckles, tattoos, veins, pores and sweat.

Regions are written in the space of the undeformed MakeHuman base mesh ("canonical", metres, z up, facing -y), so one
description fits every body. Handy marks: eyes (+-0.032, -0.14, 0.729), nose tip (0, -0.167, 0.693), mouth (0, -0.155,
0.661), chin (0, -0.145, 0.62), ear (+-0.08, -0.05, 0.71), skull top z 0.849, nipple (+-0.085, , 0.385), navel z 0.185.
"""
import math
import os
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from . import paint
from .core import BI, N_BODY, smoothstep, unit
from .paint import F, mix, noise, srgb
from .body import EYE_UV, TEETH_UV

ASSETS = os.environ.get('MH_ASSETS', '')
PACKS = os.environ.get('MH_PACKS', '')


def skin_file(name):
    import glob
    for root in (ASSETS + '/skins/', PACKS + '/skins01/skins/', PACKS + '/skins02/skins/'):
        g = [p for p in glob.glob(root + name + '/*.png') if not any(t in p for t in ('NRM', 'SPEC'))]
        if g:
            return g[0]
    raise SystemExit(f'skin {name} not found; set MH_ASSETS and MH_PACKS')


def zmin_line(y, pts):
    ys, zs = zip(*pts)
    return np.interp(y, ys, zs)


HAIRLINE = [(-0.160, 0.803), (-0.148, 0.801), (-0.138, 0.798), (-0.128, 0.794), (-0.118, 0.784), (-0.108, 0.768), (-0.098, 0.757),
            (-0.090, 0.752), (-0.0865, 0.735), (-0.0855, 0.708), (-0.066, 0.706), (-0.0655, 0.742), (-0.036, 0.742), (-0.030, 0.722),
            (-0.022, 0.695), (-0.008, 0.676), (0.004, 0.668), (0.03, 0.664)]


def scalp_field(c, line=None, recede=0.0, temple=0.0):
    """Metres inside the hairline (negative outside)."""
    line = line or HAIRLINE
    y, z, x = c[:, 1], c[:, 2], np.abs(c[:, 0])
    base = zmin_line(y, line)
    front = smoothstep(-y, 0.085, 0.13)
    base = base + recede * front + temple * front * smoothstep(x, 0.018, 0.045)
    return (z - base).astype(F)


def beard_field(c, cheek=0.0, neck=0.0):
    """Metres inside a full beard's outline (negative outside), lips cut out."""
    x, y, z = np.abs(c[:, 0]), c[:, 1], c[:, 2]
    top = np.interp(-y, [0.045, 0.06, 0.082, 0.10, 0.118, 0.133, 0.15, 0.17], [0.716, 0.716, 0.712, 0.694, 0.683, 0.6785, 0.681, 0.681]) + cheek
    bot = np.interp(-y, [0.03, 0.05, 0.07, 0.10, 0.17], [0.668, 0.655, 0.622, 0.606, 0.606]) - neck
    f = np.minimum(top - z, z - bot)
    f = np.minimum(f, (-y - 0.055 - 0.10 * np.maximum(0.672 - z, 0)) * 0.55)
    f = f + 0.0016 * np.sin(z * 900) * np.sin(y * 700 + x * 500)
    # Not on the ear.
    f = np.where(((x > 0.0735) & (z > 0.678) & (y > -0.080)) | ((y > -0.0705) & (z > 0.679)), -1.0, f)
    lips = np.hypot(x / 0.0290, (z - 0.6600) / np.where(z > 0.66, 0.0105, 0.0125)) - 1
    f = np.where((y < -0.125) & (z > 0.64) & (z < 0.685), np.minimum(f, lips * 0.012), f)
    # The nose keeps clear, and the groove beside it.
    nose = np.maximum(np.abs(x) - 0.0165, 0.681 - z)
    f = np.where((y < -0.135) & (x < 0.022), np.minimum(f, np.maximum(nose, 0.6805 - z)), f)
    return f.astype(F)


def moustache_field(c):
    x, y, z = np.abs(c[:, 0]), c[:, 1], c[:, 2]
    f = np.minimum(z - (0.6665 - 0.28 * np.maximum(x - 0.012, 0)), (0.6805 - 0.30 * np.maximum(x - 0.010, 0)) - z)
    f = np.minimum(f, 0.034 - x)
    return np.where(y < -0.118, f, -1).astype(F)


def brow_field(c, arch=0.0, thick=1.0, shift=0.0, slope=0.0, inner=0.0135, outer=0.0560):
    """0 to 1 over the eyebrows. slope lifts the outer end, inner and outer are its ends in x."""
    x, y, z = np.abs(c[:, 0]), c[:, 1], c[:, 2]
    t = (x - inner) / (outer - inner)
    mid = 0.7485 + shift + 0.0062 * np.sin(np.clip(t, 0, 1.15) * 2.35) + arch * np.sin(np.clip(t, 0, 1) * math.pi) - 0.0035 * np.clip(t, 0, 1.2) ** 2 + slope * (t - 0.3)
    half = thick * np.interp(t, [-0.02, 0.05, 0.2, 0.55, 0.85, 1.05], [0.0022, 0.0040, 0.0046, 0.0040, 0.0025, 0.0007])
    f = 1 - np.abs(z - mid) / (half * 1.25)
    f = f * smoothstep(t, -0.06, 0.18) * smoothstep(-t, -1.08, -0.70)
    return np.where(y < -0.09, np.clip(f * 1.15, 0, 1), 0).astype(F)


class Surface:
    """The canonical body with everything needed to place strokes on it."""

    def __init__(self, h):
        self.h = h
        self.c = h.basis[:N_BODY]
        self.t = h.tris
        a, b, d = (self.c[self.t[:, i]] for i in range(3))
        self.tn = unit(np.cross(b - a, d - a))
        self.tree = BVHTree.FromPolygons(self.c.tolist(), self.t.tolist())
        q = h.q
        uv = h.quv
        self.photo = self.uvt = np.concatenate([uv[:, [0, 1, 2]], uv[:, [0, 2, 3]]])
        # Skin that faces outside: the mouth lining and the like share canonical space with the lips.
        cx = self.uvt.mean(1)
        self.outer = ~((cx[:, 1] < 0.14) & (cx[:, 0] > 0.757))
        self.lay_out(self.uvt)

    def lay_out(self, uvt, keep=None):
        """Sets the texture layout strokes are painted into; the photo textures keep the body's own one."""
        self.uvt = uvt
        if keep is not None:
            self.outer = self.outer & keep
        a, b, d = (self.c[self.t[:, i]] for i in range(3))
        e1, e2 = b - a, d - a
        n = np.cross(e1, e2)
        n2 = np.maximum((n * n).sum(1, keepdims=True), 1e-20)
        d1, d2 = self.uvt[:, 1] - self.uvt[:, 0], self.uvt[:, 2] - self.uvt[:, 0]
        g1, g2 = np.cross(e2, n) / n2, np.cross(n, e1) / n2
        self.gu = g1 * d1[:, :1] + g2 * d2[:, :1]
        self.gv = g1 * d1[:, 1:] + g2 * d2[:, 1:]

    def points(self, field, count, rng, power=1.0):
        """Random surface points where field (per canonical point) is positive, denser where it is larger."""
        a, b, d = (self.c[self.t[:, i]] for i in range(3))
        area = np.linalg.norm(np.cross(b - a, d - a), axis=1) * self.outer
        mid = field((a + b + d) / 3)
        near = np.maximum(np.maximum(field(a), field(b)), np.maximum(field(d), mid)) > 0
        p = area * near
        if p.sum() <= 0:
            return np.zeros(0, int), np.zeros((0, 3)), np.zeros((0, 3))
        t = rng.choice(len(p), count, p=p / p.sum())
        r1, r2 = np.sqrt(rng.random(count)), rng.random(count)
        w = np.stack([1 - r1, r1 * (1 - r2), r1 * r2], 1)
        pos = a[t] * w[:, :1] + b[t] * w[:, 1:2] + d[t] * w[:, 2:]
        keep = rng.random(count) < np.clip(field(pos), 0, 1) ** power
        return t[keep], w[keep], pos[keep]

    def uv_of(self, t, w):
        return (self.uvt[t] * w[:, :, None]).sum(1)

    def strokes(self, img, size, t, w, direction, length, weight, bend=0.0, rng=None, taper=True, thick=1):
        """Paints short hairs into a coverage image. direction: (n, 3) canonical vectors, length in metres."""
        uv = self.uv_of(t, w)
        n = self.tn[t]
        d = unit(direction - n * (direction * n).sum(1, keepdims=True))
        duv = np.stack([(d * self.gu[t]).sum(1), (d * self.gv[t]).sum(1)], 1)
        side = np.cross(n, d)
        suv = np.stack([(side * self.gu[t]).sum(1), (side * self.gv[t]).sum(1)], 1)
        px = np.linalg.norm(duv, axis=1) * length * size
        steps = int(np.clip(np.percentile(px, 95) * 1.4, 2, 60))
        s = np.linspace(0, 1, steps)[:, None, None]
        off = duv[None] * s * np.reshape(length, (1, -1, 1)) + suv[None] * (np.reshape(bend, (1, -1, 1)) * s * s * np.reshape(length, (1, -1, 1)))
        f = 0.35 + 0.65 * ((1 - s[..., 0]) if taper else 1.0)
        return paint.splat(size, (uv[None] + off).reshape(-1, 2), (weight[None] * f * px[None] / steps).ravel(), img)

    def snap(self, pts):
        return np.array([self.tree.find_nearest(Vector(p))[0] for p in np.asarray(pts, float)])

    def limb(self, a, b, s, th, ref):
        """Surface point on a limb: s along a to b, th around it (0 = the ref direction)."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        y = unit(b - a)
        x = unit(ref - y * (ref @ y))
        z = np.cross(y, x)
        o = a + (b - a) * s
        d = x * math.cos(th) + z * math.sin(th)
        hit = self.tree.ray_cast(Vector(o + d * 0.12), Vector(-d), 0.12)
        return np.array(hit[0]) if hit[0] is not None else None


def joints(h):
    """Canonical arm joints from the joint helper cubes."""
    out = {}
    for s in 'lr':
        for n in ('shoulder', 'elbow', 'hand', 'knee', 'ankle'):
            gi = h.groups[f'joint-{s}-{n}']
            ids = [v.index for v in h.obj.data.vertices if any(g.group == gi for g in v.groups)]
            out[f'{n}_{s}'] = h.basis[ids].mean(0)
    return out


def hair_flow(c):
    """Growth direction on the scalp: forward and down from the crown."""
    crown = np.array([0.0, 0.0, 0.835])
    d = c - crown
    d[:, 1] -= 0.02
    d[:, 2] -= 0.02
    return unit(d)


def beard_flow(c):
    x = c[:, 0]
    d = np.stack([x * 1.2, np.full(len(c), -0.012), np.full(len(c), -0.06)], 1)
    up = (c[:, 2] > 0.664) & (np.abs(x) < 0.034) & (c[:, 1] < -0.12)
    d[up] = np.stack([np.sign(x[up]) * (0.03 + np.abs(x[up]) * 1.2), np.zeros(up.sum()), np.full(up.sum(), -0.045)], 1)
    return unit(d)


def brow_flow(c):
    x = np.abs(c[:, 0])
    t = np.clip((x - 0.0135) / 0.042, 0, 1)
    up = 0.9 * (1 - t) ** 1.5 - 0.35 * t
    mid = 0.7485 + 0.0062 * np.sin(t * 2.35)
    up = up - (c[:, 2] - mid) * 90
    return unit(np.stack([np.sign(c[:, 0]) * np.ones(len(c)), 0.35 * np.ones(len(c)), up], 1))


def paint_skin(h, S, full, ao, cfg, size=2048):
    """Returns linear base colour, tangent normal, ORM and the bruise mask for the skin atlas.

    full: the whole body part (all faces), ao: per vertex openness for full.
    """
    seed = cfg.get('seed', 1)
    rng = np.random.default_rng(seed)
    # Hands, feet and whatever else the kit hides get no texels.
    keep = h.used[full.src]
    T = paint.Texels(full.v, full.t[keep], S.uvt[keep], size)
    P = T if S.uvt is S.photo else paint.Texels(full.v, full.t[keep], S.photo[keep], 4)
    c = T.interp(h.basis[:N_BODY])
    x, y, z = c[:, 0], c[:, 1], c[:, 2]
    ax = np.abs(x)
    N = unit(T.interp(full.n)).astype(F)
    W = T.interp(h.weights[:N_BODY])
    A = T.interp(ao)
    outer = S.outer[keep][T.tri]
    uv = T.corner(P.uvt)
    head = smoothstep(W[:, BI['head']] + W[:, BI['neck_01']], 0.3, 0.7)
    headonly = smoothstep(z, 0.585, 0.62)
    face = smoothstep(-y, 0.075, 0.105) * smoothstep(z, 0.60, 0.63) * outer
    armw = sum(W[:, BI[f'{b}_{s}']] for b in ('upperarm', 'lowerarm', 'hand') for s in 'lr')
    fore = sum(W[:, BI[f'lowerarm_{s}']] for s in 'lr')
    leg = sum(W[:, BI[f'{b}_{s}']] for b in ('thigh', 'calf') for s in 'lr')
    shoulder = np.exp(-((ax - 0.185) / 0.06) ** 2 - ((z - 0.545) / 0.05) ** 2)

    # Photo base, normalized to the wanted tone.
    b = 0
    for name, k in cfg['base'].items():
        img = paint.to_linear(paint.load_image(skin_file(name))[..., :3])
        b = b + k * paint.sample(img, uv)
    lips = np.zeros(N_BODY)
    lips[[i for i in h.group_ids['lips'] if i < N_BODY]] = 1
    lip = smoothstep(T.interp(lips), 0.60, 0.98) * outer
    ref = (face > 0.9) & (z < 0.79) & (z > 0.70) & (lip < 0.1) & (ax < 0.05)
    tref = (z < 0.5) & (z > 0.25) & (armw < 0.3) & (y < 0)
    if not ref.any():
        ref = tref = np.ones(T.n, bool)
    m_face, m_body = np.median(b[ref], 0), np.median(b[tref], 0)
    ratio = b / mix(np.tile(m_body, (len(b), 1)), np.tile(m_face, (len(b), 1)), head)
    ratio = np.clip(ratio, 0.05, 3.0) ** cfg.get('contrast', 1.0)
    lum = ratio.mean(1)
    # Painted hair in the base textures goes; ours replaces it.
    sf = scalp_field(c, recede=cfg.get('recede', 0), temple=cfg.get('temple', 0))
    skull = smoothstep(z, 0.735, 0.775) * smoothstep(sf, -0.022, -0.004) + smoothstep(y, -0.05, -0.03) * smoothstep(z, 0.62, 0.66) * smoothstep(np.hypot(y + 0.05, z - 0.712), 0.030, 0.040)
    skull = np.clip(skull, 0, 1) * outer * headonly
    ratio = mix(ratio, np.ones(3, F), skull * 0.92)
    tone = srgb(cfg['tone'])
    col = ratio * tone

    # Living colour: blood in cheeks, nose, ears, shoulders, elbows; cooler jaw; sun on face and forearms.
    red = srgb(cfg.get('flush', '#c8503c'))
    big = noise(c, 14, seed, 3)
    fine = noise(c, 70, seed + 5, 2)
    ear = np.exp(-((ax - 0.078) / 0.012) ** 2 - ((z - 0.712) / 0.03) ** 2 - ((y + 0.05) / 0.025) ** 2)
    blood = 0.55 * np.exp(-((ax - 0.045) / 0.020) ** 2 - ((z - 0.700) / 0.017) ** 2) * face
    blood += 0.55 * np.exp(-(x / 0.018) ** 2 - ((z - 0.700) / 0.017) ** 2) * smoothstep(-y, 0.145, 0.16)
    blood += 0.75 * ear + 0.30 * shoulder + 0.18 * np.exp(-((z - 0.50) / 0.05) ** 2) * (y < -0.02) * (ax < 0.1)
    J = joints(h)
    for s in 'lr':
        blood += 0.55 * np.exp(-(np.linalg.norm(c - J[f'elbow_{s}'] - [0, 0.03, 0], axis=1) / 0.035) ** 2)
        blood += 0.45 * np.exp(-(np.linalg.norm(c - J[f'knee_{s}'] + [0, 0.05, 0], axis=1) / 0.05) ** 2)
    blood = np.clip(blood * (1 + 0.5 * big) + 0.06 * big + 0.05 * fine, 0, 1) * cfg.get('redness', 0.35)
    col = mix(col, col * 0.35 + red * 0.65 * lum[:, None], np.clip(blood, 0, 0.8))
    sun = cfg.get('tan', 0.0) * np.clip(headonly * 0.9 + fore + 0.55 * armw + 0.5 * np.exp(-((z - 0.55) / 0.05) ** 2) * (ax < 0.12), 0, 1)
    if 'tank_tan' in cfg:
        # Pale where a vest usually sits.
        vest = smoothstep(0.545 - 0.9 * np.maximum(ax - 0.075, 0) - 0.55 * np.maximum(0.05 - ax, 0) * (y < 0) - z, -0.004, 0.004) * (armw < 0.4)
        sun = np.clip(cfg['tank_tan'] * (1 - vest), 0, 1)
    col = mix(col, col * srgb(cfg.get('tan_color', '#c9875c')) * 2.2, np.clip(sun, 0, 1) * 0.6)
    col *= (1 + 0.05 * big + 0.03 * fine)[:, None]
    # Skin is never one hue: olive and pink patches, and a fine grain of both.
    hue = noise(c, 38, seed + 21, 3)
    grit = noise(c, 330, seed + 22, 2)
    mott = cfg.get('mottle', 1.0)
    col *= 1 + mott * (0.075 * hue[:, None] * np.array([0.35, -0.75, -0.55], F) + 0.055 * grit[:, None] * np.array([0.6, 1.0, 1.0], F))

    # Around the eyes: thin darker skin; lids; waterline.
    eye = np.hypot((ax - 0.0325) / 0.024, (z - 0.728) / 0.0125) * 1.0
    socket = np.exp(-eye ** 2 * 1.1) * face
    col = mix(col, col * srgb(cfg.get('socket', '#b07a74')) * 1.35, socket * cfg.get('eye_shadow', 0.55))
    lipc = srgb(cfg.get('lips', '#a5564c'))
    col = mix(col, lipc * (0.55 + 0.45 * np.clip(lum, 0.5, 1.4))[:, None], lip * cfg.get('lip_amount', 0.75))
    nip = np.zeros(N_BODY)
    nip[[i for i in h.group_ids['nipple'] if i < N_BODY]] = 1
    nipm = smoothstep(T.interp(nip), 0.2, 0.7)
    col = mix(col, srgb(cfg.get('nipple', '#8a4a3c')), nipm * 0.75)

    H = np.zeros(T.n, F)
    rough = np.full(T.n, 0.56, F)

    # Freckles and moles: soft discs of random size.
    fr = cfg.get('freckles', 0)
    if fr:
        def ffield(p):
            pax = np.abs(p[:, 0])
            f = np.exp(-((p[:, 2] - 0.712) / 0.024) ** 2) * (p[:, 1] < -0.09) * 1.0
            f += 0.35 * (p[:, 2] > 0.62) * (p[:, 1] < -0.06)
            f += np.exp(-((pax - 0.19) / 0.09) ** 2 - ((p[:, 2] - 0.54) / 0.07) ** 2) * 0.9
            f += 0.30 * smoothstep(pax, 0.20, 0.26) * (p[:, 2] > 0.2)
            f += 0.30 * smoothstep(p[:, 2], 0.34, 0.50) * (p[:, 2] < 0.6)
            return np.clip(f, 0, 1)
        img = np.zeros(size * size, F)
        for r, n in ((0.45, int(11000 * fr)), (0.75, int(5200 * fr)), (1.15, int(1100 * fr))):
            t, w, p = S.points(ffield, n * 4, rng, 1.3)
            u = S.uv_of(t, w)
            k = rng.uniform(0.35, 1, len(u))
            img += paint.discs(size, u, np.full(len(u), r * 1.3 * size / 2048), k * 0.42)
        f = np.clip(img[T.flat], 0, 1)
        col = mix(col, col * srgb(cfg.get('freckle_color', '#b3683d')) * 1.05, f * 0.60)
    for (px, py, pz, r) in cfg.get('moles', []):
        p = S.snap([(px, py, pz)])[0]
        m = smoothstep(-np.linalg.norm(c - p, axis=1), -r * 1.25, -r * 0.7)
        col = mix(col, srgb('#4a2c20'), m * 0.75)
        H += m * r * 0.35

    # Veins: raised, a touch blue.
    vk = cfg.get('veins', 0)
    if vk:
        d = np.full(T.n, 9.0, F)
        for s in 'lr':
            sx = 1 if s == 'l' else -1
            for a, bb, part, n in (('shoulder', 'elbow', W[:, BI[f'upperarm_{s}']], 3), ('elbow', 'hand', W[:, BI[f'lowerarm_{s}']], 7)):
                m = part > 0.25
                pts3 = c[m]
                best = np.full(len(pts3), 9.0)
                for i in range(n):
                    th = rng.uniform(-1.5, 1.5) if part is not None else 0
                    s0, s1 = (0.35, 1.0) if a == 'shoulder' else (rng.uniform(0.0, 0.35), 1.0)
                    path = []
                    for u in np.linspace(s0, s1, 12):
                        th += rng.normal(0, 0.16)
                        q = S.limb(J[f'{a}_{s}'], J[f'{bb}_{s}'], u, th, np.array([sx * 0.3, -0.75, 0.55]))
                        if q is not None:
                            path.append(q)
                    if len(path) > 3:
                        from .sdf import polyline, spline
                        best = np.minimum(best, polyline(pts3, spline(path, 30))[0])
                d[m] = np.minimum(d[m], best)
        ridge = np.exp(-(d / 0.0023) ** 2)
        H += ridge * 0.00075 * vk
        col = mix(col, col * np.array([0.80, 0.92, 1.03], F), ridge * 0.45 * min(vk, 1))

    # Scars: pale shiny lines with a soft edge, or a dark fresh cut.
    for sc in cfg.get('scars', []):
        pts = S.snap(sc['pts'])
        near = np.linalg.norm(c - pts.mean(0), axis=1) < 0.05 + np.ptp(pts, 0).max()
        dd = np.full(T.n, 1.0, F)
        dd[near] = paint.poly_dist(c[near] + 0.0006 * noise(c[near], 300, 3)[:, None], pts)[0]
        r = sc.get('r', 0.0011)
        m = np.exp(-(dd / r) ** 2)
        halo = np.exp(-(dd / (r * 3.2)) ** 2)
        col = mix(col, srgb(sc.get('color', '#e0b09a')) * (0.6 + 0.4 * tone.mean() / 0.45), m * sc.get('k', 0.7))
        col = mix(col, col * np.array([1.08, 0.88, 0.86], F), halo * 0.4)
        H += (-0.0005 * m + 0.00022 * halo) * sc.get('depth', 1)
        rough = mix(rough, 0.36, m * 0.6)
        if 'brow' in sc:
            h.brow_gaps = getattr(h, 'brow_gaps', []) + [(pts, r * 1.6)]

    # Tattoos go under the hair but over the skin colour.
    for tat in cfg.get('tattoos', []):
        ink, k = tat(h, S, J, c, W, rng)
        col = mix(col, ink, np.clip(k, 0, 1) * 0.86)

    # Hair in the skin: scalp, beard shadow, brows, body.
    for spec in cfg.get('hair_paint', []):
        field = spec['field']
        t, w, p = S.points(field, int(spec['count']), rng, spec.get('power', 1.0))
        if not len(t):
            continue
        ln = spec['length'] * rng.uniform(0.6, 1.25, len(t))
        dirs = spec['flow'](p) + rng.normal(0, spec.get('mess', 0.25), (len(p), 3))
        wgt = rng.uniform(0.5, 1, len(t)) * spec.get('weight', 0.5)
        bend = spec.get('bend', 0) * rng.normal(0, 1, len(t))
        hc = srgb(spec['color'])
        und = np.clip(field(c), 0, 1) * outer
        shade = spec.get('shade', 0.3)
        col = mix(col, hc * 1.25 + col * 0.10, und * shade)
        rough = mix(rough, 0.80, und * shade * 0.8)
        # Three passes from deep to lit, so hairs read against each other and not only against skin.
        tones = spec.get('tones', (0.45, 1.0, 1.7))
        for i, k in enumerate(tones):
            m = np.arange(len(t)) % len(tones) == i
            img = S.strokes(np.zeros(size * size, F), size, t[m], w[m], dirs[m], ln[m], wgt[m], bend[m])
            on = np.nonzero(img[T.flat] > 0.02)[0]
            cov = 1 - np.exp(-img[T.flat[on]] * 1.25)
            col[on] = mix(col[on], np.clip(hc * k, 0, 1), cov * spec.get('cover', 0.85))
            H[on] += cov * spec.get('relief', 0.00012) * (0.5 + 0.5 * i)
            rough[on] = mix(rough[on], 0.62, cov * 0.6)

    for fn in cfg.get('custom', []):
        col, H, rough = fn(h, S, J, c, W, col, H, rough, rng)

    # Cavities from the ambient occlusion, warm rather than black.
    occ = np.clip(A, 0, 1)
    dark = np.clip(1 - occ, 0, 1) ** 1.3
    col = col * mix(np.ones((T.n, 3), F), np.clip(np.array([0.62, 0.40, 0.36], F), 0, 1), np.clip(dark * 0.75, 0, 1))
    inside = ~outer
    col[inside] = col[inside] * 0 + srgb('#5a1f1d') * (0.10 + 0.90 * smoothstep(-y[inside], 0.105, 0.150))[:, None]
    rough[inside] = 0.75

    # Relief: skin grain, photo detail, muscles, wrinkles.
    d1, d2, _ = paint.cells_tile(512, 46, 4)
    grain = np.clip(d2 - d1, 0, 0.6)
    g1 = paint.tile(grain[..., None], uv * 11.0)[:, 0]
    g2 = paint.tile(grain[..., None], uv[:, ::-1] * 6.3 + 0.3)[:, 0]
    pk = cfg.get('pores', 1.0)
    H += (0.00017 * g1 * (0.6 + 0.9 * face) + 0.00010 * g2) * pk
    # Open pores on nose, cheeks and forehead: pits that also darken.
    p1, _, pid = paint.cells_tile(512, 64, 12)
    pit = np.clip(1 - p1 * 3.4, 0, 1) * (pid > 0.35)
    pit = paint.tile(pit[..., None], uv * 9.0)[:, 0]
    zone = face * np.clip(np.exp(-(x / 0.03) ** 2 - ((z - 0.705) / 0.03) ** 2) + 0.75 * np.exp(-((ax - 0.036) / 0.018) ** 2 - ((z - 0.703) / 0.018) ** 2) + 0.45 * np.exp(-((z - 0.78) / 0.02) ** 2), 0, 1) * (1 - lip)
    H -= pit * zone * 0.00022 * pk
    col = col * (1 - 0.22 * pit * zone * pk)[:, None]
    lumimg = T.image(lum, pad=4)
    hp = lumimg - paint.blur(lumimg, 5)
    H += np.clip(hp.ravel()[T.flat], -0.25, 0.25) * 0.0016 * cfg.get('photo_relief', 1.0) * (1 - 0.7 * skull) * outer
    H += -lip * 0.0002 * np.abs(np.sin(x * 2600 + 3 * noise(c, 200, 9)))
    for wr in cfg.get('wrinkles', []):
        pts = S.snap(wr['pts'])
        near = np.linalg.norm(c - pts.mean(0), axis=1) < 0.02 + np.ptp(pts, 0).max()
        dd = np.full(T.n, 1.0, F)
        dd[near] = paint.poly_dist(c[near], pts)[0]
        k = np.exp(-(dd / wr.get('r', 0.0011)) ** 2)
        H -= k * wr.get('depth', 0.0007)
        H += np.exp(-((dd - wr.get('r', 0.0011) * 2.2) / (wr.get('r', 0.0011) * 1.4)) ** 2) * wr.get('depth', 0.0007) * 0.35
        col = mix(col, col * np.array([0.72, 0.58, 0.54], F), k * 0.6)

    # Sweat: glossy patches, beads on brow, chest and shoulders, a few runs.
    sweat = cfg.get('sweat', 0.6)
    wet = np.clip(0.5 + 0.55 * noise(c, 26, seed + 11, 3), 0, 1)
    oily = np.exp(-(x / 0.035) ** 2 - ((z - 0.785) / 0.02) ** 2) * face + np.exp(-(x / 0.012) ** 2 - ((z - 0.72) / 0.03) ** 2) * face \
        + 0.8 * np.exp(-((ax - 0.045) / 0.016) ** 2 - ((z - 0.715) / 0.012) ** 2) * face + 0.8 * shoulder + 0.5 * np.exp(-((z - 0.47) / 0.07) ** 2) * (armw < 0.4) * (y < 0)
    rough -= sweat * (0.10 * wet + 0.13 * np.clip(oily, 0, 1))
    rough += 0.05 * fine - 0.10 * (g1 - 0.25) + 0.07 * hue + 0.10 * pit * zone
    rough += 0.10 * np.exp(-((ax - 0.030) / 0.02) ** 2 - ((z - 0.716) / 0.008) ** 2) * face + 0.08 * smoothstep(-z, -0.66, -0.62) * face
    if sweat > 0:
        def bead_field(p):
            pax = np.abs(p[:, 0])
            f = 0.9 * np.exp(-((p[:, 2] - 0.782) / 0.022) ** 2) * (p[:, 1] < -0.10) + 0.35 * (p[:, 2] > 0.63) * (p[:, 1] < -0.07)
            f += 0.6 * np.exp(-((p[:, 2] - 0.53) / 0.06) ** 2) + 0.3 * np.exp(-((p[:, 2] - 0.42) / 0.08) ** 2) * (p[:, 1] < 0)
            return np.clip(f, 0, 1)
        t, w, p = S.points(bead_field, int(5200 * sweat), rng)
        u = S.uv_of(t, w)
        big_ = rng.random(len(u)) ** 3
        img = paint.discs(size, u, (0.5 + 1.5 * big_) * size / 2048, 0.35 + 0.3 * big_, 7)
        beads = np.clip(img[T.flat], 0, 1) * (1 - lip)
        H += beads * 0.00028
        rough = mix(rough, 0.16, beads * 0.8)
    rough = mix(rough, 0.40, lip * 0.7)
    rough = np.clip(rough, 0.12, 0.95)

    # Muscle relief from the CC0 normal map that ships in the skins pack (same UV layout).
    nk = cfg.get('muscle', 0.8)
    nrm = paint.load_image(PACKS + '/skins02/skins/mindfront_aksel_skin/Aksel_Skin_NRM.png')[..., :3]
    nrm2 = paint.load_image(PACKS + '/skins02/skins/mindfront_skin_male_african_middleage/skin_male_african_middleage_NRM.png')[..., :3]
    a1 = paint.sample(nrm, uv) * 2 - 1
    a2 = paint.sample(nrm2, uv) * 2 - 1
    a = mix(a1, a2, np.clip(head + (1 - cfg.get('ripped', 0.6)) * (1 - head), 0, 1))
    slope = a[:, :2] / np.maximum(a[:, 2:], 0.3) * mix(nk, 0.35, head)[:, None] * outer[:, None]
    Tn, Bn = P.gu[T.tri], P.gv[T.tri]
    Tn = unit(Tn - N * (N * Tn).sum(1, keepdims=True))
    Bn = unit(Bn - N * (N * Bn).sum(1, keepdims=True))
    H_scaled = H * cfg.get('relief', 1.0)
    n = unit(N + Tn * slope[:, :1] + Bn * slope[:, 1:] - T.height_grad(H_scaled))
    normal = T.tangent_normal(N, n)
    if cfg.get('muscle_shade', 0.5):
        # A little of the relief also goes into colour, so muscles read in flat light.
        up = (slope * np.array([0.0, 1.0])).sum(1)
        col *= (1 + np.clip(up, -0.6, 0.6) * 0.0)[:, None]

    occ = np.where(inside, 0.25, occ)
    orm = np.stack([0.35 + 0.65 * occ, rough, np.zeros(T.n, F)], 1)
    base_img = T.image(np.clip(col, 0.002, 1), pad=12, fill=tone)
    nrm_img = T.image(normal, pad=12, fill=(0.5, 0.5, 1.0))
    orm_img = T.image(orm, pad=12, fill=(1, 0.6, 0))
    if S.uvt is S.photo:
        paint_eyes(base_img, nrm_img, orm_img, h, cfg, size)
        paint_teeth(base_img, nrm_img, orm_img, cfg, size)
    # Where a swollen eye darkens; stored inverted in the alpha channel, never fully clear.
    bruise = np.exp(-((ax - 0.041) / 0.021) ** 2 - ((z - 0.724) / 0.020) ** 2) * face * (0.75 + 0.35 * noise(c, 60, 5, 2))
    bruise = np.maximum(bruise, 0.7 * np.exp(-((ax - 0.050) / 0.015) ** 2 - ((z - 0.703) / 0.012) ** 2) * face)
    alpha = T.image(1 - 0.74 * np.clip(bruise, 0, 1), fill=1.0)
    if S.uvt is S.photo:
        alpha[int(EYE_UV[1] * size) - 2:, int(TEETH_UV[0] * size) - 2:] = 1
    return base_img, nrm_img, orm_img, alpha


def paint_eyes(base, nrm, orm, h, cfg, size):
    u0, v0, s = EYE_UV
    x0, y0, n = int(u0 * size), int(v0 * size), int(s * size)
    yy, xx = np.meshgrid(np.arange(n), np.arange(n), indexing='ij')
    px, py = (xx + 0.5) / n * 2 - 1, (yy + 0.5) / n * 2 - 1
    r = np.hypot(px, py) * 3.0
    ang = np.arctan2(py, px)
    p = np.stack([np.cos(ang) * 3, np.sin(ang) * 3, r * 0.9], -1).reshape(-1, 3)
    q = np.stack([px, py, np.zeros_like(px)], -1).reshape(-1, 3)
    fib = noise(p, 5.0, 2, 3).reshape(n, n)
    fib2 = noise(np.stack([np.cos(ang) * 9, np.sin(ang) * 9, r * 0.5], -1).reshape(-1, 3), 4.0, 7, 2).reshape(n, n)
    e = cfg.get('eyes', {})
    outer_c, inner_c = srgb(e.get('iris', '#4a2c18')), srgb(e.get('inner', '#7a4a24'))
    scl = np.tile(srgb(e.get('sclera', '#d6c9be')), (n, n, 1))
    vein = np.abs(noise(q, 6.0, 5, 3).reshape(n, n))
    vm = np.exp(-(vein / 0.018) ** 2) * smoothstep(r, 1.15, 2.4)
    scl = scl * (1 - 0.0 * r[..., None])
    scl = scl * (1 - (vm * e.get('red', 0.35))[..., None] * (1 - srgb('#c04a3c')))
    scl = scl * (1 - smoothstep(r, 1.5, 3.0)[..., None] * (1 - srgb('#dba08c')) * 0.75)
    # Iris: fibres, light collarette, dark limbus.
    t = smoothstep(r, 0.42, 0.95)[..., None]
    ir = inner_c * (1 - t) + outer_c * t
    ir = ir * (1 + 0.75 * fib + 0.45 * fib2)[..., None]
    ir = ir * (1 - 0.72 * smoothstep(r, 0.80, 1.0))[..., None]
    k = smoothstep(r, 0.96, 1.07)[..., None]
    c = np.clip(ir, 0.003, 1) * (1 - k) + scl * k
    pup = smoothstep(r, 0.36, 0.42)[..., None]
    c = c * pup + 0.0025 * (1 - pup)
    # Shadow of the upper lid and lashes, and a soft bounce in the lower half of the iris.
    shade = 1 - 0.62 * smoothstep(py * 3, 0.15, 1.35)
    shade = shade * (1 - 0.50 * smoothstep(np.abs(px) * 3, 1.0, 2.1))
    c = c * shade[..., None]
    c = c + (np.exp(-((py * 3 + 0.55) / 0.32) ** 2 - (px * 3 / 0.55) ** 2) * (r < 0.95) * 0.35)[..., None] * inner_c
    glint = np.exp(-(((px * 3 + 0.30) / 0.13) ** 2 + ((py * 3 - 0.36) / 0.13) ** 2))
    c = c + (glint * 0.55)[..., None]
    base[y0:y0 + n, x0:x0 + n] = c
    nrm[y0:y0 + n, x0:x0 + n] = (0.5, 0.5, 1)
    orm[y0:y0 + n, x0:x0 + n] = np.stack([shade * 0.9, np.where(r < 1.2, 0.05, 0.16), np.zeros_like(r)], -1)


def paint_teeth(base, nrm, orm, cfg, size):
    u0, v0, su, sv = TEETH_UV
    x0, y0, w, hh = int(u0 * size), int(v0 * size), int(su * size), int(sv * size)
    yy, xx = np.meshgrid(np.arange(hh), np.arange(w), indexing='ij')
    u, v = (xx + 0.5) / w, (yy + 0.5) / hh
    g = cfg.get('mouthguard')
    upper = v < 0.5
    zr = np.where(upper, (v - 0.02) / 0.46, (v - 0.52) / 0.46)
    a = (u - 0.5) * 2
    # Teeth narrow toward the back of the arch.
    pos = np.sign(a) * np.abs(a) ** 0.85 * 7.5
    f = pos - np.floor(pos)
    gap = np.exp(-(np.minimum(f, 1 - f) / 0.055) ** 2)
    gumline = np.where(upper, 0.80 + 0.035 * np.cos(f * 2 * math.pi), 0.20 - 0.035 * np.cos(f * 2 * math.pi))
    gum = np.where(upper, zr > gumline, zr < gumline)
    enamel = srgb(cfg.get('teeth', '#d9ccb0'))
    c = enamel * (1 - 0.72 * gap)[..., None] * (0.85 + 0.15 * np.cos(a * 1.4))[..., None]
    c = np.where(gum[..., None], srgb('#9c4440'), c)
    for miss in cfg.get('missing_teeth', []):
        hole = (np.floor(pos) == miss) & ~gum & ~upper
        c = np.where(hole[..., None], srgb('#2a0d0c'), c)
    rough = np.where(gum, 0.3, 0.14)
    if g:
        gc = srgb(g['color'])
        shine = 1 - 0.35 * gap
        m = gc * shine[..., None]
        if 'stripe' in g:
            m = np.where((np.abs(zr - 0.45) < 0.16)[..., None], srgb(g['stripe']), m)
        c = np.where(upper[..., None], m, c)
        rough = np.where(upper, 0.22, rough)
    base[y0:y0 + hh, x0:x0 + w] = c
    nrm[y0:y0 + hh, x0:x0 + w] = (0.5, 0.5, 1)
    orm[y0:y0 + hh, x0:x0 + w] = np.stack([np.full_like(u, 0.75), rough, np.zeros_like(u)], -1)
