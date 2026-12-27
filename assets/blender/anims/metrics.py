"""Numbers for the review: how far variants are apart, foot slide, glove speed, joint limits, loop seams, pops."""
import numpy as np
import quat as Q
from rig import B, BONES
from motion import FPS, knuckles, stance_head
from export import split
from floor import lows

GROUND_FREE = ('ko_', 'down_', 'getup')


def resample(P, n=24):
    i = np.linspace(0, len(P) - 1, n)
    j = np.minimum(i.astype(int), len(P) - 2)
    u = (i - j)[:, None, None]
    return P[j] * (1 - u) + P[j + 1] * u


def one(rig, q):
    P, R = q.P, q.R
    m = {}
    D = lambda b: Q.mul(R[:, B[b]], Q.inv(np.broadcast_to(rig.R0[B[b]], (len(P), 4))))
    if q.impact is not None:
        s = 'l' if q.name.startswith(('jab', 'l')) else 'r'
        k = knuckles(rig, P, R, s)
        v = np.linalg.norm(np.gradient(k, 1 / FPS, axis=0), axis=1)
        i = int(round(q.impact * FPS))
        m['v_impact'], m['v_max'] = float(np.linalg.norm(k[i] - k[i - 1]) * FPS), float(v.max())     # speed on arrival
        m['v_back'] = float(v[i + 4:i + 30].max())
        m['at'] = [round(float(x), 3) for x in k[i]]
        m['reach'] = float(q.info['arm_' + s][i])
    if not q.name.startswith(GROUND_FREE):
        slide = 0
        for s in 'lr':
            b = P[:, B['ball_' + s]]
            on = b[:, 1] < rig.ball_h + 0.006
            d = np.linalg.norm(np.diff(b[:, [0, 2]], axis=0), axis=1)
            slide += float(d[on[1:] & on[:-1]].sum())
        m['slide_cm'] = slide * 100
    ang = lambda a, b: Q.angle(D(a), D(b))
    el = {}
    for s in 'lr':
        for a, b, c, n in (('upperarm_', 'lowerarm_', 'hand_', 'elbow_'), ('thigh_', 'calf_', 'foot_', 'knee_')):
            u, v = P[:, B[b + s]] - P[:, B[a + s]], P[:, B[c + s]] - P[:, B[b + s]]
            el[n + s] = np.degrees(np.arccos(np.clip(np.sum(Q.norm(u) * Q.norm(v), 1), -1, 1)))
    m['elbow_max'] = float(max(el['elbow_l'].max(), el['elbow_r'].max()))
    m['knee_max'] = float(max(el['knee_l'].max(), el['knee_r'].max()))
    m['trunk'] = float(ang('spine_03', 'pelvis').max())
    m['neck'] = float(ang('head', 'spine_03').max())
    # Limits: elbow 155, knee 150, trunk against hips 75, head against chest 80 degrees.
    m['limits'] = int((np.maximum(el['elbow_l'], el['elbow_r']) > 155).sum() + (np.maximum(el['knee_l'], el['knee_r']) > 150).sum()
                      + (ang('spine_03', 'pelvis') > 75).sum() + (ang('head', 'spine_03') > 80).sum())
    # A pop: a joint that changes speed by more than a hard punch does within one frame.
    acc = np.linalg.norm(np.diff(P, 2, axis=0), axis=2) * FPS
    m['pop'] = float(acc.max())
    j, i = np.unravel_index(acc.argmax(), acc.shape)
    m['pop_at'] = f'{BONES[i]} {j / FPS:.2f}'
    if q.loop:
        m['seam_cm'] = float(np.linalg.norm(P[0] - P[-1], axis=1).max() * 100)
        m['seam_v'] = float(np.linalg.norm((P[1] - P[0]) - (P[-1] - P[-2]), axis=1).max() * FPS)
    # gloves inside the head
    hd = P[:, B['head']] + Q.rot(D('head'), np.broadcast_to(np.array([0, 0.075, 0.03]), (len(P), 3)))
    near = min(np.linalg.norm(P[:, B['hand_' + s]] * 0.33 + knuckles(rig, P, R, s) * 0.67 - hd, axis=1).min() for s in 'lr')
    m['glove_head_cm'] = float((near - 0.155) * 100)
    if q.name.startswith(('idle', 'tired', 'hurt', 'guard')):
        m.update(view(rig, q))
    if q.impact is not None:
        m.update(head_travel(rig, q))
        m['cover_windup'] = view(rig, q, 3, int(q.load * FPS) + 1)['cover_max']
    low = lows(rig, P[::3], R[::3])
    m['floor_cm'] = float(low.min() * 100)
    return m


def variants(clips):
    """Mean distance between the joints of two variants of the same move at the same moment, in cm (the closest pair)."""
    groups = {}
    for c in clips:
        g, v = split(c['name'])
        if v:
            groups.setdefault(g, []).append(c)
    out = {}
    for g, cs in groups.items():
        if len(cs) < 2:
            continue
        ds = []
        for a in range(len(cs)):
            for b in range(a + 1, len(cs)):
                pa, pb = resample(cs[a]['P']), resample(cs[b]['P'])
                ds.append((float(np.linalg.norm(pa - pb, axis=2).mean() * 100), float(np.linalg.norm(pa - pb, axis=2).max() * 100), cs[a]['name'][-1:] if len(split(cs[a]['name'])[1]) == 1 else split(cs[a]['name'])[1], split(cs[b]['name'])[1]))
        ds.sort()
        out[g] = dict(n=len(cs), closest_mean=round(ds[0][0], 1), closest_peak=round(ds[0][1], 1), pair=f'{ds[0][2]}/{ds[0][3]}')
    return out


# ---- what the player sees: camera at (0, 1.6, 1.24) from the fighter's feet, in his own space
EYE = np.array([0.0, 1.6, 1.24])
CHIN, LIP, BROW, FACE = -0.088, -0.032, 0.06, 0.068       # heights above the head joint and half the width of the face


def glove_points(rig, s, step=5):
    p = next(p for p in rig.parts if p['name'] == 'Glove_' + s)
    return Q.rot(Q.inv(rig.R0[B['hand_' + s]]), p['v'][::step] - rig.P0[B['hand_' + s]])


def hull(p):
    p = p[np.lexsort((p[:, 1], p[:, 0]))]
    turn = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    out = []
    for q in (p, p[::-1]):
        h = []
        for x in q:
            while len(h) > 1 and turn(h[-2], h[-1], x) <= 0:
                h.pop()
            h.append(x)
        out += h[:-1]
    return np.array(out)


def inside(h, q):
    a, b = h, np.roll(h, -1, 0)
    return np.all((b[:, 0] - a[:, 0]) * (q[1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (q[0] - a[:, 0]) >= 0)


def seen(rig, P, R):
    """One frame from the player's eye, in metres at the depth of the face: how far each glove's top is under the chin,
    the free width between the gloves, and the share of the face from upper lip to brow that is covered."""
    D = Q.mul(R[B['head']], Q.inv(rig.R0[B['head']]))
    face = lambda x, y, z=0.115: P[B['head']] + Q.rot(D, np.array([x, y, z]))
    depth = np.linalg.norm(face(0, 0.01) - EYE)
    fwd = Q.norm(np.array([0, 1.45, 0.0]) - EYE)
    right = Q.norm(np.cross(fwd, [0, 1.0, 0]))
    up = np.cross(right, fwd)
    proj = lambda p: np.stack([(p - EYE) @ right, (p - EYE) @ up], -1) / ((p - EYE) @ fwd)[..., None] * depth
    g = {}
    for s in 'lr':
        pts = P[B['hand_' + s]] + Q.rot(np.broadcast_to(R[B['hand_' + s]], (len(rig._gp[s]), 4)), rig._gp[s])
        g[s] = proj(pts)
    chin = proj(face(0, CHIN))[1]
    # The camera looks at him: his left is on its right.
    # A glove far under the chin (12 cm) does not narrow the view of the face.
    top = {s: chin - g[s][:, 1].max() for s in 'lr'}
    gap = 1.0 if max(top.values()) > 0.12 else g['l'][:, 0].min() - g['r'][:, 0].max()
    hs = [hull(g[s]) for s in 'lr']
    grid = [proj(face(x, y)) for x in np.linspace(-FACE * 0.8, FACE * 0.8, 7) for y in np.linspace(LIP, BROW, 7)]
    cover = np.mean([any(inside(h, q) for h in hs) for q in grid])
    return dict(under_l=chin - g['l'][:, 1].max(), under_r=chin - g['r'][:, 1].max(), gap=gap, cover=cover)


def view(rig, q, every=6, until=None):
    if not hasattr(rig, '_gp'):
        rig._gp = {s: glove_points(rig, s) for s in 'lr'}
    v = [seen(rig, q.P[i], q.R[i]) for i in range(0, until or len(q.P), every)]
    return dict(under_chin=float(min(min(x['under_l'], x['under_r']) for x in v) * 100), glove_gap=float(min(x['gap'] for x in v) * 100),
                cover=float(min(x['cover'] for x in v)), cover_max=float(max(x['cover'] for x in v)))


def head_travel(rig, q):
    """Furthest the head goes down and sideways from the common stance, in cm."""
    d = q.P[:, B['head']] - stance_head(rig)
    return dict(head_down=float(-d[:, 1].min() * 100), head_side=float(np.abs(d[:, 0]).max() * 100))
