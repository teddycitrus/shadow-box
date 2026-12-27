"""Downloads the CC0 textures, scanned props and open fonts the arenas are made from.

python assets/blender/arenas/fetch.py <download dir>
"""
import json
import os
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

UA = {'User-Agent': 'arena-asset-fetch/1.0'}
TEXTURES = """red_brick_plaster_patch_02 brick_wall_005 brick_wall_10 painted_worn_brick damaged_plaster old_wood_floor wooden_planks plywood
concrete_floor_worn_001 concrete_wall_008 bitumen asphalt_02 rubber_tiles fabric_leather_01 rough_linen rusty_painted_metal green_metal_rust
corrugated_iron_02 metal_plate dirty_carpet""".split()
MODELS = """boombox standing_chalkboard_01 wall_clock korean_fire_extinguisher_01 metal_stool_01 metal_stool_02 wooden_stool_01 plastic_monobloc_chair_01
exterior_aircon_unit portable_generator power_box_01 utility_box_01 utility_box_02 painted_wooden_bench metal_trash_can wooden_bucket_01
hanging_industrial_lamp ladder_sectioned_01 metal_tool_chest Television_01 security_camera_01 cardboard_box_01 plastic_crate_01 worn_metal_rack
SchoolChair_01 trashbag small_lpg_tank metal_office_desk wooden_table_02 wooden_crate_01 potted_plant_01 Barrel_01 flood_lights
outdoor_table_chair_set_01 modular_fire_escape modular_industrial_pipes_01 modular_airduct_rectangular_01""".split()
FONTS = """ofl/russoone/RussoOne-Regular ofl/anton/Anton-Regular ofl/bebasneue/BebasNeue-Regular ofl/monoton/Monoton-Regular ofl/pacifico/Pacifico-Regular
ofl/alfaslabone/AlfaSlabOne-Regular apache/permanentmarker/PermanentMarker-Regular ofl/tiltneon/TiltNeon%5BXROT%2CYROT%5D""".split()
ROOT = sys.argv[1]


def get(url):
    for k in range(4):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90).read()
        except OSError as e:
            err = e
            time.sleep(3 * (k + 1))
    raise err


def save(path, url):
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as f:
            f.write(get(url))


def texture(name):
    d = json.loads(get('https://api.polyhaven.com/files/' + name))
    for k, n in (('Diffuse', 'diff'), ('nor_gl', 'nor'), ('AO', 'ao')):
        if k in d:
            save(f'{ROOT}/{name}_{n}.jpg', d[k]['1k']['jpg']['url'])


def model(name):
    g = json.loads(get('https://api.polyhaven.com/files/' + name))['gltf']['1k']['gltf']
    base = os.path.abspath(f'{ROOT}/models/{name}')
    save(f'{base}/{name}.gltf', g['url'])
    for rel, v in g['include'].items():
        path = os.path.abspath(os.path.join(base, rel))
        if path.startswith(base + os.sep):
            save(path, v['url'])


def font(name):
    file = name.split('/')[-1].split('%')[0]
    save(f'{ROOT}/fonts/{file}.ttf', f'https://raw.githubusercontent.com/google/fonts/main/{name}.ttf')


with ThreadPoolExecutor(4) as ex:
    for job, names in ((texture, TEXTURES), (model, MODELS), (font, FONTS)):
        list(ex.map(job, names))
        print(job.__name__, len(names), 'done')
