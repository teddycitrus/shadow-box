"""Clip authoring. A Seq is one clip: a body that comes from a base pose or from a mocap take, keyed offsets
on top, hands keyed in the space that suits the moment (cheek, chest, world, or the mocap's own hand),
and feet that stay planted unless keyed. build() solves it to bone rotations at 60 fps.

Angles are degrees. Turning: + yaw turns the fighter to his left, + pitch leans forward, + roll tips to his right.
Orthodox: left foot and hand lead, so the chest rests around yaw -32 and a cross turns it to about +40."""
import numpy as np
import quat as Q
from rig import B

FPS = 60
HEAD = np.array([0.0, 1.57, 0.95])   # where a head punch lands
BODY = np.array([0.0, 1.17, 0.93])   # where a body punch lands


def pose(base=None, **kw):
    p = dict(base or {})
    p.update(kw)
    return p


# feet: ball of the foot x, height, z, yaw, heel lift, roll
# The common stance leaves the face open: the rules judge a punch by the guard that is visible, so gloves in front of
# the face always mean a guard.
NEUTRAL = pose(
    pel=(0.045, 0.9, -0.03), pelR=(-40, 7, 0), chest=(-33, 14, -3), head=(-3, 12, 0),
    clav_l=(8, 5), clav_r=(2, 5),
    hand_l=('h', (0.164, -0.236, 0.225), -4, 14, 0), hand_r=('h', (-0.156, -0.244, 0.115), 8, -8, 0),
    foot_l=(0.165, 0, 0.255, -20, 0, 0), foot_r=(-0.13, 0, -0.185, -50, 8, 0), knee_l=6, knee_r=4,
)


# ---- interpolation ---------------------------------------------------
def spline(t, keys, monotone=True):
    """Cubic Hermite through (time, value, velocity or None). Slopes that are not given are picked so that
    the curve neither overshoots nor stops at in-between keys (Fritsch-Carlson), or Catmull-Rom if not monotone."""
    keys = sorted(keys, key=lambda k: k[0])
    T = np.array([k[0] for k in keys], float)
    V = np.array([np.atleast_1d(np.asarray(k[1], float)) for k in keys])
    n, d = V.shape
    if n == 1:
        return np.repeat(V, len(t), 0)
    h = np.maximum(np.diff(T), 1e-6)[:, None]
    s = np.diff(V, axis=0) / h
    M = np.zeros_like(V)
    if n > 2:
        a, b = s[:-1], s[1:]
        w1, w2 = 2 * h[1:] + h[:-1], h[1:] + 2 * h[:-1]
        if monotone:
            ok = a * b > 0
            M[1:-1] = np.where(ok, (w1 + w2) / np.where(ok, w1 / np.where(ok, a, 1) + w2 / np.where(ok, b, 1), 1), 0)
        else:
            M[1:-1] = (a * h[1:] + b * h[:-1]) / (h[1:] + h[:-1])
    for i, k in enumerate(keys):
        if len(k) > 2 and k[2] is not None:
            M[i] = k[2]
    i = np.clip(np.searchsorted(T, t, 'right') - 1, 0, n - 2)
    u = np.clip((t - T[i]) / h[i, 0], 0, 1)[:, None]
    hh = h[i]
    out = ((2 * u ** 3 - 3 * u ** 2 + 1) * V[i] + (u ** 3 - 2 * u ** 2 + u) * hh * M[i]
           + (-2 * u ** 3 + 3 * u ** 2) * V[i + 1] + (u ** 3 - u ** 2) * hh * M[i + 1])
    return out


def smooth(x, sigma, loop=False):
    """Gaussian blur along time, sigma in frames."""
    if sigma <= 0:
        return x
    r = int(np.ceil(sigma * 3))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    if loop:
        y = np.concatenate([x[-r - 1:-1], x, x[1:r + 1]])
    else:
        y = np.concatenate([2 * x[:1] - x[r:0:-1] if len(x) > r else np.repeat(x[:1], r, 0), x,
                            2 * x[-1:] - x[-2:-r - 2:-1] if len(x) > r else np.repeat(x[-1:], r, 0)])
    return np.stack([np.convolve(y[:, i], k, 'valid') for i in range(x.shape[1])], 1)


def sstep(t, a, b):
    if b <= a:
        return (t >= b).astype(float)
    u = np.clip((t - a) / (b - a), 0, 1)
    return u * u * u * (u * (6 * u - 15) + 10)


def noise(t, seed, freqs, loop):
    """Sum of sines with random phases; seamless when the clip loops."""
    rng = np.random.default_rng(seed)
    out = np.zeros_like(t)
    dur = t[-1]
    for f in freqs:
        if loop:
            f = max(1, round(f * dur)) / dur
        out += np.sin(2 * np.pi * (f * t + rng.random())) * (0.6 + 0.4 * rng.random())
    return out / len(freqs)


def spring(acc, dt, freq, damp, loop=False):
    """Offset of a mass on a spring dragged by acceleration acc (n, d): what trails behind a fast move."""
    w = 2 * np.pi * freq
    x = np.zeros(acc.shape[1])
    v = np.zeros(acc.shape[1])
    out = np.zeros_like(acc)
    for _ in range(2 if loop else 1):
        for i in range(len(acc)):
            for _ in range(4):
                a = -w * w * x - 2 * damp * w * v - acc[i]
                v = v + a * dt / 4
                x = x + v * dt / 4
            out[i] = x
    return out


# ---- a clip ------------------------------------------------------------
class Seq:
    def __init__(self, name, dur, base=None, loop=False, impact=None, load=None, hold=None, src='keyed', **meta):
        self.name, self.loop, self.impact, self.load, self.hold, self.src, self.meta = name, loop, impact, load, hold, src, meta
        self.n = int(round(dur * FPS)) + 1
        self.t = np.arange(self.n) / FPS
        self.dur = self.t[-1]
        self.base = dict(base or NEUTRAL)
        self.keys = {}
        self.fns = {}
        self.hands = {'l': [], 'r': []}
        self.m = None
        self.life = 0.0
        self.breath = None
        self.drag = 1.0
        self.fists = {}
        self.floor = False
        self.rest = None
        self.blur = 1.0
        self.fitted = 0
        self.lunge = {}
        self.reach = meta.pop('reach', None)
        self.head_room = meta.pop('head_room', None)     # furthest the head may go down and sideways, metres
        self.fix = None
        self.pace = meta.pop('pace', 7.0)
        self.step = meta.pop('step', 0.75)   # how much of a weight shift the lead foot follows
        self.stepfoot = meta.pop('stepfoot', 'l')

    # ---- authoring ----
    def k(self, track, *keys, ends=True, mono=True):
        """Offsets from the base (or from the mocap) as (time, *values[, {'v': velocity}])."""
        ks = []
        for key in keys:
            opt = key[-1] if isinstance(key[-1], dict) else {}
            vals = [x for x in key[1:] if not isinstance(x, dict)]
            ks.append((key[0], vals, opt.get('v')))
        d = len(ks[0][1])
        if ks[0][0] > 0:
            ks.insert(0, (0, [0] * d, None))
        if ends and ks[-1][0] < self.dur - 1e-6:
            ks.append((self.dur, [0] * d, None))
        self.keys.setdefault(track, []).append((ks, mono))
        return self

    def f(self, track, fn):
        """Offsets from a function of the time array, one array per component. hoff_l / hoff_r move a hand in chest space."""
        self.fns.setdefault(track, []).append([np.broadcast_to(np.asarray(x, float), self.t.shape) for x in fn(self.t)])
        return self

    def hand(self, side, *keys, ends=True):
        """(time, space, (x, y, z), swivel, roll[, flex][, {'v': world velocity}]).
        space is what the numbers mean and what the hand then follows: h head, c chest, w world, m offset from the
        mocap hand ('m>c' takes only that one moment from it). 'w>c' gives a world point but keeps moving with the chest. 'f>c' is the same for the knuckles."""
        g = self.base['hand_' + side]
        ks = list(keys)
        if ks[0][0] > 0:
            ks.insert(0, (0, *g))
        if ends and ks[-1][0] < self.dur - 1e-6:
            ks.append((self.dur, *g))
        self.hands[side] = ks
        return self

    def mocap(self, rig, bvh, warp, mirror=False, face=None, pel=1.0, keep=0.0, inn=0.14, out=0.28, feet=False, yaw=0, end=True, start=True, support=True):
        """Takes the body from a take. warp is [(clip time, mocap frame)], face the world yaw that becomes +z."""
        import retarget as RT
        T = np.array([w[0] for w in warp], float)
        F = np.array([w[1] for w in warp], float)
        f = spline(self.t, [(a, b) for a, b in zip(T, F)])[:, 0]
        a, b = int(np.floor(f.min())), min(int(np.ceil(f.max())) + 2, len(bvh.root))
        c = RT.retarget(rig, bvh, a, b, 1, face)
        if mirror:
            c = mirror_controls(c)
        i = np.clip(f - a, 0, b - a - 1.001)
        j, u = np.floor(i).astype(int), (i % 1)[:, None]
        m = {}
        for key, v in c.items():
            two = v.ndim > 1
            v2 = v if two else v[:, None]
            r = v2[j] * (1 - u) + v2[j + 1] * u
            m[key] = Q.norm(r) if key.endswith('R') or key.startswith('footR') else (r if two else r[:, 0])
        if yaw:
            qy = np.broadcast_to(Q.axis('y', yaw), (self.n, 4))
            for key in m:
                if key.endswith('R') or key.startswith('footR'):
                    m[key] = Q.mul(qy, m[key])
                elif key in ('pel', 'foot_l', 'foot_r', 'hand_l', 'hand_r'):
                    m[key] = Q.rot(qy, m[key])
        self.m = m
        self._mh = {}
        self.mopt = dict(pel=pel, keep=keep, inn=inn, out=out, feet=feet, end=end, start=start, support=support)
        return self

    # ---- evaluation ----
    def _off(self, track, d):
        out = np.zeros((self.n, d))
        for ks, mono in self.keys.get(track, []):
            v = spline(self.t, ks, mono)
            out[:, :v.shape[1]] += v
        for cols in self.fns.get(track, []):
            for i, col in enumerate(cols):
                out[:, i] += col
        return out

    def _ends(self, x, base, blend=True):
        """Bends a mocap curve so that it starts and ends on the base value while keeping its shape in between."""
        o = self.mopt
        d0 = base - x[:1] if o['start'] else 0 * x[:1]
        d1 = base - x[-1:] if o['end'] else 0 * x[:1]
        s0 = o['keep'] + (1 - o['keep']) * (1 - sstep(self.t, 0, o['inn']))[:, None]
        s1 = sstep(self.t, self.dur - o['out'], self.dur)[:, None]
        return x + d0 * s0 * (1 - s1) + d1 * s1

    def controls(self, rig):
        n, t, b = self.n, self.t, self.base
        c = {}
        tile = lambda v: np.tile(np.asarray(v, float), (n, 1))
        if self.m is None:
            pel, pr, cr, hr = (tile(b[k]) for k in ('pel', 'pelR', 'chest', 'head'))
            clav = {s: tile(b['clav_' + s]) for s in 'lr'}
        else:
            m, o = self.m, self.mopt
            if o['support']:
                sup = (m['foot_l'] + m['foot_r']) / 2 * [1, 0, 1]
                p = (m['pel'] - smooth(sup, 5))
                p = p * [o['pel'], 1, o['pel']]
            else:
                p = m['pel']
            pel = self._ends(p, np.array([b['pel']]))
            e = lambda q, base: self._ends(np.degrees(np.unwrap(np.radians(Q.to_ypr(q)), axis=0)), np.array([base], float))
            pr, cr, hr = e(m['pelR'], b['pelR']), e(m['chestR'], b['chest']), e(m['headR'], b['head'])
            clav = {s: self._ends(m['clav_' + s], np.array([b['clav_' + s]], float)) for s in 'lr'}
        pel = pel + self._off('pel', 3)
        for tk, v in self.lunge.items():     # weight shift added by build() when a target is out of reach
            pel = pel + (sstep(t, max(0, tk - 0.17), tk) * (1 - sstep(t, tk + 0.03, min(self.dur, tk + 0.32))))[:, None] * v
        pr = pr + self._off('pelR', 3)
        cr = cr + self._off('chest', 3)
        hr = hr + self._off('head', 3)
        # Torso moves carry the head and hips a little unless keyed: 'torso' is a shared offset for all three.
        tor = self._off('torso', 3)
        pr, cr, hr = pr + tor * [0.6, 0.35, 0.4], cr + tor, hr + tor * [0.0, 0.6, 0.9]
        if self.blur and self.m is None:
            pel, pr, cr, hr = (smooth(x, self.blur, self.loop) for x in (pel, pr, cr, hr))
        if self.life:
            nz = lambda seed, f=(0.35, 0.8, 1.3): noise(t, hash((self.name, seed)) % 2 ** 32 if False else sum(map(ord, self.name)) * 31 + seed, f, self.loop)
            a = self.life * (np.ones(n) if self.loop else np.sin(np.pi * np.clip(t / self.dur, 0, 1)) ** 0.5)
            pel = pel + np.stack([nz(1) * 0.010, nz(2) * 0.004, nz(3) * 0.008], 1) * a[:, None]
            pr = pr + np.stack([nz(4) * 2.0, nz(5) * 0.8, nz(6) * 0.8], 1) * a[:, None]
            cr = cr + np.stack([nz(7) * 2.4, nz(8) * 1.2, nz(9) * 1.0], 1) * a[:, None]
            hr = hr + np.stack([nz(10) * 2.0, nz(11) * 1.6, nz(12) * 1.4], 1) * a[:, None]
        if self.breath:
            rate, depth = self.breath          # breaths per second, 1 = calm
            if self.loop:
                rate = max(1, round(rate * self.dur)) / self.dur
            ph = 2 * np.pi * rate * t
            br = np.sin(ph) + 0.25 * np.sin(2 * ph + 0.6)      # in a little faster than out
            lag = np.sin(ph - 0.5)
            pel = pel + np.stack([0 * t, 0.0025 * br, 0 * t], 1) * depth
            cr = cr + np.stack([0 * t, -1.1 * br, 0 * t], 1) * depth
            hr = hr + np.stack([0 * t, 0.45 * lag, 0 * t], 1) * depth
            for s in 'lr':
                clav[s] = clav[s] + np.stack([0.4 * lag, 1.5 * br], 1) * depth
        c['pel'], c['pelR'], c['chestR'], c['headR'] = pel, Q.cont(Q.ypr(*pr.T)), Q.cont(Q.ypr(*cr.T)), Q.cont(Q.ypr(*hr.T))
        if self.fix is not None:
            # Keeps the head where the rules say it is: the trunk tips back over the feet and the hips come up.
            x, y = self.fix.T
            c['pel'] = c['pel'] + np.stack([-0.35 * x, y, 0 * x], 1)
            for key, k in (('pelR', 0.45), ('chestR', 1.0), ('headR', 0.7)):
                c[key] = Q.cont(Q.mul(Q.axis('z', np.degrees(x) * 1.15 * k), c[key]))
        for s in 'lr':
            c['clav_' + s] = clav[s] + self._off('clav_' + s, 2)
        # ---- feet
        for s, sx in (('l', 1), ('r', -1)):
            if self.m is not None and self.mopt['feet']:
                f = self.mfeet(rig, s)
            else:
                f = tile(b['foot_' + s])
            f = f + self._off('foot_' + s, 6)
            for tk, v in self.lunge.items():
                go, back = (self.load or tk - 0.2), tk + 0.10
                L = np.linalg.norm(v)
                share = self.step if s == self.stepfoot else np.clip((L - 0.10) * 4, 0, 0.5)
                if share and L > 0.03 and v[2] > 0:
                    up = lambda a, b: np.sin(np.pi * np.clip((t - a) / (b - a), 0, 1)) ** 2
                    k = sstep(t, go - 0.02, tk - 0.02) * (1 - sstep(t, back, min(self.dur, back + 0.3)))
                    air = up(go - 0.02, tk - 0.02) + up(back, min(self.dur, back + 0.3))
                    f = f + np.stack([k * v[0] * share, air * min(0.045, L * 0.25), k * v[2] * share, 0 * t, -air * 6, 0 * t], 1)
            c['fspec_' + s] = f
            c['knee_' + s] = np.full(n, float(b['knee_' + s])) + self._off('knee_' + s, 1)[:, 0]
        self.place_feet(rig, c)
        # ---- hands
        tors = rig.torso(c)
        mid = (tors['l'] + tors['r']) / 2
        acc = np.gradient(np.gradient(mid, 1 / FPS, axis=0), 1 / FPS, axis=0)
        drag = spring(smooth(acc, 1.5, self.loop), 1 / FPS, 3.2, 0.55, self.loop) * 0.35 * self.drag
        for s in 'lr':
            ks = self.hands[s] or [(0, *b['hand_' + s])]
            sp = {'w': (np.zeros((n, 3)), Q.identity(n)), 'c': (mid, c['chestR']), 'h': (tors['head'], c['headR'])}
            if self.m is not None:
                sp['m'] = (tors[s] + Q.rot(c['chestR'], self.mhand(rig, s)), c['chestR'])
            K = []
            for key in ks:
                opt = key[-1] if isinstance(key[-1], dict) else {}
                key = [x for x in key if not isinstance(x, dict)]
                tk, space, pos, sw, roll = key[:5]
                flex = key[5] if len(key) > 5 else 0
                given, _, follow = space.partition('>')
                follow = follow or given
                pos = np.asarray(pos, float)
                if given == 'f':
                    pos = pos + self.fists.get((s, tk), np.array([0, 0, -0.15]))
                    given = 'w'
                i = min(n - 1, int(round(tk * FPS)))
                if given == 'm' and follow != 'm':
                    sw, roll, flex = np.array([sw, roll, flex], float) + self.mang(s)[i]
                o, q = sp[given]
                wp = o[i] + Q.rot(q[i], pos)
                K.append((tk, follow, wp, sw, roll, flex, opt.get('v'), i))
            used = sorted({k[1] for k in K})
            W, A = np.zeros((n, 3)), np.zeros((n, 3))
            tt = self.paced(s, K, sp) if self.pace and any(fs == s for fs, _ in self.fists) else t
            for S in used:
                o, q = sp[S]
                pk, ak = [], []
                for tk, fo, wp, sw, roll, flex, v, i in K:
                    loc = Q.rot(Q.inv(q[i]), wp - o[i])
                    vl = None if v is None else Q.rot(Q.inv(q[i]), np.asarray(v, float))
                    pk.append((tk, loc, vl))
                    ang = np.array([sw, roll, flex], float)
                    if S == 'm':
                        ang = ang if fo == 'm' else ang - self.mang(s)[i]
                    elif fo == 'm':
                        ang = ang + self.mang(s)[i]
                    ak.append((tk, ang))
                p = o + Q.rot(q, spline(tt, pk))
                a = spline(tt, ak)
                if S == 'm':
                    a = a + self.mang(s)
                w = np.ones((n, 1)) if len(used) == 1 else np.zeros((n, 1))
                if len(used) > 1:
                    for k0, k1 in zip(K, K[1:]):
                        sel = (tt >= k0[0]) & (tt <= k1[0])
                        w0, w1 = float(k0[1] == S), float(k1[1] == S)
                        w[sel, 0] = w0 + (w1 - w0) * sstep(tt[sel], k0[0], k1[0])
                    w[tt <= K[0][0], 0] = float(K[0][1] == S)
                    w[tt >= K[-1][0], 0] = float(K[-1][1] == S)
                W += p * w
                A += a * w
            free = np.ones(n)
            for tk, fo, *_ in K:      # nothing trails while the hand is held to a point in the world
                if fo == 'w':
                    free *= 1 - np.exp(-0.5 * ((t - tk) / 0.05) ** 2)
            for (ss, tk) in self.fists:
                if ss == s:
                    free *= 1 - np.exp(-0.5 * ((t - tk) / 0.04) ** 2)
            if 'hoff_' + s in self.keys or 'hoff_' + s in self.fns:
                W = W + Q.rot(c['chestR'], self._off('hoff_' + s, 3))
            c['hand_' + s] = W + drag * free[:, None]
            c['sw_' + s], c['roll_' + s], c['flex_' + s] = A.T
            c['sw_' + s] = c['sw_' + s] + self._off('sw_' + s, 1)[:, 0]
            c['dev_' + s] = self._off('dev_' + s, 1)[:, 0]
        return c

    def paced(self, s, K, sp):
        """Clock for the punching hand between the coil and the target. The keys give the path; along it the glove
        only ever gains speed, up to self.pace metres a second relative to the chest when it lands."""
        t0, t1 = self.load, self.impact
        if t0 is None or any(k[1] == 'm' and t0 <= k[0] <= t1 for k in K):
            return self.t
        o, q = sp['c']
        keys = [(k[0], Q.rot(Q.inv(q[k[7]]), k[2] - o[k[7]]), None if k[6] is None else Q.rot(Q.inv(q[k[7]]), np.asarray(k[6], float))) for k in K]
        g = np.linspace(t0, t1, 121)
        p = spline(g, keys)
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        T = t1 - t0
        e = float(np.clip(self.pace * T / max(L[-1], 1e-3), 1.25, 3.2))
        u = np.clip((self.t - t0) / T, 0, 1)
        on = (self.t >= t0) & (self.t <= t1)
        return np.where(on, np.interp(u ** e * L[-1], L, g), self.t)

    def mhand(self, rig, s):
        """The mocap wrist relative to its shoulder, in chest space."""
        m = self.m
        if s in self._mh:
            return self._mh[s]
        mt = rig.torso({k: m[k] for k in ('pel', 'pelR', 'chestR', 'headR', 'clav_l', 'clav_r')})
        self._mh[s] = Q.rot(Q.inv(m['chestR']), m['hand_' + s] - mt[s])
        return self._mh[s]

    def mang(self, s):
        """Elbow swivel, fist roll and wrist bend of the mocap hand, on the same turn as the guard's angles."""
        m = self.m
        if ('a', s) not in self._mh:
            a = np.stack([m['sw_' + s], m['roll_' + s], m['flex_' + s]], 1)
            i = next((min(self.n - 1, int(round(k[0] * FPS))) for k in self.hands[s] if k[1].startswith('m')), 0)
            a[:, :2] -= 360 * np.round((a[i, :2] - np.array(self.base['hand_' + s][2:4], float)) / 360)
            self._mh[('a', s)] = a
        return self._mh[('a', s)]

    def mfeet(self, rig, s):
        m = self.m
        off = rig.P0[B['ball_' + s]] - rig.P0[B['foot_' + s]]
        ball = m['foot_' + s] + Q.rot(m['footR_' + s], np.broadcast_to(off, (self.n, 3)))
        e = Q.to_ypr(m['footR_' + s])
        return np.column_stack([ball[:, 0], np.maximum(ball[:, 1] - rig.ball_h, 0), ball[:, 2], np.degrees(np.unwrap(np.radians(e[:, 0]))), e[:, 1], e[:, 2]])

    def place_feet(self, rig, c):
        """Ankles from the foot specs; a heel comes up by itself when the hips travel past what the leg can reach."""
        n = self.n
        P = c['pel']
        for s, sx in (('l', 1), ('r', -1)):
            f = c['fspec_' + s]
            L = rig.limb['leg_' + s]
            off = np.broadcast_to(rig.P0[B['ball_' + s]] - rig.P0[B['foot_' + s]], (n, 3))
            hip0 = rig.P0[B['thigh_' + s]] - rig.hipc
            hip = P + Q.rot(c['pelR'], np.broadcast_to(hip0, (n, 3)))
            # Toes up: the foot rolls on its heel, so the ball rises with it.
            heel = np.sin(np.radians(np.maximum(-f[:, 4], 0))) * 0.19
            ball = f[:, :3] + np.stack([0 * heel, rig.ball_h + heel, 0 * heel], 1)

            def ankle(lift):
                q = Q.ypr(f[:, 3], lift, f[:, 5])
                return ball - Q.rot(q, off), q
            lift = f[:, 4].copy()
            top = (L['a'] + L['b']) * 0.985
            if not self.floor:
                need = lift.copy()
                for _ in range(24):
                    a, _q = ankle(need)
                    d = np.linalg.norm(a - hip, axis=1)
                    far = (d > top) & (need < 70)
                    if not far.any():
                        break
                    need = np.where(far, need + 3, need)
                extra = need - lift
                if extra.max() > 0:
                    k = np.copy(extra)
                    for i in range(1, 5):      # ease into and out of the forced lift
                        k = np.maximum(k, np.maximum(np.roll(extra, i), np.roll(extra, -i)) * (1 - i / 5))
                    extra = smooth(k[:, None], 1.5, self.loop)[:, 0]
                lift = lift + np.maximum(extra, need - lift)
            a, q = ankle(lift)
            c['foot_' + s], c['footR_' + s] = a, q
            grounded = 1 - np.clip(f[:, 1] / 0.06, 0, 1)
            c['toe_' + s] = np.clip(lift, 0, 60) * grounded
            c['lift_' + s] = lift

    def build(self, rig):
        targets = {(s, k[0]): np.asarray(k[2], float) for s in 'lr' for k in self.hands[s] if str(k[1]).startswith('f')}
        self.fists = {key: np.array([0, 0, -0.15]) for key in targets}
        home = stance_head(rig) if self.head_room else None
        for it in range(18 if targets else 1):
            c = self.controls(rig)
            P, R = rig.solve(c)
            err = 0
            if self.head_room and it < 14:
                d = P[:, B['head']] - home
                down, side = self.head_room
                over = np.stack([d[:, 0] - np.clip(d[:, 0], -side, side), np.maximum(-d[:, 1] - down, 0)], 1)
                self.fix = (0 if self.fix is None else self.fix) + np.maximum(np.abs(smooth(over, 2.5)), np.abs(over) * 0.7) * np.sign(over) * 0.8
            for (s, tk), goal in targets.items():
                i = min(self.n - 1, int(round(tk * FPS)))
                kn = knuckles(rig, P, R, s)[i]
                e = goal - kn
                err = max(err, np.linalg.norm(e))
                over = rig.info['arm_' + s][i]
                want = self.reach or min(over, 0.98)
                if abs(over - want) > 0.004 and it < 9:
                    # Move the hips, not the arm: straight punches land with the arm nearly long, and nothing overstretches.
                    full = rig.limb['arm_' + s]['a'] + rig.limb['arm_' + s]['b']
                    side = np.clip((goal - P[i, B['upperarm_' + s]])[0], -0.12, 0.12)
                    v = self.lunge.get(tk, np.zeros(3)) + Q.norm(np.array([side, 0, 0.45])) * (over - want) * full * 0.8
                    self.lunge[tk] = v * min(1, 0.30 / max(np.linalg.norm(v), 1e-6))
                self.fists[(s, tk)] = self.fists[(s, tk)] + e * 0.9
            if err < 0.002 and it > 14:
                break
        self.fitted = err
        P, R, c = self.clear_face(rig, c, P, R)
        if self.floor:
            P, R, c = self.fit_floor(rig, c, P, R)
        self.c, self.P, self.R, self.info = c, P, R, rig.info
        self.L, self.pt = rig.finish(P, R)
        return self

    def clear_face(self, rig, c, P, R):
        """Gloves rest on the head, never inside it."""
        for _ in range(3):
            D = Q.mul(R[:, B['head']], Q.inv(np.broadcast_to(rig.R0[B['head']], (self.n, 4))))
            mid = P[:, B['head']] + Q.rot(D, np.broadcast_to(np.array([0, 0.075, 0.03]), (self.n, 3)))
            worst = 0
            for s in 'lr':
                fist = P[:, B['hand_' + s]] * 0.33 + knuckles(rig, P, R, s) * 0.67
                v = fist - mid
                d = np.linalg.norm(v, axis=1)
                deep = np.maximum(0.152 - d, 0)
                worst = max(worst, deep.max())
                push = np.maximum(smooth(deep[:, None], 2.0, self.loop)[:, 0], deep * 0.8)
                c['hand_' + s] = c['hand_' + s] + v / np.maximum(d, 1e-3)[:, None] * push[:, None]
            if worst < 0.004:
                break
            P, R = rig.solve(c)
        return P, R, c

    def fit_floor(self, rig, c, P, R):
        """Pushes hips, hands and feet up wherever they would sink into the mat. Inside `rest` the trunk is also
        pulled down onto it, so a lying body never hovers."""
        from floor import lows
        y = lambda v: np.stack([0 * v, v, 0 * v], 1)
        w = np.zeros(self.n)
        if self.rest:
            w = sstep(self.t, self.rest[0], self.rest[0] + 0.12) if self.rest[0] > 0 else np.ones(self.n)
            if len(self.rest) > 1:
                w = w * (1 - sstep(self.t, self.rest[1] - 0.15, self.rest[1]))
        for it in range(6):
            low = lows(rig, P, R)
            gap = 0.003 - low
            up = lambda v: np.maximum(smooth(np.maximum(v, 0)[:, None], 1.2, self.loop)[:, 0], np.maximum(v, 0))
            body = up(gap[:, 0]) + np.minimum(smooth(gap[:, :1], 2.0, self.loop)[:, 0], 0) * w
            c['pel'] = c['pel'] + y(body)
            for k, s in ((1, 'l'), (2, 'r')):
                c['hand_' + s] = c['hand_' + s] + y(np.maximum(body, 0) + up(gap[:, k] - np.maximum(body, 0)))
            for k, s in ((3, 'l'), (4, 'r')):
                c['foot_' + s] = c['foot_' + s] + y(up(gap[:, k]))
            P, R = rig.solve(c)
            if np.maximum(gap, 0).max() < 0.004 and it:
                break
        return P, R, c


ANGLES = ('clav_', 'sw_', 'roll_', 'flex_', 'dev_', 'knee_', 'toe_')


def blend(rig, a, b, w, wf=None):
    """Mixes two sets of controls, w = 1 gives b. Hands mix relative to their shoulders so arms keep their length."""
    n = len(w)
    ta, tb = rig.torso(a), rig.torso(b)
    c = {}
    for k in ('pelR', 'chestR', 'headR', 'footR_l', 'footR_r'):
        ww = wf[k[-1]] if wf and k.startswith('foot') else w
        c[k] = Q.cont(Q.slerp(a[k], b[k], ww[:, None]))
    c['pel'] = a['pel'] + (b['pel'] - a['pel']) * w[:, None]
    for s in 'lr':
        ww = wf[s] if wf else w
        c['foot_' + s] = a['foot_' + s] + (b['foot_' + s] - a['foot_' + s]) * ww[:, None]
        for k in ANGLES:
            va, vb = a[k + s], b[k + s]
            if k in ('sw_', 'roll_', 'knee_'):
                vb = vb - 360 * np.round((vb - va) / 360)
            c[k + s] = va + (vb - va) * (w[:, None] if va.ndim > 1 else w)
    t = rig.torso(c)
    for s in 'lr':
        la = Q.rot(Q.inv(a['chestR']), a['hand_' + s] - ta[s])
        lb = Q.rot(Q.inv(b['chestR']), b['hand_' + s] - tb[s])
        c['hand_' + s] = t[s] + Q.rot(c['chestR'], la + (lb - la) * w[:, None])
    return c


def still(c, i, n):
    """One frame of a set of controls, held for n frames."""
    return {k: np.repeat(v[i:i + 1] if i >= 0 else v[len(v) + i:len(v) + i + 1], n, 0) for k, v in c.items() if k[:5] not in ('fspec', 'lift_')}


def shift(c, d):
    for k in ('pel', 'hand_l', 'hand_r', 'foot_l', 'foot_r'):
        c[k] = c[k] + np.asarray(d, float)
    return c


class Free(Seq):
    """A clip whose controls are assembled by hand (falls, floor work). Keys still add offsets on top."""
    def __init__(self, name, dur, make, rest=None, **kw):
        super().__init__(name, dur, **kw)
        self.make, self.rest, self.floor = make, rest, True
        self._c = None

    def controls(self, rig):
        if self._c is None:
            self._c = self.make(self)
        c = {k: v.copy() for k, v in self._c.items()}
        t0 = rig.torso(c)
        loc = {s: Q.rot(Q.inv(c['chestR']), c['hand_' + s] - t0[s]) for s in 'lr'}
        c['pel'] = c['pel'] + self._off('pel', 3)
        for tr, key in (('pelR', 'pelR'), ('chest', 'chestR'), ('head', 'headR')):
            o = self._off(tr, 3)          # turns about the part's own axes, whatever way up it is
            c[key] = Q.cont(Q.mul(c[key], Q.ypr(*o.T)))
        if self.breath:
            rate, depth = self.breath
            if self.loop:
                rate = max(1, round(rate * self.dur)) / self.dur
            ph = 2 * np.pi * rate * self.t
            br = np.sin(ph) + 0.25 * np.sin(2 * ph + 0.6)
            c['chestR'] = Q.mul(c['chestR'], Q.axis('x', -1.6 * br * depth))
            c['headR'] = Q.mul(c['headR'], Q.axis('x', 0.7 * np.sin(ph - 0.6) * depth))
            for s in 'lr':
                c['clav_' + s] = c['clav_' + s] + np.stack([0.5 * br, 1.8 * br], 1) * depth
        t1 = rig.torso(c)
        for s in 'lr':
            c['clav_' + s] = c['clav_' + s] + self._off('clav_' + s, 2)
            c['hand_' + s] = t1[s] + Q.rot(c['chestR'], loc[s] + self._off('hoff_' + s, 3))
            for k in ('sw_', 'roll_', 'knee_'):
                c[k + s] = c[k + s] + self._off(k + s, 1)[:, 0]
            c['foot_' + s] = c['foot_' + s] + self._off('foot_' + s, 3)
        return c


def stance_head(rig):
    """Where the head joint is in the common stance."""
    if not hasattr(rig, 'stance_head'):
        rig.stance_head = np.zeros(3)
        rig.stance_head = Seq('stance', 0.05).build(rig).P[0, B['head']]
    return rig.stance_head


def knuckles(rig, P, R, s):
    """Front of the glove in world space."""
    H = Q.mul(Q.mul(R[:, B['hand_' + s]], Q.inv(np.broadcast_to(rig.R0[B['hand_' + s]], (len(P), 4)))), np.broadcast_to(rig.limb['arm_' + s]['H0'], (len(P), 4)))
    return P[:, B['hand_' + s]] + Q.rot(H, np.broadcast_to(np.array([0, 0, 0.15]), (len(P), 3)))


def mirror_controls(c):
    """Left and right swapped."""
    fq = np.array([1, -1, -1, 1.0])
    fv = np.array([-1, 1, 1.0])
    o = {}
    for k, v in c.items():
        k2 = k[:-2] + {'_l': '_r', '_r': '_l'}[k[-2:]] if k[-2:] in ('_l', '_r') else k
        if k.endswith('R') or k.startswith('footR'):
            v = v * fq
        elif v.ndim == 2 and v.shape[1] == 3:
            v = v * fv
        o[k2] = v
    return o
