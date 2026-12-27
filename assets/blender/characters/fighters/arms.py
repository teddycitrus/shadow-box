"""First person arms: both arms with taped gloves, from just below the shoulder down, in one skin that bends at the
elbow, in the base rig's rest pose.

The skin is painted close to white; the game multiplies it with a skin tone. Texture and mesh go to the parts the owner
sees: the back of the glove, the knuckles, the thumb and the top of the forearm."""
import math
import os
import numpy as np
from lib import body, core, fighter, gloves, glb, kit, looks as lk, paint, skin
from lib.cache import cached, digest
from lib.core import BI, BONES, N_BODY, smoothstep, unit
from lib.kit import cotton

GLOVE = {'scale': 1.0, 'accent': '#141416', 'trim': '#f0ede4', 'panels': ('palm', 'thumb'), 'closure': 'tape', 'bead': 0.0030, 'tape': '#ece7db', 'binding': '#ece7db', 'thread': '#f0ede4', 'gloss': 0.32, 'scuff': 0.10}
SKIN = {'seed': 5, 'base': {'middleage_caucasian_male': 1.0}, 'tone': '#f0e4da', 'contrast': 0.9, 'muscle': 1.1, 'ripped': 0.9, 'redness': 0.12, 'flush': '#d08a74', 'veins': 1.1, 'sweat': 0.9, 'pores': 1.4,
        'hair_paint': [{'field': lk.limbs(0.8, 0.0), 'count': 26000, 'length': 0.011, 'flow': lk.down, 'color': '#5a4236', 'shade': 0.0, 'weight': 0.4, 'mess': 0.5, 'cover': 0.6}]}


def close_end(p, a, y):
    """Caps the open end at the shoulder, so nobody looks into a hollow arm."""
    e = np.concatenate([p.t[:, [0, 1]], p.t[:, [1, 2]], p.t[:, [2, 0]]])
    uv = np.concatenate([p.uv[:, [0, 1]], p.uv[:, [1, 2]], p.uv[:, [2, 0]]])
    # Corners repeat along the texture seam, so match by place.
    _, at = np.unique(np.round(p.v, 6), axis=0, return_inverse=True)
    key = np.sort(at.ravel()[e], 1)
    _, inv, cnt = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    rim = (cnt[inv.ravel()] == 1) & (((p.v[e].mean(1) - a) @ y) < 0.03)
    e, uv = e[rim], uv[rim]
    c = p.v[np.unique(e)].mean(0) - y * 0.03
    p.v = np.vstack([p.v, c])
    p.n = np.vstack([p.n, -y])
    k = len(p.v) - 1
    p.t = np.concatenate([p.t, np.stack([e[:, 1], e[:, 0], np.full(len(e), k)], 1)])
    p.uv = np.concatenate([p.uv, np.stack([uv[:, 1], uv[:, 0], uv.mean(1)], 1)])
    p.w = np.vstack([p.w, p.w[-1]])
    p.src = np.zeros(len(p.t), int)
    p.attrs = {}
    return p


def build(out, draft):
    base = {'id': 'arms', 'height': 1.80, 'macro': {'gender': 1.0, 'age': 0.5, 'muscle': 0.92, 'weight': 0.5, 'height': 0.6, 'proportions': 0.7},
            'targets': {'*-lowerarm-muscle-incr': 0.5}}
    h = fighter.human(base)
    size, gsize = (1024, 1024) if draft else (2048, 2048)
    full, _, _ = body.build_skin(h, {'glove': 0.05, 'boot': 0, 'waist': -9, 'hem': 9}, {'caucasian': 1.0})
    o, a, b = h.head['upperarm_l'], h.head['lowerarm_l'], h.head['hand_l']
    L, U = np.linalg.norm(b - a), np.linalg.norm(a - o)
    y, yu = unit(b - a), unit(a - o)
    q = h.v[:N_BODY]
    # Length along the bent arm: below 0 on the upper arm, above on the forearm, changing over in the middle of the elbow.
    fore, up = (q - a) @ y, (q - a) @ yu
    m = smoothstep(fore + up, -0.05, 0.05)
    t = up * (1 - m) + fore * m
    top = -U * 0.86
    on = (h.weights[:N_BODY][:, [BI['lowerarm_l'], BI['hand_l'], BI['upperarm_l']]].sum(1) > 0.5) & (t > top) & (t < L - 0.05)
    keep = on[full.t].all(1)
    h.used = np.zeros(len(h.q), bool)
    h.used[full.src[keep]] = True
    keep = h.used[full.src]

    def around(axis):
        x = unit(np.cross(axis, [0, 0, 1.0]))
        z = np.cross(x, axis)
        if z[2] < 0:
            x, z = -x, -z
        e = q - a - np.outer((q - a) @ axis, axis)
        return e @ x, e @ z
    # Unroll the arm: angle across, length up, the seam on the underside.
    (xf, zf), (xu, zu) = around(y), around(yu)
    ang = np.arctan2(xu * (1 - m) + xf * m, zu * (1 - m) + zf * m)
    u = ang[full.t]
    wrap = np.ptp(u, axis=1) > math.pi
    u = np.where(wrap[:, None] & (u < 0), u + 2 * math.pi, u)
    # Triangles that cross the seam are laid out past the right border strip.
    uv = np.stack([0.02 + (u + math.pi) / (2 * math.pi) * 0.86, 0.01 + (t[full.t] - top) / (L - top - 0.03) * 0.97], -1)
    S = skin.Surface(h)
    S.lay_out(uv, keep)
    full.uv = uv
    ao = 0.75 + 0.25 * smoothstep(L - 0.02 - t, 0.05, 0.12)
    # One lit from everywhere arm: only the cuff darkens it.
    bimg, nimg, oimg, _ = skin.paint_skin(h, S, full, ao, SKIN, size)
    fighter.log('arm skin')
    arm = full.subset(keep, 'Arm', morphs=[])
    for tol in (0.0002, 0.0002):
        arm = glb.refine(arm, tol)
    arm = close_end(arm, o + yu * (U + top), yu)
    # The elbow bends with the body's own weights; past it only the wrist matters.
    bend = arm.w[:, BI['upperarm_l']] / np.maximum(1e-6, arm.w[:, BI['upperarm_l']] + arm.w[:, BI['lowerarm_l']] + arm.w[:, BI['hand_l']])
    f = (arm.v - a) @ y
    bump = smoothstep(f, L - 0.03, L + 0.01)
    bend = np.where((arm.v - a) @ yu + f < -0.16, 1.0, np.where(f > 0.09, 0.0, bend))
    arm.w = np.zeros((len(arm.v), len(BONES)))
    arm.w[:, BI['hand_l']] = bump
    arm.w[:, BI['upperarm_l']] = bend * (1 - bump)
    arm.w[:, BI['lowerarm_l']] = (1 - bend) * (1 - bump)
    gd = {**GLOVE, 'cuff_scale': 0.95}
    gp, gm = cached(f'glove_arms_{gsize}', digest(('sdf.py', 'solid.py', 'gloves.py'), sorted(gd.items())), lambda: gloves.build(gd, gsize, 3600, 0.0052))
    parts = []
    KB, KN, KO = (np.tile(np.array(c, np.float32), (512, 512, 1)) for c in ((0.5, 0.5, 0.5), (0.5, 0.5, 1), (1, 0.8, 0)))
    wraps = []
    for s in 'lr':
        o, R = core.glove_frame(h, s)
        g = gloves.place(gp, o, R, s == 'r')
        g.w = np.zeros((len(g.v), len(BONES)))
        k = smoothstep(gp.v[:, 1], -0.105, -0.025)
        g.w[:, BI[f'hand_{s}']], g.w[:, BI[f'lowerarm_{s}']] = k, 1 - k
        parts.append(g)
    wr = kit.sleeve(h, a, b, 0.47, 0.70, 0.0040, (0, 0, 1, 0.25), ['lowerarm_l', 'hand_l'], 3, 32)
    kit.paint_band_part(wr, 512, cotton('#e9e3d4', wrap=True))(KB, KN, KO, np.ones(len(wr.v)))
    wraps = [wr, kit.mirror(wr)]
    w = glb.Writer()
    w.material('skin', paint.to_image('skin_base', paint.to_srgb(bimg), True), paint.to_image('skin_normal', nimg), paint.to_image('skin_orm', oimg))
    w.material('glove', paint.to_image('glove_base', np.concatenate([paint.to_srgb(gm[0][..., :3]), gm[0][..., 3:]], -1), True), paint.to_image('glove_normal', gm[1]), paint.to_image('glove_orm', gm[2]))
    w.material('kit', paint.to_image('kit_base', paint.to_srgb(KB), True), paint.to_image('kit_normal', KN), paint.to_image('kit_orm', KO), doubleSided=True)
    w.skeleton(h.rig, ['upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r'])
    n = sum(w.mesh(p) for p in (glb.join('Arms', [arm, kit.mirror(arm)]), glb.join('Wraps', wraps), glb.join('Gloves', parts)))
    path = os.path.join(out, 'arms.glb')
    fighter.log(f'{path}: {n} triangles, {w.save(path) / 1e6:.2f} MB')


FIGHTER = {'id': 'arms', 'parts_only': build}
