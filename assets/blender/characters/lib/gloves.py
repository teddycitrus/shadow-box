"""Boxing gloves as a distance field. Frame: y along the forearm, z out of the back of the hand, x to the thumb,
origin at the wrist joint. The left glove is modelled, the right one is its mirror image."""
import math
import numpy as np
from . import paint, sdf, solid
from .core import smoothstep, unit
from .glb import Part
from .paint import F, mix, noise, srgb

# y, z, padding radius, half width of the flat core, x shift
PAD = [(-0.018, 0.005, 0.034, 0.010, 0.0), (0.020, 0.013, 0.040, 0.016, 0.0), (0.060, 0.018, 0.0465, 0.021, -0.001), (0.094, 0.009, 0.0495, 0.0225, -0.002),
       (0.110, -0.016, 0.0465, 0.0225, -0.002), (0.097, -0.037, 0.037, 0.021, -0.002), (0.070, -0.043, 0.028, 0.019, -0.002)]
THUMB = [(0.026, -0.012, -0.010, 0.026), (0.050, 0.020, -0.019, 0.0265), (0.0615, 0.055, -0.029, 0.0255), (0.0585, 0.086, -0.040, 0.0235), (0.049, 0.103, -0.047, 0.0205)]


class Glove:
    def __init__(self, d):
        self.d = d
        k = d.get('scale', 1.0)
        self.k = k
        self.end = -d.get('cuff', 0.112)
        # Drawn here because the painter runs on worker threads, where Blender must not be touched.
        self.patch = solid.text_mask(d['patch'], solid.FONT, 96) if d.get('patch') else None
        pad = sdf.spline(np.array(PAD), 15)
        fat = d.get('fat', 1.0)
        pad[:, 2] *= fat
        self.pad = pad
        self.th = sdf.spline(np.array(THUMB), 9).astype(F)
        self.pad = pad.astype(F)
        self.fine = sdf.spline(np.array(PAD), 60).astype(F)
        self.fine[:, 2] *= fat
        self.th_fine = sdf.spline(np.array(THUMB), 32).astype(F)
        self.cr = np.array(d.get('cuff_r', [(0.02, 0.0385), (-0.010, 0.0385), (-0.030, 0.0400), (-0.055, 0.0435), (-0.085, 0.0480), (-0.118, 0.0520), (-0.16, 0.0555)]))[::-1]

    def padding(self, p, path=None):
        """Distance to the main pad and the signed distance across its side seam."""
        x, yz = p[:, 0], p[:, 1:]
        best = np.full(len(p), 9, F)
        seam = np.zeros(len(p), F)
        core = np.zeros(len(p), F)
        near = np.full(len(p), 9, F)
        # Padding domes across its width; without this the knuckle face reflects like a flat board.
        dome = 0.0050 * np.cos(np.clip(np.abs(x) / 0.062, 0, 1) * (math.pi / 2)) - 0.0022
        P = self.pad if path is None else path
        for a, b in zip(P[:-1], P[1:]):
            ab = b[:2] - a[:2]
            t = np.clip(((yz - a[:2]) @ ab) / (ab @ ab), 0, 1)
            c = a + t[:, None] * (b - a)
            e = yz - c[:, :2]
            dyz = np.hypot(e[:, 0], e[:, 1])
            dx = np.maximum(np.abs(x - c[:, 4]) - c[:, 3], 0)
            d = np.hypot(dx, dyz) - c[:, 2] - dome
            nr = np.array([-ab[1], ab[0]]) / np.linalg.norm(ab)
            raw = d
            m = raw < near
            near = np.minimum(near, raw)
            seam = np.where(m, e @ nr, seam)
            core = np.where(m, dx, core)
            best = sdf.smin(best, d, 0.004)
        return best, seam, core

    def thumb(self, p, path=None):
        best = np.full(len(p), 9, F)
        seam = np.zeros(len(p), F)
        up = unit(np.array([-0.35, 0.10, 1.0])).astype(F)
        T = self.th if path is None else path
        for a, b in zip(T[:-1], T[1:]):
            ab = b[:3] - a[:3]
            t = np.clip(((p - a[:3]) @ ab) / (ab @ ab), 0, 1)
            e = p - a[:3] - t[:, None] * ab
            d = sdf.length(e) - (a[3] + t * (b[3] - a[3]))
            m = d < best
            y = unit(ab)
            u = unit(up - y * (up @ y)).astype(F)
            seam = np.where(m, e @ u, seam)
            best = np.minimum(best, d)
        return best, seam

    def radius(self, y):
        return np.interp(y, self.cr[:, 0], self.cr[:, 1]) * self.d.get('cuff_scale', 1.0)

    def cuff(self, p):
        R = self.radius(p[:, 1])
        r = np.hypot(p[:, 0], p[:, 2] / 0.90)
        d = (r - R) * 0.95
        d = sdf.smax(d, p[:, 1] - 0.03, 0.02)
        d = sdf.smax(d, self.end - p[:, 1], 0.006)
        # Rolled binding at the opening.
        d = sdf.smin(d, np.hypot(r - R + 0.0025, p[:, 1] - self.end - 0.0055) - self.d.get('bead', 0.0050), 0.003)
        hole = np.maximum(r - R + 0.0085, p[:, 1] - (self.end + 0.035))
        return sdf.smax(d, -hole, 0.003)

    def f(self, p):
        p = np.asarray(p, F) / F(self.k)
        pad, _, _ = self.padding(p)
        palm = sdf.rbox(p, (0.0, 0.020, -0.012), (0.037, 0.045, 0.030), 0.022)
        body = sdf.smin(pad, palm, 0.012)
        th, _ = self.thumb(p)
        cuff = self.cuff(p)
        d = sdf.smin(body, cuff, 0.022)
        d = sdf.smin(d, th, 0.0065)
        # Padding is never perfectly even.
        d = d + 0.0007 * np.sin(p[:, 0] * 95 + 1.3) * np.sin(p[:, 1] * 80) + 0.0005 * np.sin(p[:, 2] * 120 + p[:, 1] * 60)
        return d * self.k

    def detail(self, q, n):
        g = self.d
        p = q / self.k
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        pad, s1, core = self.padding(p, self.fine)
        th, s2 = self.thumb(p, self.th_fine)
        cu = self.cuff(p)
        on_th = th < np.minimum(pad, cu) - 0.0005
        on_cuff = ~on_th & (y < -0.016 + 0.1 * np.abs(z))
        on_pad = ~on_th & ~on_cuff
        palm = on_pad & (n[:, 2] < -0.35) & (y < 0.062)
        ang = np.arctan2(x, z)
        R = self.radius(y)
        arc = ang * R
        N = len(p)
        h = np.zeros(N)
        leather = srgb(g.get('leather', '#ece9e6'))
        col = np.tile(leather, (N, 1)).astype(F)
        mask = np.ones(N, F)
        rough = np.full(N, g.get('gloss', 0.36), F)
        accent = srgb(g['accent'])
        trim = srgb(g['trim'])

        def paint_in(m, c, tint=0.0, r=None):
            nonlocal col, mask, rough
            m = np.clip(m, 0, 1)
            col = mix(col, np.broadcast_to(c, col.shape), m)
            mask = mix(mask, tint, m)
            if r is not None:
                rough = mix(rough, r, m)

        # Panels in the second colour.
        for name in g.get('panels', ()):
            m = {'thumb': on_th & (s2 > 0), 'thumb_all': on_th, 'palm': palm | (on_pad & (s1 < 0) & (y < 0.075)), 'cuff': on_cuff,
                 'inner': on_pad & (s1 < 0), 'knuckle': on_pad & (s1 > 0) & (y > 0.05) & (np.abs(x) < 0.030 + 0.25 * (y - 0.05)) & (np.abs(x) > 0.021 + 0.25 * (y - 0.05)),
                 'side': on_pad & (np.abs(x) > 0.045) & (y > -0.02) & (y < 0.055)}[name]
            paint_in(m.astype(F), accent)

        def ridge(d, r, amt):
            """A rounded welt of half width r, with the tight folds beside it."""
            nonlocal h
            k = np.clip(1 - (d / r) ** 2, 0, 1)
            h += np.sqrt(k) * amt - 0.45 * amt * np.exp(-((np.abs(d) - r * 1.25) / (r * 0.4)) ** 2)
            return np.clip(k * 3, 0, 1)

        def stitches(d, along, off, pitch=0.0052, width=0.00055, c=None, both=True):
            nonlocal h
            e = np.abs(np.abs(d) - off) if both else np.abs(d - off)
            t = (along / pitch) % 1.0
            k = smoothstep(-e, -width * 1.7, -width * 0.5) * smoothstep(-np.abs(t - 0.5), -0.38, -0.28)
            h += k * 0.00035 - 0.00030 * np.exp(-(e / 0.0011) ** 2)
            paint_in(k * 0.95, srgb(g.get('thread', '#f1ede2')) if c is None else c, 0.0, 0.6)

        # Welts: around the pad, around the thumb, thumb root, cuff joint.
        side = on_pad & (core > 0.004)
        m = ridge(np.where(side, s1, 1.0), 0.0019, 0.0013)
        paint_in(m * side, trim, g.get('trim_tint', 0.0), 0.34)
        arc1 = y * 1.0 + z * 0.9
        stitches(np.where(side, s1, 1.0), arc1, 0.0052)
        m = ridge(np.where(on_th, s2, 1.0), 0.0017, 0.0011)
        paint_in(m * on_th, trim, g.get('trim_tint', 0.0), 0.34)
        stitches(np.where(on_th, s2, 1.0), y + 0.4 * x, 0.0045)
        root = np.abs(th - pad)
        join_y = y + 0.016 - 0.1 * np.abs(z)
        cj = np.where(on_th, 1.0, join_y)
        ridge(cj, 0.0016, 0.0006)
        stitches(cj, arc, 0.0045)
        # Panel edge across the knuckles, a shallow quilted line.
        for y0 in g.get('quilt', ()):
            dq = np.where(on_pad & (s1 > 0) & (np.abs(x) < 0.060), y - y0 - 0.25 * z, 1.0)
            h -= 0.0012 * np.exp(-(dq / 0.0022) ** 2)
            stitches(dq, x, 0.0, both=False)

        # Leather: grain, creases where it folds, dents, wear.
        d1, d2, cid = paint.cells_tile(512, 40, 9)
        grain = np.clip(d2 - d1, 0, 0.5)
        tw = np.abs(n)
        ga = paint.tile(grain[..., None], np.stack([np.where(tw[:, 2] > 0.6, x, z), y], 1) * 19)[:, 0]
        h += 0.00010 * ga
        fold = np.exp(-((z + 0.05) / 0.028) ** 2 - ((y - 0.055) / 0.035) ** 2) + 0.8 * np.exp(-((y + 0.006) / 0.018) ** 2) + 0.7 * np.exp(-(root / 0.010) ** 2) * (y < 0.05)
        cr = noise(np.stack([x * 0.35, y * 1.5, z], 1), 95, 4, 3)
        cr2 = noise(np.stack([x * 0.6, y * 1.2, z], 1), 40, 14, 2)
        crease = np.exp(-(cr / 0.10) ** 2) * np.clip(fold, 0, 1) * on_pad.astype(float) + 0.6 * np.exp(-(cr / 0.08) ** 2) * np.clip(fold, 0, 1) * on_th
        h -= crease * 0.0008 * g.get('worn', 1.0)
        h += cr2 * 0.0010 * np.clip(fold + 0.25, 0, 1) + noise(p, 22, 8, 2) * 0.0009
        col *= (1 - 0.30 * crease)[:, None]
        big = noise(p, 30, 2, 3)
        col *= (1 + 0.05 * big)[:, None]
        rough += 0.06 * big - 0.10 * (ga - 0.2)
        wear = g.get('scuff', 0.15)
        front = np.exp(-((y - 0.14) / 0.03) ** 2) + 0.7 * smoothstep(-(np.abs(s1)), -0.006, -0.001) * side + 0.5 * np.exp(-((y - 0.12) / 0.02) ** 2) * on_th
        sc = np.clip(noise(np.stack([x * 1.6, y, z], 1), 60, 21, 4) * 2.2 - 0.75 + wear + 0.55 * front * wear * 2, 0, 1) * np.clip(front + 0.2, 0, 1)
        sc = np.clip(sc * 1.2, 0, 1) * wear * 2.0
        paint_in(np.clip(sc, 0, 0.85), srgb(g.get('scuff_color', '#b8a896')), g.get('scuff_tint', 0.72), 0.60)
        h -= np.clip(sc, 0, 1) * 0.00012

        c = g.get('closure', 'laces')
        back = z < 0
        ya, yb = self.end + 0.014, 0.012
        if c in ('laces', 'tape'):
            # Slit on the palm side with a tongue, eyelets and crossed laces.
            on = back & (y > ya - 0.01) & (y < yb + 0.012) & ~on_th & (np.abs(x) < 0.034)
            w = 0.0042 + 0.0020 * np.sin((y - ya) / (yb - ya) * math.pi)
            slit = on & (np.abs(x) < w) & (y < yb + 0.004)
            paint_in(slit.astype(F), srgb(g.get('tongue', '#1b1a1c')), 0.0, 0.7)
            h -= np.where(on, smoothstep(w - np.abs(x), -0.0008, 0.0014), 0) * 0.0022 * (y < yb + 0.004)
            h += np.where(on, np.exp(-((np.abs(x) - w - 0.0028) / 0.002) ** 2), 0) * 0.0008
            stitches(np.where(on, np.abs(x) - w, 1.0), y, 0.0170, both=False)
            rows = 6
            ys = np.linspace(ya + 0.004, yb - 0.004, rows)
            ex = 0.0125
            lace = np.zeros(N)
            lh = np.zeros(N)
            along = np.zeros(N)
            xy = np.stack([x, y, 0 * x], 1)
            for i in range(rows):
                for sx in (-1, 1):
                    d = np.hypot(x - sx * ex, y - ys[i])
                    eye = on & (d < 0.0034)
                    paint_in(eye * smoothstep(-d, -0.0034, -0.0028), srgb('#8d8f94'), 0.0, 0.3)
                    h += np.where(on, np.exp(-((d - 0.0026) / 0.0007) ** 2), 0) * 0.0006
                    if i < rows - 1:
                        a, b = np.array([sx * ex, ys[i], 0]), np.array([-sx * ex, ys[i + 1], 0])
                        dd, s = sdf.polyline(xy, [a, b])
                        r = 0.0024
                        k = np.sqrt(np.clip(1 - (dd / r) ** 2, 0, 1)) * (0.0021 + 0.0009 * np.sin(s / np.linalg.norm(b - a) * math.pi) * (1 if sx > 0 else 0.35))
                        upd = k > lh
                        lh = np.where(upd, k, lh)
                        along = np.where(upd, s, along)
                        lace = np.maximum(lace, smoothstep(-dd, -r, -r * 0.8))
            for sx in (-1, 1):
                dd, s = sdf.polyline(xy, sdf.spline([(sx * ex, ys[-1], 0), (sx * 0.004, ys[-1] + 0.008, 0), (-sx * 0.012, ys[-1] + 0.006, 0), (-sx * 0.020, ys[-1] - 0.008, 0)], 14))
                k = np.sqrt(np.clip(1 - (dd / 0.0023) ** 2, 0, 1)) * 0.0022
                along = np.where(k > lh, s, along)
                lh = np.maximum(lh, k)
                lace = np.maximum(lace, smoothstep(-dd, -0.0023, -0.0019))
            lace = lace * on
            paint_in(lace, srgb(g.get('lace', '#efece4')) * 0.95, 0.0, 0.8)
            weave = np.sin(along / 0.0011 * math.pi) * 0.00008
            h = np.where(lace > 0.5, lh + weave, h)
        if c == 'tape':
            tc = srgb(g.get('tape', '#e9e4d8'))
            t0, t1 = self.end + 0.010, -0.030
            edge = noise(np.stack([arc, y * 0, z * 0], 1), 45, 3, 2) * 0.0016
            inb = smoothstep(y - t0 - edge, -0.0004, 0.0004) * smoothstep(t1 + edge - y, -0.0004, 0.0004) * (~on_th)
            wrap = (y - t0) / 0.021 + arc * 1.6 + 0.10 * np.sin(ang * 2)
            fr = wrap % 1.0
            step = np.exp(-(np.minimum(fr, 1 - fr) / 0.035) ** 2)
            rip = noise(np.stack([arc * 0.35, y * 2.2, z * 0.35], 1), 110, 6, 3)
            paint_in(inb, tc * (1 - 0.22 * step)[:, None] * (0.93 + 0.09 * rip)[:, None], g.get('tape_tint', 0.0), 0.78)
            h = np.where(inb > 0.5, 0.0009 + 0.0005 * fr + rip * 0.00045 + 0.00007 * np.sin(arc / 0.0011 * math.pi) * np.sin(y / 0.0011 * math.pi), h)
        if c == 'strap':
            y0, y1 = self.end + 0.022, -0.026
            sc_ = srgb(g.get('strap', g['accent']))
            inb = smoothstep(y - y0, -0.0004, 0.0004) * smoothstep(y1 - y, -0.0004, 0.0004) * (~on_th)
            paint_in(inb, sc_, g.get('strap_tint', 0.0), 0.5)
            e = np.minimum(y - y0, y1 - y)
            h += inb * (0.0026 - 0.0012 * np.exp(-(e / 0.0016) ** 2))
            stitches(np.where(inb > 0.5, e, 1.0), arc, 0.0040, both=False)
            # Free end of the strap on the back of the wrist.
            tip = 0.026 - 0.0035 * np.cos((y - (y0 + y1) / 2) / (y1 - y0) * math.pi)
            over = inb * smoothstep(tip - arc, -0.0005, 0.0005) * (arc > -0.05)
            h += over * 0.0024
            es = np.abs(tip - arc)
            h -= inb * np.exp(-((tip - arc + 0.0012) / 0.0011) ** 2) * 0.0012
            stitches(np.where(inb > 0.5, tip - arc, 1.0), y, 0.0040, both=False)
            stitches(np.where(inb > 0.5, tip - arc, 1.0), y, 0.0215, both=False)
            col *= (1 - 0.35 * inb * np.exp(-((tip - arc + 0.0010) / 0.0010) ** 2))[:, None]
        if g.get('patch') and c != 'tape':
            # Initials on the back of the cuff.
            tm = self.patch
            hh = 0.021
            ww = hh * tm.shape[1] / tm.shape[0]
            yc = (self.end + 0.02 - 0.026) / 2 if c == 'strap' else self.end + 0.052
            cxo = -0.004 if c == 'strap' else 0.0
            u, v = (cxo + ww / 2 - arc) / ww, (y - yc + hh / 2) / hh
            # Read from outside: letters run along the arc, upright toward the fist.
            tmm = solid.look(tm, 1 - u, v) * (z > 0)
            paint_in(tmm, srgb(g.get('patch_color', g['trim'])), 0.0, 0.42)
            h += tmm * 0.0005
        # Binding.
        bind = smoothstep(self.end + 0.0125 - y, -0.0006, 0.0006) * ~on_th
        paint_in(bind, srgb(g.get('binding', g['trim'])), g.get('trim_tint', 0.0), 0.5)
        h -= 0.0008 * np.exp(-((y - self.end - 0.0128) / 0.0009) ** 2)
        inner = (n[:, 0] * x + n[:, 2] * z < 0) & (y < self.end + 0.045) & (np.hypot(x, z / 0.90) < R - 0.0035)
        paint_in(inner.astype(F), srgb('#26201f'), 0.0, 0.9)
        rough = np.clip(rough, 0.16, 0.95)
        return dict(h=h * self.k, col=np.clip(col, 0.004, 1), mask=np.clip(mask, 0, 1), rough=rough)


def build(d, size=1024, tris=1500, step=0.0062):
    """The left glove as a part in its own frame, plus its maps."""
    g = Glove(d)
    k = g.k
    f = sdf.threaded(g.f)
    v, q = sdf.surface(f, np.array((-0.085, g.end - 0.02, -0.095)) * k, np.array((0.105, 0.175, 0.085)) * k, step * k)
    v, t = solid.decimate(v, q, tris)
    v = solid.project(f, v, 2)
    n = unit(sdf.grad(f, v, 0.0012))
    # The inside of the cuff ends a little past its rim; the forearm fills the rest.
    c = v[t].mean(1)
    fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    deep = ((fn[:, 0] * c[:, 0] + fn[:, 2] * c[:, 2] < 0) | (np.hypot(c[:, 0], c[:, 2]) / k < 0.026)) & (c[:, 1] / k > g.end + 0.020) & (c[:, 1] / k < g.end + 0.045)
    t = t[~deep]
    used, inv = np.unique(t, return_inverse=True)
    v, n, t = v[used], n[used], inv.reshape(-1, 3)
    uv = solid.unwrap(v, t)
    part = Part('Glove', 'glove', v, t, np.zeros((len(t), 3, 2)), None, n=n)
    part.uv = uv
    maps = solid.bake(part, g.f, g.detail, size)
    return part, maps


def place(part, origin, frame, mirror):
    """Moves the glove to a wrist. The frame of the right hand is already mirrored, so only the winding flips."""
    p = Part.__new__(Part)
    p.__dict__.update(part.__dict__)
    p.v = origin + part.v @ frame.T
    p.n = part.n @ frame.T
    if mirror:
        p.t = part.t[:, ::-1]
        p.uv = part.uv[:, ::-1]
    return p
