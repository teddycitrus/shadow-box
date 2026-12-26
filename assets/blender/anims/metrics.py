"""Numbers for the review: how far variants are apart, foot slide, glove speed, joint limits, loop seams, pops."""
import numpy as np
import quat as Q
from rig import B, BONES
from motion import FPS, knuckles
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
