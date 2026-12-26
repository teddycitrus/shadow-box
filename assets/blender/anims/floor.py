"""Keeps bodies on top of the mat: skins a thinned set of points and pushes the hips, hands and feet up on their own."""
import numpy as np
from rig import B
import quat as Q

ARM = {'l': ['lowerarm_l', 'hand_l'], 'r': ['lowerarm_r', 'hand_r']}
LEG = {'l': ['calf_l', 'foot_l', 'ball_l'], 'r': ['calf_r', 'foot_r', 'ball_r']}


def points(rig, step=7):
    if not hasattr(rig, '_pts'):
        v, j, w = [], [], []
        for p in rig.parts:
            v.append(p['v'][::step])
            j.append(p['j'][::step])
            w.append(p['w'][::step])
        v, j, w = np.concatenate(v), np.concatenate(j), np.concatenate(w)
        top = np.take_along_axis(j, w.argmax(1)[:, None], 1)[:, 0]
        g = np.zeros(len(v), int)
        for k, names in enumerate((ARM['l'], ARM['r'], LEG['l'], LEG['r'])):
            g[np.isin(top, [B[n] for n in names])] = k + 1
        rig._pts = dict(v=v, j=j, w=w, g=g)
    return rig._pts


def lows(rig, P, R):
    """Lowest point per frame of: trunk and thighs, left arm, right arm, left leg, right leg."""
    p = points(rig)
    out = np.zeros((len(P), 5))
    for i in range(len(P)):
        y = rig.skin(P[i], R[i], p)[:, 1]
        out[i] = [y[p['g'] == k].min() for k in range(5)]
    return out
