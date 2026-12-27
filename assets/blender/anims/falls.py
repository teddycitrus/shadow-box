"""Knockdowns, lying loops, getting up. Falls end in one of two lying poses (DOWN_BACK, DOWN_FRONT) and the get-ups
start from them, so any knockdown can be followed by the matching loop and get-up."""
import numpy as np
import quat as Q
import retarget as RT
from motion import Seq, Free, NEUTRAL, FPS, pose, blend, still, shift, sstep, spline, mirror_controls


def make(rig, take):
    out = []

    def mocap(name, t, warp, mirror=False, face=None, at=None, turn=0.0):
        """Controls straight from a take, feet and hands included. at = (frame, (x, z)) puts the hips there at that frame."""
        b = take(name)
        f = spline(t, warp)[:, 0]
        lo, hi = int(np.floor(f.min())), min(int(np.ceil(f.max())) + 2, len(b.root))
        c = RT.retarget(rig, b, lo, hi, 1, face)
        if mirror:
            c = mirror_controls(c)
        i = np.clip(f - lo, 0, hi - lo - 1.001)
        j, u = np.floor(i).astype(int), (i % 1)[:, None]
        o = {}
        for k, v in c.items():
            v2 = v if v.ndim > 1 else v[:, None]
            r = v2[j] * (1 - u) + v2[j + 1] * u
            o[k] = Q.norm(r) if k.endswith('R') or k.startswith('footR') else (r if v.ndim > 1 else r[:, 0])
        if turn:
            q = np.broadcast_to(Q.axis('y', turn), (len(t), 4))
            for k in o:
                if k.endswith('R') or k.startswith('footR'):
                    o[k] = Q.mul(q, o[k])
                elif k in ('pel', 'hand_l', 'hand_r', 'foot_l', 'foot_r'):
                    o[k] = Q.rot(q, o[k])
        if at:
            fr, (x, z) = at
            p = o['pel'][int(np.argmin(np.abs(f - fr)))]
            shift(o, (x - p[0], 0, z - p[2]))
        return o

    def heading(name, fr):
        """World yaw of the chest in a take at a frame, to face a take the right way."""
        b = take(name)
        keep = b.local, b.root
        b.local, b.root = b.local[fr:fr + 5], b.root[fr:fr + 5]
        y = RT.yaw_of(b.fk()[1][:, b.idx('Spine1')]).mean()
        b.local, b.root = keep
        return y

    hx, hz = NEUTRAL['pel'][0], NEUTRAL['pel'][2]
    one = lambda n: np.ones(n)
    T0 = np.array([0.0])

    # ---- the two lying poses
    f_back = heading('90_18', 60)
    down_back = mocap('90_18', T0, [(0, 300)], face=f_back)
    shift(down_back, (0.02 - down_back['pel'][0, 0], 0, -0.52 - down_back['pel'][0, 2]))
    f_front = heading('140_01', 600)
    down_front = mocap('140_01', T0, [(0, 176)], face=f_front)
    shift(down_front, (0.04 - down_front['pel'][0, 0], 0, -0.42 - down_front['pel'][0, 2]))
    rep = lambda c, n: still(c, 0, n)

    def guard(q, keys):
        """The standing part of a fall: a Seq driven by keys, evaluated on the clip's own clock."""
        s = Seq('tmp', q.dur, base=NEUTRAL)
        s.drag, s.life, s.blur = 1.4, 0, 0.6
        keys(s)
        c = s.controls(rig)
        return {k: v for k, v in c.items() if k[:5] not in ('fspec', 'lift_')}

    # ---- loops on the mat
    q = Free('down_back', 3.4, lambda q: rep(down_back, q.n), rest=(0,), loop=True, src='CMU 90_18')
    q.breath = (0.62, 1.5)
    w = 2 * np.pi / 3.4
    q.f('head', lambda t: (7 * np.sin(w * t), 2 * np.sin(2 * w * t), 4 * np.sin(w * t + 0.6)))
    q.f('hoff_r', lambda t: (0.012 * np.sin(w * t + 1), 0.0 * t, 0.02 * np.sin(w * t)))
    q.f('knee_l', lambda t: (5 * np.sin(w * t + 0.4),))
    out.append(q)
    q = Free('down_front', 3.6, lambda q: rep(down_front, q.n), rest=(0,), loop=True, src='CMU 140_01')
    q.breath = (0.56, 1.5)
    w2 = 2 * np.pi / 3.6
    q.f('head', lambda t: (4 * np.sin(w2 * t), 3 * np.sin(2 * w2 * t + 0.5) - 2, 3 * np.sin(w2 * t + 0.9)))
    q.f('hoff_l', lambda t: (0.0 * t, 0.0 * t, 0.02 * np.sin(w2 * t)))
    out.append(q)

    # ---- ko_back: chin goes up, he is out on his feet, goes over like a plank
    def ko_back(q):
        def k(s):
            s.k('head', (0.05, 6, -46, 4), (0.20, 4, -36, 6), (0.45, 0, -10, 4), ends=False)
            s.k('chest', (0.10, 14, -18, 2), (0.26, 24, -24, 2), (0.5, 26, -26, 0), ends=False)
            s.k('pelR', (0.14, 14, -8, 0), (0.35, 30, -14, 0), ends=False)
            s.k('pel', (0.12, 0, 0.012, -0.06), (0.32, 0, -0.01, -0.20), (0.6, 0, -0.2, -0.4), ends=False)
            s.hand('l', (0.12, 'c', (0.27, -0.08, 0.34), 20, 20), (0.34, 'c', (0.34, -0.26, 0.26), 24, 6), ends=False)
            s.hand('r', (0.12, 'c', (-0.25, -0.06, 0.28), 20, 10), (0.34, 'c', (-0.36, -0.24, 0.20), 30, 0), ends=False)
            s.k('foot_l', (0.08, 0, 0, 0, 0, 0, 0), (0.30, 0, 0, 0, 0, -18, 0), ends=False)
        a = guard(q, k)
        b = mocap('90_18', q.t, [(0, 84), (0.32, 104), (0.55, 121), (0.78, 146), (1.08, 186), (q.dur, 290)], face=f_back, at=(290, (0.02, -0.52)))
        c = blend(rig, a, b, sstep(q.t, 0.10, 0.46), wf={'l': sstep(q.t, 0.14, 0.44), 'r': sstep(q.t, 0.20, 0.52)})
        return blend(rig, c, rep(down_back, q.n), sstep(q.t, 1.25, 1.85))
    q = Free('ko_back', 1.95, ko_back, rest=(0.82,), src='CMU 90_18 + keyed')
    q.k('head', (0.78, 0, 0, 0), (0.85, 0, -16, 0), (0.98, 0, 6, 0), (1.16, 0, 0, 0))
    q.k('hoff_l', (0.86, 0, 0, 0), (0.94, 0.0, 0, 0.05), (1.11, 0, 0, 0))
    q.meta['down'] = 'back'
    out.append(q)

    # ---- kneeling helper: hips over the knees, shins flat behind
    def kneel(s, t0, t1, x, z, hold, yaw=0):
        """Feet drag back so that the knees can land under the hips at t0; they stay there until the end."""
        for side, sx in (('l', 1), ('r', -1)):
            b = NEUTRAL['foot_' + side]
            gx, gz = x + 0.13 * sx, z - 0.34
            s.k('foot_' + side, (t0 - 0.30, 0, 0, 0, 0, 0, 0), (t0 - 0.10, (gx - b[0]) * 0.6, 0.02, (gz - b[2]) * 0.6, (-b[3] + 8 * sx) * 0.7, 40 - b[4], 0),
                (t0 + 0.04, gx - b[0], 0.0, gz - b[2], -b[3] + 8 * sx, 78 - b[4], 0), ends=False)

    # ---- ko_knees: the legs quit first. Drops to both knees, sways there, then goes down on his face.
    def ko_knees(q):
        def k(s):
            s.floor = True
            s.k('head', (0.05, 18, -14, -10), (0.16, 14, 10, -8), (0.44, 4, 16, -4), (0.52, 3, 30, -3), (0.70, 0, 16, 4), (0.95, -2, 22, 5), (1.3, 0, 10, 0), ends=False)
            s.k('chest', (0.08, 10, -4, -5), (0.30, 18, 4, -4), (0.50, 28, 2, 0), (0.58, 30, 13, 2), (0.80, 31, 5, 4), (1.02, 32, 18, 3), (1.32, 33, 64, 0), ends=False)
            s.k('pelR', (0.12, 10, -3, 0), (0.46, 36, -6, 0), (0.62, 40, -2, 0), (1.0, 40, 6, 0), (1.34, 40, 58, 0), ends=False)
            s.k('pel', (0.10, -0.01, -0.02, -0.04), (0.28, -0.02, -0.12, -0.18), (0.48, -0.03, -0.385, -0.30), (0.56, -0.03, -0.42, -0.31), (0.68, -0.02, -0.405, -0.31), (1.0, -0.02, -0.41, -0.28), (1.34, -0.02, -0.70, -0.34), ends=False)
            kneel(s, 0.48, 0.6, hx - 0.03, hz - 0.31, 1.0)
            s.hand('l', (0.12, 'c', (0.24, -0.20, 0.30), 14, 10), (0.40, 'c', (0.27, -0.47, 0.14), 10, 6), (0.56, 'c', (0.26, -0.50, 0.12), 10, 6), (0.95, 'c', (0.25, -0.50, 0.08), 8, 6), (1.3, 'c', (0.33, -0.28, 0.26), 30, 30), ends=False)
            s.hand('r', (0.12, 'c', (-0.22, -0.22, 0.24), 14, 4), (0.40, 'c', (-0.28, -0.48, 0.10), 10, 4), (0.56, 'c', (-0.27, -0.50, 0.08), 10, 4), (0.95, 'c', (-0.26, -0.50, 0.04), 8, 4), (1.3, 'c', (-0.34, -0.20, 0.28), 34, 30), ends=False)
        a = guard(q, k)
        return blend(rig, a, rep(down_front, q.n), sstep(q.t, 1.12, 1.62))
    q = Free('ko_knees', 2.05, ko_knees, rest=(1.45,))
    q.k('head', (1.38, 0, 0, 0), (1.47, 0, -12, 4), (1.62, 0, 5, 0), (1.8, 0, 0, 0))
    q.meta['down'] = 'front'
    out.append(q)

    # ---- ko_front: driven back two steps, stiffens, then topples forward on his face
    def ko_front(q):
        def k(s):
            s.k('head', (0.05, -14, -40, 10), (0.18, -8, -24, 8), (0.45, 0, 4, 2), (0.66, 0, 14, 0), (1.0, 0, -6, 0), ends=False)
            s.k('chest', (0.08, -6, -16, 4), (0.28, 6, -14, 4), (0.55, 26, 2, 2), (0.80, 32, 34, 0), (1.05, 33, 74, 0), ends=False)
            s.k('pelR', (0.12, -4, -7, 2), (0.32, 14, -8, 0), (0.58, 34, 2, 0), (0.82, 40, 36, 0), (1.06, 40, 78, 0), ends=False)
            s.k('pel', (0.10, 0, 0.0, -0.07), (0.30, 0, -0.015, -0.34), (0.55, -0.01, -0.02, -0.52), (0.72, -0.02, -0.08, -0.50), (0.88, -0.02, -0.33, -0.44), (1.05, -0.02, -0.78, -0.40), ends=False)
            for side, sx, t in (('r', -1, 0.0), ('l', 1, 0.17)):
                b = NEUTRAL['foot_' + side]
                gx = hx + 0.11 * sx - b[0]
                z1 = (-0.72 if side == 'r' else -0.60) - b[2]
                s.k('foot_' + side, (0.10 + t, 0, 0, 0, 0, 0, 0), (0.20 + t, gx * 0.5, 0.07, z1 * 0.5, 20, 4, 0), (0.31 + t, gx, 0, z1, 34, 0, 0), (0.62, gx, 0, z1, 34, 10, 0),
                    (0.86, gx, 0.0, z1 - 0.12, -b[3], 44, 0), (1.06, gx, 0.02, hz - 1.10 - b[2], -b[3], 80, 0), ends=False)
            s.hand('l', (0.12, 'c', (0.26, -0.06, 0.36), 20, 20), (0.34, 'c', (0.29, -0.34, 0.26), 12, 8), (0.62, 'c', (0.26, -0.50, 0.04), 8, 6), (0.95, 'c', (0.31, -0.36, 0.20), 14, 16), ends=False)
            s.hand('r', (0.12, 'c', (-0.25, -0.08, 0.30), 20, 10), (0.34, 'c', (-0.31, -0.36, 0.20), 14, 4), (0.62, 'c', (-0.27, -0.50, 0.0), 8, 4), (0.95, 'c', (-0.33, -0.38, 0.14), 16, 10), ends=False)
        a = guard(q, k)
        return blend(rig, a, rep(down_front, q.n), sstep(q.t, 0.86, 1.30))
    q = Free('ko_front', 1.85, ko_front, rest=(1.10,))
    q.k('head', (1.04, 0, 0, 0), (1.12, 0, -18, 6), (1.26, 0, 5, 0), (1.44, 0, 0, 0))
    q.k('pel', (1.08, 0, 0, 0), (1.17, 0, 0.05, 0), (1.28, 0, 0, 0))
    # Lands with both arms flung out ahead of him; they slide back as he settles.
    q.k('hoff_l', (0.92, 0, 0, 0), (1.12, 0.10, 0.30, 0.10), (1.34, 0.08, 0.26, 0.04), (1.72, 0, 0, 0))
    q.k('hoff_r', (0.95, 0, 0, 0), (1.15, -0.04, 0.34, 0.12), (1.40, -0.03, 0.30, 0.05), (1.78, 0, 0, 0))
    q.k('head', (0.95, 0, 0, 0), (1.14, 38, 0, 10), (1.40, 34, 0, 8), (1.74, 0, 0, 0))
    q.meta['down'] = 'front'
    out.append(q)

    # ---- ko_spin: turned round by a punch on his left, corkscrews down over his right side onto his back
    def ko_spin(q):
        def k(s):
            s.k('head', (0.05, -52, -4, 20), (0.18, -60, 0, 18), (0.44, -84, 6, 14), (0.75, -100, 0, 40), ends=False)
            s.k('chest', (0.10, -30, 4, 14), (0.26, -66, 8, 18), (0.50, -98, 10, 34), (0.80, -104, -6, 66), ends=False)
            s.k('pelR', (0.14, -12, 2, 6), (0.32, -48, 4, 12), (0.55, -84, 6, 34), (0.84, -96, -4, 70), ends=False)
            s.k('pel', (0.12, -0.05, -0.03, -0.04), (0.30, -0.06, -0.13, -0.14), (0.54, -0.04, -0.42, -0.30), (0.80, -0.02, -0.76, -0.44), ends=False)
            s.k('foot_r', (0.08, 0, 0, 0, 0, 0, 0), (0.20, -0.08, 0.05, -0.06, -24, 14, 0), (0.30, -0.14, 0, -0.10, -44, 20, 0), (0.55, -0.12, 0.0, 0.02, -60, 40, 0), (0.85, 0.0, 0.03, 0.30, -40, 20, 0), ends=False)
            s.k('foot_l', (0.12, 0, 0, 0, 0, 0, 0), (0.30, 0, 0, 0, -50, 30, 0), (0.55, 0.0, 0.03, -0.02, -70, 30, 0), (0.85, 0.02, 0.05, 0.05, -50, 10, 0), ends=False)
            s.hand('l', (0.12, 'c', (0.34, -0.08, 0.28), 40, 20), (0.34, 'c', (0.44, -0.16, 0.12), 40, 10), (0.66, 'c', (0.36, -0.10, 0.26), 30, 20), ends=False)
            s.hand('r', (0.12, 'c', (-0.28, -0.18, 0.20), 30, 8), (0.34, 'c', (-0.40, -0.28, 0.02), 30, 0), (0.66, 'c', (-0.42, -0.12, 0.12), 40, 10), ends=False)
        a = guard(q, k)
        return blend(rig, a, rep(down_back, q.n), sstep(q.t, 0.66, 1.34))
    q = Free('ko_spin', 1.9, ko_spin, rest=(0.84,))
    q.k('head', (1.05, 0, 0, 0), (1.16, 0, -9, 0), (1.32, 0, 3, 0), (1.5, 0, 0, 0))
    q.meta['down'] = 'back'
    out.append(q)

    # ---- getting up
    gd = lambda q: {k: v for k, v in Seq('tmp', q.dur).controls(rig).items() if k[:5] not in ('fspec', 'lift_')}

    def settle(q, c, t0, tl, tr, end=0.5):
        """Mocap to guard: the hands come up, then each foot takes its own step into the stance."""
        w = sstep(q.t, t0, min(q.dur, t0 + end))
        st = lambda a: sstep(q.t, a, a + 0.24)
        c = blend(rig, c, gd(q), w, wf={'l': st(tl), 'r': st(tr)})
        for s, a in (('l', tl), ('r', tr)):
            c['foot_' + s] = c['foot_' + s] + np.stack([0 * w, 0.055 * np.sin(np.pi * np.clip((q.t - a) / 0.24, 0, 1)) ** 2, 0 * w], 1)
        return c

    def getup_back(q):
        b = mocap('140_09', q.t, [(0, 118), (0.6, 210), (1.25, 330), (1.9, 450), (2.35, 520), (q.dur, 600)], face=heading('140_09', 600), at=(560, (hx, hz)))
        c = blend(rig, rep(down_back, q.n), b, sstep(q.t, 0.05, 0.60))
        return settle(q, c, 2.42, 2.42, 2.62, 0.55)
    q = Free('getup_back', 3.05, getup_back, src='CMU 140_09')
    q.meta['down'] = 'back'
    out.append(q)

    def getup_front(q):
        b1 = mocap('140_01', q.t, [(0, 176), (0.55, 235), (1.0, 300), (1.35, 345), (q.dur, 420)], face=f_front, at=(176, (0.04, -0.42)))
        b2 = mocap('114_02', q.t, [(0, 860), (0.9, 940), (1.35, 1010), (1.9, 1085), (2.5, 1165), (q.dur, 1235)], face=heading('114_02', 1200), at=(1215, (hx, hz)))
        c = blend(rig, b1, b2, sstep(q.t, 0.85, 1.45))
        return settle(q, c, 2.62, 2.66, 2.88, 0.55)
    q = Free('getup_front', 3.3, getup_front, src='CMU 140_01 + 114_02')
    q.meta['down'] = 'front'
    out.append(q)
    return out
