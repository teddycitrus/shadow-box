"""Builds everything the arenas need, from downloads to GLBs.

  python assets/blender/arenas/make.py --blender <blender 4.5 with MPFB2> --assets <unpacked MakeHuman system assets> --work <scratch dir> [step ...]

Needs numpy and Pillow. Steps run in the order below; name some to run only those, for example
"textures gym" after changing a poster. A full run takes a few hours on 3 CPU threads, mostly the crowd.
"""
import argparse
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, '../../../client/public/arenas'))
ap = argparse.ArgumentParser()
ap.add_argument('--blender', required=True)
ap.add_argument('--assets', required=True)
ap.add_argument('--work', required=True)
ap.add_argument('steps', nargs='*')
a = ap.parse_args()
W = os.path.abspath(a.work)
SRC, TEX, PROPS, CARDS = f'{W}/src', f'{W}/tex', f'{W}/props', f'{W}/crowd'
for d in (SRC, TEX, PROPS, CARDS, OUT):
    os.makedirs(d, exist_ok=True)
STEPS = [
    ('fetch', 'py', 'fetch.py', SRC),
    ('outfits', 'py', 'crowd_textures.py', a.assets),
    ('boxers', 'bl', 'boxers.py', a.assets, TEX),
    ('textures', 'py', 'textures.py', SRC, TEX),
    ('props', 'bl', 'props.py', f'{SRC}/models', PROPS),
    ('atlas', 'py', 'atlas.py', PROPS, TEX),
    ('cards', 'bl', 'crowd_cards.py', a.assets, CARDS),
    ('crowd', 'py', 'crowd_atlas.py', CARDS, OUT),
    ('people', 'bl', 'people3d.py', a.assets, W, OUT),
    ('skin', 'py', 'people_skin.py', W, OUT),
    *((n, 'bl', 'build.py', n, W, OUT) for n in ('gym', 'grand', 'rooftop')),
]
for name, how, script, *args in STEPS:
    if a.steps and name not in a.steps:
        continue
    cmd = [sys.executable, f'{HERE}/{script}'] if how == 'py' else [a.blender, '-b', '-t', '3', '--python-exit-code', '1', '-P', f'{HERE}/{script}', '--']
    print('==', name, flush=True)
    subprocess.run([*cmd, *args], check=True)
