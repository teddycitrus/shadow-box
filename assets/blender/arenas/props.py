"""Decimates scanned CC0 props into small mesh caches (npz) that lib.py places and atlases.

blender -b -t 3 -P assets/blender/arenas/props.py -- <models dir> <out dir> [names...]
"""
import os
import sys

import bpy
import numpy as np

SRC, OUT, *ONLY = sys.argv[sys.argv.index('--') + 1:]
# name: (target triangles, optional name filter for sets that hold several pieces)
PROPS = {
    'boombox': (700, None), 'standing_chalkboard_01': (160, None), 'wall_clock': (240, None), 'korean_fire_extinguisher_01': (600, None),
    'metal_stool_01': (520, None), 'metal_stool_02': (520, None), 'wooden_stool_01': (420, None), 'plastic_monobloc_chair_01': (700, None),
    'exterior_aircon_unit': (700, None), 'portable_generator': (1500, None), 'power_box_01': (300, None), 'utility_box_01': (220, None),
    'utility_box_02': (260, None), 'painted_wooden_bench': (260, None), 'metal_trash_can': (700, None), 'wooden_bucket_01': (420, None),
    'hanging_industrial_lamp': (500, None), 'ladder_sectioned_01': (700, None), 'metal_tool_chest': (420, None), 'Television_01': (420, None),
    'security_camera_01': (360, None), 'cardboard_box_01': (160, None), 'plastic_crate_01': (900, None), 'worn_metal_rack': (420, None),
    'SchoolChair_01': (460, None), 'trashbag': (500, None), 'small_lpg_tank': (500, None), 'metal_office_desk': (420, None),
    'wooden_table_02': (120, None), 'wooden_crate_01': (240, None), 'potted_plant_01': (900, None), 'Barrel_01': (420, None),
    'flood_lights': (1600, None), 'outdoor_table_chair_set_01': (1500, None), 'modular_fire_escape': (3000, None),
    'modular_industrial_pipes_01': (900, None), 'modular_airduct_rectangular_01': (900, None),
}
os.makedirs(OUT, exist_ok=True)
for name, (target, _) in PROPS.items():
    if ONLY and name not in ONLY:
        continue
    f = f'{SRC}/{name}/{name}.gltf'
    if not os.path.exists(f):
        print('PROP missing', name)
        continue
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    bpy.ops.import_scene.gltf(filepath=f)
    obs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    pieces = [(o.name, [round(v, 2) for v in o.matrix_world.translation], [round(d, 2) for d in o.dimensions], len(o.data.polygons)) for o in obs]
    out = {}
    for pi, o in enumerate(obs):
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        me = o.data
        tris = sum(len(p.vertices) - 2 for p in me.polygons)
        share = target if len(obs) == 1 else max(60, int(target * tris / max(1, sum(sum(len(p.vertices) - 2 for p in q.data.polygons) for q in obs))))
        if tris > share:
            bpy.ops.object.mode_set(mode='EDIT')
            bpy.ops.mesh.select_all(action='SELECT')
            bpy.ops.mesh.remove_doubles(threshold=0.0004)
            bpy.ops.object.mode_set(mode='OBJECT')
            m = o.modifiers.new('d', 'DECIMATE')
            m.ratio = share / tris
            m.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier='d')
        me = o.data
        me.calc_loop_triangles()
        v = np.array([x.co[:] for x in me.vertices])
        uvl = me.uv_layers.active.data
        out[f'v{pi}'] = v
        out[f't{pi}'] = np.array([t.vertices[:] for t in me.loop_triangles])
        out[f'u{pi}'] = np.array([[uvl[l].uv[:] for l in t.loops] for t in me.loop_triangles])
        out[f'm{pi}'] = np.array([t.material_index for t in me.loop_triangles])
        imgs = []
        for s in o.material_slots:
            im = ''
            if s.material and s.material.use_nodes:
                b = next((n for n in s.material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
                links = b.inputs['Base Color'].links if b else []
                n = links[0].from_node if links else None
                while n and n.type != 'TEX_IMAGE':
                    n = next((i.links[0].from_node for i in n.inputs if i.links), None)
                if n:
                    im = bpy.path.abspath(n.image.filepath)
            imgs.append(im)
        out[f'i{pi}'] = np.array(imgs)
        out[f'n{pi}'] = np.array(o.name)
        out[f'o{pi}'] = np.array(o.matrix_world.translation[:])
        u = out[f'u{pi}']
        print('PIECE', name, pi, o.name, 'tris', len(out[f't{pi}']), 'dim', (v.max(0) - v.min(0)).round(2), 'min', v.min(0).round(2), 'at', out[f'o{pi}'].round(2), 'uv', u.min((0, 1)).round(2), u.max((0, 1)).round(2), [os.path.basename(i) for i in imgs], flush=True)
    np.savez(f'{OUT}/{name}.npz', n=len(obs), **out)
