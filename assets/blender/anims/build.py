"""Builds every fight clip: client/public/fighters/anims.glb and client/src/scene/clips.json.

    python assets/blender/anims/build.py

Needs Python 3.10 or newer with numpy. Options:
    --sheets DIR    also draw contact sheets there (needs Pillow, and Blender in the BLENDER variable)
    --only PATTERN  build only matching clips, for sheets and numbers; the game files are left alone
    --work DIR      where the CMU takes are kept (default: a folder in the system temp directory)
    --rig FILE.glb  read the skeleton and mesh from a character file instead of rig_rest.npz and refresh that file

The skeleton comes from rig_rest.npz next to this script. The motion capture takes are fetched once from the public
CMU database mirror and cached. Every clip is authored in punches, defense, hits, falls, loops and acts."""
import argparse
import fnmatch
import json
import os
import sys
import tempfile
import urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import numpy as np  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
MIRROR = 'https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data'
TAKES = ('13_17', '14_01', '14_02', '14_03', '15_13', '17_10', '79_08', '79_69', '90_18', '91_09', '114_02', '140_01', '140_09')
MODULES = ('loops', 'punches', 'defense', 'hits', 'falls', 'acts')
_state = {}


def fetch(work):
    """Downloads the takes that are not there yet, before any worker needs them."""
    os.makedirs(work, exist_ok=True)

    def one(name):
        path = os.path.join(work, name + '.bvh')
        if not os.path.exists(path):
            print('fetching', name, flush=True)
            urllib.request.urlretrieve(f'{MIRROR}/{int(name.split("_")[0]):03d}/{name}.bvh', path + '.part')
            os.replace(path + '.part', path)
    with ThreadPoolExecutor(4) as ex:
        list(ex.map(one, TAKES))


def setup(work, rig_path):
    import bvh
    import rig
    _state['rig'] = rig.Rig(rig_path)
    takes = {}

    def take(name):
        if name not in takes:
            takes[name] = bvh.Bvh(os.path.join(work, name + '.bvh'))
        return takes[name]
    _state['take'] = take


def module(args):
    """Builds one share of one module's clips in a worker process."""
    name, only, part, parts, work, rig_path = args
    if 'rig' not in _state:
        setup(work, rig_path)
    import metrics
    mod = __import__(name)
    out = []
    for i, q in enumerate(mod.make(_state['rig'], _state['take'])):
        if (only and not fnmatch.fnmatch(q.name, only)) or i % parts != part:
            continue
        q.build(_state['rig'])
        out.append(dict(name=q.name, dur=float(q.dur), loop=q.loop, src=q.src, impact=q.impact, load=q.load, hold=q.hold, meta=q.meta,
                        L=q.L, pt=q.pt, P=q.P, R=q.R, order=(MODULES.index(name), i), m=metrics.one(_state['rig'], q)))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sheets')
    ap.add_argument('--only')
    ap.add_argument('--metrics', help='write the numbers to this JSON file')
    ap.add_argument('--work', default=os.path.join(tempfile.gettempdir(), 'boxing-cmu'))
    ap.add_argument('--rig')
    ap.add_argument('--jobs', type=int, default=3)
    a = ap.parse_args()
    import export
    import metrics
    import rig
    rest = os.path.join(HERE, 'rig_rest.npz')
    if a.rig:
        rig.Rig(a.rig).save(rest)
    fetch(a.work)
    jobs = [(m, a.only, p, n, a.work, rest) for m, n in (('punches', 6), ('acts', 3), ('loops', 2), ('falls', 2), ('hits', 2), ('defense', 2)) for p in range(n)]
    with ProcessPoolExecutor(a.jobs) as ex:
        clips = sorted((c for r in ex.map(module, jobs) for c in r), key=lambda c: c['order'])
    R = rig.Rig(rest)
    report = dict(clips={c['name']: dict(src=c['src'], **c['m']) for c in clips}, variants=metrics.variants(clips))
    if not a.only:
        info = export.write(R, clips, os.path.join(ROOT, 'client/public/fighters/anims.glb'), os.path.join(ROOT, 'client/src/scene/clips.json'))
        print(info, f"{(info['json'] + info['bin']) / 1e6:.2f} MB")
    if a.metrics:
        json.dump(report, open(a.metrics, 'w'), indent=1)
    if a.sheets:
        import sheets
        os.makedirs(a.sheets, exist_ok=True)
        json.dump(report, open(os.path.join(a.sheets, 'metrics.json'), 'w'), indent=1)
        sheets.review(R, clips, a.sheets)
    return report


if __name__ == '__main__':
    main()
