"""Builds the shared base rig: one 1.80 m body on the merged game_engine skeleton with blocked-in gloves.

blender -b -t 3 -P assets/blender/characters/base_rig.py -- <out dir>
"""
import json
import os
import sys
import bpy
import numpy as np
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import core, sdf

out = sys.argv[sys.argv.index('--') + 1]
core.reset()
h = core.make_human({'gender': 1.0, 'muscle': 0.8, 'weight': 0.5, 'height': 0.6, 'age': 0.5, 'proportions': 0.7}, {}, 1.80)
h.rig.name = 'Armature'


def rough_glove(p):
    fist = sdf.smin(sdf.ellipsoid(p, (-0.004, 0.085, 0.004), (0.066, 0.075, 0.060)),
                    sdf.ellipsoid(p, (-0.004, 0.095, -0.022), (0.060, 0.055, 0.045)), 0.04)
    thumb = sdf.capsule(p, (0.052, 0.02, -0.012), (0.050, 0.10, -0.040), 0.026, 0.024)
    cuff = sdf.smax(sdf.capsule(p, (0, -0.11, 0), (0, 0.05, 0), 0.050, 0.048), -0.085 - p[:, 1], 0.01)
    return sdf.smin(sdf.smin(fist, thumb, 0.02), cuff, 0.04)


grey = bpy.data.materials.new('skin')
grey.diffuse_color = (0.6, 0.45, 0.36, 1)
red = bpy.data.materials.new('glove')
red.diffuse_color = (0.6, 0.05, 0.05, 1)
quads, _ = core.body_faces(h.obj)
hand = h.weights[:, core.BI['hand_l']] + h.weights[:, core.BI['hand_r']]
keep = (quads.max(1) < core.N_BODY) & (hand[quads].mean(1) < 0.6)
used = np.unique(quads[keep])
remap = np.full(len(h.v), -1)
remap[used] = np.arange(len(used))
body = core.new_mesh('Body', h.v[used], remap[quads[keep]], mats=[grey])
core.set_weights(body, h.weights[used])
core.bind(body, h.rig)
objs = [body]
gv, gq = sdf.surface(rough_glove, (-0.09, -0.12, -0.10), (0.10, 0.18, 0.09), 0.009)
for s in 'lr':
    o, F = core.glove_frame(h, s)
    ob = core.new_mesh(f'Glove_{s}', o + gv @ F.T, gq if s == 'l' else gq[:, ::-1], mats=[red])
    w = np.zeros((len(gv), len(core.BONES)))
    w[:, core.BI[f'hand_{s}']] = 1
    core.set_weights(ob, w)
    core.bind(ob, h.rig)
    objs.append(ob)
bpy.data.objects.remove(h.obj)
for b in h.rig.data.bones:
    print(f'{b.name:12s} parent={b.parent.name if b.parent else None}  head={np.round(b.head_local, 3)}')
# Fighters copy the head, hand and foot orientations from here, so a clip made on this rig keeps wrists straight and feet flat.
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'rest.json'), 'w') as f:
    json.dump({b.name: [[round(x, 7) for x in row] for row in b.matrix_local.to_3x3()] for b in h.rig.data.bones}, f, indent=0)
core.export_glb(os.path.join(out, 'base_rig.glb'), objs, h.rig)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'base_rig.blend'), check_existing=False)
