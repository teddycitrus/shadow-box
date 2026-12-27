"""Championship arena at night: bright ring, dark bowl, walkout stage behind the opponent."""
import math

import numpy as np

import pieces as P
import ring
from lib import T, rot

FLOOR = -1.05
STAGE = 25.0


def build(k):
    k.mat('canvas', 'canvas_grand', 7.9, clamp=True, size=2048)
    k.mat('apron', 'apron_grand', clamp=True, size=2048)
    k.mat('concrete', 'concrete', 3.0, size=512)
    k.mat('carpet', 'carpet', 1.2, size=256)
    k.mat('tread', 'tread', .8, size=256)
    k.mat('paint', 'metal_flat', 1.3, size=512)
    k.mat('pad', 'leather', .8, size=512)
    k.mat('rope', 'cloth', .5, size=256)
    k.mat('props', 'props_grand', clamp=True, size=512)
    k.mat('em_led', 'led', kind='em', k=1.15, glow=1.0)
    k.mat('em_screen', 'screens', kind='em', k=1.25, glow=1.2, clamp=True)
    k.mat('em_lamp', None, kind='em', k=3.0, glow=0)
    the_ring(k)
    ringside(k)
    floor_seats(k)
    bowl(k)
    stage(k)
    rig(k)
    lights(k)
    halos(k)


def the_ring(k):
    ring.deck(k)
    badge = (.5, .5, .171)
    ring.corner(k, 'red', '#a3121b', '#1a1b20', FLOOR, badge)
    ring.corner(k, 'blue', '#153e9e', '#1a1b20', FLOOR, badge)
    ring.corner(k, 'n1', '#e2ded2', '#1a1b20', FLOOR, badge)
    ring.corner(k, 'n2', '#e2ded2', '#1a1b20', FLOOR, badge)
    ring.ropes(k, ['#1b3f94', '#e6e2d8', '#e6e2d8', '#a3161f'], wrap=(1, '#c9a24a'), sag=.022, tie='#d9d5c8')
    ring.skirt(k, FLOOR, uvs=[(i / 4 + .002, .01, i / 4 + .248, .99) for i in (3, 0, 1, 2)])
    ring.corner_kit(k, 'red', '#a3121b')
    ring.corner_kit(k, 'blue', '#153e9e')
    ring.towel(k, 2, -2.35, '#eceae2', '#a3121b')
    ring.steps(k, FLOOR, 2, 2.75)
    ring.steps(k, FLOOR, 0, 2.75)
    ring.steps(k, FLOOR, 1, -2.4)


def laptop(k, x, y, z, rz):
    with k.at(T(x, y, z) @ rot(0, 0, rz)):
        k.box((0, 0, .008), (.33, .23, .016), 'paint', '#55585e')
        k.box((0, -.13, .115), (.33, .012, .21), 'paint', '#3a3c42', r=(-14, 0, 0))


def table(k, L, items):
    """Press table: cloth to the floor, people sit on the +y side looking toward the ring at -y."""
    f = lambda u, v: (0, .02 * (1 - v) * math.sin(u * L * 11), 0)
    k.quad((-L / 2, -.36, FLOOR + .01), (L / 2, -.36, FLOOR + .01), (L / 2, -.36, FLOOR + .76), (-L / 2, -.36, FLOOR + .76), 'rope', col='#22242e', nx=int(L * 8), ny=2, bend=f)
    k.box((0, 0, FLOOR + .755), (L, .74, .03), 'rope', '#2a2c37', b=.006)
    for x, what in items:
        z = FLOOR + .77
        if what == 'laptop':
            laptop(k, x, .08, z, 180 + k.rnd.uniform(-10, 10))
        elif what == 'monitor':
            P.monitor(k, x, -.05, z, 180 + k.rnd.uniform(-8, 8), uv=(.02, .52, .98, .98))
        elif what == 'paper':
            k.box((x, .1, z + .004), (.21, .30, .006), 'rope', '#e8e6df', r=(0, 0, k.rnd.uniform(-20, 20)))
            k.box((x + .16, .12, z + .006), (.012, .14, .01), 'paint', '#c22030', r=(0, 0, 30))
        elif what == 'water':
            ring.bottle(k, x, -.12, z)
        elif what == 'mic':
            k.tube([(x, .05, z), (x, .08, z + .16), (x, .16, z + .24)], .006, 5, 'paint', '#1a1a1d')
            k.lathe([(.0, z + .20), (.024, z + .22), (.024, z + .25), (0, z + .27)], 8, (x, .17, 0), 'paint', '#16161a')


def ringside(k):
    with k.part('floor', .5):
        k.quad((-9.6, -9.6, FLOOR), (9.6, -9.6, FLOOR), (9.6, 9.6, FLOOR), (-9.6, 9.6, FLOOR), 'carpet', col='#c0c4d8', nx=4, ny=4)
        for a, b, c, d in ((-14, -14, 14, -9.6), (-14, 9.6, 14, 14), (-14, -9.6, -9.6, 9.6), (9.6, -9.6, 14, 9.6)):
            k.quad((a, b, FLOOR), (c, b, FLOOR), (c, d, FLOOR), (a, d, FLOOR), 'concrete', col='#9a9aa8', nx=2, ny=2)
    sides = [
        (2, [(-2.3, 'monitor'), (-1.65, 'paper'), (-1.2, 'water'), (1.35, 'monitor'), (1.85, 'laptop'), (2.35, 'water'), (.5, 'mic')], [('judge_a', -1.72), ('watch_a', 1.62), ('watch_c', 2.45), ('watch_b', -2.6)]),
        (0, [(-2.0, 'laptop'), (-1.2, 'mic'), (.9, 'monitor'), (1.6, 'mic'), (2.2, 'paper')], [('watch_a', -1.9), ('judge_a', 1.2), ('watch_a', 2.1)]),
        (1, [(-1.8, 'laptop'), (0, 'monitor'), (1.7, 'laptop')], [('watch_c', -1.7), ('judge_a', .4), ('watch_b', 1.7)]),
        (3, [(-1.8, 'monitor'), (.2, 'paper'), (1.8, 'laptop')], [('watch_a', -1.8), ('judge_a', .2), ('watch_c', 1.8)]),
    ]
    for s, items, people in sides:
        a = 90 * s
        # Side 0 is at -y; table() has the ring on its -y side, so turn it to face inward.
        with k.at(rot(0, 0, a) @ T(0, -5.45, 0) @ rot(0, 0, 180)), k.part('tables', 1.0):
            table(k, 6.0, items)
            for _, x in people:
                P.folding_chair(k, x, .62, FLOOR, 0, '#24262d')
        for m, x in people:
            at = rot(0, 0, a) @ T(0, -5.45, 0) @ rot(0, 0, 180) @ T(x, .62, 0)
            p = at.translation
            k.person(m, p.x, p.y, FLOOR, a + 180)
    crew = [('photo_a', -1.55, 4.38, 6), ('photo_a', 1.95, 4.40, -10), ('trainer_a', -3.35, 4.36, 14), ('photo_a', -4.40, 1.2, 84), ('photo_a', 4.40, -.8, -96), ('trainer_a', 3.2, -4.36, 180), ('photo_a', -.9, -4.4, 172)]
    for m, x, y, r in crew:
        k.person(m, x, y, FLOOR, r)
    # Broadcast cameras on risers at two corners, one on a jib.
    for x, y, r in ((4.75, 5.35, -38), (-5.4, -4.9, 135), (-5.35, 5.0, 45)):
        with k.part('cams', 1.1):
            k.box((x, y, FLOOR + .42), (1.5, 1.5, .84), 'carpet', '#6a6c78', b=.01)
            with k.at(T(x, y, FLOOR + .84) @ rot(0, 0, r)):
                for i in range(3):
                    a = i * math.tau / 3 + .5
                    k.tube([(0, -.30, 1.05), (math.cos(a) * .42, math.sin(a) * .42 - .30, 0)], .022, 6, 'paint', '#34363c')
                k.cyl((0, -.30, 1.0), (0, -.30, 1.25), .05, 8, 'paint', '#4a4c54')
                P.broadcast_camera(k, 0, -.34, 1.45, 0, -7)
            q = T(x, y, 0) @ rot(0, 0, r) @ T(0, .42, 0)
            k.person('cam_a', q.translation.x, q.translation.y, FLOOR + .84, r)
    with k.part('barrier', .7):
        for s in range(4):
            with k.at(rot(0, 0, 90 * s)):
                for x0, x1 in (((-6.4, -1.75), (1.75, 6.4)) if s == 2 else ((-6.4, 6.4),)):
                    k.box(((x0 + x1) / 2, -7.25, FLOOR + .40), (x1 - x0, .10, .80), 'paint', '#191a22', b=.01)
                    k.box(((x0 + x1) / 2, -7.25, FLOOR + .815), (x1 - x0, .13, .04), 'pad', '#101116', b=.01)
    with k.part('ledboards', 1, 'emit'):
        for s in range(4):
            with k.at(rot(0, 0, 90 * s) @ T(0, -7.195, 0) @ rot(0, 0, 180)):
                for x0, x1 in (((-6.35, -1.8), (1.8, 6.35)) if s == 2 else ((-6.35, 6.35),)):
                    n = (x1 - x0) / 6.8
                    k.quad((x0, 0, FLOOR + .16), (x1, 0, FLOOR + .16), (x1, 0, FLOOR + .70), (x0, 0, FLOOR + .70), 'em_led', uv=(x0 / 6.8, .752, x0 / 6.8 + n, .998), col='#c8c8d4')


def floor_seats(k):
    """Folding chairs on the arena floor: 3D people sprinkled through the front row, cards behind."""
    front = ['watch_b', 'clap_a', 'watch_a', 'fan_a', 'clap_b', 'lean_a', 'watch_c', 'fan_b']
    n = 0
    with k.part('chairs', .5):
        for s in range(4):
            for row in range(6):
                d = 8.05 + row * .92
                w = 6.3
                x = -w + (row % 2) * .28
                while x < w:
                    if s == 2 and abs(x) < 2.35:
                        x += .56
                        continue
                    p = rot(0, 0, 90 * s) @ T(x, -d, 0)
                    q = p.translation
                    if row == 0 and int(round((x + 9) / .56)) % (3 if s == 2 else 9) == 0:
                        k.person(front[n % len(front)], q.x, q.y, FLOOR, 90 * s + 180)
                        n += 1
                        P.folding_chair(k, q.x, q.y + (0 if s % 2 else (.02 if s == 2 else -.02)), FLOOR, 90 * s + 180)
                    elif k.rnd.random() < .95:
                        k.seat(q.x, q.y, FLOOR)
                    x += .56


def outline(d, r, n):
    """Points on a rounded square of half size d, corner radius r, starting mid +x side, with arc length."""
    pts = []
    straight = d - r
    for q in range(4):
        a0 = q * math.pi / 2
        c, s = math.cos(a0), math.sin(a0)
        for i in range(n):
            t = i / n
            pts.append((d, -straight + 2 * straight * t, c, s))
        for i in range(n):
            a = math.pi / 2 * i / n
            pts.append((straight + r * math.cos(a), straight + r * math.sin(a), c, s))
    return np.array([(x * c - y * s, x * s + y * c) for x, y, c, s in pts])


def walk(P0, step):
    """Even positions along a closed outline."""
    L = np.linalg.norm(np.diff(np.vstack([P0, P0[:1]]), axis=0), axis=1)
    S = np.concatenate([[0], np.cumsum(L)])
    Q = np.vstack([P0, P0[:1]])
    n = int(S[-1] / step)
    t = np.arange(n) * S[-1] / n
    return np.stack([np.interp(t, S, Q[:, 0]), np.interp(t, S, Q[:, 1])], 1), t


def near_aisle(x, y):
    """Stairs every 20 degrees or so, seen from the ring."""
    a = math.degrees(math.atan2(y, x)) % 30
    d = math.hypot(x, y)
    return abs(a - 15) * math.pi / 180 * d < .62


def on_stage(x, y):
    return y > 11 and abs(x) < 12.4


def bowl(k):
    n = 7
    tiers = [(14.0, -.55, 13, .84, .40, .55), (26.4, 7.7, 6, .86, .52, .66)]
    with k.part('bowl', .16):
        for d0, z0, rows, run, rise, _ in tiers:
            for i in range(rows):
                d, z = d0 + i * run, z0 + i * rise
                a, b = outline(d, d - 7.5, n), outline(d + run, d + run - 7.5, n)
                m = len(a)
                V, F = [], []
                lowz = (FLOOR if d0 < 20 else z - 1.0) if i == 0 else z - rise
                V += [(x, y, lowz) for x, y in a] + [(x, y, z) for x, y in a] + [(x, y, z) for x, y in b]
                for j in range(m):
                    q = (j + 1) % m
                    mid = (a[j] + a[q]) / 2
                    if on_stage(*mid):
                        continue
                    F += [[q, j, m + j, m + q], [m + q, m + j, 2 * m + j, 2 * m + q]]
                k.add(V, F, 'concrete', col='#6d7086')
        # Fascia between the decks and the back wall.
        for d, z0, z1, c in ((25.3, 4.6, 7.8, '#23252f'), (31.7, 10.7, 15.6, '#15161e')):
            a = outline(d, d - 7.5, n)
            m = len(a)
            V = [(x, y, z0) for x, y in a] + [(x, y, z1) for x, y in a]
            k.add(V, [[(j + 1) % m, j, m + j, m + (j + 1) % m] for j in range(m) if d > 30 or not on_stage(*((a[j] + a[(j + 1) % m]) / 2))], 'paint', col=c)
    with k.part('ribbon', 1, 'emit'):
        a = outline(25.2, 17.7, n)
        m = len(a)
        u = 0
        for j in range(m):
            p, q = a[j], a[(j + 1) % m]
            L = np.linalg.norm(q - p)
            if on_stage(*((p + q) / 2)):
                continue
            k.quad((q[0], q[1], 6.45), (p[0], p[1], 6.45), (p[0], p[1], 7.35), (q[0], q[1], 7.35), 'em_led', uv=(-(u + L) / 20, .752, -u / 20, .998), col='#9a9aa6')
            u += L
        # Aisle step lights.
        for d0, z0, rows, run, rise, _ in tiers[:1]:
            for s in range(12):
                a = math.radians(15 + 30 * s)
                for i in range(0, rows, 2):
                    d = d0 + i * run + .02
                    o = outline(d, d - 7.5, 40)
                    j = int(np.argmin(np.abs((np.arctan2(o[:, 1], o[:, 0]) - a + math.pi) % math.tau - math.pi)))
                    x, y = o[j] * .999
                    if not on_stage(x, y):
                        k.box((x, y, z0 + i * rise - .06), (.10, .10, .035), 'em_lamp', '#6a4a22')
    for d0, z0, rows, run, rise, step in tiers:
        for i in range(rows):
            d = d0 + i * run + .45
            for x, y in walk(outline(d, d - 7.5, 24), step)[0]:
                if on_stage(x, y) or near_aisle(x, y) or k.rnd.random() > (.95 if d0 < 20 else .86):
                    continue
                k.seat(x, y, z0 + i * rise)


def stage(k):
    y = STAGE
    with k.part('ramp', .45):
        k.box((0, (8.2 + y) / 2, FLOOR + .16), (3.0, y - 8.2, .32), 'paint', '#20222c', skip='z')
        k.box((0, y + 1.8, FLOOR + .5), (24.6, 5.0, 1.0), 'paint', '#1c1e28', skip='z')
        for i in range(3):
            k.box((0, y - .85 + i * .3, FLOOR + .40 + i * .22), (3.4, .3, .22), 'paint', '#2a2c38')
    with k.part('stage', .35):
        # Portal with ribs, then flat dressed wings.
        for s in (-1, 1):
            for i in range(4):
                k.box((s * (1.7 + i * .28), y + .4 + i * .7, 2.0 + i * .10), (.34, .5, 5.0 + i * .2), 'paint', ('#2b2f42', '#232637', '#1c1f2e', '#161824')[i], b=.03)
            k.box((s * 7.6, y + 2.0, 4.2), (9.6, .4, 9.6), 'paint', '#14151e')
            for j in range(5):
                k.box((s * (3.4 + j * 2.1), y + 1.6, 4.0), (.16, .4, 9.2), 'paint', '#262a3c')
        k.box((0, y + .6, 4.75), (3.9, .9, .5), 'paint', '#2b2f42', b=.03)
        k.box((0, y + 2.0, 7.4), (6.2, .4, 5.0), 'paint', '#14151e')
        for x, z, w, h in ((0, 6.85, 7.4, 3.7), (-7.7, 4.6, 6.6, 3.3), (7.7, 4.6, 6.6, 3.3)):
            k.box((x, y + 1.0, z), (w + .3, .3, h + .3), 'paint', '#0f1016', b=.03)
        P.truss(k, (-12.4, y + .2, 9.4), (12.4, y + .2, 9.4), .5, .035, .8, '#5a5d66', 4)
        for x in (-12.2, 12.2):
            P.truss(k, (x, y + .2, FLOOR), (x, y + .2, 9.4), .5, .035, .8, '#5a5d66', 4)
        for i in range(9):
            x = -10.4 + i * 2.6
            c = ('#ff5a78', '#6a8cff', '#c07aff')[i % 3]
            P.par_can(k, x, y - .1, 9.0, (x * .6, 10, 0), c, .16)
            k.halo(x, y - .5, 8.9, c, 1.7, .7)
    with k.part('stagescreens', 1, 'emit'):
        yy = y + .84
        k.quad((-3.7, yy, 5.0), (3.7, yy, 5.0), (3.7, yy, 8.7), (-3.7, yy, 8.7), 'em_screen', uv=(0, .002, 1, .498))
        for x in (-7.7, 7.7):
            k.quad((x - 3.3, yy, 2.95), (x + 3.3, yy, 2.95), (x + 3.3, yy, 6.25), (x - 3.3, yy, 6.25), 'em_screen', uv=(0, .502, 1, .998))
        # Portal light: vertical bars and a dim back glow.
        for s in (-1, 1):
            for i in range(4):
                X = s * (1.5 + i * .28)
                k.quad((X - .03, y + .14 + i * .7, FLOOR + 1.0), (X + .03, y + .14 + i * .7, FLOOR + 1.0), (X + .03, y + .14 + i * .7, 4.5), (X - .03, y + .14 + i * .7, 4.5), 'em_lamp', col=('#6d2436', '#5a2a5e', '#38307a', '#24408a')[i])
            k.box((s * 1.47, (8.3 + y - .9) / 2, FLOOR + .33), (.05, y - 9.2, .03), 'em_lamp', '#22388a')
        k.quad((-1.6, y + 3.4, FLOOR + 1.0), (1.6, y + 3.4, FLOOR + 1.0), (1.6, y + 3.4, 4.5), (-1.6, y + 3.4, 4.5), 'em_led', uv=(0, .02, .12, .22), col='#2a2440')
    for s in (-1, 1):
        k.person('guard_a', s * 1.95, 8.0, FLOOR, -s * 6, 10)
        k.person('guard_a', s * 2.0, 12.8, FLOOR, s * 12, 10)
    with k.part('aislerail', .4):
        for s in (-1, 1):
            for i in range(9):
                yy = 9.0 + i * 1.55
                k.tube([(s * 2.0, yy - .72, FLOOR), (s * 2.0, yy - .72, FLOOR + 1.05), (s * 2.0, yy + .72, FLOOR + 1.05), (s * 2.0, yy + .72, FLOOR)], .022, 5, 'paint', '#6d7078')
                k.tube([(s * 2.0, yy - .72, FLOOR + .25), (s * 2.0, yy + .72, FLOOR + .25)], .016, 4, 'paint', '#6d7078')


def rig(k):
    """Ring truss with lamps, centre-hung screens, line arrays."""
    H, S = 7.35, 4.15
    with k.part('rig', .45):
        for s in range(4):
            with k.at(rot(0, 0, 90 * s)):
                P.truss(k, (-S - .2, -S, H), (S + .2, -S, H), .42, .026, .62, '#9296a0', 4)
                for i in range(6):
                    x = -3.5 + i * 1.4
                    P.par_can(k, x, -S + .02, H - .42, (x * .35, -.6, 0), '#fff0d8', .15)
                    k.halo(x, -S + .1, H - .6, '#ffe6c4', .75, .55)
                for x in (-S, ):
                    k.tube([(x, -S, H + .2), (x * .75, -S * .75, 11)], .012, 4, 'paint', '#55585f')
        for s in range(4):
            with k.at(rot(0, 0, 90 * s) @ T(0, -2.6, 12.0) @ rot(8, 0, 0)):
                k.box((0, .12, 0), (4.9, .2, 2.6), 'paint', '#121319', b=.03)
        k.box((0, .05, 10.78), (4.1, 2.2, .26), 'paint', '#121319', b=.03)
        k.lathe([(4.3, 10.1), (4.4, 10.15), (4.4, 10.65), (4.3, 10.7)], 28, (0, 0, 0), 'paint', '#1a1b22', caps=(False, False), smooth=False)
        for x, y, r in ((-8.4, 9.5, 30), (8.4, 9.5, -30), (-9.5, -8.4, 120), (9.5, -8.4, -120)):
            P.speaker_stack(k, x, y, 9.4, 6, r)
            k.tube([(x, y, 9.6), (x, y, 14)], .012, 4, 'paint', '#4a4c52')
    with k.part('hang', 1, 'emit'):
        for s in range(4):
            with k.at(rot(0, 0, 90 * s) @ T(0, -2.6, 12.0) @ rot(8, 0, 0)):
                k.quad((-2.35, 0, -1.2), (2.35, 0, -1.2), (2.35, 0, 1.2), (-2.35, 0, 1.2), 'em_screen', uv=(0, .502 if s % 2 else .002, 1, .998 if s % 2 else .498))
        # Seen from the canvas after a knockdown.
        k.quad((-1.9, 1.0, 10.62), (1.9, 1.0, 10.62), (1.9, -.9, 10.62), (-1.9, -.9, 10.62), 'em_screen', uv=(0, .002, 1, .498), col='#b0b0b8')
        n = 28
        for i in range(n):
            a, b = i / n * math.tau, (i + 1) / n * math.tau
            r = 4.42
            k.quad((math.cos(a) * r, math.sin(a) * r, 10.17), (math.cos(b) * r, math.sin(b) * r, 10.17), (math.cos(b) * r, math.sin(b) * r, 10.63), (math.cos(a) * r, math.sin(a) * r, 10.63), 'em_led', uv=(i / n * 4, .752, (i + 1) / n * 4, .998))


def lights(k):
    # The ring: a warm white grid from the truss, slightly stronger from behind the player.
    for s in range(4):
        a = math.radians(90 * s)
        for q in (-2.4, 0, 2.4):
            x, y = q * math.cos(a) + 4.1 * math.sin(a), q * math.sin(a) - 4.1 * math.cos(a)
            k.spot((x, y, 6.75), (x * .4, y * .4, 0), 84, 330 if s else 400, '#fff2e2', blend=.8, radius=.2)
    # Soft box over everything: ropes, posts, crew and the first rows live off this.
    k.area((0, 0, 7.0), (0, 0, 0), 8.0, 900, '#fff1de')
    k.area((0, 0, 4.6), (0, 0, 20), 5.0, 190, '#ffe9d0')
    # Colour wash on the stands and the walkout.
    for a, c in ((35, '#3a55ff'), (145, '#5a3cff'), (215, '#3a62ff'), (325, '#8a3cff')):
        r = math.radians(a)
        k.spot((math.cos(r) * 7, math.sin(r) * 7, 12.5), (math.cos(r) * 19, math.sin(r) * 19, 1.5), 80, 2600, c, blend=1, radius=.5)
    for a, c in ((0, '#ff3c60'), (180, '#ff3c60'), (270, '#6a50ff')):
        r = math.radians(a)
        k.spot((math.cos(r) * 7, math.sin(r) * 7, 12.5), (math.cos(r) * 18, math.sin(r) * 18, 1.0), 70, 1700, c, blend=1, radius=.5)
    k.area((0, STAGE + 3.0, 2.0), (0, 0, 0), 3.0, 260, '#7a5cff', sy=4)
    for s in (-1, 1):
        k.spot((s * 9, STAGE - 5, 9.5), (s * 7, STAGE + 2, 3), 70, 700, '#ff3f6a' if s < 0 else '#3f74ff', blend=1, radius=.3)
        k.spot((s * 3, 14, 9.5), (s * .5, 16, FLOOR), 60, 260, '#6a7cff', blend=1, radius=.3)


def halos(k):
    for x, z in ((0, 6.85), (-7.7, 4.6), (7.7, 4.6)):
        k.halo(x, STAGE, z, '#5a6cff' if x > 0 else '#ff5a78' if x < 0 else '#c8b4ff', 6.0, .13)
    k.halo(0, STAGE + .5, 1.6, '#8a6cff', 3.4, .22)


BAKE = dict(size=2048, samples=64, world='#0a1024', world_k=.35, bounces=3, expose=.92)
