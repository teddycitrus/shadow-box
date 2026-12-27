"""Packs the diffuse maps of the scanned props one arena uses into a single 2048 px texture.

python assets/blender/arenas/atlas.py <props npz dir> <texture out dir>
"""
import json
import os
import sys

import numpy as np
from PIL import Image

PROPS, OUT = sys.argv[1:3]
# prop: cell size
USE = {
    'gym': {'boombox': 256, 'wall_clock': 256, 'korean_fire_extinguisher_01': 256, 'metal_stool_01': 256, 'wooden_stool_01': 256, 'painted_wooden_bench': 512,
            'metal_trash_can': 512, 'wooden_bucket_01': 256, 'hanging_industrial_lamp': 256, 'ladder_sectioned_01': 256, 'metal_tool_chest': 256,
            'Television_01': 512, 'cardboard_box_01': 256, 'metal_office_desk': 256, 'worn_metal_rack': 512, 'SchoolChair_01': 256,
            'modular_industrial_pipes_01': 512, 'power_box_01': 256, 'potted_plant_01': 256},
    'grand': {'plastic_crate_01': 256, 'cardboard_box_01': 256, 'security_camera_01': 256},
    'rooftop': {'exterior_aircon_unit': 512, 'plastic_monobloc_chair_01': 512, 'portable_generator': 512, 'utility_box_01': 256, 'utility_box_02': 512,
                'flood_lights': 512, 'plastic_crate_01': 256, 'trashbag': 256, 'small_lpg_tank': 256, 'metal_trash_can': 256, 'Barrel_01': 256,
                'modular_airduct_rectangular_01': 256, 'outdoor_table_chair_set_01': 256, 'potted_plant_01': 256, 'cardboard_box_01': 256,
                'modular_industrial_pipes_01': 256, 'modular_fire_escape': 512, 'metal_stool_02': 256, 'wooden_crate_01': 256, 'security_camera_01': 256},
}
S = 2048
for arena, props in USE.items():
    items = {}
    for p, size in props.items():
        d = np.load(f'{PROPS}/{p}.npz')
        for i in range(int(d['n'])):
            used = set(d[f'm{i}'].tolist())
            for j, f in enumerate(d[f'i{i}']):
                if str(f) and j in used:
                    b = os.path.basename(str(f))
                    items[b] = (str(f), max(size, items.get(b, ('', 0))[1]))
    im, cells = Image.new('RGB', (S, S), (128, 128, 128)), {}
    order = sorted(items.items(), key=lambda q: -q[1][1])
    free = [(x, y) for y in range(0, S, 512) for x in range(0, S, 512)]
    small = []
    for b, (f, size) in order:
        if size == 512:
            x, y = free.pop(0)
        else:
            if not small:
                x, y = free.pop(0)
                small = [(x, y), (x + 256, y), (x, y + 256), (x + 256, y + 256)]
            x, y = small.pop(0)
        im.paste(Image.open(f).convert('RGB').resize((size, size), Image.LANCZOS), (x, y))
        cells[b] = [x / S, 1 - (y + size) / S, size / S, size / S]
    im.save(f'{OUT}/props_{arena}.png')
    json.dump(cells, open(f'{OUT}/atlas_{arena}.json', 'w'))
    print(arena, len(cells), 'cells', len(free), 'free')
