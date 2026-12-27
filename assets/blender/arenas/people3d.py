"""Low-poly ringside people: posed MPFB humans, decimated, colours baked to one 2048 px atlas.

blender -b -t 3 -P assets/blender/arenas/people3d.py -- <makehuman assets dir> <work dir> client/public/arenas

Writes people.glb (one mesh per model, _pose holds the offset to its second pose) and people_skin.webp
(colour with occlusion; alpha marks tintable clothes, merged by people_skin.py).
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import people
import poses as P

MH, WORK, OUT = sys.argv[sys.argv.index('--') + 1:][:3]
CELL, GRID = 512, 4


def stand(p, wide=.10):
    for s, k in (('L', 1), ('R', -1)):
        p.aim(f'upperleg01.{s}', (k * wide, -.03, -1))
        p.aim(f'upperleg02.{s}', (k * wide, -.03, -1))
        p.aim(f'lowerleg01.{s}', (k * wide * .6, .05, -1))
        p.aim(f'lowerleg02.{s}', (k * wide * .6, .05, -1))


def folded(p, up=0.0):
    stand(p)
    P._torso(p, lean=-3)
    P._arm(p, 'L', (.30, -.25, -1), (-1, -.42, .22 + up))
    P._arm(p, 'R', (.30, -.32, -1), (-1, -.62, .10 + up))


def clasped(p, turn=0):
    stand(p, .14)
    P._head(p, yaw=turn)
    for s in 'LR':
        P._arm(p, s, (.26, -.18, -1), (-.52, -.55, -.62))


def on_apron(p, look=0, dip=0):
    """Forearms on the canvas, which is about chest height from the arena floor."""
    stand(p, .12)
    P._torso(p, lean=22 + dip)
    P._head(p, yaw=look, pitch=-24)
    for s in 'LR':
        P._arm(p, s, (.32, -.75, -.42), (-.55, -.85, .05))


def shoot(p, dip=0):
    stand(p, .14)
    P._torso(p, lean=16 + dip)
    P._head(p, pitch=-10)
    P._arm(p, 'R', (.42, -.72, -.62), (-.42, -.42, .82))
    P._arm(p, 'L', (.34, -.95, -.40), (-.40, -.62, .62))


def pan(p, yaw=0):
    stand(p, .13)
    P._torso(p, lean=7, twist=yaw)
    P._head(p, pitch=4)
    for s in 'LR':
        P._arm(p, s, (.24, -.40, -1), (-.06, -1, .18))


def judge(p, look=0):
    P._legs_sit(p)
    P._torso(p, lean=15)
    P._head(p, pitch=-12 + look)
    P._arm(p, 'L', (.25, -.62, -.8), (-.45, -.9, -.02))
    P._arm(p, 'R', (.22, -.66, -.8), (-.25, -.95, .0))


def wrap(p, k=0):
    P._legs_sit(p, spread=.32)
    P._torso(p, lean=20)
    P._head(p, pitch=16)
    P._arm(p, 'L', (.18, -.55, -.85), (-.35, -.9, .30 + k))
    P._arm(p, 'R', (.25, -.60, -.75), (-.60, -.75, .22 - k))


def hip(p, turn=0):
    stand(p, .10)
    P._torso(p, side=5)
    P._head(p, yaw=turn)
    P._arm(p, 'L', (.75, .15, -.8), (-.75, -.25, -.45))
    P._arm(p, 'R', (.20, -.15, -1), (-.05, -.35, -1))


def cheer2(p):
    stand(p)
    P._arm(p, 'L', (.7, -.1, .6), (-.15, -.2, 1))
    P._arm(p, 'R', (.45, -.3, .9), (.05, -.15, 1))


def film2(p):
    P.film(p)
    P._head(p, yaw=12)


def pose(f, **k):
    return lambda p: f(p, **k)


def who(race, g, age, skin, hair, clothes, **k):
    return dict(race=race, gender=g, age=age, skin=skin, hair=hair, clothes=clothes.split(), **k)


SUIT, SHOE = 'male_elegantsuit01', 'shoes04'
MODELS = [
    ('watch_a', who('caucasian', 1, .65, 'middleage_caucasian_male', 'short03', f'{SUIT} {SHOE}', weight=.7), P.sit_rest, P.sit_lean),
    ('watch_b', who('caucasian', 0, .5, 'young_caucasian_female', 'long01', 'female_elegantsuit01 shoes03'), P.sit_rest, P.clap_open),
    ('watch_c', who('african', 1, .5, 'young_african_male', 'short02', 'male_casualsuit03 shoes02', muscle=.6), P.sit_rest, P.sit_lean),
    ('lean_a', who('asian', 1, .55, 'middleage_asian_male', 'short01', 'male_casualsuit05 shoes01'), P.sit_lean, P.sit_rest),
    ('clap_a', who('african', 1, .7, 'old_african_male', 'short04', f'{SUIT} {SHOE}'), P.clap_open, P.clap_shut),
    ('clap_b', who('african', 0, .45, 'young_african_female', 'afro01', 'female_casualsuit02 shoes03'), P.clap_open, P.clap_shut),
    ('fan_a', who('asian', 0, .45, 'young_asian_female', 'ponytail01', 'female_casualsuit01 shoes02'), P.film, film2),
    ('fan_b', who('caucasian', 1, .45, 'young_caucasian_male', 'short02', 'male_casualsuit04 shoes02'), P.cheer, cheer2),
    ('photo_a', who('caucasian', 1, .5, 'middleage_caucasian_male', 'short04', 'male_casualsuit05 shoes01'), shoot, pose(shoot, dip=7)),
    ('cam_a', who('african', 1, .55, 'middleage_african_male', None, 'male_casualsuit06 shoes02', weight=.65), pan, pose(pan, yaw=9)),
    ('guard_a', who('african', 1, .5, 'young_african_male', None, f'{SUIT} {SHOE}', muscle=.9, weight=.65, height=.7), clasped, pose(clasped, turn=26)),
    ('trainer_a', who('caucasian', 1, .8, 'old_caucasian_male', 'short03', 'male_casualsuit02 shoes02', weight=.65), on_apron, pose(on_apron, look=14, dip=4)),
    ('judge_a', who('asian', 0, .6, 'middleage_asian_female', 'bob01', 'female_elegantsuit01 shoes03'), judge, pose(judge, look=14)),
    ('stand_a', who('african', 1, .65, 'middleage_african_male', 'short02', 'male_casualsuit04 shoes05', muscle=.75), folded, pose(folded, up=.05)),
    ('wrap_a', who('asian', 1, .42, 'young_asian_male', 'short04', 'male_casualsuit02 shoes02', muscle=.7), wrap, pose(wrap, k=.14)),
    ('stand_b', who('caucasian', 0, .45, 'young_caucasian_female2', 'braid01', 'female_sportsuit01 shoes02', muscle=.6), hip, pose(hip, turn=24)),
]
BUDGET = {'skin': 480, 'clothes': 720, 'hair': 230, 'eyes': 36, 'prop': 60}


def camera_prop(p):
    """Stills camera held at the eye."""
    h = p.rig.matrix_world @ p.bone('head').head
    d = Vector((0, -1, -.12)).normalized()
    c = h + Vector((0, -.19, .055))
    m = bpy.data.materials.get('blackprop')
    if not m:
        m = bpy.data.materials.new('blackprop')
        m.use_nodes = True
        m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.03, .03, .034, 1)
    out = []
    bpy.ops.mesh.primitive_cube_add(size=1, location=c)
    o = bpy.context.object
    o.scale = (.15, .075, .115)
    out.append(o)
    for a, b, r in ((.03, .19, .043), (.19, .27, .052)):
        bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=b - a, vertices=10, location=c + d * (a + b) / 2)
        o = bpy.context.object
        o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
        out.append(o)
    for o in out:
        o.data.materials.append(m)
        o['kind'] = 'prop'
    bpy.context.view_layer.update()
    return out


def apply(o):
    o.data.transform(o.matrix_world)
    o.matrix_world = people.Matrix()


def main():
    sc = bpy.context.scene
    final = []
    skin = np.zeros((CELL * GRID, CELL * GRID, 4), 'f')
    only = os.environ.get('ONLY')
    for n, (name, spec, first, second) in enumerate(MODELS):
        if only and name not in only.split(','):
            continue
        keep = {o.name for o in final}
        for o in list(bpy.data.objects):
            if o.name not in keep:
                bpy.data.objects.remove(o)
        p = people.Person(MH, spec)
        first(p)
        bpy.context.view_layer.update()
        a = p.meshes()
        cam = camera_prop(p) if name.startswith('photo') else []
        p.clear()
        second(p)
        bpy.context.view_layer.update()
        b = p.meshes()
        lows, deltas = [], []
        for o, q in list(zip(a, b)) + [(c, None) for c in cam]:
            if o['kind'] == 'eyebrows':
                continue
            apply(o)
            if q:
                apply(q)
            me = o.data
            me.calc_loop_triangles()
            tri = [t.vertices[:] for t in me.loop_triangles]
            va = [v.co.copy() for v in me.vertices]
            vb = [v.co.copy() for v in q.data.vertices] if q else va
            tree = BVHTree.FromPolygons(va, tri)
            kind = o['kind'] if 'shoes' not in o.name else 'shoes'
            goal = {'shoes': 100}.get(kind) or BUDGET.get(kind, 200)
            if kind == 'clothes' and any('fedora' in m.name for m in o.data.materials):
                goal = 120
            if len(tri) > goal:
                m = o.modifiers.new('d', 'DECIMATE')
                m.ratio = goal / len(tri)
                bpy.context.view_layer.objects.active = o
                bpy.ops.object.select_all(action='DESELECT')
                o.select_set(True)
                bpy.ops.object.modifier_apply(modifier='d')
            d = []
            for v in o.data.vertices:
                co, _, f, _ = tree.find_nearest(v.co)
                t = tri[f]
                d.append(barycentric_transform(v.co, *(va[i] for i in t), *(vb[i] for i in t)) - v.co if q else Vector())
            lows.append(o)
            deltas.append(d)
        lo = min(v.co.z for o in lows if o['kind'] in ('clothes', 'skin') for v in o.data.vertices)
        for o, d in zip(lows, deltas):
            for v in o.data.vertices:
                v.co.z -= lo
            at = o.data.attributes.new('_pose', 'FLOAT_VECTOR', 'POINT')
            at.data.foreach_set('vector', [c for v in d for c in (v.x, v.z, -v.y)])
            for u in list(o.data.uv_layers)[1:]:
                o.data.uv_layers.remove(u)
            if o.data.uv_layers:
                o.data.uv_layers[0].name = 'src'
            else:
                o.data.uv_layers.new(name='src')
            for s in o.material_slots:
                m = s.material
                nt = m.node_tree
                for t in [t for t in nt.nodes if t.type == 'TEX_IMAGE']:
                    u = nt.nodes.new('ShaderNodeUVMap')
                    u.uv_map = 'src'
                    nt.links.new(u.outputs[0], t.inputs[0])
                bs = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED')
                for l in list(bs.inputs['Alpha'].links) + list(bs.inputs['Normal'].links):
                    nt.links.remove(l)
                bs.inputs['Alpha'].default_value = 1
                bs.inputs['Specular IOR Level'].default_value = 0
                src = next((t.image.filepath for t in nt.nodes if t.type == 'TEX_IMAGE' and '_diffuse' in t.image.filepath), '')
                tint = bpy.path.abspath(src).replace('_diffuse', '_tint')
                bs.inputs['Emission Strength'].default_value = 0
                if o['kind'] == 'clothes' and os.path.exists(tint):
                    t = nt.nodes.new('ShaderNodeTexImage')
                    t.name = 'tint'
                    t.image = bpy.data.images.load(tint, check_existing=True)
                    t.image.colorspace_settings.name = 'Non-Color'
                    u = nt.nodes.new('ShaderNodeUVMap')
                    u.uv_map = 'src'
                    nt.links.new(u.outputs[0], t.inputs[0])
                    nt.links.new(t.outputs[0], bs.inputs['Emission Color'])
                    m['tint'] = 1
        for o in list(bpy.data.objects):
            if o not in lows and o not in final:
                bpy.data.objects.remove(o)
        bpy.ops.object.select_all(action='DESELECT')
        for o in lows:
            o.select_set(True)
        bpy.context.view_layer.objects.active = lows[0]
        bpy.ops.object.join()
        o = bpy.context.view_layer.objects.active
        o.name = o.data.name = name
        me = o.data
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        me.uv_layers.new(name='atlas')
        me.uv_layers.active = me.uv_layers['atlas']
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=.004, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode='OBJECT')
        w = bpy.data.worlds.get('ao') or bpy.data.worlds.new('ao')
        w.use_nodes = True
        w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
        sc.world = w
        sc.render.engine = 'CYCLES'
        sc.cycles.device = 'CPU'
        sc.cycles.samples = 24
        sc.render.threads_mode, sc.render.threads = 'FIXED', 3
        cell = np.zeros((CELL, CELL, 4), 'f')
        for f in final:
            f.hide_render = True
        for what in ('DIFFUSE', 'EMIT'):
            im = bpy.data.images.new(f'{name}_{what}', CELL, CELL, float_buffer=False)
            if what == 'EMIT':
                im.colorspace_settings.name = 'Non-Color'
            for s in o.material_slots:
                nt = s.material.node_tree
                t = nt.nodes.new('ShaderNodeTexImage')
                t.image = im
                nt.nodes.active = t
                if what == 'EMIT':
                    bs = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED')
                    bs.inputs['Emission Strength'].default_value = 1 if s.material.get('tint') else 0
            if what == 'DIFFUSE':
                bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT', 'COLOR'}, margin=4)
            else:
                bpy.ops.object.bake(type='EMIT', margin=4)
            px = np.empty(CELL * CELL * 4, 'f')
            im.pixels.foreach_get(px)
            px = px.reshape(CELL, CELL, 4)
            if what == 'DIFFUSE':
                cell[..., :3] = px[..., :3]
            else:
                cell[..., 3] = px[..., 0]
        cx, cy = n % GRID, n // GRID
        skin[cy * CELL:(cy + 1) * CELL, cx * CELL:(cx + 1) * CELL] = cell
        uv = np.empty(len(me.loops) * 2)
        me.uv_layers['atlas'].data.foreach_get('uv', uv)
        uv = (uv.reshape(-1, 2) + (cx, cy)) / GRID
        me.uv_layers['atlas'].data.foreach_set('uv', uv.ravel())
        me.uv_layers.remove(me.uv_layers['src'])
        for c in list(me.color_attributes):
            me.color_attributes.remove(c)
        o.vertex_groups.clear()
        me.materials.clear()
        for at in [x.name for x in me.attributes if x.name.startswith('.') is False and x.name not in ('_pose', 'atlas', 'position', 'material_index', 'sharp_face')]:
            try:
                me.attributes.remove(me.attributes[at])
            except (RuntimeError, KeyError):
                pass
        for k in list(o.keys()):
            del o[k]
        final.append(o)
        print('MODEL', name, 'tris', sum(len(q.vertices) - 2 for q in me.polygons), 'height', round(o.dimensions.z, 2), flush=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in final:
        o.hide_render = False
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.abspath(f'{OUT}/people.glb'), export_format='GLB', use_selection=True, export_normals=True, export_attributes=True,
                              export_materials='NONE', export_animations=False, export_yup=True, export_extras=False)
    # Rows from the bottom, as Blender stores them; people_skin.py flips for glTF.
    np.save(f'{WORK}/people_skin.npy', (np.clip(skin, 0, 1) * 255 + .5).astype('uint8'))


main()
