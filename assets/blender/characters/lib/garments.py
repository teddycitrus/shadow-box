"""Tops: a loose cotton tank and a fitted sports top, both cut from the body surface."""
import numpy as np
from . import kit, paint
from .core import BI, N_BODY, smoothstep, unit
from .glb import sharpen_edge
from .paint import F, mix, noise, srgb
from .trunks import put, seam


def _arms(h):
    w = h.weights[:N_BODY]
    return sum(w[:, BI[f'{b}_{s}']] for b in ('upperarm', 'lowerarm', 'hand') for s in 'lr')


def neck_arm_fields(c, d):
    """Distances (positive inside the cloth) from the neckline and the armholes."""
    ax, y, z = np.abs(c[:, 0]), c[:, 1], c[:, 2]
    fr = smoothstep(-y, -0.01, 0.045)
    dep = d['back_drop'] * (1 - fr) + d['front_drop'] * fr
    neck = (np.hypot(ax / d['neck_w'], (z - 0.585) / dep) - 1) * np.minimum(d['neck_w'], dep) * 0.8
    arm = (np.hypot((ax - 0.205) / d['arm_w'], (z - 0.505) / d['arm_h']) - 1) * min(d['arm_w'], d['arm_h'])
    arm = np.minimum(arm, 0.196 - ax)
    # Over the shoulder only the straps go on.
    neck = np.where(z > 0.585, np.minimum(ax - d['neck_w'], 0.612 - z), neck)
    return neck, arm


def top(d):
    """d: neck_w, front_drop, back_drop, arm_w, arm_h, bottom, off, loose, paint."""
    def make(h, S, full, KIT, size):
        # Edges are drawn in the fighter's own space, brought near the canonical one by a single affine map. Canonical
        # coordinates themselves bend with every body target and would make the binding ripple.
        b, v = h.basis[:N_BODY], h.v[:N_BODY]
        m = (np.abs(b[:, 0]) < 0.19) & (b[:, 2] > 0.25) & (b[:, 2] < 0.60)
        X = np.c_[v, np.ones(len(v))]
        c = X @ np.linalg.lstsq(X[m], b[m], rcond=None)[0]
        neck, arm = neck_arm_fields(c, d)
        body = np.where((c[:, 2] > d['bottom']) & (c[:, 2] < 0.60), 1, -1)
        f = np.minimum(np.minimum(neck, arm), c[:, 2] - d['bottom'])
        f = np.where(_arms(h) > 0.88, -np.abs(f) - 1e-4, f)
        used = h.used
        src = full.subset(used[full.src] & S.outer)
        ids = np.unique(full.t[used[full.src] & S.outer])
        fake = kit.Part.__new__(kit.Part)
        fake.__dict__.update(src.__dict__)
        aw = _arms(h)[ids]
        fake.attrs = {'c': c[ids], 'aw': aw}

        def field(cc):
            n_, a_ = neck_arm_fields(cc, d)
            return np.minimum(np.minimum(n_, a_), cc[:, 2] - d['bottom'])
        fake = sharpen_edge(fake, field, d.get('fine', 1))
        g = field(fake.attrs['c'])
        fake.attrs['f'] = np.where(fake.attrs['aw'] > 0.88, -np.abs(g) - 1e-4, g)
        p = shell_from(fake, d, KIT['top'])
        hide = (f > d.get('inset', 0.012)) & (body > 0)

        def painter(B, N, O, ao):
            T = paint.Texels(p.v, p.t, p.uv, size)
            cc = T.interp(p.attrs['c'])
            n = unit(T.interp(p.n))
            ne, ar = neck_arm_fields(cc, d)
            col, hgt, rough = d['paint'](cc, ne, ar, cc[:, 2] - d['bottom'], n)
            a = np.clip(T.interp(ao), 0, 1)
            put(B, N, O, T, col * (0.4 + 0.6 * a)[:, None], T.tangent_normal(n, unit(n - T.height_grad(hgt))), a, rough)
        return [p], [(p, painter)], hide
    return make


def shell_from(p, d, box):
    from .glb import vertex_normals
    q = largest(kit.clip_part(p, p.attrs['f']))
    c = q.attrs['c']
    lift = np.full(len(q.v), d['off'])
    if 'loose' in d:
        lift = lift + d['loose'](c)
    # Smooth the lifted surface a little: cloth bridges the hollows between muscles.
    n0 = q.n.copy()
    v = q.v + n0 * lift[:, None]
    e = np.unique(np.sort(np.concatenate([q.t[:, [0, 1]], q.t[:, [1, 2]], q.t[:, [2, 0]]]), 1), axis=0)
    base = v.copy()
    for _ in range(d.get('smooth', 6)):
        acc = np.zeros_like(v)
        cnt = np.zeros(len(v))
        for x, y in ((0, 1), (1, 0)):
            np.add.at(acc, e[:, x], v[e[:, y]])
            np.add.at(cnt, e[:, x], 1)
        v = 0.5 * v + 0.5 * acc / cnt[:, None]
    # Only in or out: sliding along the surface would crumple the cut edges. Never back into the skin.
    move = np.maximum(((v - base) * n0).sum(1), -d['off'] * 0.55)
    v = base + n0 * move[:, None]
    q.v = v
    # Vertices repeat along texture seams of the body, so weld by place before taking normals.
    _, inv = np.unique(np.round(v, 6), axis=0, return_inverse=True)
    inv = inv.ravel()
    m = inv.max() + 1
    vv = np.zeros((m, 3))
    vv[inv] = v
    q.n = vertex_normals(vv, inv[q.t])[inv]
    u0, v0, u1, v1 = q.uv[..., 0].min(), q.uv[..., 1].min(), q.uv[..., 0].max(), q.uv[..., 1].max()
    s = min((box[2] - box[0]) / (u1 - u0), (box[3] - box[1]) / (v1 - v0))
    q.uv = (q.uv - [u0, v0]) * s + [box[0], box[1]]
    q.name, q.material, q.morphs = 'Top', 'kit', {}
    return hem(q, d['off'] + 0.004)


def largest(p):
    """Drops loose scraps left by the cut, keeping the biggest connected piece."""
    _, at = np.unique(np.round(p.v, 6), axis=0, return_inverse=True)
    t = at.ravel()[p.t]
    up = np.arange(t.max() + 1)
    while True:
        m = np.minimum.reduce([up[t[:, 0]], up[t[:, 1]], up[t[:, 2]]])
        new = up.copy()
        for i in range(3):
            np.minimum.at(new, t[:, i], m)
        if (new == up).all():
            break
        up = new
    lab = up[t[:, 0]]
    ids, n = np.unique(lab, return_counts=True)
    return p.subset(lab == ids[n.argmax()])


def hem(p, depth):
    """Turns open edges inward so the cloth has thickness."""
    e = np.concatenate([p.t[:, [0, 1]], p.t[:, [1, 2]], p.t[:, [2, 0]]])
    eu = np.concatenate([p.uv[:, [0, 1]], p.uv[:, [1, 2]], p.uv[:, [2, 0]]])
    _, inv, cnt = np.unique(np.sort(e, 1), axis=0, return_inverse=True, return_counts=True)
    rim = cnt[inv.ravel()] == 1
    e, eu = e[rim], eu[rim]
    ids = np.unique(e)
    nid = np.full(len(p.v), -1)
    nid[ids] = len(p.v) + np.arange(len(ids))
    p.v = np.concatenate([p.v, p.v[ids] - p.n[ids] * depth])
    p.n, p.w = np.concatenate([p.n, p.n[ids]]), np.concatenate([p.w, p.w[ids]])
    p.attrs = {k: np.concatenate([a, a[ids]]) for k, a in p.attrs.items()}
    q1 = np.stack([e[:, 1], e[:, 0], nid[e[:, 0]]], 1)
    q2 = np.stack([e[:, 1], nid[e[:, 0]], nid[e[:, 1]]], 1)
    p.t = np.concatenate([p.t, q1, q2])
    p.uv = np.concatenate([p.uv, np.stack([eu[:, 1], eu[:, 0], eu[:, 0]], 1), np.stack([eu[:, 1], eu[:, 0], eu[:, 1]], 1)])
    p.src = np.zeros(len(p.t), int)
    return p


def cotton_top(color, sweat='#6d6f72', band=0.010, text=None):
    """Washed cotton jersey with bound edges, wrinkles and a sweat stain."""
    def fn(c, ne, ar, bo, n):
        N = len(c)
        col = np.tile(srgb(color), (N, 1)).astype(F)
        h = np.zeros(N, F)
        e = np.minimum(ne, ar)
        rim = smoothstep(band - e, -0.0006, 0.0006)
        col = mix(col, col * 0.88, rim)
        h += rim * 0.0009
        seam(h, col, e - band, r=0.0008, amt=0.0004, along=c[:, 2] + c[:, 0], off=0.0, dark=0.15)
        q = c * [1.0, 1.0, 1.0]
        fold = noise(np.stack([q[:, 0] * 1.0 + 0.35 * q[:, 2], q[:, 1], q[:, 2] * 0.35], 1), 26, 4, 3)
        fold2 = noise(np.stack([q[:, 0] - 0.7 * q[:, 2], q[:, 1], q[:, 2] * 0.5], 1), 14, 8, 2)
        ridge = (1 - np.abs(fold)) ** 3 * 0.0034 + (1 - np.abs(fold2)) ** 4 * 0.0042
        h += ridge * smoothstep(e, 0, 0.03)
        wet = np.clip(np.exp(-(c[:, 0] / (0.045 + 0.02 * noise(c, 30, 2, 3))) ** 2) * smoothstep(c[:, 2], 0.22, 0.42) + np.exp(-((ar) / 0.03) ** 2) * 0.8 + 0.25 * noise(c, 22, 5, 3), 0, 1)
        col = mix(col, srgb(sweat), smoothstep(wet, 0.35, 0.62) * 0.55)
        col = col * (1 + 0.05 * noise(c, 90, 3, 2))[:, None]
        h += 0.00005 * np.sin(c[:, 0] * 4200)
        if text is not None:
            col = text(c, n, col)
        return col, h, np.full(N, 0.88, F) - 0.12 * wet
    return fn


def lycra(color, trim, panel=None, line=None):
    """Fitted top: smooth stretch cloth, contrast binding and side panels, broad under band."""
    def fn(c, ne, ar, bo, n):
        N = len(c)
        col = np.tile(srgb(color), (N, 1)).astype(F)
        h = np.zeros(N, F)
        ax = np.abs(c[:, 0])
        side = 0.030 - np.abs(c[:, 1] - 0.0 + 0.045)
        if panel:
            s = ax - (0.088 + 0.12 * np.maximum(c[:, 2] - 0.36, 0)) - 0.0 * side
            m = smoothstep(s, -0.0005, 0.0005)
            col = mix(col, srgb(panel), m)
            seam(h, col, s, r=0.0008, amt=0.0005, along=c[:, 2], thread=srgb(trim))
            if line:
                col = mix(col, srgb(line), smoothstep(-np.abs(s - 0.004), -0.0022, -0.0016))
        e = np.minimum(ne, ar)
        rim = smoothstep(0.0075 - e, -0.0005, 0.0005)
        col = mix(col, srgb(trim), rim)
        h += rim * 0.0007
        bd = smoothstep(0.034 - bo, -0.0006, 0.0006)
        col = mix(col, srgb(color) * 0.75, bd)
        h += bd * (0.0008 + 0.0003 * np.abs(np.sin(c[:, 2] * 900)))
        st = smoothstep(-np.abs(bo - 0.017), -0.0045, -0.0040)
        col = mix(col, srgb(trim), st)
        h += 0.0008 * (1 - np.abs(noise(np.stack([c[:, 0] * 0.5, c[:, 1], c[:, 2] * 1.6], 1), 34, 4, 2))) ** 4 * (1 - bd)
        h += 0.00003 * np.sin(c[:, 2] * 5200)
        return col, h, np.full(N, 0.52, F)
    return fn
