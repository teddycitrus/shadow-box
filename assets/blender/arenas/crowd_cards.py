"""Renders every spectator in eight frames for the crowd sprite atlas.

blender -b -t 3 -P assets/blender/arenas/crowd_cards.py -- <makehuman assets dir> <out dir>
then: python assets/blender/arenas/crowd_atlas.py <out dir> client/public/arenas

Passes per frame: a = colour times ambient occlusion with alpha, l = three light directions in RGB
(front, back left, back right), m = clothing mask.
"""
import math
import os
import random
import sys

import bpy
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import people
import poses
import roster

MH, OUT = sys.argv[sys.argv.index('--') + 1:][:2]
W, H = 256, 512
# For partial reruns: ONLY=people, FRAMES=frame numbers, PASSES=a,l,m.
CELL_M = 2.0
BOTTOM = 0.32


def scene():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 3
    sc.cycles.transparent_max_bounces = 12
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = 3
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = W, H
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = CELL_M
    cam.location = (0, -6, BOTTOM + CELL_M / 2 + 0.3)
    cam.rotation_euler = (math.radians(87), 0, 0)
    sc.camera = cam
    w = bpy.data.worlds.new('w')
    w.use_nodes = True
    sc.world = w
    lights = []
    for loc, col, e, size in (((0.9, -2.9, 3.1), (1, 0, 0), 78, 1.3), ((2.2, 2.2, 3.0), (0, 1, 0), 330, 0.7), ((-2.2, 2.2, 3.0), (0, 0, 1), 330, 0.7)):
        l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'AREA'))
        l.data.energy, l.data.size, l.data.color = e, size, col
        l.location = loc
        l.rotation_euler = (Vector((0, 0, 1.2)) - l.location).to_track_quat('-Z', 'Y').to_euler()
        sc.collection.objects.link(l)
        lights.append(l)
    return sc, w, lights


def variant(mat, kind):
    """clay: white surface with the original alpha. mask: flat 0 or 1 with the original alpha."""
    m = mat.copy()
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    nt = m.node_tree
    for l in list(b.inputs['Base Color'].links):
        nt.links.remove(l)
    b.inputs['Base Color'].default_value = (0.8, 0.8, 0.8, 1) if kind == 'clay' else (0, 0, 0, 1)
    if kind == 'clay':
        b.inputs['Roughness'].default_value = 0.55
    else:
        b.inputs['Specular IOR Level'].default_value = 0
        b.inputs['Emission Color'].default_value = (1, 1, 1, 1)
        b.inputs['Emission Strength'].default_value = 0.0
        src = next((n.image.filepath for n in nt.nodes if n.type == 'TEX_IMAGE' and '_diffuse' in n.image.filepath), '')
        tint = bpy.path.abspath(src).replace('_diffuse', '_tint')
        if kind == 'mask1' and os.path.exists(tint):
            t = nt.nodes.new('ShaderNodeTexImage')
            t.image = bpy.data.images.load(tint, check_existing=True)
            t.image.colorspace_settings.name = 'Non-Color'
            nt.links.new(t.outputs['Color'], b.inputs['Emission Color'])
            b.inputs['Emission Strength'].default_value = 1.0
    return m


def phone(at):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    ob = bpy.context.object
    ob.scale = (0.155, 0.009, 0.078)
    m = bpy.data.materials.new('phone')
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.02, 0.02, 0.025, 1)
    ob.data.materials.append(m)
    bpy.context.view_layer.update()
    ob['kind'] = 'prop'
    return ob


def main():
    os.makedirs(OUT, exist_ok=True)
    only = os.environ.get('ONLY')
    for i, spec in enumerate(roster.CROWD):
        if only and str(i) not in only.split(','):
            continue
        people.reset()
        sc, world, lights = scene()
        p = people.Person(MH, spec)
        rnd = random.Random(i * 7 + 3)
        for o in p.parts + [p.rig]:
            o.hide_render = True
        cache = {}
        for f, pose in enumerate(poses.frames(spec)):
            if os.environ.get('FRAMES') and str(f) not in os.environ['FRAMES'].split(','):
                continue
            p.clear()
            pose(p)
            poses._head(p, yaw=rnd.uniform(-14, 14), pitch=rnd.uniform(-5, 5))
            bpy.context.view_layer.update()
            ms = p.meshes()
            if pose is poses.film:
                hl, hr = (p.rig.matrix_world @ p.bone(f'finger2-2.{s}').head for s in 'LR')
                ms.append(phone((hl + hr) / 2 + Vector((0, -0.03, 0.01))))
            lo = min((m.matrix_world @ v.co).z for m in ms if m['kind'] in ('clothes', 'skin') for v in m.data.vertices)
            yaw = math.radians(spec['yaw'] + rnd.uniform(-6, 6))
            for m in ms:
                m.matrix_world = people.Matrix.Rotation(yaw, 4, 'Z') @ people.Matrix.Translation((0, 0, -lo)) @ m.matrix_world
            for name in os.environ.get('PASSES', 'a,l,m').split(','):
                bg = world.node_tree.nodes['Background'].inputs[0]
                bg.default_value = (1, 1, 1, 1) if name == 'a' else (0, 0, 0, 1)
                for l in lights:
                    l.hide_render = name != 'l'
                sc.cycles.samples = {'a': 12, 'l': 12, 'm': 4}[name]
                sc.cycles.use_denoising = name != 'm'
                for m in ms:
                    shoes = 'shoes' in m.name
                    for s, slot in enumerate(m.material_slots):
                        base = m.get(f'mat{s}') or slot.material.name
                        m[f'mat{s}'] = base
                        kind = {'a': None, 'l': 'clay', 'm': 'mask1' if m['kind'] == 'clothes' and not shoes else 'mask0'}[name]
                        if kind is None:
                            slot.material = bpy.data.materials[base]
                        else:
                            if (base, kind) not in cache:
                                cache[base, kind] = variant(bpy.data.materials[base], kind)
                            slot.material = cache[base, kind]
                sc.render.filepath = os.path.join(OUT, f'p{i:02d}_{f}_{name}.png')
                bpy.ops.render.render(write_still=True)
            for m in ms:
                bpy.data.objects.remove(m)
        print('PERSON', i, 'done', flush=True)


main()
