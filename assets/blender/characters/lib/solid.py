"""Turns a distance field plus a detail painter into a low triangle mesh with baked maps. No high poly mesh is needed:
the field itself is the reference surface, read at every texel."""
import math
import os
import bpy
import numpy as np
from . import paint, sdf
from .core import unit
from .glb import Part, tri, vertex_normals
from .paint import F, Texels


def decimate(v, faces, target):
    me = bpy.data.meshes.new('d')
    me.from_pydata(v.tolist(), [], [list(map(int, f)) for f in faces])
    me.update()
    ob = bpy.data.objects.new('d', me)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    m = ob.modifiers.new('t', 'TRIANGULATE')
    bpy.ops.object.modifier_apply(modifier=m.name)
    m = ob.modifiers.new('d', 'DECIMATE')
    m.ratio = min(1.0, target / len(ob.data.polygons))
    bpy.ops.object.modifier_apply(modifier=m.name)
    out = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get('co', out)
    t = np.empty(len(ob.data.polygons) * 3, int)
    ob.data.polygons.foreach_get('vertices', t)
    bpy.data.objects.remove(ob)
    return out.reshape(-1, 3), t.reshape(-1, 3)


def unwrap(v, t, angle=66, margin=0.006, seams=None):
    """Per corner UVs from Blender's smart projection, packed into the unit square."""
    me = bpy.data.meshes.new('u')
    me.from_pydata(v.tolist(), [], t.tolist())
    me.uv_layers.new(name='UVMap')
    ob = bpy.data.objects.new('u', me)
    bpy.context.scene.collection.objects.link(ob)
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin, area_weight=0.4, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin=margin, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')
    uv = np.empty(len(t) * 6)
    me.uv_layers[0].data.foreach_get('uv', uv)
    bpy.data.objects.remove(ob)
    return uv.reshape(-1, 3, 2)


def project(f, p, steps=3, e=3e-4):
    p = p.copy()
    for _ in range(steps):
        g = unit(sdf.grad(f, p, e))
        p -= np.clip(f(p), -0.004, 0.004)[:, None] * g
    return p


def bake(part, f, detail, size, ao_reach=0.05, eps=3e-4):
    """Returns (base rgba linear, normal, orm) images. detail(p, n) -> dict(h, col, mask, rough, metal)."""
    T = Texels(part.v, part.t, part.uv, size)
    f, det = sdf.threaded(f), sdf.threaded(lambda pn: detail(pn[:, :3], pn[:, 3:]))
    N = unit(T.interp(part.n)).astype(F)
    p = T.interp(part.v).astype(F)
    for _ in range(3):
        p -= np.clip(f(p), -0.006, 0.006)[:, None] * N
    n = unit(sdf.grad(f, p, eps)).astype(F)
    d = det(np.concatenate([p, n], 1))
    h = d['h'].astype(F)
    ao = np.ones(T.n)
    tot = 0
    for i in range(1, 6):
        r = ao_reach * (i / 5) ** 1.6
        w = 0.8 ** i
        ao -= w * np.clip((r - f(p + n * r)) / r, 0, 1) * 0.62
        tot += w
    cav = T.image(h)
    cav = np.clip((paint.blur(cav, size / 340) - cav).ravel()[T.flat] / 0.0011, 0, 1)
    ao = np.clip(ao, 0.05, 1) * (1 - 0.65 * cav)
    nn = unit(n - T.height_grad(h))
    normal = T.tangent_normal(N, nn)
    col = d['col'] * (0.42 + 0.58 * np.clip(ao, 0, 1))[:, None]
    # WebP drops the colour of fully clear texels, so the mask never reaches zero (the loader undoes this).
    rgba = np.concatenate([col, 0.2 + 0.8 * d['mask'][:, None]], 1)
    orm = np.stack([0.25 + 0.75 * ao, np.clip(d['rough'], 0.05, 1), d.get('metal', np.zeros(T.n))], 1)
    return T.image(rgba), T.image(normal, fill=(0.5, 0.5, 1)), T.image(orm)


_fonts = {}


def text_mask(text, font=None, px=256):
    """Coverage bitmap of a line of text, (h, w), row 0 at the bottom, trimmed to the letters."""
    cu = bpy.data.curves.new('txt', 'FONT')
    cu.body = text
    if font:
        if font not in _fonts:
            _fonts[font] = bpy.data.fonts.load(font)
        cu.font = _fonts[font]
    ob = bpy.data.objects.new('txt', cu)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
    me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    me.calc_loop_triangles()
    v = np.array([p.co[:2] for p in me.vertices])
    t = np.array([l.vertices[:] for l in me.loop_triangles])
    bpy.data.objects.remove(ob)
    v -= v.min(0)
    H = v[:, 1].max()
    s = max(v[:, 0].max(), H)
    size = int(px * s / H)
    size = min(size, 4096)
    uv = v / s
    T = Texels(np.c_[v, np.zeros(len(v))], t, uv[t], size, grow=0.3)
    img = T.idx >= 0
    return img[:int(size * H / s), :int(size * v[:, 0].max() / s)].astype(F)


def look(mask, u, v):
    """Samples a text mask at (u, v) in 0..1, zero outside."""
    ok = (u >= 0) & (u <= 1) & (v >= 0) & (v <= 1)
    out = np.zeros(len(u), F)
    if ok.any():
        out[ok] = paint.sample(mask[..., None], np.stack([u[ok], v[ok]], 1))[:, 0]
    return out


FONT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..', 'client', 'public', 'fonts', 'RussoOne-Regular.woff2'))
