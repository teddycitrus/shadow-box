"""Bodies, rig and mesh plumbing shared by every fighter. Blender space here is Z up, facing -Y."""
import math
import os
import bpy
import numpy as np
from mathutils import Vector

BONES = ['Root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head',
         'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l',
         'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r',
         'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r']
BI = {b: i for i, b in enumerate(BONES)}
FINGERS = ('thumb', 'index', 'middle', 'ring', 'pinky')
N_BODY = 13380
SOLE = 0.010


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.preferences.addon_enable(module='bl_ext.user_default.mpfb')


def coords(obj, shape=None):
    n = len(obj.data.vertices)
    a = np.empty(n * 3, np.float64)
    (shape.data if shape else obj.data.vertices).foreach_get('co', a)
    return a.reshape(n, 3)


class Human:
    """An MPFB person evaluated to plain arrays: v (all base mesh vertices, helpers included), weights, joints."""


def make_human(macro, targets=None, height=1.8, sculpt=None):
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    from bl_ext.user_default.mpfb.services.targetservice import TargetService
    d = TargetService.get_default_macro_info_dict()
    race = macro.get('race', {'caucasian': 1.0})
    d['race'] = {k: race.get(k, 0.0) for k in ('asian', 'caucasian', 'african')}
    for k, x in macro.items():
        if k != 'race':
            d[k] = x
    obj = HumanService.create_human(macro_detail_dict=d, feet_on_ground=False)
    obj.location = (0, 0, 0)
    for name, w in expand_targets(targets or {}).items():
        path = os.path.join(os.environ['MH_PACKS'], name[5:] + '.target') if name.startswith('pack:') else TargetService.target_full_path(name)
        if not path:
            raise SystemExit(f'unknown target {name}')
        TargetService.load_target(obj, path, weight=w, name=name.split('/')[-1])
    bpy.context.view_layer.update()
    mix = obj.shape_key_add(name='mix', from_mix=True)
    v = coords(obj, mix)
    basis = coords(obj, obj.data.shape_keys.reference_key)

    # Bake the result into the mesh so the rig is fitted to it, with the skull top at the wanted height.
    if sculpt:
        v = sculpt(v, basis)
    body = v[:N_BODY]
    lo, hi = body[:, 2].min(), body[:, 2].max()
    k = (height - SOLE) / (hi - lo)
    v = v * k
    v[:, 2] += SOLE - lo * k
    obj.shape_key_clear()
    obj.data.vertices.foreach_set('co', v.ravel())
    obj.data.update()
    rig = HumanService.add_builtin_rig(obj, 'game_engine')
    h = Human()
    h.obj, h.rig, h.v, h.scale, h.basis = obj, rig, v, k, basis
    h.weights = merged_weights(obj)
    h.groups = {g.name: g.index for g in obj.vertex_groups}
    strip_fingers(rig)
    bpy.context.view_layer.update()
    h.head = {b.name: np.array(b.head_local) for b in rig.data.bones}
    h.tail = {b.name: np.array(b.tail_local) for b in rig.data.bones}
    return h


def expand_targets(t):
    """'*-foo' means both sides ('l-foo' and 'r-foo'); 'a|b' picks b for negative weights."""
    out = {}
    for name, w in t.items():
        if '|' in name:
            stem, neg, pos = name.split('|')
            name, w = stem + (pos if w > 0 else neg), abs(w)
        if abs(w) < 1e-4:
            continue
        for n in ([name.replace('*-', 'l-', 1), name.replace('*-', 'r-', 1)] if name.startswith('*-') else [name]):
            out[n] = out.get(n, 0) + w
    return out


def merged_weights(obj):
    """Vertex weights as an (n, bones) array with the fingers folded into the hands."""
    names = {}
    for g in obj.vertex_groups:
        n = g.name
        if n in BI:
            names[g.index] = BI[n]
        elif n.split('_')[0] in FINGERS and n[-2:] in ('_l', '_r'):
            names[g.index] = BI['hand' + n[-2:]]
    w = np.zeros((len(obj.data.vertices), len(BONES)))
    for i, vert in enumerate(obj.data.vertices):
        for g in vert.groups:
            b = names.get(g.group)
            if b is not None:
                w[i, b] += g.weight
    s = w.sum(1, keepdims=True)
    return np.where(s > 0, w / np.maximum(s, 1e-9), 0)


def strip_fingers(rig):
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for b in list(rig.data.edit_bones):
        if b.name.split('_')[0] in FINGERS:
            rig.data.edit_bones.remove(b)
    root = rig.data.edit_bones['Root']
    root.tail -= root.head
    root.head = (0, 0, 0)
    bpy.ops.object.mode_set(mode='OBJECT')
    assert sorted(b.name for b in rig.data.bones) == sorted(BONES)


def new_mesh(name, v, faces, uv=None, mats=None, mat_idx=None, smooth=True, normals=None):
    """faces: (n, 3) or (n, 4) array or a list of index lists. uv: per loop (flattened) array."""
    me = bpy.data.meshes.new(name)
    faces = [list(map(int, f)) for f in faces]
    me.from_pydata([tuple(p) for p in v], [], faces)
    if uv is not None:
        layer = me.uv_layers.new(name='UVMap')
        layer.data.foreach_set('uv', np.asarray(uv, np.float32).ravel())
    for m in mats or []:
        me.materials.append(m)
    if mat_idx is not None:
        me.polygons.foreach_set('material_index', np.asarray(mat_idx, np.int32))
    me.polygons.foreach_set('use_smooth', np.full(len(me.polygons), smooth))
    me.update()
    if normals is not None:
        me.normals_split_custom_set_from_vertices([tuple(n) for n in normals])
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def set_weights(ob, w, limit=4):
    """Writes an (n, bones) weight array as vertex groups, at most `limit` bones per vertex."""
    w = np.asarray(w, float).copy()
    if limit < w.shape[1]:
        cut = np.sort(w, 1)[:, -limit][:, None]
        w[w < cut] = 0
    w[w < 0.004] = 0
    w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
    for bi, name in enumerate(BONES):
        col = w[:, bi]
        idx = np.nonzero(col)[0]
        if not len(idx):
            continue
        g = ob.vertex_groups.new(name=name)
        for i in idx:
            g.add([int(i)], float(col[i]), 'REPLACE')


def bind(ob, rig):
    ob.parent = rig
    m = ob.modifiers.new('Armature', 'ARMATURE')
    m.object = rig


def body_faces(obj):
    """Quads of the body proper (helpers excluded) plus their UVs from the MakeHuman layout."""
    me = obj.data
    n = len(me.polygons)
    vi = np.empty(n * 4, np.int64)
    me.loops.foreach_get('vertex_index', vi)
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers[0].data.foreach_get('uv', uv)
    return vi.reshape(n, 4), uv.reshape(n, 4, 2)


def unit(a, axis=-1):
    a = np.asarray(a, float)
    return a / np.maximum(np.linalg.norm(a, axis=axis, keepdims=True), 1e-12)


def smoothstep(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def glove_frame(h, side):
    """Wrist frame: y along the forearm, z out of the back of the hand, x to the thumb. Columns are x, y, z."""
    s = side
    y = unit(h.head[f'hand_{s}'] - h.head[f'lowerarm_{s}'])
    pinky, index = finger_roots(h, s)
    x = index - pinky
    x = unit(x - y * (x @ y))
    z = np.cross(x, y) if s == 'l' else np.cross(y, x)
    return h.head[f'hand_{s}'], np.stack([x, y, z], 1)


def finger_roots(h, s):
    def joint(n):
        gi = h.groups[f'joint-{s}-finger-{n}-1']
        ids = [i.index for i in h.obj.data.vertices if any(g.group == gi for g in i.groups)]
        return h.v[ids].mean(0)
    if not hasattr(h, '_fr'):
        h._fr = {}
    if s not in h._fr:
        h._fr[s] = (joint(5), joint(2))
    return h._fr[s]


def export_glb(path, objs, rig, **kw):
    bpy.ops.object.select_all(action='DESELECT')
    for o in [rig, *objs]:
        o.select_set(True)
    bpy.context.view_layer.objects.active = rig
    args = dict(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_animations=False,
                export_skins=True, export_influence_nb=4, export_apply=False, export_morph=True,
                export_morph_normal=True, export_def_bones=False, export_rest_position_armature=True)
    args.update(kw)
    bpy.ops.export_scene.gltf(**args)
