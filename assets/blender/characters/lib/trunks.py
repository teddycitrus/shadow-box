"""Boxing trunks: a structured cloth mesh gathered into a waistband, dropped onto the body by Blender's cloth solver,
then resampled to a light mesh whose maps come straight from the simulated grid."""
import math
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from . import paint, solid
from .cache import cached, digest
from .core import BI, BONES, N_BODY, smoothstep, unit
from .glb import Part, join, tri, vertex_normals
from .paint import F, mix, noise, srgb


def section(h, z, mask, center, n=72):
    """Outline of the body at height z as radii over n directions from center (0 = -y, turning to +x)."""
    v, t = h.v[:N_BODY], h.tris
    t = t[mask[t].all(1)]
    P = v[t]
    s = P[:, :, 2] - z
    cut = (s.min(1) < 0) & (s.max(1) > 0)
    P, s = P[cut], s[cut]
    pts = []
    for i, j in ((0, 1), (1, 2), (2, 0)):
        m = (s[:, i] < 0) != (s[:, j] < 0)
        k = s[m, i] / (s[m, i] - s[m, j])
        pts.append(P[m, i] + k[:, None] * (P[m, j] - P[m, i]))
    pts = np.concatenate(pts)[:, :2]
    if center is None:
        center = (pts.min(0) + pts.max(0)) / 2
    d = pts - center
    dirs = np.arange(n) * 2 * math.pi / n
    D = np.stack([np.sin(dirs), -np.cos(dirs)], 1)
    # Support radius: the outline cloth would bridge, not the skin's dents.
    sup = (d @ D.T).max(0)
    rad = np.zeros(n)
    for i in range(n):
        c = np.cos(dirs - dirs[i])
        ok = c > 0.2
        rad[i] = (sup[ok] / c[ok]).min()
    return np.asarray(center), rad


def ring(center, rad, ang, ease, z):
    n = len(rad)
    a = (ang / (2 * math.pi) * n) % n
    i = np.floor(a).astype(int) % n
    f = a - np.floor(a)
    r = rad[i] * (1 - f) + rad[(i + 1) % n] * f + ease
    return np.stack([center[0] + np.sin(ang) * r, center[1] - np.cos(ang) * r, np.broadcast_to(z, ang.shape)], 1)


class Grid:
    """Upper rows of 2M columns (0 = front centre, turning to the fighter's left), then two legs of M + K columns."""

    def __init__(self, M, K, R1, R2):
        self.M, self.K, self.R1, self.R2 = M, K, R1, R2
        n = M + K
        self.n = n
        self.up = np.arange((R1 + 1) * 2 * M).reshape(R1 + 1, 2 * M)
        nxt = self.up.size
        br = np.arange(nxt, nxt + K - 1)
        nxt += K - 1
        self.legs = []
        last = self.up[-1]
        for s in range(2):
            if s == 0:
                top = np.concatenate([last[:M + 1], br])
            else:
                top = np.concatenate([last[M:], last[:1], br[::-1]])
            rows = [top] + [np.arange(nxt + r * n, nxt + (r + 1) * n) for r in range(R2)]
            nxt += R2 * n
            self.legs.append(np.stack(rows))
        self.count = nxt
        q = []
        for r in range(R1):
            for c in range(2 * M):
                d = (c + 1) % (2 * M)
                q.append((self.up[r, c], self.up[r + 1, c], self.up[r + 1, d], self.up[r, d]))
        for L in self.legs:
            for r in range(R2):
                for c in range(n):
                    d = (c + 1) % n
                    q.append((L[r, c], L[r + 1, c], L[r + 1, d], L[r, d]))
        self.quads = np.array(q)


def leg_angles(n, M, K, s):
    """Directions around a leg for its ring columns; column 0 is front inner for the left leg, back inner for the right."""
    psi = (K / 2 + np.arange(n)) * 2 * math.pi / n
    # psi 0 looks at the other leg and turns through the front for the left leg.
    return (-math.pi / 2 + psi) if s == 0 else (math.pi / 2 + psi)


def layout(h, d, G):
    """Start positions, rest positions and the pinned rows."""
    v, w = h.v[:N_BODY], h.weights[:N_BODY]
    armless = w[:, [BI[b + s] for b in ('upperarm', 'lowerarm', 'hand', 'clavicle') for s in ('_l', '_r')]].sum(1) < 0.4
    zw = d['waist']
    zh = d['hem']
    zc = d['crotch']
    pos = np.zeros((G.count, 3))
    rest = np.zeros((G.count, 3))
    ang = np.arange(2 * G.M) * 2 * math.pi / (2 * G.M)
    lean = d.get('lean', 0.0)
    hip = section(h, zc + 0.10, armless, None)
    # One axis for every ring, or the side seams wander forward over a belly.
    axis = hip[0]
    legs = [section(h, zc - 0.05, w[:, BI[f'thigh_{s}']] > 0.5, None)[0] for s in 'lr']
    leg_y = (legs[0][1] + legs[1][1]) / 2
    hip_len = np.linalg.norm(np.diff(ring(*hip, np.linspace(0, 2 * math.pi, 200), d.get('ease', 0.03), 0), axis=0), axis=1).sum()
    for r in range(G.R1 + 1):
        t = r / G.R1
        z = zw + (zc - zw) * t
        c = np.array([axis[0], axis[1] + (leg_y - axis[1]) * smoothstep(t, 0.35, 1.0)])
        c, rad = section(h, max(z, zc + 0.012), armless, c)
        ease = 0.004 + (d.get('ease', 0.03) - 0.004) * smoothstep(t, 0, 0.75)
        p = ring(c, rad, ang, ease, z)
        p[:, 2] -= lean * (p[:, 1] - c[1]) * (1 - t)
        pos[G.up[r]] = p
        L = np.linalg.norm(p - np.roll(p, 1, 0), axis=1).sum()
        # The cloth itself is cut wide and gathered by the elastic.
        k = max(1.0, d.get('full', 1.08) * hip_len / L)
        rest[G.up[r]] = np.array([c[0], c[1], z]) + (p - [c[0], c[1], z]) * [k, k, 1]
    f, b = pos[G.up[-1][0]].copy(), pos[G.up[-1][G.M]].copy()
    br = G.legs[0][0][G.M + 1:]
    for i, id_ in enumerate(br):
        t = (i + 1) / G.K
        p = b + (f - b) * t
        p[2] -= math.sin(t * math.pi) * 0.012
        pos[id_] = rest[id_] = p
    for s, (L, side) in enumerate(zip(G.legs, 'lr')):
        m = w[:, BI[f'thigh_{side}']] + w[:, BI[f'calf_{side}']] > 0.5
        a = leg_angles(G.n, G.M, G.K, s)
        top = pos[L[0]].copy()
        for r in range(1, G.R2 + 1):
            t = r / G.R2
            z = zc + (zh - zc) * t
            c, rad = section(h, min(z, zc - 0.03), m, None)
            ease = d.get('leg_ease', 0.032) + d.get('flare', 0.012) * t
            p = ring(c, rad, a, ease, z)
            # Hang off the hip rather than follow the spread leg all the way.
            p[:, 0] += (0.012 if s == 0 else -0.012) * t
            k = smoothstep(r, 0, 3.5)
            q = top + [0, 0, z - zc]
            pos[L[r]] = q * (1 - k) + p * k
            rest[L[r]] = pos[L[r]]
    rng = np.random.default_rng(d.get('seed', 5))
    pos += rng.normal(0, 0.0008, pos.shape)
    return pos, rest


def simulate(h, d, G, frames=50):
    pos, rest = layout(h, d, G)
    if not frames:
        return pos
    key = digest((), np.round(pos, 5), np.round(rest, 5), np.round(h.v[:N_BODY], 5), frames, d.get('mass'), d.get('bend'))
    return cached('cloth', key, lambda: drop(h, d, G, frames, pos, rest))


def drop(h, d, G, frames, pos, rest):
    me = bpy.data.meshes.new('cloth')
    me.from_pydata(pos.tolist(), [], G.quads.tolist())
    ob = bpy.data.objects.new('cloth', me)
    sc = bpy.context.scene
    sc.collection.objects.link(ob)
    ob.shape_key_add(name='Basis')
    k = ob.shape_key_add(name='rest')
    k.data.foreach_set('co', rest.ravel())
    k.value = 0
    pin = ob.vertex_groups.new(name='pin')
    pin.add([int(i) for r in range(max(1, round(G.R1 * 0.10)) + 1) for i in G.up[r]], 1.0, 'REPLACE')
    body = bpy.data.meshes.new('collider')
    w = h.weights[:N_BODY]
    arm = w[:, [BI[b + s] for b in ('upperarm', 'lowerarm', 'hand') for s in ('_l', '_r')]].sum(1) > 0.3
    body.from_pydata(h.v[:N_BODY].tolist(), [], [list(map(int, f)) for f in h.q if not arm[f].any()])
    bo = bpy.data.objects.new('collider', body)
    sc.collection.objects.link(bo)
    c = bo.modifiers.new('c', 'COLLISION')
    bo.collision.thickness_outer = 0.004
    bo.collision.cloth_friction = 4
    m = ob.modifiers.new('cloth', 'CLOTH')
    s = m.settings
    s.quality = 7
    s.mass = d.get('mass', 0.22)
    s.tension_stiffness = s.compression_stiffness = 12
    s.shear_stiffness = 4
    s.bending_stiffness = d.get('bend', 0.10)
    s.tension_damping = s.compression_damping = 6
    s.air_damping = 2
    s.vertex_group_mass = 'pin'
    s.pin_stiffness = 1
    s.rest_shape_key = k
    m.collision_settings.distance_min = 0.004
    m.collision_settings.collision_quality = 3
    m.collision_settings.use_self_collision = False
    m.point_cache.frame_start, m.point_cache.frame_end = 1, frames
    sc.frame_start, sc.frame_end = 1, frames
    for f in range(1, frames + 1):
        sc.frame_set(f)
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    out = np.empty(G.count * 3)
    ev.data.vertices.foreach_get('co', out)
    bpy.data.objects.remove(ob)
    bpy.data.objects.remove(bo)
    return out.reshape(-1, 3)


def body_weights(h, p, allow, rounds=0, adj=None):
    """Weights of the nearest skin, restricted to some bones, smoothed over the cloth's own edges."""
    w = h.weights[:N_BODY].copy()
    keep = np.zeros(len(BONES), bool)
    keep[[BI[b] for b in allow]] = True
    ok = w[:, keep].sum(1) > 0.5
    faces = [f for f in h.tris.tolist() if ok[f[0]] and ok[f[1]] and ok[f[2]]]
    tree = BVHTree.FromPolygons(h.v[:N_BODY].tolist(), faces)
    out = np.zeros((len(p), len(BONES)))
    v = h.v
    for i, q in enumerate(p):
        co, _, fi, _ = tree.find_nearest(Vector(q))
        a, b, c = faces[fi]
        A, B, C = v[a], v[b], v[c]
        n = np.cross(B - A, C - A)
        d = n @ n
        u1 = np.cross(C - B, np.array(co) - B) @ n / d
        u2 = np.cross(A - C, np.array(co) - C) @ n / d
        out[i] = w[a] * u1 + w[b] * u2 + w[c] * (1 - u1 - u2)
    out[:, ~keep] = 0
    out /= np.maximum(out.sum(1, keepdims=True), 1e-9)
    for _ in range(rounds):
        acc = np.zeros_like(out)
        cnt = np.zeros(len(out))
        for x, y in ((0, 1), (1, 0)):
            np.add.at(acc, adj[:, x], out[adj[:, y]])
            np.add.at(cnt, adj[:, x], 1)
        out = 0.5 * out + 0.5 * acc / np.maximum(cnt, 1)[:, None]
    return out


def edges(q):
    e = np.concatenate([q[:, [i, (i + 1) % 4]] for i in range(4)])
    return np.unique(np.sort(e, 1), axis=0)


def sample_grid(a, r, c, wrap=True):
    """Bilinear lookup in a (rows, cols, k) array."""
    R, C = a.shape[:2]
    r = np.clip(r, 0, R - 1 - 1e-6)
    r0, c0 = np.floor(r).astype(int), np.floor(c).astype(int)
    fr, fc = (r - r0)[:, None], (c - c0)[:, None]
    c0, c1 = c0 % C, (c0 + 1) % C
    return (a[r0, c0] * (1 - fc) + a[r0, c1] * fc) * (1 - fr) + (a[r0 + 1, c0] * (1 - fc) + a[r0 + 1, c1] * fc) * fr


def build(h, d, box, size, frames=50):
    """Trunks and waistband inside the atlas box (u0, v0, u1, v1). Returns parts and a painter for their texels."""
    G = Grid(56, 8, 20, d.get('rows', 24))
    pos = simulate(h, d, G, frames)
    # Cloth under the waistband is drawn in so it cannot show through.
    free = pos.copy()
    for r in range(G.R1 + 1):
        dr = r / G.R1 * (d['waist'] - d['crotch'])
        k = 0.012 * smoothstep(d.get('band', 0.045) - d.get('band_over', 0.012) - dr, 0.0, 0.006)
        ids = G.up[r]
        c = pos[ids].mean(0)
        o = unit((pos[ids] - c) * [1, 1, 0])
        pos[ids] -= o * k
    allow = ['pelvis', 'spine_01', 'thigh_l', 'thigh_r']
    adj = edges(G.quads)
    wt = body_weights(h, pos, allow, 14, adj)
    nrm = vertex_normals(pos, tri(G.quads)[0])
    u0, v0, u1, v1 = box
    band_h = d.get('band', 0.045)
    H = v1 - v0
    vb = v1 - H * d.get('band_share', 0.14)
    vl = v0 + (vb - v0) * d.get('leg_share', 0.54)
    pad = 6 / size
    patches = [('up', G.up, (u0 + pad, vl + pad, u1 - pad, vb - pad))]
    mid = (u0 + u1) / 2
    patches += [('l', G.legs[0], (u0 + pad, v0 + pad, mid - pad, vl - pad)), ('r', G.legs[1], (mid + pad, v0 + pad, u1 - pad, vl - pad))]
    sr, sc_ = 3, 2
    parts = []
    info = []
    for name, idx, (a0, b0, a1, b1) in patches:
        rows, cols = idx.shape
        rr = np.unique(np.concatenate([np.arange(0, rows, sr), [rows - 1]]))
        cc = np.arange(0, cols + 1, sc_)
        if name == 'up':
            # No cloth behind the waistband: the two bend differently and it would show through.
            first = (d.get('band', 0.045) - d.get('band_over', 0.012) - 0.002) / ((d['waist'] - d['crotch']) / (rows - 1))
            rr = np.concatenate([[int(max(first, 0))], rr[rr > max(first, 0) + 0.5]])
        P3 = pos[idx]
        # Each light vertex averages its neighbourhood, so folds thin out instead of aliasing.
        def soft(a):
            s = 0.5 * a + 0.25 * (np.roll(a, 1, 1) + np.roll(a, -1, 1))
            return s
        S = soft(P3)
        S[0], S[-1] = P3[0], P3[-1]
        vv = np.stack([S[r][c % cols] for r in rr for c in cc])
        nn = unit(np.stack([soft(nrm[idx])[r][c % cols] for r in rr for c in cc]))
        ww = np.stack([wt[idx][r][c % cols] for r in rr for c in cc])
        uv = np.stack([[a0 + (a1 - a0) * c / cols, b1 - (b1 - b0) * r / (rows - 1)] for r in rr for c in cc])
        m = len(cc)
        q = np.array([(i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1) for i in range(len(rr) - 1) for j in range(m - 1)])
        p = Part('Trunks', 'kit', vv, q, uv, ww, n=nn)
        parts.append(p)
        info.append((name, idx, (a0, b0, a1, b1)))
    # Waistband: a rolled strip hugging the top rows.
    nb = 56
    ang = np.arange(nb + 1) * 2 * G.M / nb
    top = free[G.up]
    over = d.get('band_over', 0.012)
    c = free[G.up[0]].mean(0)
    base = sample_grid(top, np.zeros(nb + 1), ang)
    out = unit(np.stack([base[:, 0] - c[0], base[:, 1] - c[1], np.zeros(nb + 1)], 1))
    prof = [(-0.004, over - 0.001), (0.0035, over), (0.0052, over - 0.006), (0.0056, over - band_h * 0.5), (0.0052, over - band_h + 0.004), (0.0025, over - band_h)]
    v, uvb, nn = [], [], []
    for k, (o, dz) in enumerate(prof):
        zfrac = np.clip(-dz / max((d['waist'] - d['crotch']) / G.R1, 1e-6), 0, G.R1 - 1)
        ctr = sample_grid(top, np.full(nb + 1, zfrac), ang) if dz < 0 else base + [0, 0, dz]
        v.append(ctr + out * (o + (0.002 if dz < 0 else 0)))
        nz = [0.9, 0.5, 0.1, 0.0, -0.1, -0.7][k]
        nn.append(unit(out * (0.3 if k == 0 else 1) + [0, 0, nz]))
        uvb.append(np.stack([u0 + pad + (u1 - u0 - 2 * pad) * np.arange(nb + 1) / nb, np.full(nb + 1, v1 - pad - (v1 - vb - 2 * pad) * k / (len(prof) - 1))], 1))
    v, nn, uvb = np.concatenate(v), np.concatenate(nn), np.concatenate(uvb)
    m = nb + 1
    q = np.array([(i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1) for i in range(len(prof) - 1) for j in range(nb)])
    wb = body_weights(h, v, ['pelvis', 'spine_01', 'spine_02'])
    wb = 0.5 * wb + 0.25 * (np.roll(wb, 1, 0) + np.roll(wb, -1, 0))
    wtop = np.concatenate([sample_grid(wt[G.up], np.zeros(m), ang)] * len(prof))
    # Its top edge moves with the waist, its lower edge with the cloth.
    follow = np.repeat(np.linspace(0.85, 0.15, len(prof)), m)[:, None]
    wband = wb * follow + wtop * (1 - follow)
    parts.append(Part('Band', 'kit', v, q, uvb, wband, n=nn))

    def painter(img_base, img_nrm, img_orm, ao_fn):
        for p, (name, idx, bx) in zip(parts[:3], info):
            paint_patch(p, name, idx, bx, img_base, img_nrm, img_orm, ao_fn)
        paint_band(parts[3], img_base, img_nrm, img_orm, ao_fn)

    def paint_patch(p, name, idx, bx, B, N_, O, ao_fn):
        T = paint.Texels(p.v, p.t, p.uv, size)
        uv = T.uv()
        rows, cols = idx.shape
        cf = np.clip((uv[:, 0] - bx[0]) / (bx[2] - bx[0]), 0, 1) * cols
        rf = np.clip((bx[3] - uv[:, 1]) / (bx[3] - bx[1]), 0, 1) * (rows - 1)
        n = unit(sample_grid(nrm[idx], rf, cf)).astype(F)
        P3 = sample_grid(pos[idx], rf, cf)
        if name == 'up':
            drop = rf / (rows - 1) * (d['waist'] - d['crotch'])
            hem = 9.0 + 0 * drop
            th = cf / cols * 2 * math.pi
            circ = cols * 0.0105
        else:
            hem = (1 - rf / (rows - 1)) * (d['crotch'] - d['hem'])
            drop = (d['waist'] - d['crotch']) + rf / (rows - 1) * (d['crotch'] - d['hem'])
            # Continue the waist angle down the leg: outer side stays the side seam.
            th = np.where(cf <= G.M, cf, G.M * (1 - (cf - G.M) / G.K)) / G.M * math.pi + (0 if name == 'l' else math.pi)
        side = np.abs(((th / math.pi) % 1.0) - 0.5) * 2 * (0.5 * math.pi) * d.get('hip_r', 0.19)
        # side: metres from the side seam; inner: on the inside of the leg.
        inner = np.zeros(T.n, bool) if name == 'up' else (cf > G.M)
        s = dict(p=P3, n=n, th=th % (2 * math.pi), drop=drop, hem=hem, side=side, inner=inner, leg=name, front=np.cos(th) > 0, cols=cf)
        col, hgt, rough = d.get('pattern', satin)(d, s)
        weave = 0.00003 * np.sin(cf / cols * 2 * math.pi * 330) * d.get('weave', 1.0) + 0.00004 * noise(np.stack([cf * 8, rf * 60, 0 * rf], 1), 1.0, 3, 2)
        hgt = hgt + weave
        rough = rough + 0.03 * noise(P3, 60, 4, 2)
        nn = unit(n - T.height_grad(hgt))
        ao = ao_fn(T, P3, n)
        put(B, N_, O, T, col * (0.35 + 0.65 * ao)[:, None], T.tangent_normal(unit(T.interp(p.n)), nn), ao, rough)

    def paint_band(p, B, N_, O, ao_fn):
        T = paint.Texels(p.v, p.t, p.uv, size)
        uv = T.uv()
        t = np.clip((v1 - pad - uv[:, 1]) / (v1 - vb - 2 * pad), 0, 1)
        a = np.clip((uv[:, 0] - u0 - pad) / (u1 - u0 - 2 * pad), 0, 1)
        col, hgt, rough = d.get('band_pattern', elastic)(d, a, t)
        n = unit(T.interp(p.n))
        nn = unit(n - T.height_grad(hgt))
        ao = np.ones(T.n) * (0.75 + 0.25 * np.sin(np.clip(t, 0, 1) * math.pi))
        put(B, N_, O, T, col * (0.5 + 0.5 * ao)[:, None], T.tangent_normal(n, nn), ao, rough)

    d['hip_r'] = float(np.linalg.norm(pos[G.up[-1]][:, :2] - pos[G.up[-1]][:, :2].mean(0), axis=1).mean())
    return parts, painter


def put(B, N, O, T, col, nrm, ao, rough, metal=None):
    """Writes texels with their bleed into shared atlas images."""
    z = np.zeros(T.n, F) if metal is None else metal
    for img, a in ((B, np.clip(col, 0.002, 1)), (N, nrm), (O, np.stack([0.3 + 0.7 * ao, np.clip(rough, 0.05, 1), z], 1))):
        im = T.image(a)
        img.reshape(-1, 3)[T.ok] = im.reshape(-1, 3)[T.ok]


# ---------------------------------------------------------------- patterns

def seam(h, col, d, r=0.0012, amt=0.0006, thread=None, along=None, off=0.004, dark=0.25):
    """A sewn seam at d = 0: a groove with a line of stitches beside it."""
    g = np.exp(-(d / r) ** 2)
    h -= g * amt
    col *= (1 - dark * g)[:, None]
    if along is not None:
        e = np.abs(np.abs(d) - off)
        k = smoothstep(-e, -0.0010, -0.0003) * smoothstep(-np.abs((along / 0.0036) % 1 - 0.5), -0.36, -0.26)
        h += k * 0.00018
        if thread is not None:
            col[:] = mix(col, np.broadcast_to(thread, col.shape), k * 0.7)


def satin(d, s):
    """Base cloth with optional side panels, stripes, hem band, slits, star or name."""
    n = len(s['drop'])
    col = np.tile(srgb(d['color']), (n, 1)).astype(F)
    h = np.zeros(n, F)
    rough = np.full(n, d.get('rough', 0.48), F)
    side, hem, drop, inner = s['side'], s['hem'], s['drop'], s['inner']
    out = ~inner
    along = drop
    for (a, b, c) in d.get('side_bands', []):
        m = smoothstep(side, a - 0.0004, a + 0.0004) * smoothstep(-side, -b - 0.0004, -b + 0.0004) * out
        col = mix(col, srgb(c), m)
        for e in (a, b):
            if e > 0:
                seam(h, col, np.where(out, side - e, 1), along=along, thread=srgb(d.get('thread', c)))
    for (a, b, c) in d.get('hem_bands', []):
        m = smoothstep(hem, a - 0.0004, a + 0.0004) * smoothstep(-hem, -b - 0.0004, -b + 0.0004)
        col = mix(col, srgb(c), m)
        if b > 0:
            seam(h, col, hem - b, along=s['cols'] * 0.0105)
    slit = d.get('slit', 0)
    if slit:
        w = 0.010 * np.clip(1 - hem / slit, 0, 1)
        m = smoothstep(w - side, -0.0006, 0.0006) * (hem < slit) * out
        col = mix(col, srgb(d.get('slit_color', '#0a0a0c')), m)
        h -= m * 0.002
        e = np.abs(side - w - 0.004)
        b = np.exp(-(e / 0.0022) ** 2) * (hem < slit + 0.006) * out
        col = mix(col, srgb(d.get('piping', d['color'])), b)
        h += b * 0.0007
    # Centre seam and fly line, hem fold.
    ctr = np.minimum(s['th'], 2 * math.pi - s['th']) * d.get('hip_r', 0.19)
    ctrb = np.abs(s['th'] - math.pi) * d.get('hip_r', 0.19)
    up = s['leg'] == 'up'
    if up:
        seam(h, col, ctr, along=None)
        seam(h, col, ctrb, along=None)
    seam(h, col, hem - d.get('hem_fold', 0.022), r=0.0009, amt=0.0005, along=s['cols'] * 0.0105, off=0.0, dark=0.12)
    h += 0.0006 * smoothstep(d.get('hem_fold', 0.022) - hem, 0, 0.002)
    if 'extra' in d:
        col, h, rough = d['extra'](d, s, col, h, rough)
    # Gathers right under the elastic.
    gath = np.exp(-np.maximum(drop - 0.03, 0) / 0.03)
    h += gath * 0.0016 * noise(np.stack([s['th'] * 11, drop * 6, 0 * drop], 1), 1.6, 8, 2)
    col = col * (1 + 0.05 * noise(s['p'], 30, 3, 2))[:, None]
    return col, h, rough


def elastic(d, a, t):
    """Waistband: ribbed elastic with trim lines and the name on the front (and back)."""
    n = len(a)
    L = d.get('band_len', 0.95)
    x = a * L
    col = np.tile(srgb(d['band_color']), (n, 1)).astype(F)
    h = np.zeros(n, F)
    rough = np.full(n, 0.55, F)
    for (p, q, c) in d.get('band_lines', []):
        m = smoothstep(t, p - 0.006, p + 0.006) * smoothstep(-t, -q - 0.006, -q + 0.006)
        col = mix(col, srgb(c), m)
    hgt = d.get('band', 0.045)
    ribs = d.get('ribs', 11)
    h += 0.00045 * np.abs(np.sin(t * ribs * math.pi))
    h += 0.0009 * noise(np.stack([x * 1.0, t * 0.12, 0 * x], 1), 60, 2, 2)
    name = d.get('name')
    if name:
        tm = solid.text_mask(name, solid.FONT, 128)
        th = d.get('name_h', 0.60)
        tw = th * hgt * tm.shape[1] / tm.shape[0]
        places = [0.0, 0.5] if d.get('name_back') else [0.0]
        for c in places:
            # The front centre is at a = 0 and reads toward the fighter's right, so a falls along the word.
            dx = ((a - c + 0.5) % 1.0 - 0.5) * L
            u = 0.5 + dx / tw
            v = 0.5 + (0.5 - t) / th
            def m_(du, dv):
                return solid.look(tm, u + du, v + dv)
            m = m_(0, 0)
            edge = np.zeros(n, F)
            if 'name_edge' in d:
                r = 0.0016
                for k in range(8):
                    an = k * math.pi / 4
                    edge = np.maximum(edge, m_(math.cos(an) * r / tw, math.sin(an) * r / (th * hgt)))
                col = mix(col, srgb(d['name_edge']), edge)
            col = mix(col, srgb(d['name_color']), m)
            st = np.maximum(m, edge)
            h = h * (1 - st) + st * (0.0009 + 0.00010 * np.sin((x + t * hgt) / 0.0007 * math.pi))
            rough = mix(rough, 0.42, st)
    return col, h, rough
