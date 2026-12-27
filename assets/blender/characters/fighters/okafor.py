"""Amara Okafor: tall champion, braids tied back, purple and orange."""
import math
import numpy as np
from mathutils import Vector
from lib import hair as hr, kit, looks as lk, paint, skin as sk
from lib.core import BI, BONES, N_BODY, smoothstep, unit
from lib.garments import lycra, top
from lib.glb import Part
from lib.kit import cotton

LINE = [(-0.165, 0.798), (-0.146, 0.7965), (-0.132, 0.793), (-0.120, 0.784), (-0.108, 0.768), (-0.098, 0.755), (-0.090, 0.748), (-0.0865, 0.735), (-0.0855, 0.720), (-0.0665, 0.719), (-0.0655, 0.742), (-0.036, 0.742),
        (-0.030, 0.722), (-0.022, 0.695), (-0.008, 0.676), (0.004, 0.668), (0.03, 0.664)]
hairline = lk.scalp(line=LINE, soft=0.008)
FRONT, BACK = np.array([0, -0.150, 0.742]), np.array([0, 0.030, 0.790])


def row_path(S, phi, n, end=0.93):
    """Points over the skull from the hairline to the tie, in the plane turned by phi about the front to back axis."""
    ax = unit(BACK - FRONT)
    up = unit(np.array([0, 0, 1.0]) - ax * ax[2])
    side = np.cross(up, ax)
    d = up * math.cos(phi) + side * math.sin(phi)
    pts = []
    for t in np.linspace(0.0, end, 90):
        o = FRONT + (BACK - FRONT) * t
        hit = S.tree.ray_cast(Vector(o + d * 0.2), Vector(-d), 0.2)
        if hit[0] is None:
            continue
        p = np.array(hit[0])
        if sk.scalp_field(p[None], LINE)[0] > 0.0008:
            pts.append((p, hit[2]))
    p = np.array([q[0] for q in pts])
    s = np.append(0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1)))
    k = np.interp(np.linspace(0, s[-1], n), s, np.arange(len(p)))
    i = np.round(k).astype(int)
    return p[i], [pts[j][1] for j in i]


def braids(h, sc, rng):
    out = []
    S = sc.S
    n = 19
    ends = []
    rows = [-1.33, -1.02, -0.72, -0.43, -0.145, 0.145, 0.43, 0.72, 1.02, 1.33]
    for r, phi in enumerate(rows):
        c, fi = row_path(S, phi, n)
        P, U = [], []
        for q in c:
            co, _, t, _ = S.tree.find_nearest(Vector(q))
            a, b, d = S.c[h.tris[t]]
            nn = np.cross(b - a, d - a)
            m = nn @ nn
            u1, u2 = np.cross(d - b, q - b) @ nn / m, np.cross(a - d, q - d) @ nn / m
            w = np.clip([u1, u2, 1 - u1 - u2], 0, 1)
            w = w / w.sum()
            P.append((h.v[h.tris[t]] * w[:, None]).sum(0))
            U.append(unit((h.n[h.tris[t]] * w[:, None]).sum(0)))
        P, U = np.array(P), np.array(U)
        P = P + U * 0.0018
        for _ in range(2):
            P[1:-1] = 0.5 * P[1:-1] + 0.25 * (P[:-2] + P[2:])
        out.append(hr.tube(P, lambda f: 0.0068 * (0.36 + 0.64 * min(f * 5, 1) ** 0.7), 6, hr.BRAID, 6, U, h, sc, squash=0.80, tint=0.92 + 0.12 * (r % 2)))
        ends.append(P[-1])
    # Tail: loose plaits gathered in a tie behind the crown, falling between the shoulder blades.
    base = np.mean(ends, 0) + np.array([0, 0.012, 0.004])
    fall = h.head['spine_03'] + [0, 0.13, 0.10]
    for i in range(11):
        a = i * 2.39996
        rr = 0.013 * math.sqrt((i + 0.5) / 11)
        o = np.array([math.cos(a) * rr, 0, math.sin(a) * rr])
        L = rng.uniform(0.86, 1.05)
        sx = (i / 10 - 0.5) * 2
        p0 = base + o * 0.6
        p1 = base + o + [0.010 * sx, 0.045 + 0.006 * math.cos(a), 0.014 + 0.004 * math.sin(a)]
        p2 = base + [0.030 * sx, 0.074 + 0.010 * math.cos(a * 2), -0.060]
        p3 = np.array([0.042 * sx, 0, 0]) + base * [1, 0, 0] + [0, max(fall[1], base[1] + 0.055) + 0.006 * math.sin(a * 3), base[2] - 0.17 * L]
        p4 = p3 + [0.012 * sx, -0.012, -0.13 * L]
        from lib import sdf
        P = sdf.spline([p0, p1, p2, p3, p4], 13)
        U = np.tile([0, 1.0, 0.25], (13, 1))
        t = hr.tube(P, lambda f: 0.0062 * (1 - 0.35 * f), 5, hr.BRAID, 12, U, h, sc, squash=0.95, tint=0.90 + 0.2 * rng.random())
        k = np.clip((base[2] - t.v[:, 2]) / 0.30, 0, 1)
        t.w[:] = 0
        t.w[:, BI['head']] = 1 - 0.75 * smoothstep(k, 0.15, 1.0)
        t.w[:, BI['spine_03']] = 1 - t.w[:, BI['head']]
        out.append(t)
    h.tie = base
    return out


def hair_tie(h, S, full, KIT, size):
    """A thick orange band holding the tail."""
    sc = hr.Scalp(h, S)
    parts = braids(h, sc, np.random.default_rng(1))
    b = h.tie + [0, 0.020, 0.006]
    box = KIT['misc']
    seg, sides = 12, 6
    v, uv = [], []
    ax = unit(np.array([0, 1.0, 0.25]))
    u = np.array([1.0, 0, 0])
    w = np.cross(ax, u)
    for i in range(seg + 1):
        a = 2 * math.pi * i / seg
        r = u * math.cos(a) + w * math.sin(a)
        for k in range(sides + 1):
            e = 2 * math.pi * k / sides
            v.append(b + r * (0.0165 + 0.0060 * math.cos(e)) + ax * 0.0085 * math.sin(e))
            uv.append((box[0] + (box[2] - box[0]) * i / seg, box[1] + (box[3] - box[1]) * k / sides))
    m = sides + 1
    q = np.array([(i * m + k, (i + 1) * m + k, (i + 1) * m + k + 1, i * m + k + 1) for i in range(seg) for k in range(sides)])
    v = np.array(v)
    p = Part('Tie', 'kit', v, q, np.array(uv), None)
    ctr = b + np.repeat(np.array([u * math.cos(2 * math.pi * i / seg) + w * math.sin(2 * math.pi * i / seg) for i in range(seg + 1)]), m, 0) * 0.0165
    if ((v - ctr) * p.n).sum() < 0:
        p = Part('Tie', 'kit', v, q[:, ::-1], np.array(uv), None)
    p.n = unit(v - ctr)
    p.w = np.zeros((len(v), len(BONES)))
    p.w[:, BI['head']] = 1
    p.box = box
    return [p], [(p, kit.paint_band_part(p, size, cotton('#ff8a1f', rib=40, dirt=0.05)))], np.zeros(N_BODY, bool)


FIGHTER = {
    'id': 'okafor', 'seed': 51, 'height': 1.81,
    'refine': 0.0009, 'refine_body': 0.0018,
    'macro': {'gender': 0.0, 'age': 0.47, 'muscle': 0.86, 'weight': 0.43, 'height': 0.72, 'proportions': 0.85, 'cupsize': 0.30, 'firmness': 0.9, 'race': {'african': 1.0}},
    'targets': {
        'head-oval': 0.4, 'chin-jaw-drop-incr': 0.15, 'chin-width-decr': 0.4, 'chin-prominent-incr': 0.2, '*-cheek-bones-incr': 0.75, '*-cheek-volume-decr': 0.35, 'nose-scale-horiz-incr': 0.1, 'nose-width2-decr': 0.2, 'mouth-scale-horiz-incr': 0.2,
        'mouth-lowerlip-volume-incr': 0.2, '*-eye-corner2-up': 0.3, '*-eye-height2-decr': 0.75, '*-eye-height1-decr': 0.5, '*-eye-height3-decr': 0.5, 'eyebrows-trans-down': 0.6, 'chin-bones-decr': 0.3, 'nose-volume-decr': 0.25, 'neck-scale-vert-incr': 0.3, 'neck-scale-horiz-incr': 0.1, 'forehead-trans-backward': 0.2,
        'torso-vshape-incr': 0.65, 'torso-scale-horiz-incr': 0.35, 'torso-muscle-dorsi-incr': 0.45, '*-upperarm-shoulder-muscle-incr': 0.75, '*-upperarm-muscle-incr': 0.6, '*-lowerarm-muscle-incr': 0.6, 'stomach-tone-incr': 1.0, 'hip-scale-horiz-decr': 0.35,
        '*-upperleg-muscle-incr': 0.6, '*-lowerleg-muscle-incr': 0.7, 'buttocks-volume-decr': 0.2,
    },
    'skin': {
        'seed': 51, 'base': {'young_african_female': 1.0}, 'tone': '#5f3b28', 'contrast': 0.85, 'muscle': 0.8, 'ripped': 0.7,
        'redness': 0.14, 'flush': '#7a3524', 'lips': '#6d3a37', 'lip_amount': 0.6, 'nipple': '#3a201a', 'socket': '#7a4a40', 'eye_shadow': 0.55, 'veins': 0.6, 'sweat': 0.8, 'photo_relief': 0.5, 'pores': 0.6,
        'eyes': {'iris': '#22110a', 'inner': '#3f2212', 'sclera': '#cfc2b5', 'red': 0.2},
        'mouthguard': {'color': '#ff8a1f', 'stripe': '#5b2a9d'},
        'scars': [{'pts': [(-0.052, -0.128, 0.713), (-0.047, -0.133, 0.707)], 'r': 0.0008, 'color': '#94664c', 'k': 0.5}],
        'hair_paint': [
            {'field': hairline, 'count': 90000, 'length': 0.004, 'flow': lk.back, 'color': '#0b0706', 'shade': 0.80, 'weight': 0.8, 'mess': 0.2},
            {'field': lk.brows(thick=0.66, arch=0.0004, shift=-0.0004, slope=0.0010), 'count': 3128, 'length': 0.0056, 'flow': sk.brow_flow, 'color': '#0a0706', 'shade': 0.16, 'weight': 0.75, 'tones': (0.7, 1.0, 1.9), 'mess': 0.10},
        ],
    },
    'hair': {'colors': ['#120c0a', '#1b1310', '#0c0807'], 'lash': '#050303', 'lash_len': 0.85, 'rough': 0.55, 'braid_thread': '#8f6a2c', 'custom': [braids]},
    'garments': [top({'neck_w': 0.066, 'front_drop': 0.105, 'back_drop': 0.070, 'arm_w': 0.086, 'arm_h': 0.098, 'bottom': 0.272, 'off': 0.0028, 'smooth': 5, 'inset': 0.012, 'paint': lycra('#5b2a9d', '#ff8a1f', '#3a1a68', '#ff8a1f')}), hair_tie],
    'gloves': {'scale': 0.955, 'accent': '#3b1c6b', 'trim': '#ff8a1f', 'panels': ('palm', 'knuckle'), 'closure': 'laces', 'patch': 'AO', 'patch_color': '#ff8a1f', 'binding': '#3b1c6b', 'gloss': 0.30, 'scuff': 0.05, 'lace': '#ff8a1f', 'thread': '#ff8a1f'},
    'trunks': {
        'waist': 0.600, 'hem': 0.372, 'full': 1.14, 'seed': 43, 'color': '#5b2a9d', 'thread': '#ff8a1f', 'slit': 0.10, 'piping': '#ff8a1f', 'ease': 0.032, 'leg_ease': 0.036,
        'side_bands': [(0.0, 0.030, '#ff8a1f'), (0.036, 0.041, '#f3c64b')], 'extra': lk.triangles(['#ff8a1f', '#2c1450', '#f3c64b', '#ff8a1f'], 0.052, 0.042, 2),
        'band_color': '#2c1450', 'band_lines': [(0.0, 0.10, '#ff8a1f'), (0.90, 1.0, '#ff8a1f')], 'name': 'OKAFOR', 'name_color': '#ff9a35', 'name_h': 0.60, 'band': 0.050,
    },
    'boots': {'top': 0.165, 'color': '#4a2183', 'accent': '#ff8a1f', 'accents': ('heel', 'toe'), 'bar': '#f3c64b', 'bars': 2, 'lace': '#f6f1e6', 'sole': '#f1ece0', 'tongue': '#2c1450', 'rough': 0.36, 'dirt': 0.2},
    'bands': [
        {'from': 'calf_', 'to': 'foot_', 't0': 0.455, 't1': 0.585, 'off': 0.0055, 'seg': 22, 'box': 'sock', 'allow': ['calf_', 'foot_'], 'paint': cotton('#f0ebe0', stripes=[(0.55, 0.72, '#ff8a1f')]), 'rows': 4},
        {'from': 'lowerarm_', 'to': 'hand_', 't0': 0.50, 't1': 0.69, 'off': 0.0042, 'box': 'wrap', 'allow': ['lowerarm_', 'hand_'], 'paint': cotton('#efe8d8', wrap=True)},
    ],
}
