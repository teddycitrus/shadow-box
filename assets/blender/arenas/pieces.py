"""Modelled furniture that is not a scanned prop."""
import math

import numpy as np

from lib import T, rot


def chain(k, a, b, r=.011, links=None):
    """Cheap chain: alternating flat links."""
    a, b = np.array(a, float), np.array(b, float)
    L = np.linalg.norm(b - a)
    n = links or max(2, int(L / .055))
    d = (b - a) / L
    up = np.array([0, 1, 0]) if abs(d[2]) > .9 else np.array([0, 0, 1])
    s = np.cross(d, up)
    s /= np.linalg.norm(s)
    q = np.cross(d, s)
    for i in range(n):
        p0, p1 = a + (b - a) * i / n, a + (b - a) * (i + 1.12) / n
        w = (s if i % 2 else q) * r
        t = (q if i % 2 else s) * r * .3
        k.add([p0 - w - t, p0 + w - t, p0 + w + t, p0 - w + t, p1 - w - t, p1 + w - t, p1 + w + t, p1 - w + t],
              [[0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [3, 0, 4, 7]], 'paint', col='#8a8b90')


def heavy_bag(k, x, y, top, hook, L=1.15, r=.175, col='#7c1f22', tape='#a9a9a4', amp=.012, floor_strap=False):
    """Leather bag hanging from hook height, straps, chain, wrapped middle, sagging bottom."""
    with k.part('bags', 1.4, 'sway'), k.swaying((x, y, hook), amp):
        n = 18
        z0 = top - L
        prof, cols = [], []
        lumps = [k.rnd.uniform(-.006, .008) for _ in range(12)]
        zs = [0, .012, .05, .16, .30, .36, .44, .52, .60, .66, .80, .93, .985, 1]
        for i, q in enumerate(zs):
            rr = r * (1.045 - .05 * q) + lumps[i % 12]
            if q <= .012:
                rr = r * (.80 if q == 0 else .95)
            if q >= .985:
                rr = r * (.96 if q < 1 else .90)
            prof.append((rr, z0 + L * q))
        for i, (a, b) in enumerate(zip(zs, zs[1:])):
            cols.append(tape if .34 <= a < .63 and tape else col)
        k.lathe(prof, n, (x, y, 0), 'pad', caps=(True, True), cols=cols)
        for z in (top - .04, top - .16):
            k.lathe([(r * 1.0 + .003, z - .018), (r * 1.0 + .008, z), (r * 1.0 + .003, z + .018)], n, (x, y, 0), 'pad', '#1b1b1d', caps=(False, False))
        c = (x, y, top + .30)
        for i in range(4):
            a = i * math.pi / 2 + .6
            p = (x + math.cos(a) * r * .95, y + math.sin(a) * r * .95, top - .02)
            k.tube([p, (p[0] * .7 + c[0] * .3, p[1] * .7 + c[1] * .3, top + .10), c], .008, 5, 'pad', '#232325')
        k.lathe([(.018, top + .29), (.018, top + .35)], 8, (x, y, 0), 'paint', '#a4a5a8')
        chain(k, (x, y, top + .35), (x, y, hook - .02))


def beam_clamp(k, x, y, z):
    k.box((x, y, z), (.10, .16, .05), 'paint', '#3b3d42', b=.006)
    k.lathe([(.012, z - .06), (.012, z)], 6, (x, y, 0), 'paint', '#8a8b90')


def speed_bag(k, x, y, z, wall_y, col='#8c2a20'):
    """Round wooden platform on wall brackets with a teardrop bag."""
    with k.part('speed', 1.3):
        k.lathe([(.36, z), (.37, z + .008), (.37, z + .042), (.36, z + .05)], 26, (x, y, 0), 'ply', '#d8b98a', smooth=False)
        k.lathe([(.05, z - .012), (.05, z)], 10, (x, y, 0), 'paint', '#7a7b80')
        for s in (-.26, .26):
            k.box((x + s, (y + wall_y) / 2, z + .08), (.045, abs(wall_y - y) + .3, .045), 'paint', '#2e3035')
            k.tube([(x + s, wall_y - .02, z - .45), (x + s, y + .05, z + .07)], .016, 6, 'paint', '#2e3035')
            k.box((x + s, wall_y - .02, z - .16), (.07, .03, .70), 'paint', '#2e3035')
    with k.part('bags', 1.4, 'sway'), k.swaying((x, y, z - .01), .05):
        k.lathe([(.0, z - .335), (.045, z - .325), (.088, z - .285), (.102, z - .235), (.090, z - .175), (.055, z - .105), (.024, z - .05), (.012, z - .015)], 14, (x, y, 0), 'pad', col, caps=(False, False))


def double_end(k, x, y, z, floor, ceil, col='#b3221f'):
    with k.part('bags', 1.4, 'sway'), k.swaying((x, y, ceil), .010):
        k.lathe([(0, z - .13), (.07, z - .115), (.12, z - .05), (.128, z), (.12, z + .05), (.07, z + .115), (0, z + .13)], 14, (x, y, 0), 'pad', col, caps=(False, False))
        k.tube([(x, y, z + .12), (x, y, ceil)], .008, 5, 'rope', '#26262a')
        k.tube([(x, y, floor), (x, y, z - .12)], .008, 5, 'rope', '#26262a')


def glove(k, x, y, z, col, r=(0, 0, 0), s=1.0):
    """Boxing glove, knuckles down when hung (r tilts it)."""
    with k.at(T(x, y, z) @ rot(*r) @ rot(180, 0, 0)):
        prof = [(.040, .0), (.047, .02), (.046, .085), (.052, .11), (.066, .16), (.072, .21), (.064, .255), (.038, .285), (.0, .293)]
        rings = []
        for rr, h in prof:
            rings.append(np.array([(math.cos(a) * rr * s * 1.02, math.sin(a) * rr * s * .82 + (.012 if h > .15 else 0) * s, h * s) for a in (i / 12 * math.tau for i in range(12))]))
        k.loft(rings, 'pad', col, caps=(True, False))
        k.tube([(.045 * s, .0, .09 * s), (.078 * s, .012 * s, .13 * s), (.082 * s, .02 * s, .185 * s), (.066 * s, .022 * s, .225 * s)], [.022 * s, .027 * s, .025 * s, .012 * s], 8, 'pad', col)
        k.lathe([(.048 * s, .022 * s), (.050 * s, .05 * s), (.048 * s, .078 * s)], 12, (0, 0, 0), 'pad', '#e8e4d8', caps=(False, False))


def radiator(k, x, y, floor, n=12, face='x', col='#c9c4b4'):
    """Old cast iron column radiator, long side along the wall."""
    with k.at(T(x, y, floor) @ (rot(0, 0, 90) if face == 'x' else rot())):
        for i in range(n):
            u = (i - (n - 1) / 2) * .062
            for dy in (-.045, .045):
                k.tube([(u, dy, .09), (u, dy * 1.15, .16), (u, dy * 1.15, .58), (u, dy, .66)], .019, 6, 'paint', col, caps=False)
            k.box((u, 0, .665), (.05, .13, .05), 'paint', col, b=.014)
            k.box((u, 0, .10), (.05, .13, .05), 'paint', col, b=.014)
        for u in (-(n - 1) / 2 * .062, (n - 1) / 2 * .062):
            k.tube([(u, 0, .08), (u, 0, 0)], .02, 6, 'paint', col)
        u = (n - 1) / 2 * .062
        k.tube([(u, 0, .10), (u + .14, 0, .10), (u + .14, 0, 0)], .013, 6, 'paint', '#8d7a55')


def lockers(k, x, y, floor, n=5, cols=('#5e7f86',), w=.38, h=1.85, d=.45, rz=0):
    """Dented steel lockers with vents, numbers left to the imagination, one door ajar."""
    with k.at(T(x, y, floor) @ rot(0, 0, rz)):
        k.box((n * w / 2, d / 2 + .01, h / 2 + .05), (n * w, d - .02, h), 'paint', '#3b4a4d', skip='yz')
        k.box((n * w / 2, d / 2, h + .06), (n * w + .01, d + .01, .02), 'paint', cols[0])
        k.box((n * w / 2, d / 2, .03), (n * w, d - .06, .06), 'paint', '#26282a')
        for i in range(n):
            c = cols[i % len(cols)]
            ajar = i == n - 2
            with k.at(T(i * w + .008, .0, .06) @ rot(0, 0, -38 if ajar else 0)):
                k.box((w / 2 - .008, 0, h / 2), (w - .016, .018, h - .02), 'paint', c, b=.004)
                for q in range(5):
                    for z in (h - .16, .16):
                        k.box((w / 2 - .008, -.011, z + q * .026 - .05), (w * .52, .006, .008), 'paint', '#1e2526')
                k.box((w - .055, -.018, h * .54), (.022, .02, .10), 'paint', '#a9a9a6', b=.004)
            if ajar:
                k.box((i * w + w / 2, .05, h * .7), (w - .03, .01, .02), 'paint', '#1a1c1d')


def window(k, x0, x1, z0, z1, y, cols, rows, glass='em_day', frame='#2f3a38', deep=.30, open_pane=None, uv=(0, 0, 1, 1)):
    """Steel framed factory window set in a wall facing -y; caller rotates for other walls."""
    W, H = x1 - x0, z1 - z0
    with k.part('daywin', 1, 'emit'):
        k.quad((x0, y + deep * .7, z0), (x1, y + deep * .7, z0), (x1, y + deep * .7, z1), (x0, y + deep * .7, z1), glass, uv=uv)
    with k.part('winframe', 1.0):
        for i in range(cols + 1):
            t = .045 if i in (0, cols) else .022
            k.box((x0 + W * i / cols, y + deep * .62, (z0 + z1) / 2), (t, .045, H), 'paint', frame, skip='zZ')
        for j in range(rows + 1):
            t = .045 if j in (0, rows) else .022
            k.box(((x0 + x1) / 2, y + deep * .62, z0 + H * j / rows), (W, .040, t), 'paint', frame, skip='xX')
        k.box(((x0 + x1) / 2, y - .03, z0 - .035), (W + .16, deep + .10, .07), 'stone', '#b9b2a2', b=.01)


def wall_with_holes(k, x0, x1, z0, z1, y, holes, mat, deep=.30, col='#ffffff', reveal=None):
    """Wall facing -y with rectangular openings (x0, x1, z0, z1) and reveals."""
    xs = sorted({x0, x1, *(v for h in holes for v in h[:2])})
    zs = sorted({z0, z1, *(v for h in holes for v in h[2:4])})
    t = k.mats[mat].tile
    for a, b in zip(xs, xs[1:]):
        for c, d in zip(zs, zs[1:]):
            m = ((a + b) / 2, (c + d) / 2)
            if any(h[0] < m[0] < h[1] and h[2] < m[1] < h[3] for h in holes):
                continue
            k.quad((a, y, c), (b, y, c), (b, y, d), (a, y, d), mat, uv=(a / t[0], c / t[1], b / t[0], d / t[1]), col=col)
    for h in holes:
        a, b, c, d = h[:4]
        Y = y + deep
        rm = reveal or mat
        k.quad((a, Y, c), (a, y, c), (a, y, d), (a, Y, d), rm, col=col)
        k.quad((b, y, c), (b, Y, c), (b, Y, d), (b, y, d), rm, col=col)
        k.quad((a, Y, d), (a, y, d), (b, y, d), (b, Y, d), rm, col=col)
        k.quad((a, y, c), (a, Y, c), (b, Y, c), (b, y, c), rm, col=col)


def i_beam(k, a, b, h=.24, w=.13, col='#3a3f42', mat='paint'):
    """Steel I section between two points on a horizontal axis."""
    a, b = np.array(a, float), np.array(b, float)
    c, L = (a + b) / 2, np.linalg.norm(b - a)
    rz = math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
    with k.at(T(*c) @ rot(0, 0, rz)):
        k.box((0, 0, h / 2 - .01), (L, w, .02), mat, col)
        k.box((0, 0, -h / 2 + .01), (L, w, .02), mat, col)
        k.box((0, 0, 0), (L, .014, h - .04), mat, col)


def strip_light(k, x, y, z, ceil, L=1.25, rz=0, on=True):
    with k.part('striplights', .8), k.at(T(x, y, z) @ rot(0, 0, rz)):
        k.box((0, 0, .035), (L, .10, .05), 'paint', '#d9d7cd', b=.008)
        k.add([(-L / 2, -.10, -.01), (L / 2, -.10, -.01), (L / 2, -.045, .05), (-L / 2, -.045, .05), (-L / 2, .10, -.01), (L / 2, .10, -.01), (L / 2, .045, .05), (-L / 2, .045, .05)],
              [[0, 1, 2, 3], [5, 4, 7, 6], [3, 2, 1, 0], [6, 7, 4, 5]], 'paint', col='#e6e4da')
        for s in (-1, 1):
            chain(k, (s * L * .4, 0, .06), (s * L * .4, 0, ceil - z), r=.006, links=8)
    with k.part('tubes', 1, 'emit'), k.at(T(x, y, z) @ rot(0, 0, rz)):
        for s in (-.03, .03):
            k.tube([(-L / 2 + .03, s, -.006), (L / 2 - .03, s, -.006)], .013, 6, 'em_lamp', '#fff6e4' if on else '#5a5a56', caps=False)


def kettlebell(k, x, y, floor, col='#26282b', s=1.0):
    k.lathe([(.055 * s, 0), (.092 * s, .03 * s), (.105 * s, .09 * s), (.09 * s, .15 * s), (.05 * s, .185 * s)], 14, (x, y, floor), 'paint', col)
    k.tube([(x - .05 * s, y, floor + .16 * s), (x - .062 * s, y, floor + .225 * s), (x - .03 * s, y, floor + .265 * s), (x + .03 * s, y, floor + .265 * s), (x + .062 * s, y, floor + .225 * s), (x + .05 * s, y, floor + .16 * s)], .015 * s, 7, 'paint', col)


def dumbbell_rack(k, x, y, floor, rz=0):
    with k.at(T(x, y, floor) @ rot(0, 0, rz)):
        for s in (-.72, .72):
            k.tube([(s, .20, 0), (s, .10, .80), (s, -.16, 0)], .022, 6, 'paint', '#32353a')
        for j, (z, yy) in enumerate(((.30, .02), (.62, .08))):
            k.box((0, yy, z), (1.5, .16, .03), 'paint', '#3c4046', r=(14, 0, 0))
            for i in range(7):
                u = -.62 + i * .205
                r = (.062 if j else .078) - .003 * i
                k.tube([(u, yy - .13, z + .075), (u, yy - .06, z + .075)], r, 6, 'paint', '#1d1f22')
                k.tube([(u, yy + .05, z + .09), (u, yy + .12, z + .09)], r, 6, 'paint', '#1d1f22')
                k.tube([(u, yy - .06, z + .078), (u, yy + .05, z + .088)], .014, 6, 'paint', '#9b9ca0', caps=False)


def medicine_ball(k, x, y, floor, r=.15, col='#7b4b2c'):
    n = 14
    k.lathe([(math.sin(a) * r, r - math.cos(a) * r) for a in (i / 9 * math.pi for i in range(10))], n, (x, y, floor), 'pad', col, caps=(False, False))


def bench(k, x, y, floor, L=1.8, rz=0, col='#9a7650'):
    with k.at(T(x, y, floor) @ rot(0, 0, rz)):
        for q in (-.10, .10):
            k.box((0, q, .44), (L, .17, .04), 'ply', col, b=.006)
        for s in (-L * .4, L * .4):
            k.box((s, 0, .40), (.05, .36, .04), 'paint', '#2c2e32')
            for q in (-.15, .15):
                k.box((s, q, .20), (.045, .045, .40), 'paint', '#2c2e32')


def folding_chair(k, x, y, floor, rz=0, col='#1b1c20'):
    with k.at(T(x, y, floor) @ rot(0, 0, rz)):
        k.box((0, 0, .45), (.42, .40, .03), 'pad', col, b=.01)
        k.box((0, .22, .74), (.42, .025, .20), 'pad', col, r=(-8, 0, 0), b=.008)
        for s in (-.21, .21):
            k.tube([(s, .24, .86), (s, .20, .45), (s, -.20, 0)], .012, 5, 'paint', '#6c6e74')
            k.tube([(s, -.18, .44), (s, .22, 0)], .012, 5, 'paint', '#6c6e74')


def truss(k, a, b, w=.34, r=.024, bay=.55, col='#8f9298', n=6):
    """Square box truss between two points."""
    a, b = np.array(a, float), np.array(b, float)
    L = np.linalg.norm(b - a)
    d = (b - a) / L
    up = np.array([0, 0, 1.0]) if abs(d[2]) < .9 else np.array([1.0, 0, 0])
    s = np.cross(d, up)
    s /= np.linalg.norm(s)
    up = np.cross(s, d)
    C = [s * w / 2 + up * w / 2, -s * w / 2 + up * w / 2, -s * w / 2 - up * w / 2, s * w / 2 - up * w / 2]
    for c in C:
        k.tube([a + c, b + c], r, n, 'paint', col, caps=False)
    m = max(1, round(L / bay))
    for i in range(m):
        p, q = a + d * L * i / m, a + d * L * (i + 1) / m
        for j in range(4):
            c0, c1 = C[j], C[(j + 1) % 4]
            k.tube([p + (c0 if i % 2 else c1), q + (c1 if i % 2 else c0)], r * .5, 3, 'paint', col, caps=False)


def par_can(k, x, y, z, aim, col='#fff1dc', size=.13, em='em_lamp', body='#17181b'):
    """Stage lamp: housing, yoke and a bright lens. aim is a point."""
    p = np.array([x, y, z], float)
    d = np.array(aim, float) - p
    d /= np.linalg.norm(d)
    k.tube([p - d * size * 1.6, p - d * size * 1.2, p, p + d * size * 1.2], [size * .55, size * .9, size, size * 1.06], 9, 'paint', body, caps=True)
    k.tube([(x - size * 1.15, y, z), (x - size * 1.15, y, z + size * 1.7), (x + size * 1.15, y, z + size * 1.7), (x + size * 1.15, y, z)], .012, 4, 'paint', body)
    cur = k.cur
    with k.part('lamps', 1, 'emit'):
        s = np.cross(d, [0, 0, 1.0])
        s = s / np.linalg.norm(s) if np.linalg.norm(s) > .01 else np.array([1.0, 0, 0])
        u = np.cross(s, d)
        c = p + d * size * 1.21
        k.add([c + (s * math.cos(a) + u * math.sin(a)) * size * .94 for a in (i / 9 * math.tau for i in range(9))], [list(range(9))], em, col=col)
    k.cur = cur


def broadcast_camera(k, x, y, z, rz=0, tilt=0):
    """Studio camera with box lens and viewfinder on a pedestal head."""
    with k.at(T(x, y, z) @ rot(0, 0, rz) @ rot(tilt, 0, 0)):
        k.box((0, 0, 0), (.20, .42, .26), 'paint', '#2b2d31', b=.015)
        k.box((0, -.42, .01), (.24, .44, .23), 'paint', '#191a1d', b=.012)
        k.box((0, -.68, .01), (.28, .10, .26), 'paint', '#101114', b=.006)
        k.box((0, .02, .20), (.24, .16, .14), 'paint', '#1c1d20', b=.01)
        k.box((0, .30, -.02), (.16, .20, .20), 'paint', '#3a3c42', b=.01)
        for s in (-.13, .13):
            k.tube([(s, .10, -.14), (s * 1.5, .55, -.20)], .012, 5, 'paint', '#6f7177')
        k.box((0, 0, -.17), (.16, .30, .06), 'paint', '#3a3c42')
    with k.part('tally', 1, 'emit'), k.at(T(x, y, z) @ rot(0, 0, rz) @ rot(tilt, 0, 0)):
        k.box((0, -.06, .285), (.05, .03, .02), 'em_lamp', '#ff2010')


def monitor(k, x, y, z, rz=0, w=.46, h=.27, em='em_screen', uv=(.02, .52, .98, .98), stand=True, tilt=-6):
    with k.at(T(x, y, z) @ rot(0, 0, rz) @ rot(tilt, 0, 0)):
        k.box((0, .02, h / 2 + .08), (w + .03, .035, h + .03), 'paint', '#111215', b=.006)
        if stand:
            k.box((0, .04, .05), (.05, .03, .10), 'paint', '#16171a')
            k.box((0, .03, .006), (.20, .14, .012), 'paint', '#16171a')
        cur = k.cur
        with k.part('screens', 1, 'emit'):
            k.quad((-w / 2, 0, .08), (w / 2, 0, .08), (w / 2, 0, .08 + h), (-w / 2, 0, .08 + h), em, uv=uv)
        k.cur = cur


def speaker_stack(k, x, y, z, n=6, rz=0):
    """Line array hanging in a slight curve."""
    with k.at(T(x, y, z) @ rot(0, 0, rz)):
        yy, zz, a = 0, 0, 0
        for i in range(n):
            k.box((0, yy, zz), (.95, .42, .27), 'paint', '#131418', r=(a, 0, 0), b=.02)
            k.box((0, yy - .215 * math.cos(math.radians(a)), zz - .215 * math.sin(math.radians(a))), (.88, .012, .22), 'carpet', '#6a6a70', r=(a, 0, 0))
            a += 5
            zz -= .28 * math.cos(math.radians(a))
            yy += .28 * math.sin(math.radians(a))


def wall_clock(k, x, y, z, r=.19):
    """Round clock on a wall facing -y, stopped at ten past ten."""
    ring = lambda q, d: np.array([(x + math.cos(a) * q, y - d, z + math.sin(a) * q) for a in (i / 28 * math.tau for i in range(28))])
    k.loft([ring(r * 1.10, 0), ring(r * 1.12, .035), ring(r * 1.05, .052), ring(r * .98, .048), ring(r * .97, .030)], 'paint', '#2c2f33')
    k.add(ring(r * .98, .030), [list(range(28))], 'rope', col='#e9e4d4')
    for i in range(12):
        a = i / 12 * math.tau
        L = .028 if i % 3 == 0 else .016
        q = r * .88 - L / 2
        k.box((x + math.sin(a) * q, y - .032, z + math.cos(a) * q), (.010 if i % 3 == 0 else .006, .003, L), 'paint', '#1b1c1e', r=(0, math.degrees(a), 0))
    for deg, L, w in ((305, .095, .014), (62, .145, .010)):
        a = math.radians(deg)
        k.box((x + math.sin(a) * L * .42, y - .037, z + math.cos(a) * L * .42), (w, .004, L), 'paint', '#17181a', r=(0, deg, 0))
    k.box((x, y - .039, z), (.018, .006, .018), 'paint', '#a02020', b=.004)
