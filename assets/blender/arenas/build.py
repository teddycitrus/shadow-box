"""Builds, bakes and exports one arena.

  blender -b -t 3 -P assets/blender/arenas/build.py -- <gym|grand|rooftop> <work dir> client/public/arenas

The work dir holds tex/ and props/, prepared once by make.py, which also runs the whole chain.
Set NOBAKE=1 for a quick unlit export, SAMPLES=16 or LMSIZE=1024 for a draft.
"""
import importlib
import os
import sys

import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib

arena, work, out = sys.argv[sys.argv.index('--') + 1:][:3]
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
mod = importlib.import_module(arena)
kit = lib.Kit(arena, work)
mod.build(kit)
opt = dict(mod.BAKE)
opt['samples'] = int(os.environ.get('SAMPLES', opt['samples']))
opt['size'] = int(os.environ.get('LMSIZE', opt['size']))
kit.bake(os.path.abspath(f'{out}/{arena}.glb'), **opt)
