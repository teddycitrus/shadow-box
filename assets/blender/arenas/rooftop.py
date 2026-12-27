"""City roof at night: wet felt, neon, string lights, a ring on scaffolding."""
import math

import numpy as np

import pieces as P
import ring
from lib import T, rot

FLOOR = -.62
X = Y = 9.4
PAR = FLOOR + 1.02


def build(k):
    k.mat('canvas', 'canvas_roof', 7.9, clamp=True, size=2048)
    k.mat('roof', 'asphalt', 2.8)
    k.mat('brick', 'brick_dark', 2.2)
    k.mat('brick2', 'brick_old', 2.4, size=512)
    k.mat('concrete', 'concrete_wall', 2.4, size=512)
    k.mat('corr', 'corrugated', 1.6, size=512)
    k.mat('planks', 'planks', 2.0, size=512)
    k.mat('ply', 'ply', 1.2, size=512)
    k.mat('tread', 'tread', .8, size=256)
    k.mat('paint', 'metal_flat', 1.3, size=512)
    k.mat('metal', 'metal', 1.5, size=512)
    k.mat('pad', 'leather', .8, size=512)
    k.mat('rope', 'cloth', .5, size=256)
    k.mat('props', 'props_rooftop', clamp=True)
    k.mat('posters', 'posters', clamp=True, size=1024)
    k.mat('signs', 'graffiti', clamp=True, alpha=True)
    k.mat('em_neon', 'neon', kind='em', k=2.0, glow=0, clamp=True)
    k.mat('em_lamp', None, kind='em', k=2.6, glow=0)
    k.mat('em_city', 'facades', kind='em', k=1.5, glow=0)
    k.mat('em_sky', 'sky', kind='em', k=2.0, glow=0)
    the_ring(k)
    roof(k)
    hut(k)
    plant(k)
    strings(k)
    party(k)
    neighbours(k)
    city(k)
    lights(k)


def the_ring(k):
    ring.deck(k)
    ring.corner(k, 'red', '#a01a24', '#2a2c32', FLOOR, badge=(.5, .5, .151))
    ring.corner(k, 'blue', '#1c449c', '#2a2c32', FLOOR, badge=(.5, .5, .151))
    ring.corner(k, 'n1', '#23252b', '#2a2c32', FLOOR)
    ring.corner(k, 'n2', '#23252b', '#2a2c32', FLOOR)
    ring.ropes(k, ['#d9d4c6', '#26282e', '#d9d4c6', '#c2255c'], wrap=(3, '#d8c23a'), sag=.034, tie='#26282e')
    ring.towel(k, 2, 1.75, '#e4e0d4', '#26282e')
    ring.corner_kit(k, 'red', '#a01a24')
    ring.corner_kit(k, 'blue', '#1c449c')
    D = ring.DECK
    with k.part('scaffold', .9):
        for s in range(4):
            with k.at(rot(0, 0, 90 * s)):
                k.box((0, -D - .02, -.17), (2 * D + .1, .045, .15), 'planks', '#a08a68', b=.006)
                for i in range(7):
                    x = -D + .12 + i * (2 * D - .24) / 6
                    k.tube([(x, -D + .02, FLOOR), (x, -D + .02, -.10)], .024, 7, 'metal', '#b8b0a8')
                    k.box((x, -D + .02, FLOOR + .01), (.15, .15, .02), 'paint', '#6c6e72')
                    if i < 6:
                        x1 = -D + .12 + (i + 1) * (2 * D - .24) / 6
                        a, b = ((x, FLOOR + .06), (x1, -.14)) if i % 2 else ((x, -.14), (x1, FLOOR + .06))
                        k.tube([(a[0], -D + .05, a[1]), (b[0], -D + .05, b[1])], .018, 6, 'metal', '#a8a098')
                k.tube([(-D, -D + .02, FLOOR + .12), (D, -D + .02, FLOOR + .12)], .02, 6, 'metal', '#b8b0a8')
                k.quad((-D + .2, -D + .5, FLOOR), (D - .2, -D + .5, FLOOR), (D - .2, -D + .5, -.1), (-D + .2, -D + .5, -.1), 'ply', col='#2c2a2c')
    with k.part('undertube', 1, 'emit'):
        for s in range(4):
            with k.at(rot(0, 0, 90 * s)):
                k.tube([(-D + .1, -D - .055, -.265), (D - .1, -D - .055, -.265)], .014, 6, 'em_lamp', '#ff2f86' if s % 2 else '#2fa8ff', caps=False)
    with k.part('steps', 1.0):
        for x, y, r in ((-2.35, 4.45, 0), (2.9, -4.45, 180)):
            with k.at(T(x, y, FLOOR) @ rot(0, 0, r)):
                k.box((0, 0, .155), (.8, .6, .31), 'planks', '#94795a', b=.008)


def roof(k):
    with k.part('roof', 1.25):
        n = 10
        k.quad((-X, -Y, FLOOR), (X, -Y, FLOOR), (X, Y, FLOOR), (-X, Y, FLOOR), 'roof', nx=n, ny=n)
    with k.part('parapet', .9):
        for s in range(4):
            with k.at(rot(0, 0, 90 * s)):
                k.quad((-X, Y - .30, FLOOR), (X, Y - .30, FLOOR), (X, Y - .30, PAR), (-X, Y - .30, PAR), 'brick', nx=6)
                k.quad((X, Y, -7), (-X, Y, -7), (-X, Y, PAR), (X, Y, PAR), 'brick')
                k.box((0, Y - .15, PAR + .045), (2 * X + .1, .42, .09), 'concrete', '#b4b0ac', b=.012)
                # Felt turned up at the wall with a metal flashing.
                k.quad((-X, Y - .42, FLOOR + .004), (X, Y - .42, FLOOR + .004), (X, Y - .31, FLOOR + .16), (-X, Y - .31, FLOOR + .16), 'roof', col='#9a98a0')
                k.box((0, Y - .315, FLOOR + .18), (2 * X, .012, .05), 'paint', '#8c9096')
        k.quad((-4.7, Y - .312, FLOOR + .10), (-1.1, Y - .312, FLOOR + .10), (-1.1, Y - .312, FLOOR + 1.0), (-4.7, Y - .312, FLOOR + 1.0), 'signs', uv=(0, .5, 1, 1), nx=3)


def hut(k):
    """Stair bulkhead behind the opponent on the right, with the big neon on its roof."""
    x0, x1, y0, top = 3.7, 8.6, 6.7, 1.95
    with k.part('hut', 1.1):
        k.quad((x0, y0, FLOOR), (x1, y0, FLOOR), (x1, y0, top), (x0, y0, top), 'brick2', nx=3, ny=2, col='#c8bcc0')
        k.quad((x0, Y, FLOOR), (x0, y0, FLOOR), (x0, y0, top), (x0, Y, top), 'brick2', nx=2, ny=2, col='#c8bcc0')
        k.quad((x1, y0, FLOOR), (x1, Y, FLOOR), (x1, Y, top), (x1, y0, top), 'brick2', col='#c8bcc0')
        k.quad((x0, y0, top), (x1, y0, top), (x1, Y, top), (x0, Y, top), 'roof')
        k.box(((x0 + x1) / 2, y0 - .02, top + .05), (x1 - x0 + .2, .24, .16), 'concrete', '#a8a4a2', b=.012)
        k.box((x0 - .02, (y0 + Y) / 2, top + .05), (.24, Y - y0, .16), 'concrete', '#a8a4a2', b=.012)
        # Door, frame, step, bills pasted beside it.
        k.box((5.0, y0 - .02, FLOOR + 1.05), (1.06, .10, 2.12), 'paint', '#3c4046', b=.01)
        k.box((5.0, y0 - .065, FLOOR + 1.03), (.92, .05, 2.0), 'metal', '#8fa0a8', b=.008)
        k.box((5.36, y0 - .11, FLOOR + 1.0), (.03, .05, .16), 'paint', '#c8c8c4', b=.006)
        k.box((5.0, y0 - .35, FLOOR + .06), (1.3, .7, .12), 'concrete', '#a09c98', b=.015)
        for i, (x, z, n) in enumerate(((6.15, .55, 4), (6.75, .50, 3), (7.35, .58, 0))):
            cx, cy = (n % 4) * .25, .5 - (n // 4) * .5
            k.quad((x - .27, y0 - .012, z - .40), (x + .27, y0 - .012, z - .40), (x + .27, y0 - .012, z + .40), (x - .27, y0 - .012, z + .40), 'posters', uv=(cx + .003, cy + .003, cx + .247, cy + .497))
        k.box((5.0, y0 - .14, FLOOR + 2.36), (.20, .24, .10), 'paint', '#3c4046', b=.01)
        # Sign gantry.
        for x in (4.0, 5.5, 7.0, 8.4):
            k.tube([(x, y0 + .35, top), (x, y0 + .35, top + 2.15)], .03, 6, 'metal', '#8a8480')
            k.tube([(x, y0 + 1.5, top), (x, y0 + .35, top + 1.6)], .022, 6, 'metal', '#8a8480')
        for z in (.55, 1.95):
            k.tube([(3.75, y0 + .33, top + z), (8.65, y0 + .33, top + z)], .026, 6, 'metal', '#8a8480')
        k.prop('security_camera_01', 3.95, y0 - .25, top - .32, 30)
    with k.part('neon', 1, 'emit'):
        z = top + .50
        k.quad((3.72, y0 + .26, z), (7.32, y0 + .26, z), (7.32, y0 + .26, z + 1.2), (3.72, y0 + .26, z + 1.2), 'em_neon', uv=(0, .75, .75, 1))
        k.quad((7.36, y0 + .26, z), (8.56, y0 + .26, z), (8.56, y0 + .26, z + 1.2), (7.36, y0 + .26, z + 1.2), 'em_neon', uv=(.75, .75, 1, 1))
        k.lathe([(.06, FLOOR + 2.27), (.05, FLOOR + 2.31)], 8, (5.0, y0 - .18, 0), 'em_lamp', '#ffc070', caps=(True, True))
        k.quad((-4.7, Y - .33, PAR + .16), (-2.5, Y - .33, PAR + .16), (-2.5, Y - .33, PAR + 1.04), (-4.7, Y - .33, PAR + 1.04), 'em_neon', uv=(.219, .50, .844, .75))
    with k.part('hut', 1.1):
        for x in (-4.4, -2.8):
            k.tube([(x, Y - .28, PAR), (x, Y - .28, PAR + .95)], .02, 6, 'metal', '#8a8480')
        k.tube([(-4.6, Y - .29, PAR + .60), (-2.6, Y - .29, PAR + .60)], .018, 6, 'metal', '#8a8480')
    k.halo(5.5, y0 + .1, top + 1.1, '#ff2a4a', 3.6, .34)
    k.halo(7.95, y0 + .1, top + 1.1, '#ff8a2a', 1.9, .30)
    k.halo(5.0, y0 - .3, FLOOR + 2.2, '#ffb060', 1.3, .5)
    k.halo(-3.6, Y - .5, PAR + .6, '#ff3cb4', 2.1, .34)


def vent(k, x, y, h=.9, r=.2):
    k.tube([(x, y, FLOOR), (x, y, FLOOR + h)], r, 12, 'paint', '#9ca0a4', caps=False)
    k.lathe([(r * 1.25, FLOOR + h - .02), (r * 1.9, FLOOR + h + .05), (r * 1.8, FLOOR + h + .10), (.02, FLOOR + h + .28)], 12, (x, y, 0), 'paint', '#a8acb0', caps=(True, False))
    k.lathe([(r * 1.6, FLOOR + .01), (r * 1.3, FLOOR + .05), (r * 1.05, FLOOR + .16)], 12, (x, y, 0), 'roof', '#a0a0a8', caps=(False, False))


def plant(k):
    """Roof machinery along the sides."""
    with k.part('plant', .9):
        vent(k, -6.4, 6.6, .95, .22)
        vent(k, -7.2, 5.6, .7, .15)
        vent(k, 7.0, -2.4, 1.0, .24)
        vent(k, 7.7, 1.4, .8, .16)
        for x, y, r, p in ((8.2, 3.4, 90, 0), (8.2, 4.5, 90, 1), (-8.2, -1.6, -90, 0), (-8.2, -.4, -90, 1)):
            k.box((x, y, FLOOR + .07), (.75, .9, .14), 'planks', '#8a7660')
            k.prop('exterior_aircon_unit', x, y, FLOOR + .14, r, piece=p, s=1.25)
        for i in range(5):
            k.prop('modular_airduct_rectangular_01', -8.55, 1.2 + i * 1.18, FLOOR + .55, 0, piece=1)
            k.box((-8.55, 1.2 + i * 1.18, FLOOR + .12), (.7, .06, .24), 'paint', '#6c7074')
        k.prop('utility_box_02', -5.2, 8.55, FLOOR, 0)
        k.prop('utility_box_01', 1.9, 8.6, FLOOR, 0)
        k.tube([(2.2, 8.9, FLOOR + .3), (3.7, 8.9, FLOOR + .3)], .03, 6, 'paint', '#7c8084')
        # Old aerial on the hut.
        k.tube([(8.2, 8.6, 1.95), (8.2, 8.6, 5.2)], .02, 5, 'paint', '#8c9094')
        for z, w in ((5.1, .5), (4.85, .7), (4.6, .85), (4.3, 1.0)):
            k.tube([(8.2 - w, 8.6, z), (8.2 + w, 8.6, z)], .008, 4, 'paint', '#a0a4a8')
        k.prop('trashbag', 7.9, 5.9, FLOOR, 20)
        k.prop('trashbag', 7.5, 6.2, FLOOR, 140, s=.85)
        k.prop('Barrel_01', 3.1, 7.6, FLOOR, 60)
        k.prop('potted_plant_01', -8.4, 8.4, FLOOR)
        k.prop('cardboard_box_01', 6.4, 6.35, FLOOR + .18, 12)
    with k.part('cables', .6):
        for a, b, c in (((-4.6, -4.8), (-7.6, -6.8), '#1c1c1e'), ((4.6, 4.9), (3.4, 7.6), '#c2602a'), ((-4.7, 4.7), (-7.4, -6.6), '#1c1c1e')):
            pts = []
            for i in range(13):
                t = i / 12
                pts.append((a[0] + (b[0] - a[0]) * t + .35 * math.sin(t * 9), a[1] + (b[1] - a[1]) * t + .25 * math.sin(t * 7 + 1), FLOOR + .014))
            k.tube(pts, .012, 5, 'rope', c)


def bulbs(k, a, b, sag, n, cols):
    a, b = np.array(a, float), np.array(b, float)
    at = lambda t: a + (b - a) * t - np.array([0, 0, sag * 4 * t * (1 - t)])
    with k.part('wires', .4):
        k.tube([at(i / 16) for i in range(17)], .007, 4, 'rope', '#17171a')
        for i in range(n):
            p = at((i + .5) / n)
            k.cyl((p[0], p[1], p[2] - .045), (p[0], p[1], p[2]), .014, 5, 'paint', '#1a1a1c')
    with k.part('bulbs', 1, 'emit'):
        for i in range(n):
            p = at((i + .5) / n)
            c = cols[i % len(cols)]
            k.lathe([(.0, -.118), (.026, -.102), (.036, -.075), (.024, -.048)], 6, tuple(p), 'em_lamp', c, caps=(False, False))
            k.halo(p[0], p[1], p[2] - .08, c, .30, .42)


def strings(k):
    H = 3.65
    C = [(-5.5, 5.5), (5.5, 5.5), (5.5, -5.5), (-5.5, -5.5)]
    with k.part('poles', .8):
        for x, y in C:
            k.tube([(x, y, FLOOR + .2), (x, y, H + .1)], .032, 7, 'paint', '#4c5058')
            k.lathe([(.20, FLOOR), (.21, FLOOR + .24), (.18, FLOOR + .25)], 12, (x, y, 0), 'concrete', '#8c8a8a')
    warm = ['#ffb45a', '#ffc87a', '#ffb45a']
    for i in range(4):
        a, b = C[i], C[(i + 1) % 4]
        bulbs(k, (*a, H), (*b, H), .55, 17, warm)
    bulbs(k, (*C[0], H), (*C[2], H), .45, 22, warm)
    bulbs(k, (*C[1], H), (*C[3], H), .45, 22, warm)
    bulbs(k, (*C[1], H), (4.0, 6.7, 2.0), .12, 5, warm)


def party(k):
    """Seats, crates, lights on stands and about a hundred people."""
    with k.part('party', 1.0):
        for x, y, r in ((-3.3, 6.3, 12), (-2.5, 6.7, -8), (-6.5, 2.4, 80), (-6.7, 1.4, 95), (6.3, 2.8, -85), (6.4, -4.2, -120), (-6.2, -5.4, 130), (-1.3, -6.4, 175), (.6, -6.6, 190)):
            k.prop('plastic_monobloc_chair_01', x, y, FLOOR, r)
        for x, y, r, z in ((2.55, 6.4, 10, 0), (2.55, 6.4, 24, .27), (-4.3, 7.2, -14, 0)):
            k.prop('plastic_crate_01', x, y, FLOOR + z, r, piece=0)
        k.prop('portable_generator', -7.6, -7.1, FLOOR, 30)
        k.prop('small_lpg_tank', -8.3, -6.4, FLOOR)
        k.prop('wooden_crate_01', 6.5, 5.1, FLOOR, 20)
        # A cooler full of cans.
        k.box((3.2, 6.05, FLOOR + .19), (.62, .38, .38), 'paint', '#b0202a', b=.02)
        k.box((3.2, 6.05, FLOOR + .395), (.64, .40, .04), 'paint', '#e6e4de', b=.012)
        for x, y, aim in ((-5.0, 4.1, 0), (5.0, -4.0, 0), (5.1, 4.0, 1), (-5.0, -4.2, 1)):
            for i in range(3):
                a = i * math.tau / 3 + .3
                k.tube([(x, y, FLOOR + .75), (x + math.cos(a) * .45, y + math.sin(a) * .45, FLOOR)], .014, 5, 'paint', '#d8a81e')
            k.tube([(x, y, FLOOR + .6), (x, y, 2.35)], .018, 6, 'paint', '#d8a81e')
            k.box((x, y, 2.35), (.52 * abs(math.cos(.78)) + .3, .06, .04), 'paint', '#d8a81e', r=(0, 0, math.degrees(math.atan2(-y, -x)) - 90))
            for s in (-.2, .2):
                rz = math.atan2(-y, -x)
                q = (x - math.sin(rz) * s, y + math.cos(rz) * s, 2.42)
                P.par_can(k, *q, (0, 0, .5), '#ffe8c8' if aim == 0 else '#dfe8ff', .10)
                k.halo(q[0] - x * .055, q[1] - y * .055, q[2] - .06, '#ffe0b4' if aim == 0 else '#cfdcff', .55, .30)
    who = [('fan_b', -2.0, 5.55, 6), ('stand_b', 1.75, 5.7, -10), ('fan_a', 2.55, 5.3, -14), ('stand_a', -2.85, 5.5, 14), ('clap_a', -3.3, 6.3, 12), ('watch_c', -2.5, 6.7, -8),
           ('stand_a', -5.6, 1.0, 85), ('fan_a', -5.4, -.3, 92), ('watch_c', -6.5, 2.4, 80), ('lean_a', 6.3, 2.8, -85), ('fan_b', 5.5, .4, -90), ('stand_b', 5.6, -1.4, -84),
           ('photo_a', 1.1, -5.3, 180), ('stand_a', -2.0, -5.5, 172), ('trainer_a', -4.55, 3.0, 88)]
    for m, x, y, r in who:
        k.person(m, x, y, FLOOR, r)
    n = 0
    while n < 92:
        a = k.rnd.random() * math.tau
        d = 5.9 + 2.5 * k.rnd.random() ** 1.3
        x, y = math.cos(a) * d * 1.05, math.sin(a) * d * 1.05
        # Keep the middle behind the opponent open, and the hut and plant clear.
        if abs(x) > 7.6 or abs(y) > 8.3 or (y > 4 and abs(x) < 1.35) or (x > 3.3 and y > 6.1) or max(abs(x), abs(y)) < 5.5:
            continue
        if any(math.hypot(x - q[1], y - q[2]) < .75 for q in who) or any(math.hypot(x - k.seats[i], y + k.seats[i + 2]) < .5 for i in range(0, len(k.seats), 4)):
            continue
        k.seat(x, y, FLOOR, 1)
        n += 1


def facade(k, x0, x1, z0, z1, y, cols, rows, lit, seed, mat='brick', col='#8c8488'):
    """Near building front facing -y with real window reveals; lit rooms get warm light and blinds."""
    import random
    r = random.Random(seed)
    W, H = (x1 - x0) / cols, (z1 - z0) / rows
    ww, wh = W * .46, H * .58
    holes = [(x0 + (i + .5) * W - ww / 2, x0 + (i + .5) * W + ww / 2, z0 + (j + .46) * H - wh / 2, z0 + (j + .46) * H + wh / 2) for i in range(cols) for j in range(rows)]
    with k.part('near', .35):
        P.wall_with_holes(k, x0, x1, z0, z1, y, holes, mat, deep=.22, col=col)
        k.box(((x0 + x1) / 2, y - .1, z1 + .15), (x1 - x0 + .5, .6, .4), 'concrete', '#8a8688')
        for a, b, c, d in holes:
            k.box(((a + b) / 2, y - .05, c - .06), (ww + .25, .25, .12), 'concrete', '#9c989a')
            k.box(((a + b) / 2, y + .17, (c + d) / 2), (.05, .05, wh), 'paint', '#202228', skip='zZ')
            k.box(((a + b) / 2, y + .17, (c + d) / 2), (ww, .05, .05), 'paint', '#202228', skip='xX')
    with k.part('rooms', 1, 'emit'):
        for a, b, c, d in holes:
            on = r.random() < lit
            col = r.choice(['#c08038', '#d09a50', '#a86a30', '#8fa0c0', '#c89060']) if on else '#04050a'
            z = d if not on or r.random() < .5 else c + (d - c) * r.uniform(.35, .8)
            k.quad((a, y + .21, c), (b, y + .21, c), (b, y + .21, z), (a, y + .21, z), 'em_lamp', col=col if not on else '#%02x%02x%02x' % tuple(int(int(col[q:q + 2], 16) * r.uniform(.35, .7)) for q in (1, 3, 5)))
            if z < d:
                k.quad((a, y + .20, z), (b, y + .20, z), (b, y + .20, d), (a, y + .20, d), 'em_lamp', col='#2a1c10')


def water_tower(k, x, y, z, s=1.0):
    with k.part('tower', .5):
        for i in range(4):
            a = i * math.pi / 2 + math.pi / 4
            k.tube([(x + math.cos(a) * 1.55 * s, y + math.sin(a) * 1.55 * s, z - 6), (x + math.cos(a) * 1.25 * s, y + math.sin(a) * 1.25 * s, z)], .09 * s, 6, 'metal', '#6a5a54')
        for h in (-4.4, -2.2):
            for i in range(4):
                a, b = (i * math.pi / 2 + math.pi / 4, (i + 1) * math.pi / 2 + math.pi / 4)
                q = 1.25 + .3 * -h / 6
                k.tube([(x + math.cos(a) * q * s, y + math.sin(a) * q * s, z + h), (x + math.cos(b) * q * s, y + math.sin(b) * q * s, z + h + 1.6)], .035 * s, 4, 'metal', '#6a5a54')
        k.box((x, y, z + .05), (3.3 * s, 3.3 * s, .14), 'planks', '#6a5a4c')
        k.lathe([(1.45 * s, z + .15), (1.50 * s, z + 3.2 * s)], 20, (x, y, 0), 'planks', '#9a7c60', caps=(False, False), tile=(2.0, 2.0))
        for h in (.4, 1.1, 1.8, 2.5, 3.0):
            k.lathe([(1.515 * s, z + h * s), (1.525 * s, z + (h + .03) * s), (1.515 * s, z + (h + .06) * s)], 20, (x, y, 0), 'metal', '#5a4a44', caps=(False, False))
        k.lathe([(1.66 * s, z + 3.15 * s), (.0, z + 4.35 * s)], 20, (x, y, 0), 'corr', '#6a686e', caps=(True, False), smooth=False)
        k.tube([(x + 1.6 * s, y - .3, z - 5), (x + 1.6 * s, y - .3, z + 3.2 * s)], .03, 4, 'metal', '#5a4a44')


def neighbours(k):
    facade(k, -17.5, -5.2, -14.4, 3.6, 19.5, 6, 6, .42, 3)
    facade(k, 7.5, 21.0, -12.4, 5.6, 24.0, 7, 6, .5, 8, 'brick2', '#7c7478')
    with k.part('near', .35):
        k.quad((-5.2, 19.5, -14), (-5.2, 30, -14), (-5.2, 30, 3.6), (-5.2, 19.5, 3.6), 'brick', col='#7a7276')
        k.quad((7.5, 34, -12), (7.5, 24, -12), (7.5, 24, 5.6), (7.5, 34, 5.6), 'brick2', col='#6c6468')
        k.quad((-17.5, 19.5, 3.75), (-5.2, 19.5, 3.75), (-5.2, 30, 3.75), (-17.5, 30, 3.75), 'roof')
    water_tower(k, -10.2, 22.5, 6.2, .92)
    for a, s in ((90, 21), (180, 5), (270, 33)):
        with k.at(rot(0, 0, a)):
            facade(k, -13, 1.5, -12, 4.2, 20.0, 7, 5, .42, s)
            facade(k, 3.4, 14, -12, 1.4, 22.0, 5, 4, .5, s + 1, 'brick2', '#7c7478')
    # Neighbours' neon: side, x, front y, z, width, height, atlas rectangle. A dark board hides the windows behind.
    signs = [(0, -7.4, 18.75, -1.6, 1.6, 6.4, (0, 0, .1875, .75)), (0, 9.6, 23.7, .8, 5.0, 1.6, (.488, .3125, .988, .469)), (90, -8.0, 19.6, 1.0, 5.6, 2.4, (.488, .06, .988, .277)),
             (270, -6.0, 19.6, .6, 2.8, 2.4, (.219, .06, .469, .277)), (180, -4.6, 19.2, -1.6, 1.6, 6.4, (0, 0, .1875, .75))]
    for a, x, y, z, w, h, uv in signs:
        with k.at(rot(0, 0, a)):
            with k.part('near', .35):
                k.box((x + w / 2, y + .16, z + h / 2), (w + .1, .16, h + .1), 'paint', '#17161c', b=.02)
            with k.part('neon', 1, 'emit'):
                k.quad((x, y, z), (x + w, y, z), (x + w, y, z + h), (x, y, z + h), 'em_neon', uv=uv)
    k.halo(-6.6, 19.0, 1.6, '#2f8cff', 5.0, .26)
    k.halo(12.1, 23.5, 1.6, '#38ff8c', 4.0, .20)


def city(k):
    """Skyline within the camera's 100 m, scaled down: three belts of towers, sky dome, beacons."""
    import random
    r = random.Random(17)
    belts = [(34, 46, 46, (-3, 5), 3.4), (50, 66, 54, (0, 10), 4.4), (72, 88, 60, (3, 19), 5.4)]
    with k.part('city', 1, 'emit'):
        for d0, d1, n, (h0, h1), w0 in belts:
            for i in range(n):
                a = (i + r.uniform(-.4, .4)) / n * math.tau
                d = r.uniform(d0, d1)
                w, dp = w0 * r.uniform(.7, 1.7), w0 * r.uniform(.7, 1.3)
                h = h0 + (h1 - h0) * r.random() ** 2.0
                x, y = math.cos(a) * d, math.sin(a) * d
                # A gap of low roofs straight behind the opponent keeps his outline clear.
                if abs(math.degrees(a) - 90) < 9:
                    h = min(h, h0 + 2.5)
                q = r.randrange(4)
                ox, oy = (q % 2) * .5, .5 - (q // 2) * .5
                shade = r.uniform(.5, 1.0) * (.75 if d0 > 60 else 1)
                col = '#%02x%02x%02x' % tuple(int(255 * min(1, shade * c)) for c in (1, .97, .95))
                px = 1 / 128 / (.34 if d0 < 50 else .42)
                with k.at(T(x, y, 0) @ rot(0, 0, math.degrees(a) - 90 + r.uniform(-20, 20))):
                    for sx, W, D in ((0, w, dp), (90, dp, w), (-90, dp, w)):
                        uw, uh = min(.48, round(W * px * 64) / 64), min(.48, (h + 14) * px)
                        u, v = ox + r.randrange(int((.5 - uw) * 128) + 1) / 128, oy + r.randrange(int((.5 - uh) * 128) + 1) / 128
                        with k.at(rot(0, 0, sx)):
                            k.quad((-W / 2, -D / 2, -14), (W / 2, -D / 2, -14), (W / 2, -D / 2, h), (-W / 2, -D / 2, h), 'em_city', uv=(u, v, u + uw, v + uh), col=col)
                    if h > h0 + (h1 - h0) * .45:
                        # Set-back crown and mast with a red light.
                        k.box((0, 0, h + .5), (w * .55, dp * .55, 1.0), 'em_lamp', '#0c0a14')
                        k.box((0, 0, h + 1.9), (.09, .09, 1.9), 'em_lamp', '#1a1420')
                        k.box((0, 0, h + 2.9), (.22, .22, .22), 'em_lamp', '#ff2a18')
                if h > h0 + (h1 - h0) * .45:
                    k.halo(x, y, h + 2.9, '#ff2a18', 1.5, .5)
        n = 28
        R, prof = 94, [(-10, 0), (0, .0), (6, .07), (14, .17), (26, .33), (44, .58), (66, .86), (90, 1)]
        for (e0, v0), (e1, v1) in zip(prof, prof[1:]):
            for i in range(n):
                a, b = i / n * math.tau, (i + 1) / n * math.tau
                P3 = lambda q, e: (math.cos(q) * math.cos(math.radians(e)) * R, math.sin(q) * math.cos(math.radians(e)) * R, math.sin(math.radians(e)) * R)
                k.quad(P3(b, e0), P3(a, e0), P3(a, e1), P3(b, e1), 'em_sky', uv=(-(i + 1) / n, v0 + .003, -i / n, min(.997, v1)))


def lights(k):
    for x, y, c, p in ((-5.0, 4.1, '#ffe2b8', 1500), (5.0, -4.0, '#ffe2b8', 1700), (5.1, 4.0, '#d4e2ff', 1200), (-5.0, -4.2, '#d4e2ff', 1300)):
        k.spot((x, y, 2.42), (x * -.10, y * -.10, .1), 74, p, c, blend=.75, radius=.09)
    H = 3.3
    for i in range(5):
        t = (i + .5) / 5
        for a, b in (((-5.5, 5.5), (5.5, 5.5)), ((5.5, 5.5), (5.5, -5.5)), ((5.5, -5.5), (-5.5, -5.5)), ((-5.5, -5.5), (-5.5, 5.5)), ((-5.5, 5.5), (5.5, -5.5)), ((5.5, 5.5), (-5.5, -5.5))):
            k.point((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, H - .35), 34, '#ffad58', .12)
    k.area((5.5, 6.75, 2.9), (4.0, 0, FLOOR), 3.6, 330, '#ff2a4e', sy=1.0)
    k.area((7.95, 6.75, 2.9), (6.5, 0, FLOOR), 1.2, 90, '#ff8a30', sy=1.0)
    k.area((-3.6, Y - .5, PAR + .6), (-3.2, 0, FLOOR), 2.2, 170, '#ff3cb0', sy=.8)
    k.area((-6.6, 18.8, 1.6), (-4, 0, 0), 1.6, 1500, '#2f86ff', sy=6)
    k.area((12, 23.2, 1.6), (4, 0, 0), 5.0, 700, '#38ff8c', sy=1.6)
    for a, c in ((90, '#7a50ff'), (270, '#ff5030'), (180, '#2f86ff')):
        q = math.radians(a + 90)
        k.area((math.cos(q) * 18.5, math.sin(q) * 18.5, 2.2), (0, 0, 0), 5, 900, c, sy=2.4)
    # Street and shop light climbing the neighbours' walls.
    for x, y, tx, ty in ((-11.5, 17.0, -11.5, 19.6), (14, 21.0, 14, 24.0)):
        k.area((x, y, -9), (tx, ty, 1), 9, 1500, '#ffab66', sy=1.2)
        k.area((x, y - 3, 7), (tx, ty, 0), 9, 420, '#8a7cff', sy=1.2)
    for a in (90, 180, 270):
        m = rot(0, 0, a)
        for x in (-6, 8):
            p, q = m @ T(x, 17.0, -9).translation, m @ T(x, 20.4, 1).translation
            k.area(tuple(p), tuple(q), 8, 1300, '#ffab66', sy=1.2)
            p = m @ T(x, 14.5, 7).translation
            k.area(tuple(p), tuple(q), 8, 380, '#8a7cff', sy=1.2)
    k.spot((-8.2, 17.5, 4.4), (-10.2, 22.5, 7.6), 60, 1500, '#ff9a5a', blend=1, radius=.3)
    k.spot((-14.5, 19.5, 12), (-10.2, 22.5, 7.6), 50, 1300, '#5a8cff', blend=1, radius=.3)
    k.point((5.0, 6.35, FLOOR + 2.1), 46, '#ffb25a', .06)
    for s in range(4):
        a = math.radians(90 * s)
        k.area((math.sin(a) * 4.02, -math.cos(a) * 4.02, -.28), (math.sin(a) * 5.4, -math.cos(a) * 5.4, FLOOR), 7.6, 34, '#ff2f86' if s % 2 else '#2fa8ff', sy=.05)


BAKE = dict(size=2048, samples=64, world='#5a4a86', world_k=.13, bounces=3, expose=.88)
