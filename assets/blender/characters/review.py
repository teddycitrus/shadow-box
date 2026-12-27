"""Review renders of a .blend or .glb. blender -b -t 3 -P review.py -- <file> <out prefix> [shot,shot] [pose] [size]"""
import math
import os
import sys
import bpy
from mathutils import Vector, Euler, Matrix

SHOTS = {
    # name: (azimuth in degrees from the front, height as a fraction, distance, target height fraction, lens)
    'face': (0, 0.93, 0.75, 0.925, 50), 'face34': (35, 0.93, 0.75, 0.925, 50), 'faceside': (90, 0.93, 0.75, 0.925, 50),
    'front': (0, 0.93, 1.25, 0.80, 35), 'threeq': (38, 0.93, 1.45, 0.78, 35),
    'full': (0, 0.6, 4.2, 0.5, 50), 'full34': (35, 0.65, 4.2, 0.5, 50), 'side': (90, 0.6, 4.2, 0.5, 50), 'back': (180, 0.6, 4.2, 0.5, 50),
    'back34': (145, 0.65, 4.2, 0.5, 50),
}


def light(name, kind, loc, energy, color, size=1.0, target=(0, 0, 1.4)):
    d = bpy.data.lights.new(name, kind)
    d.energy, d.color = energy, color
    if kind == 'AREA':
        d.size = size
    o = bpy.data.objects.new(name, d)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(o)


def studio(height):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE_NEXT'
    sc.eevee.taa_render_samples = 24
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    w = bpy.data.worlds.new('w')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.045, 0.055, 0.08, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 1.6
    sc.world = w
    h = height
    light('key', 'AREA', (-1.6, -2.4, h + 1.3), 170, (1.0, 0.86, 0.70), 0.9, (0, 0, h * 0.75))
    light('fill', 'AREA', (2.2, -2.0, h * 0.7), 28, (0.7, 0.8, 1.0), 1.6, (0, 0, h * 0.7))
    light('rimL', 'AREA', (1.8, 2.0, h + 0.8), 190, (0.62, 0.76, 1.0), 0.7, (0, 0, h * 0.75))
    light('rimR', 'AREA', (-1.9, 1.7, h + 0.5), 90, (0.72, 0.82, 1.0), 0.7, (0, 0, h * 0.75))


def pose(rig, name):
    from lib import poses
    poses.apply(rig, name)


def main():
    a = sys.argv[sys.argv.index('--') + 1:]
    src, out = a[0], a[1]
    shots = a[2].split(',') if len(a) > 2 else ['front', 'full']
    ps = a[3] if len(a) > 3 else 'rest'
    size = [int(x) for x in (a[4] if len(a) > 4 else '720x900').split('x')]
    if src.endswith('.blend'):
        bpy.ops.wm.open_mainfile(filepath=src)
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=src)
    for o in list(bpy.data.objects):
        if o.type in ('LIGHT', 'CAMERA'):
            bpy.data.objects.remove(o)
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    top = rig.data.bones['head'].tail_local.z
    studio(top)
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = size
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    for p in ps.split(','):
        if p != 'rest':
            pose(rig, p)
        for s in shots:
            az, zf, dist, tf, lens = SHOTS[s]
            t = Vector((0, -0.02, top * tf))
            if s.startswith('f') and 'full' not in s and p != 'rest':
                t = rig.matrix_world @ rig.pose.bones['head'].head
                t.z = max(t.z, 0.4)
            r = math.radians(az)
            cam.location = Vector((math.sin(r) * dist + t.x, -math.cos(r) * dist + t.y, top * zf if p == 'rest' or 'full' in s else t.z + 0.05))
            cam.data.lens = lens
            cam.data.sensor_width = 36
            cam.data.clip_start = 0.02
            cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
            sc.render.filepath = f'{out}_{p}_{s}.png'
            bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    main()
