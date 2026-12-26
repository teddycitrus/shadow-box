"""Draws contact sheets inside Blender (Workbench). Not run directly: see sheets.py.
blender -b --factory-startup -P render_sheets.py -- job.npz out_dir"""
import sys
import os
import bpy
import numpy as np

job_path, out_dir = sys.argv[sys.argv.index('--') + 1:][:2]
job = np.load(job_path, allow_pickle=True)
COL = {
    'skin': (0.72, 0.47, 0.34), 'trunks': (0.12, 0.16, 0.42), 'shoes': (0.05, 0.05, 0.06), 'face': (0.62, 0.36, 0.26),
    'glove_l': (0.75, 0.05, 0.05), 'glove_r': (0.05, 0.3, 0.8), 'mark': (1.0, 0.8, 0.0), 'floor': (0.25, 0.25, 0.27), 'text': (0.05, 0.05, 0.05),
}
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'BLENDER_WORKBENCH'
sh = sc.display.shading
sh.light, sh.color_type, sh.show_cavity, sh.cavity_type = 'STUDIO', 'MATERIAL', True, 'BOTH'
sc.world = bpy.data.worlds.new('w')
sc.world.color = (0.5, 0.51, 0.53)
sh.background_type = 'WORLD'
sc.display.render_aa = '5'
sc.render.threads_mode, sc.render.threads = 'FIXED', 3
sc.view_settings.view_transform = 'Standard'
mats = {}
for k, c in COL.items():
    m = bpy.data.materials.new(k)
    m.diffuse_color = (*c, 1)
    mats[k] = m
order = [str(x) for x in job['mats']]
faces, fmat = job['faces'], job['fmat']
loops = faces.reshape(-1)
starts = np.arange(0, len(loops), 3)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
cam.data.type = 'ORTHO'
sc.collection.objects.link(cam)
sc.camera = cam
cam.rotation_euler = (np.pi / 2, 0, 0)
sph = None


def text(s, x, z, size=0.13):
    c = bpy.data.curves.new('t', 'FONT')
    c.body, c.size = s, size
    c.materials.append(mats['text'])
    o = bpy.data.objects.new('t', c)
    o.location, o.rotation_euler = (x, -3, z), (np.pi / 2, 0, 0)
    sc.collection.objects.link(o)
    return o


for si, name in enumerate(job['names']):
    V = job[f'v{si}']        # frames, verts, 3 (y up)
    lab = job[f'l{si}']
    views = job[f'views{si}']  # degrees each row is turned
    marks = job[f'm{si}']    # frames, k, 3
    cw, chh = [float(x) for x in job[f'cell{si}']]
    n, rows = len(V), len(views)
    made = []
    for f in range(n):
        me = bpy.data.meshes.new('b')
        me.vertices.add(V.shape[1])
        me.vertices.foreach_set('co', np.stack([V[f, :, 0], -V[f, :, 2], V[f, :, 1]], 1).astype('f4').ravel())
        me.loops.add(len(loops))
        me.loops.foreach_set('vertex_index', loops.astype('i4'))
        me.polygons.add(len(faces))
        me.polygons.foreach_set('loop_start', starts.astype('i4'))
        me.polygons.foreach_set('loop_total', np.full(len(faces), 3, 'i4'))
        for k in order:
            me.materials.append(mats[k])
        me.polygons.foreach_set('material_index', fmat.astype('i4'))
        me.polygons.foreach_set('use_smooth', np.ones(len(faces), bool))
        me.update()
        for r in range(rows):
            o = bpy.data.objects.new('o', me)
            o.location = (f * cw, 0, -r * chh)
            o.rotation_euler = (0, 0, np.radians(float(views[r])))
            sc.collection.objects.link(o)
            made.append(o)
            for mk in marks[f]:
                if np.isnan(mk[0]):
                    continue
                if sph is None:
                    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.03, segments=12, ring_count=8)
                    sph = bpy.context.object.data
                    sph.materials.append(mats['mark'])
                    sph.use_fake_user = True
                    bpy.data.objects.remove(bpy.context.object)
                s = bpy.data.objects.new('m', sph)
                a = np.radians(float(views[r]))
                x, y = mk[0], -mk[2]
                s.location = (f * cw + x * np.cos(a) - y * np.sin(a), x * np.sin(a) + y * np.cos(a), -r * chh + mk[1])
                sc.collection.objects.link(s)
                made.append(s)
        made.append(text(str(lab[f]), f * cw - cw * 0.45, chh - 0.2))
    for r in range(rows):
        me = bpy.data.meshes.new('fl')
        x0, x1, z = -cw / 2, (n - 0.5) * cw, -r * chh
        me.from_pydata([(x0, 4, z), (x1, 4, z), (x1, 4, z - 0.02), (x0, 4, z - 0.02)], [], [(0, 1, 2, 3)])
        me.materials.append(mats['floor'])
        o = bpy.data.objects.new('fl', me)
        sc.collection.objects.link(o)
        made.append(o)
    W, H = n * cw, rows * chh
    px = float(job['px'])
    sc.render.resolution_x, sc.render.resolution_y = int(W * px), int(H * px)
    sc.render.resolution_percentage = 100
    cam.data.ortho_scale = max(W, H)
    cam.location = ((n - 1) * cw / 2, -10, chh - H / 2 - 0.12)
    sc.render.image_settings.file_format = 'JPEG'
    sc.render.image_settings.quality = 85
    sc.render.filepath = os.path.join(out_dir, str(name) + '.jpg')
    bpy.ops.render.render(write_still=True)
    for o in made:
        d = o.data
        bpy.data.objects.remove(o)
        if d.users == 0 and d != sph:
            (bpy.data.meshes if isinstance(d, bpy.types.Mesh) else bpy.data.curves).remove(d)
print('sheets', len(job['names']))
