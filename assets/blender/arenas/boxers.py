"""Renders four gloved guard poses for posters and screens (fictional fighters).

blender -b -t 3 -P assets/blender/arenas/boxers.py -- <makehuman assets dir> <texture out dir>
"""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import people
import poses

MH, OUT = sys.argv[sys.argv.index('--') + 1:][:2]
WHO = [('african', 'young_african_male', 'short02', 1.0, .55, 24), ('caucasian', 'middleage_caucasian_male', 'short04', .9, .75, -20),
       ('asian', 'young_asian_male', 'short01', .9, .45, 16), ('caucasian', 'young_caucasian_male2', None, 1.0, .7, -28)]


def guard(p, k):
    poses._torso(p, lean=8, twist=18 * k)
    poses._head(p, yaw=-14 * k, pitch=10)
    a, b = ('L', 'R') if k > 0 else ('R', 'L')
    poses._arm(p, a, (.35, -.75, -.62), (-.28, -.62, .95))
    poses._arm(p, b, (.42, -.38, -.9), (-.42, -.55, 1.0))


for i, (race, skin, hair, muscle, weight, yaw) in enumerate(WHO):
    people.reset()
    p = people.Person(MH, dict(race=race, gender=1.0, age=.5, skin=skin, hair=hair, clothes=[], muscle=muscle, weight=weight, height=.6))
    guard(p, 1 if yaw > 0 else -1)
    hands = {s: [(p.rig.matrix_world @ p.bone(n).head).copy() for n in (f'wrist.{s}', f'finger3-2.{s}')] for s in 'LR'}
    for s in 'LR':
        p.bone(f'wrist.{s}').scale = (.3, .3, .3)
    bpy.context.view_layer.update()
    ms = p.meshes()
    red = bpy.data.materials.new('g')
    red.use_nodes = True
    red.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.5, .5, .5, 1)
    red.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .28
    for s in 'LR':
        w, f = hands[s]
        d = (f - w).normalized()
        for at, size, L in ((w + d * .085, .078, 1.15), (w - d * .035, .055, 1.1)):
            bpy.ops.mesh.primitive_uv_sphere_add(radius=1, location=at, segments=32, ring_count=20)
            o = bpy.context.object
            o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
            o.scale = (size, size, size * L)
            o.data.materials.append(red)
            bpy.ops.object.shade_smooth()
            ms.append(o)
    for o in p.parts + [p.rig]:
        o.hide_render = True
    bpy.context.view_layer.update()
    for m in ms:
        m.matrix_world = people.Matrix.Rotation(math.radians(yaw), 4, 'Z') @ m.matrix_world
    top = max((m.matrix_world @ v.co).z for m in ms for v in m.data.vertices)
    sc = bpy.context.scene
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = .92
    cam.location = (0, -5, top - .40)
    cam.rotation_euler = (math.radians(90), 0, 0)
    sc.camera = cam
    for loc, e, size in (((-2.4, -1.6, 3.0), 260, .5), ((2.4, .8, 2.2), 170, .4), ((0, -3, 1.0), 12, 2)):
        l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'AREA'))
        l.data.energy, l.data.size, l.location = e, size, loc
        l.rotation_euler = (Vector((0, 0, 1.35)) - l.location).to_track_quat('-Z', 'Y').to_euler()
        sc.collection.objects.link(l)
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 32
    sc.cycles.use_denoising = True
    sc.render.threads_mode, sc.render.threads = 'FIXED', 3
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_x, sc.render.resolution_y = 600, 700
    sc.render.filepath = f'{OUT}/boxer_{i}.png'
    bpy.ops.render.render(write_still=True)
