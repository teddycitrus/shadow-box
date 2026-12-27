"""The ring, shared by all arenas: deck, lip, posts, padded corners, four sagging ropes with ties, corner kit."""
import math
import random

import numpy as np

from lib import T, rot

HALF = 3.2
DECK = 3.95
POST = 3.47
ROPES = (0.46, 0.76, 1.07, 1.37)
# x, y in Blender axes: red corner is behind the opponent on the player's left, blue behind the player.
CORNERS = {'red': (-1, 1), 'blue': (1, -1), 'n1': (1, 1), 'n2': (-1, -1)}


def deck(k, lip_drop=.10):
    with k.part('deck', 1.6, 'receive'):
        n, D = 22, DECK
        k.quad((-D, -D, 0), (D, -D, 0), (D, D, 0), (-D, D, 0), 'canvas', uv=(0, 0, 1, 1), nx=n, ny=n)
    with k.part('lip', 1.0):
        r = .045
        for s in range(4):
            with k.at(rot(0, 0, 90 * s)):
                prof = [(D, 0), (D + r * .5, -r * .13), (D + r * .87, -r * .5), (D + r, -r), (D + r, -lip_drop)]
                for (a, za), (b, zb) in zip(prof, prof[1:]):
                    k.quad((b * -1, -b, zb), (b, -b, zb), (a, -a, za), (-a, -a, za), 'canvas', uv=(0, .02, 1, .0), nx=1, col='#d8d8d8')


def rounded(w, t, r, n=4):
    """Rounded rectangle outline, counter clockwise."""
    out = []
    for cx, cy, a0 in ((w / 2 - r, t / 2 - r, 0), (-w / 2 + r, t / 2 - r, 90), (-w / 2 + r, -t / 2 + r, 180), (w / 2 - r, -t / 2 + r, 270)):
        for i in range(n):
            a = math.radians(a0 + 90 * i / (n - 1))
            out.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    return np.array(out)


def corner(k, name, col, post_col, floor, badge=None):
    sx, sy = CORNERS[name]
    yaw = math.degrees(math.atan2(-sy, -sx)) - 90
    with k.part('posts', 1.6, 'receive'):
        P = (sx * POST, sy * POST)
        k.tube([(P[0], P[1], floor), (P[0], P[1], 1.60)], .055, 12, 'paint', post_col, caps=False)
        k.lathe([(.058, 1.58), (.072, 1.60), (.072, 1.66), (.05, 1.70), (.0, 1.705)], 12, (P[0], P[1], 0), 'paint', post_col, caps=(False, False))
        # Base plate and gussets on the deck.
        k.box((P[0], P[1], .012), (.24, .24, .024), 'paint', '#3a3a3c', b=.004)
        for z in ROPES:
            a, b = np.array([P[0], P[1], z]), np.array([sx * HALF, sy * HALF, z])
            k.tube([a, a * .55 + b * .45], .014, 6, 'paint', '#9a9a9c')
            k.tube([a * .62 + b * .38, a * .30 + b * .70], .026, 8, 'paint', '#6f7072')
            k.tube([a * .34 + b * .66, b], .042, 8, 'pad', col)
    with k.part('pads', 1.7, 'receive'):
        c = 3.165
        with k.at(T(sx * c, sy * c, 0) @ rot(0, 0, yaw)):
            rings, z0, z1 = [], .27, 1.50
            segs = 5
            for j in range(segs):
                for q, g in ((0, .62 if j else 0), (.10, .90), (.5, 1.0), (.90, .90), (1, .0)):
                    if q == 1 and j < segs - 1:
                        continue
                    z = z0 + (z1 - z0) * (j + q) / segs
                    w, t = .30 + .035 * g, .115 + .055 * g
                    rings.append(np.array([(x, y + .02, z) for x, y in rounded(w, t, .045)]))
            k.loft(rings, 'pad', col, caps=(True, True))
            # Lacing up the back and two straps.
            for z in (.5, .9, 1.28):
                k.box((0, -.075, z), (.30, .012, .045), 'pad', '#1c1c1e')
            if badge:
                n = 20
                V, UV = [], []
                for i in range(n):
                    a = i / n * math.tau
                    V.append((-math.cos(a) * .105, .108, 1.20 + math.sin(a) * .105))
                    UV.append((badge[0] + math.cos(a) * badge[2], badge[1] + math.sin(a) * badge[2]))
                k.add(V, [list(range(n))], 'canvas', uvs=[UV])


def ropes(k, cols, wrap=None, sag=.028, tie='#e8e4da', segs=22):
    """cols: bottom to top. wrap: (tape bands per rope, colour)."""
    with k.part('ropes', 1.5, 'rope'):
        rnd = random.Random(3)
        for s in range(4):
            with k.at(rot(0, 0, 90 * s)):
                for i, z in enumerate(ROPES):
                    pts, sw = [], []
                    ts, c = [q / segs for q in range(segs + 1)], []
                    tape = [rnd.uniform(.06, .94) for _ in range(wrap[0])] if wrap else []
                    for q in tape:
                        ts += [q, q + rnd.uniform(.008, .022)]
                    ts.sort()
                    c = [wrap[1] if any(a <= (u + v) / 2 <= a + .023 and v - u < .024 and u in tape for a in tape) else cols[i] for u, v in zip(ts, ts[1:])]
                    for t in ts:
                        w = math.sin(math.pi * t)
                        pts.append((-HALF + 2 * HALF * t, -HALF - .012 * w * (i % 2), z - sag * (1.5 - .3 * i) * w ** 1.0))
                        sw += [(s, i, 0, w, i * 1.7 + s)] * 7
                    k.tube(pts, .024, 7, 'rope', cols=c, caps=False, sway=sw)
                for x in (-1.07, 1.07):
                    t = (x + HALF) / (2 * HALF)
                    w = math.sin(math.pi * t)
                    zs = [z - sag * (1.5 - .3 * i) * w for i, z in enumerate(ROPES)]
                    pts = [(x, -HALF - .028, zs[0] - .03)] + [(x, -HALF - .028, z) for z in zs] + [(x, -HALF - .028, zs[-1] + .03)]
                    k.tube(pts, .011, 5, 'rope', tie, sway=[(s, 0, 0, w, s + 1.7)] * (5 * len(pts)))
                    for i, z in enumerate(zs):
                        k.tube([(x - .022, -HALF - .012 * w * (i % 2), z), (x + .022, -HALF - .012 * w * (i % 2), z)], .029, 7, 'rope', tie, sway=[(s, i, 0, w, i * 1.7 + s)] * 14)


def towel(k, side, x, col, stripe='#b01c24'):
    """Hangs over the top rope of a side (0 is behind the player, 2 behind the opponent)."""
    w = math.sin(math.pi * (x + HALF) / (2 * HALF))
    z = ROPES[-1] - .028 * .6 * w + .026
    prof = [(-.045, -.46), (-.05, -.25), (-.034, -.06), (-.016, -.004), (.0, .002), (.016, -.004), (.036, -.07), (.046, -.22), (.042, -.36)]
    with k.part('towel', 1.2, 'rope'), k.at(rot(0, 0, 90 * side)):
        nx = 7
        V, F, C, S = [], [], [], []
        for j, (dy, dz) in enumerate(prof):
            for i in range(nx):
                u = i / (nx - 1)
                f = math.sin(u * 9 + 1) * .013 * min(1, abs(dz) * 5)
                V.append((x + (u - .5) * .36 * (1 - .1 * abs(dz)), -HALF - .012 + dy + f, z + dz * (1 + .06 * math.sin(u * 5))))
                S.append((side, 3, 0, w, 5.1 + side))
        for j in range(len(prof) - 1):
            for i in range(nx - 1):
                F.append([j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i])
                C.append(stripe if j in (0, len(prof) - 2) else col)
        k.add(V, F, 'rope', smooth=True, sway=S, fcols=C)


def stool(k, x, y, z, col, h=.46):
    with k.at(T(x, y, z)):
        k.lathe([(.0, h - .03), (.165, h - .03), (.175, h - .015), (.175, h + .02), (.15, h + .035), (0, h + .04)], 18, (0, 0, 0), 'pad', col, caps=(False, False))
        k.cyl((0, 0, .16), (0, 0, h - .03), .022, 8, 'paint', '#8c8c90')
        k.lathe([(.05, h - .07), (.05, h - .03)], 10, (0, 0, 0), 'paint', '#6c6c70')
        for i in range(4):
            a = i * math.pi / 2 + .4
            k.tube([(math.cos(a) * .02, math.sin(a) * .02, .24), (math.cos(a) * .15, math.sin(a) * .15, .10), (math.cos(a) * .19, math.sin(a) * .19, 0)], .011, 6, 'paint', '#a2a2a6')
        k.tube([(math.cos(a) * .155, math.sin(a) * .155, .095) for a in (i / 14 * math.tau for i in range(14))], .007, 5, 'paint', '#a2a2a6', closed=True)


def bucket(k, x, y, z, col='#b8bcc2', ice=True):
    with k.at(T(x, y, z)):
        k.lathe([(.105, 0), (.112, .01), (.142, .255), (.150, .26), (.150, .27), (.136, .265), (.122, .16)], 18, (0, 0, 0), 'paint', col, caps=(True, False))
        if ice:
            k.lathe([(.122, .165), (.05, .185), (0, .19)], 10, (0, 0, 0), 'paint', '#dfeaf2', caps=(False, False), smooth=False)
        k.tube([(-.146, 0, .25), (-.135, .05, .15), (0, .09, .10), (.135, .05, .15), (.146, 0, .25)], .004, 5, 'paint', '#77787c')
        k.box((.05, -.02, .215), (.10, .07, .05), 'pad', '#e2c04a', r=(20, 10, 30), b=.01)


def bottle(k, x, y, z, col='#cfe6f2', cap='#c22030', lay=None):
    with k.at(T(x, y, z) @ (rot(*lay) if lay else rot())):
        k.lathe([(.031, 0), (.034, .01), (.034, .06), (.030, .08), (.034, .10), (.034, .155), (.014, .19)], 10, (0, 0, 0), 'paint', col, caps=(True, False))
        k.lathe([(.016, .188), (.016, .212), (.006, .216), (.006, .232)], 8, (0, 0, 0), 'paint', cap)


def corner_kit(k, name, col):
    """What a corner team leaves on the apron outside the ropes."""
    sx, sy = CORNERS[name]
    with k.part('kit', 1.3):
        stool(k, sx * 2.62, sy * 3.62, 0, col)
        bucket(k, sx * 2.16, sy * 3.66, 0)
        for i, (dx, dy) in enumerate(((1.86, 3.56), (1.75, 3.66), (1.80, 3.46))):
            bottle(k, sx * dx, sy * dy, 0, cap=col if i else '#f0f0f0')
        k.box((sx * 1.45, sy * 3.62, .045), (.34, .22, .09), 'pad', '#1d1f24', r=(0, 0, 8), b=.02)
        k.box((sx * 3.62, sy * 2.35, .03), (.26, .42, .06), 'rope', '#ecebe6', r=(0, 0, 5), b=.015)


def steps(k, floor, side, x, n=3, col='#4a4c52', rail=True):
    """Steel steps up to the apron at x along a side."""
    H = -floor
    with k.part('steps', 1.0), k.at(rot(0, 0, 90 * side)):
        run, w = .27, .95
        for i in range(n):
            z, y = floor + H * (i + 1) / (n + 1), -DECK - .08 - run * (n - i - .5)
            k.box((x, y, z - .02), (w, run, .04), 'tread', '#b9babd', b=.004)
            k.box((x, y - run / 2 + .01, z - H / (n + 1) / 2 - .02), (w - .04, .015, H / (n + 1) - .04), 'paint', '#2a2b2f')
        for s in (-1, 1):
            a, b = (x + s * w / 2, -DECK - .08 - run * n, floor), (x + s * w / 2, -DECK - .06, -.10)
            k.tube([a, (a[0], a[1], floor + .12), b], .022, 6, 'paint', col)
            for i in range(n):
                y = -DECK - .08 - run * (n - i - .5)
                k.tube([(a[0], y, floor), (a[0], y, floor + H * (i + 1) / (n + 1))], .016, 6, 'paint', col)
            if rail:
                k.tube([(a[0], a[1] + .05, floor), (a[0], a[1] + .05, floor + .95), (a[0], a[1] + .16, floor + 1.02), (a[0], -DECK - .10, .80), (a[0], -DECK - .05, .72), (a[0], -DECK - .05, -.1)], .019, 7, 'paint', '#b4b6ba')


def skirt(k, floor, uvs=None, col='#ffffff', mat='apron', depth=None, pleats=9):
    """Hanging apron on four sides. uvs: rectangle per side."""
    D = DECK + .05
    bottom = floor + .03 if depth is None else -depth
    with k.part('skirt', 1.1):
        for s in range(4):
            with k.at(rot(0, 0, 90 * s)):
                f = lambda u, v, s=s: (0, -.018 * (1 - v) * math.sin(u * math.tau * pleats + s) - .02 * (1 - v) * abs(math.sin(u * 17 + s * 2)), .012 * (1 - v) * math.sin(u * 23 + s))
                k.quad((-D, -D, bottom), (D, -D, bottom), (D, -D, -.045), (-D, -D, -.045), mat, uv=uvs[s] if uvs else None, nx=54, ny=4, bend=f, col=col)
                k.tube([(-D, -D - .012, -.075), (D, -D - .012, -.075)], .012, 5, 'rope', '#d9d5c8')
