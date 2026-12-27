"""Old brick boxing gym in low afternoon sun."""
import math

import pieces as P
import ring
from lib import T, rot

FLOOR = -.75
CEIL = 4.65
X, Y = 8.6, 7.6
SUN = (.84, -.30, -.36)


def build(k):
    k.mat('canvas', 'canvas_gym', 7.9, clamp=True, size=2048)
    k.mat('brick', 'brick_old', 2.3)
    k.mat('paintbrick', 'brick_paint', 2.0)
    k.mat('plaster', 'plaster', 2.6)
    k.mat('wood', 'floor_wood', (2.6, 2.6))
    k.mat('ply', 'ply', 1.2, size=512)
    k.mat('planks', 'planks', 2.0, size=512)
    k.mat('stone', 'concrete', 1.6, size=512)
    k.mat('rubber', 'rubber', 2.0, size=512)
    k.mat('paint', 'metal_flat', 1.3, size=512)
    k.mat('pad', 'leather', .8, size=512)
    k.mat('rope', 'cloth', .5, size=256)
    k.mat('props', 'props_gym', clamp=True)
    k.mat('posters', 'posters', clamp=True)
    k.mat('signs', 'gym_signs', clamp=True, alpha=True)
    k.mat('em_day', 'daylight', kind='em', k=2.6, glow=0, clamp=True)
    k.mat('em_lamp', None, kind='em', k=2.2, glow=0)
    k.mat('add_shaft', None, kind='em', k=.24, glow=0)

    room(k)
    boxing_ring(k)
    back_wall(k)
    left_wall(k)
    right_wall(k)
    front_wall(k)
    hanging(k)
    floor_items(k)
    lights(k)
    halos(k)
    k.person('wrap_a', -2.75, Y - .45, FLOOR, 8, 6)
    k.person('stand_a', 2.75, Y - .75, FLOOR, -12, 2)
    k.person('stand_b', 3.75, Y - 1.05, FLOOR, -40, 0)
    k.person('watch_c', -8.05, -3.6, FLOOR, 90, 7)
    k.person('lean_a', 5.0, -6.75, FLOOR, 180, 4)
    k.person('trainer_a', -7.0, 4.4, FLOOR, 50, 13)


def room(k):
    hx, hy, top = 3.3, 2.9, 7.9
    with k.part('floor', 1.0):
        k.quad((-X, -Y, FLOOR), (X, -Y, FLOOR), (X, Y, FLOOR), (-X, Y, FLOOR), 'wood', nx=6, ny=6)
        for x0, x1, y0, y1 in ((-7.6, -2.0, 4.55, 6.5), (2.2, 7.4, 4.55, 6.5), (5.2, 8.0, -4.0, 2.6)):
            k.box(((x0 + x1) / 2, (y0 + y1) / 2, FLOOR + .01), (x1 - x0, y1 - y0, .02), 'rubber', '#e8e8ee', skip='z')
    with k.part('ceiling', .5):
        # Boards with an opening for the roof lantern over the ring.
        for x0, x1, y0, y1 in ((-X, X, hy, Y), (-X, X, -Y, -hy), (-X, -hx, -hy, hy), (hx, X, -hy, hy)):
            k.quad((x0, y1, CEIL), (x1, y1, CEIL), (x1, y0, CEIL), (x0, y0, CEIL), 'planks', col='#cfc4b4')
        for i in range(12):
            y = -Y + .7 + i * 1.28
            for x0, x1 in (((-X, X),) if abs(y) > hy else ((-X, -hx), (hx, X))):
                k.box(((x0 + x1) / 2, y, CEIL - .11), (x1 - x0, .07, .22), 'planks', '#a89a88')
        k.quad((-hx, hy, top), (hx, hy, top), (hx, -hy, top), (-hx, -hy, top), 'planks', col='#cfc4b4')
        for i in range(4):
            k.box((0, -hy + .7 + i * 1.45, top - .1), (2 * hx, .07, .2), 'planks', '#a89a88')
        for s in range(4):
            half, d = ((hx, hy), (hy, hx))[s % 2]
            with k.at(rot(0, 0, 90 * s)):
                k.quad((-half, d, CEIL), (half, d, CEIL), (half, d, 5.9), (-half, d, 5.9), 'planks', col='#d8cfc0')
                k.quad((-half, d, 7.5), (half, d, 7.5), (half, d, top), (-half, d, top), 'planks', col='#d8cfc0')
                for i in range(7):
                    k.box((-half + i * half / 3, d, 6.7), (.05, .05, 1.6), 'paint', '#3e4a46', skip='zZ')
                k.box((0, d, 6.7), (2 * half, .04, .04), 'paint', '#3e4a46', skip='xX')
    with k.part('daywin', 1, 'emit'):
        for s in range(4):
            half, d = ((hx, hy), (hy, hx))[s % 2]
            with k.at(rot(0, 0, 90 * s)):
                k.quad((-half, d + .05, 5.9), (half, d + .05, 5.9), (half, d + .05, 7.5), (-half, d + .05, 7.5), 'em_day', uv=(0, .55, 1, 1))
    with k.part('steel', .7):
        for y in (-3.05, 3.05, 5.35):
            P.i_beam(k, (-X, y, CEIL - .40), (X, y, CEIL - .40), .34, .17, '#4b5650')
        for x in (-5.4, 5.4):
            P.i_beam(k, (x, -Y, CEIL - .68), (x, Y, CEIL - .68), .22, .13, '#4b5650')
        for x in (-hx - .06, hx + .06):
            P.i_beam(k, (x, -3.05, CEIL - .16), (x, 3.05, CEIL - .16), .26, .13, '#4b5650')


def boxing_ring(k):
    ring.deck(k)
    ring.corner(k, 'red', '#8e1f22', '#5a5d60', FLOOR, badge=(.5, .5, .131))
    ring.corner(k, 'blue', '#1f3f7c', '#5a5d60', FLOOR, badge=(.5, .5, .131))
    ring.corner(k, 'n1', '#c9c4b6', '#5a5d60', FLOOR)
    ring.corner(k, 'n2', '#c9c4b6', '#5a5d60', FLOOR)
    ring.ropes(k, ['#27456f', '#d5cfbf', '#d5cfbf', '#94262a'], wrap=(4, '#8f8f8b'), sag=.036, tie='#3a3a3a')
    ring.towel(k, 2, -1.95, '#ded9cc', '#6d8fb0')
    with k.part('kit', 1.3):
        ring.stool(k, -2.55, 3.64, 0, '#7a2320')
        ring.bucket(k, -2.05, 3.66, 0, '#9ea2a6', ice=False)
        ring.bottle(k, -1.75, 3.62, 0)
        ring.bottle(k, 2.9, 3.66, 0, cap='#2b62b5')
        P.glove(k, 2.42, 3.66, .07, '#8b1f1d', r=(82, 20, 30))
        P.glove(k, 2.20, 3.72, .07, '#8b1f1d', r=(82, -30, -50))
    D = ring.DECK + .045
    with k.part('ringbase', .9):
        for s in range(4):
            with k.at(rot(0, 0, 90 * s)):
                # Canvas pulled over the edge and laced to hooks, scuffed panels below.
                k.quad((-D, -D, -.30), (D, -D, -.30), (D, -D, -.09), (-D, -D, -.09), 'canvas', uv=(0, .0, 1, .03), nx=40, ny=2, col='#a8aaa6',
                       bend=lambda u, v: (0, -.012 * math.sin(u * 160) * (1 - v), .014 * abs(math.sin(u * 63)) * (1 - v)))
                pts = []
                for i in range(41):
                    pts.append((-D + .1 + i * (2 * D - .2) / 40, -D - .008, -.29 if i % 2 else -.40))
                k.tube(pts, .007, 4, 'rope', '#e2ddcf', caps=False)
                k.quad((-D + .05, -D + .06, FLOOR), (D - .05, -D + .06, FLOOR), (D - .05, -D + .06, -.28), (-D + .05, -D + .06, -.28), 'ply', col='#4d5a5c')
                for i in range(6):
                    k.box((-D + .05 + i * (2 * D - .1) / 5, -D + .05, (FLOOR - .28) / 2), (.09, .09, -.28 - FLOOR), 'planks', '#7a6a58', b=.006, skip='zZ')
                k.box((0, -D + .045, -.42), (2 * D, .05, .10), 'planks', '#8a7660', b=.005)
    with k.part('steps', 1.1):
        for x, y, r in ((-2.35, 4.45, 0), (2.9, -4.45, 180)):
            with k.at(T(x, y, FLOOR) @ rot(0, 0, r)):
                for i, (h, d) in enumerate(((.25, .62), (.50, .31))):
                    k.box((0, (d - .62) / 2, h - .02), (.80, d if i else .62, .04), 'planks', '#b48a4e', b=.006)
                    k.box((0, (d - .62) / 2 + (d if i else .62) / 2 - .015, h / 2), (.78, .025, h - .04), 'planks', '#a27a42')
                for s in (-.385, .385):
                    k.box((s, 0, .125), (.03, .60, .25), 'planks', '#a27a42')
                    k.box((s, -.155, .36), (.03, .29, .25), 'planks', '#a27a42')


def band(k, x0, x1, y, z0, z1, holes=(), upper='brick'):
    """Two tone wall: painted lower band with a dark line on top, bare brick or peeling plaster above."""
    P.wall_with_holes(k, x0, x1, z0, .62, y, [], 'paintbrick', col='#9fb8a2')
    k.box(((x0 + x1) / 2, y - .006, .645), (x1 - x0, .02, .05), 'paint', '#3d5a4a')
    P.wall_with_holes(k, x0, x1, .67, z1, y, holes, upper, reveal='paintbrick', col='#e4dccb' if upper == 'plaster' else '#ffffff')


def back_wall(k):
    """Behind the opponent: mural above head height, posters and board to the sides, calm brick in the middle."""
    y = Y
    holes = [(-7.6, -5.2, 2.55, 4.05), (5.2, 7.6, 2.55, 4.05)]
    with k.part('wall_back', 1.35):
        band(k, -X, -4.45, y, FLOOR, CEIL, holes[:1], 'plaster')
        band(k, -4.45, 4.45, y, FLOOR, CEIL)
        band(k, 4.45, X, y, FLOOR, CEIL, holes[1:], 'plaster')
        for x in (-4.45, 4.45):
            k.box((x, y - .13, (FLOOR + CEIL) / 2), (.52, .26, CEIL - FLOOR), 'brick', '#e8dcd2', tile=2.3, skip='Y')
            k.box((x, y - .135, (FLOOR + .62) / 2), (.545, .29, .62 - FLOOR), 'paintbrick', '#93ad97', skip='Y')
        k.box((0, y - .03, FLOOR + .09), (2 * X, .05, .18), 'planks', '#5d4a3a', b=.006)
    for h in holes:
        P.window(k, *h, y, 5, 3)
    with k.part('mural', 1.0):
        k.quad((-2.95, y - .008, 2.18), (2.95, y - .008, 2.18), (2.95, y - .008, 4.02), (-2.95, y - .008, 4.02), 'signs', uv=(0, 1 - 800 / 1024, 1, 1 - 470 / 1024), nx=4)
    with k.part('posters', 1.5):
        spots = [(-3.86, 1.42, 0, .74, -2), (-3.05, 1.50, 1, .70, 1.5), (-2.30, 1.38, 2, .66, -1), (2.34, 1.45, 3, .72, 1), (3.10, 1.36, 4, .68, -2.5), (3.84, 1.52, 5, .66, 2),
                 (-3.50, .50, 6, .58, 3), (3.46, .44, 7, .60, -1.5), (-2.76, .56, 4, .5, -4)]
        for i, (x, z, n, w, r) in enumerate(spots):
            h = w * 1.5
            cx, cy = (n % 4) * .25, .5 - (n // 4) * .5
            with k.at(T(x, y - .012 - i * .0015, z) @ rot(0, r, 0)):
                k.quad((-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2), 'posters', uv=(cx + .003, cy + .003, cx + .247, cy + .497), nx=3, ny=4,
                       bend=lambda u, v: (0, -.022 * max(0, abs(u - .5) * 2 - .75) * 4 * (1 - v), 0))
    with k.part('boards', 1.4):
        # Round timer, clock, notices, pennants.
        k.box((-1.55, y - .06, 1.72), (.34, .12, .42), 'paint', '#2a2c2e', b=.012)
        k.box((-1.55, y - .125, 1.62), (.26, .01, .12), 'paint', '#0b0c0c')
        k.box((1.45, y - .012, 1.95), (.62, .015, .24), 'paint', '#d8d2be')
        k.quad((1.14, y - .024, 1.83), (1.76, y - .024, 1.83), (1.76, y - .024, 2.07), (1.14, y - .024, 2.07), 'signs', uv=(656 / 1024, 1 - 140 / 1024, 1016 / 1024, 1))
        k.quad((1.14, y - .014, 1.52), (1.76, y - .014, 1.52), (1.76, y - .014, 1.76), (1.14, y - .014, 1.76), 'signs', uv=(656 / 1024, 1 - 292 / 1024, 1016 / 1024, 1 - 152 / 1024))
        for i in range(4):
            x = -4.05 + i * .001 + (i if i < 2 else i + 9.2) * .62
            k.quad((x, y - .02, 2.45), (x + .52, y - .02, 2.45), (x + .52, y - .02, 3.05), (x, y - .02, 3.05), 'signs', uv=((226 + i * 200) / 1024, 1 - 1016 / 1024, (406 + i * 200) / 1024, 1 - 812 / 1024),
                   nx=3, ny=2, bend=lambda u, v: (0, -.02 * math.sin(u * 7), 0))
    with k.part('timer', 1, 'emit'):
        for i, c in enumerate(('#ff2a18', '#4a3a08', '#0a3a14')):
            k.box((-1.64 + i * .09, y - .128, 1.84), (.055, .012, .055), 'em_lamp', c)
    with k.part('boards'):
        k.prop('wall_clock', 0, y - .05, 1.98, s=1.15)
    with k.part('hooks', 1.3):
        # Peg rail with gloves and ropes, low and to the sides of the opponent.
        for x0, n in ((-1.95, 5), (.75, 5)):
            k.box((x0 + .62, y - .03, .98), (1.34, .035, .09), 'planks', '#7d5d3e', b=.006)
            for i in range(n):
                x = x0 + .08 + i * .27
                k.tube([(x, y - .04, .98), (x, y - .10, .99), (x, y - .11, 1.02)], .008, 5, 'paint', '#b8b8b2')
        for x, c, r in ((-1.87, '#8b1f1d', 8), (-1.60, '#8b1f1d', -6), (-1.06, '#20232a', 4), (-.80, '#20232a', -9), (.83, '#1f3f7c', 6), (1.10, '#1f3f7c', -4), (1.92, '#a88a28', 5)):
            P.glove(k, x, y - .12, .95, c, r=(6, r, k.rnd.uniform(-30, 30)))
        for x in (-1.33, 1.37, 1.64):
            for j in range(3):
                w = .05 + j * .022
                k.tube([(x - w * .3, y - .10, 1.0), (x - w, y - .09, .75), (x - w * .8, y - .085, .42 - j * .05), (x + w * .8, y - .085, .42 - j * .05), (x + w, y - .09, .75), (x + w * .3, y - .10, 1.0)], .006, 5, 'rope', ('#2b2b2b', '#b6a07a', '#8d2522')[int(x * 10) % 3])
    with k.part('backitems', 1.1):
        P.bench(k, -2.95, y - .42, FLOOR, 2.1)
        P.lockers(k, 4.95, y - .47, FLOOR, 6, ('#6f8f8c', '#6f8f8c', '#7d9a94', '#6f8f8c', '#5f7f7e'))
        k.prop('metal_trash_can', 2.05, y - .45, FLOOR, piece=[2, 0, 3], s=.8)
        k.prop('wooden_stool_01', .95, y - .55, FLOOR)
        k.prop('korean_fire_extinguisher_01', -5.2 + .3, y - .38, FLOOR, 180)
        for i, (x, yy, r, c) in enumerate(((-6.0, 7.05, .15, '#7b4b2c'), (-6.45, 7.1, .17, '#3b3f45'), (-5.72, 6.75, .13, '#6b2320'))):
            P.medicine_ball(k, x, yy, FLOOR, r, c)
        k.prop('worn_metal_rack', -7.4, 7.15, FLOOR, 0)
        k.prop('cardboard_box_01', -7.4, 7.1, FLOOR + 2.02, 12)


def left_wall(k):
    """Tall sunlit windows, radiators."""
    wins = [(-6.4, -4.4), (-2.9, -.9), (.6, 2.6), (4.1, 6.1)]
    with k.at(rot(0, 0, 90)):
        # Local x is world y, local y is world -x.
        with k.part('wall_left', .9):
            band(k, -Y, Y, X, FLOOR, CEIL, [(a, b, .85, 3.95) for a, b in wins])
            k.box((0, X - .03, FLOOR + .09), (2 * Y, .05, .18), 'planks', '#5d4a3a', b=.006)
        for i, (a, b) in enumerate(wins):
            P.window(k, a, b, .85, 3.95, X, 4, 6, uv=(i * .25, 0, i * .25 + .25, 1))
        with k.part('radiators', .9):
            for a, b in wins[1:]:
                P.radiator(k, (a + b) / 2, X - .16, FLOOR, 14, face='y')
        with k.part('leftitems', .9):
            k.prop('SchoolChair_01', 3.4, X - .6, FLOOR, 175)
            k.prop('painted_wooden_bench', -3.6, X - .45, FLOOR, 0)
            k.prop('metal_stool_01', 6.6, X - .5, FLOOR)
            k.prop('modular_industrial_pipes_01', 3.35, X - .14, FLOOR + 1.0, piece=1, rz=0)
            k.prop('modular_industrial_pipes_01', 3.35, X - .14, FLOOR + 2.9, piece=1, rz=0)
    with k.part('shafts', 1, 'emit'):
        L = 11.0
        for a, b in wins:
            for f in (.12, .5, .88):
                y0 = a + (b - a) * f
                p = [(-X + .05, y0, .95), (-X + .05, y0, 3.9)]
                q = [(c[0] + SUN[0] * L, c[1] + SUN[1] * L, c[2] + SUN[2] * L) for c in p]
                k.quad(p[0], q[0], q[1], p[1], 'add_shaft', uv=(0, 0, 1, 1), col='#ffe4bc')


def right_wall(k):
    """Mirrors, shelf with trophies, speed bags."""
    with k.at(rot(0, 0, -90)):
        # Local x is world -y, local y is world x.
        with k.part('wall_right', .9):
            band(k, -Y, Y, X, FLOOR, CEIL)
            k.box((0, X - .03, FLOOR + .09), (2 * Y, .05, .18), 'planks', '#5d4a3a', b=.006)
            for i in range(3):
                x = -1.4 + i * 1.62
                k.box((x, X - .02, .72), (1.56, .03, 2.05), 'paint', '#4c4036', b=.006)
                k.box((x, X - .038, .72), (1.46, .01, 1.95), 'paint', '#9fb0b4')
            k.quad((-3.9, X - .02, .75), (-2.5, X - .02, .75), (-2.5, X - .02, 1.73), (-3.9, X - .02, 1.73), 'signs', uv=(0, 1 - 448 / 1024, 640 / 1024, 1))
            k.box((-3.2, X - .03, .72), (1.5, .05, .05), 'planks', '#8a6844')
            k.box((-3.2, X - .03, 1.76), (1.5, .05, .05), 'planks', '#8a6844')
        for x in (-5.3, -6.5):
            P.speed_bag(k, x, X - .62, 1.25, X)
        with k.part('rightitems', .9):
            P.dumbbell_rack(k, 1.0, X - .45, FLOOR)
            P.dumbbell_rack(k, 2.75, X - .45, FLOOR)
            k.box((5.6, X - .18, 1.35), (1.9, .30, .04), 'planks', '#8a6844', b=.005)
            for i, (x, h, c) in enumerate(((4.9, .34, '#c9a04a'), (5.2, .44, '#c9a04a'), (5.5, .28, '#b7bcc2'), (5.75, .38, '#c9a04a'))):
                k.lathe([(.055, 1.37), (.055, 1.41), (.014, 1.43), (.016, 1.37 + h * .5), (.05, 1.37 + h * .7), (.062, 1.37 + h), (.05, 1.37 + h)], 9, (x, X - .18, 0), 'paint', c, caps=(False, False))
            k.prop('boombox', 6.15, X - .2, 1.37, 0)
            k.prop('metal_office_desk', 5.7, X - .55, FLOOR, 0)
            k.prop('Television_01', 6.1, X - .5, FLOOR + .76, 8)
            k.prop('cardboard_box_01', 5.2, X - .5, FLOOR + .94, -20)
            k.prop('ladder_sectioned_01', -2.0, X - .28, FLOOR, 0, piece=0, s=1.0)


def front_wall(k):
    with k.at(rot(0, 0, 180)), k.part('wall_front', .7):
        band(k, -X, -1.2, Y, FLOOR, CEIL, upper='plaster')
        band(k, -1.2, X, Y, FLOOR, CEIL)
        k.box((-1.2, Y - .13, (FLOOR + CEIL) / 2), (.52, .26, CEIL - FLOOR), 'brick', '#e8dcd2', tile=2.3, skip='Y')
        k.box((0, Y - .03, FLOOR + .09), (2 * X, .05, .18), 'planks', '#5d4a3a', b=.006)
        k.box((0, Y - .04, FLOOR + 1.05), (1.05, .06, 2.1), 'planks', '#41584e')
        k.box((0, Y - .02, FLOOR + 1.08), (1.22, .06, 2.2), 'planks', '#33423c')
        k.quad((-.25, Y - .08, 1.5), (.25, Y - .08, 1.5), (.25, Y - .08, 1.86), (-.25, Y - .08, 1.86), 'signs', uv=(656 / 1024, 1 - 448 / 1024, 826 / 1024, 1 - 304 / 1024))
        for i, n in enumerate((3, 0, 6, 1, 4)):
            x = -5.2 + i * 1.0 + (3 if i > 2 else 0)
            cx, cy = (n % 4) * .25, .5 - (n // 4) * .5
            k.quad((x, Y - .012, .9), (x + .66, Y - .012, .9), (x + .66, Y - .012, 1.89), (x, Y - .012, 1.89), 'posters', uv=(cx + .003, cy + .003, cx + .247, cy + .497))
        P.lockers(k, -7.6, Y - .47, FLOOR, 5, ('#6f8f8c', '#7d9a94'))


def hanging(k):
    beam = CEIL - .57
    bags = [(-5.9, 1.75, .19, 1.25, '#6e2a20', '#9c9c96'), (-4.75, 1.62, .165, 1.05, '#26282c', '#7f2a26'), (-3.55, 1.80, .18, 1.35, '#7d3d22', '#a7a7a0'),
            (3.35, 1.74, .18, 1.25, '#24262a', '#a7a7a0'), (4.6, 1.66, .20, 1.10, '#7c1f22', None), (5.85, 1.80, .165, 1.40, '#7d3d22', '#6d6d69')]
    for x, top, r, L, c, t in bags:
        P.heavy_bag(k, x, 5.35, top, beam, L, r, c, t, amp=k.rnd.uniform(.008, .02))
        with k.part('clamps', .8):
            P.beam_clamp(k, x, 5.35, beam + .02)
    for y, c in ((3.0, '#7c1f22'), (1.0, '#26282c'), (-1.2, '#7d3d22')):
        P.heavy_bag(k, 6.6, y, 1.7, CEIL - .80, 1.2, .175, c, '#a7a7a0', amp=.012)
    P.double_end(k, -6.6, 3.6, .75, FLOOR, CEIL - .2)
    P.double_end(k, 5.4, -3.4, .75, FLOOR, CEIL - .2)
    for x, y, on in ((-3.9, 6.2, True), (3.9, 6.2, True), (0, 3.45, True), (-3.75, 0, True), (3.75, 0, False), (0, -3.45, True), (6.9, 4.0, True), (6.9, -1.0, True)):
        P.strip_light(k, x, y, 3.35, CEIL, on=on, rz=0 if abs(x) < 5 else 90)
    with k.part('duct', .6):
        k.tube([(7.55, -Y, 3.7), (7.55, Y, 3.7)], .24, 12, 'paint', '#a9aca8', caps=False)
        for i in range(8):
            k.tube([(7.55, -Y + 1 + i * 1.9, 3.7), (7.55, -Y + 1.05 + i * 1.9, 3.7)], .255, 12, 'paint', '#8f928e')
        for y in (-3, 0, 3, 6):
            k.box((7.3, y, 3.6), (.12, .34, .2), 'paint', '#7e817e', b=.01)
        for x, y in ((-8.2, 7.35), (8.25, 7.35)):
            k.tube([(x, y, FLOOR), (x, y, CEIL)], .06, 8, 'paint', '#7d2f28', caps=False)
        k.tube([(-8.2, 7.35, 4.2), (-4, 7.4, 4.25), (4, 7.4, 4.25), (8.25, 7.35, 4.2)], .045, 8, 'paint', '#7d2f28', caps=False)


def floor_items(k):
    with k.part('flooritems', 1.0):
        for x, y, s in ((-1.5, 6.6, 1.0), (-1.15, 6.75, .85), (1.65, 6.7, 1.0)):
            P.kettlebell(k, x, y, FLOOR, s=s)
        k.prop('wooden_bucket_01', 4.6, 4.7, FLOOR)
        k.prop('metal_tool_chest', -7.3, 7.1, FLOOR + 1.02)
        k.prop('potted_plant_01', -7.9, -6.7, FLOOR)
        k.box((-5.5, -6.0, FLOOR + .05), (1.8, .7, .06), 'pad', '#24406e', b=.02)
        P.bench(k, 5.0, -6.9, FLOOR, 1.8, 180)
        P.bench(k, -3.0, -6.9, FLOOR, 1.8, 180)


def lights(k):
    k.sun(SUN, 13.5, '#ffd9a0', 1.1)
    with_sky = [(-6.4, -4.4), (-2.9, -.9), (.6, 2.6), (4.1, 6.1)]
    for a, b in with_sky:
        k.area((-X - .12, (a + b) / 2, 2.4), (0, (a + b) / 2 - .4, 0), b - a, 430, '#cfe2ff', sy=3.0)
    for x in (-6.4, 6.4):
        k.area((x, Y + .15, 3.3), (x * .8, 0, 0), 2.3, 190, '#cfe2ff', sy=1.45)
    for s in range(4):
        half, d = ((3.3, 2.9), (2.9, 3.3))[s % 2]
        a = math.radians(90 * s)
        k.area((-math.sin(a) * (d + .02), math.cos(a) * (d + .02), 6.7), (0, 0, 2.0), 2 * half, 170, '#d4e4ff', sy=1.5)
    for x, y, on in ((-3.9, 6.2, 1), (3.9, 6.2, 1), (0, 3.45, 1), (-3.75, 0, 1), (0, -3.45, 1), (6.9, 4.0, 1), (6.9, -1.0, 1)):
        k.area((x, y, 3.30), (x, y, 0), 1.2, 42, '#ffe9c8', sy=.12)


def halos(k):
    for a, b in ((-6.4, -4.4), (-2.9, -.9), (.6, 2.6), (4.1, 6.1)):
        for z in (1.6, 3.1):
            k.halo(-X + .5, (a + b) / 2, z, '#fff0d8', 2.4, .20)
    for x in (-6.4, 6.4):
        k.halo(x, Y - .4, 3.3, '#e4ecff', 1.9, .16)


BAKE = dict(size=2048, samples=64, world='#bcd4ff', world_k=.0, bounces=5)
