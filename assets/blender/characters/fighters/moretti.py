"""Sal Moretti: heavy-bellied brawler, hairy chest, handlebar moustache, high burgundy trunks."""
import numpy as np
from lib import ink, looks as lk, skin as sk
from lib.core import smoothstep
from lib.kit import cotton

HAIR = ['#1a1412', '#241c19', '#3b3430', '#1a1412', '#5c5550']
REC, TEM = 0.012, 0.020


def handles(v, c):
    """Love handles and a thick lower back: the waist is his widest point."""
    v = v.copy()
    n = 13380
    x, y, z = c[:n, 0], c[:n, 1], c[:n, 2]
    arm = smoothstep(np.abs(x), 0.155, 0.19) * smoothstep(z, 0.18, 0.25)
    k = np.exp(-((z - 0.19) / 0.13) ** 2) * (1 - arm) * smoothstep(z, -0.02, 0.06)
    v[:n, 0] += np.sign(x) * 0.038 * k * smoothstep(np.abs(x), 0.03, 0.12)
    v[:n, 1] += 0.014 * k * smoothstep(y, 0.0, 0.05)
    return v


def tash_flow(c):
    x = c[:, 0]
    d = np.stack([np.sign(x) * (0.05 + 1.2 * np.abs(x)), 0.10 * np.abs(x) * 0 - 0.01, -0.040 + 0.9 * np.maximum(np.abs(x) - 0.016, 0)], 1)
    return d / np.linalg.norm(d, axis=1, keepdims=True)


FIGHTER = {
    'id': 'moretti', 'seed': 41, 'height': 1.83,
    'macro': {'gender': 1.0, 'age': 0.68, 'muscle': 0.60, 'weight': 1.0, 'height': 0.60, 'proportions': 0.30, 'race': {'caucasian': 1.0}},
    'targets': {
        'head-round': 0.45, 'head-fat-incr': 0.55, 'head-scale-horiz-incr': 0.35, 'chin-width-incr': 0.4, 'neck-double-incr': 0.6, '*-cheek-volume-incr': 0.55, 'nose-scale-horiz-incr': 0.5, 'nose-scale-depth-incr': 0.35, 'nose-volume-incr': 0.6,
        'nose-hump-incr': 0.6, 'nose-point-down': 0.35, 'asym-nose-2-r': 0.7, 'pack:nose01/targets/nose/elvs_bulbous_nose_1': 0.35, 'mouth-scale-horiz-incr': 0.25, '*-ear-scale-incr': 0.45, '*-ear-lobe-incr': 0.6,
        '*-eye-bag-incr': 0.7, '*-eye-bag-out': 0.4, 'eyebrows-trans-forward': 0.3, 'eyebrows-angle-down': 0.25,
        'neck-scale-horiz-incr': 0.8, 'neck-scale-depth-incr': 0.6, 'neck-scale-vert-decr': 0.5, 'stomach-pregnant-incr': 0.8, 'stomach-tone-decr': 0.8, 'torso-scale-depth-incr': 0.7, 'torso-scale-horiz-incr': 0.6,
        '*-upperarm-fat-incr': 0.35, '*-upperarm-muscle-incr': 0.4, '*-lowerarm-muscle-incr': 0.7, '*-lowerarm-fat-incr': 0.3, 'hip-scale-horiz-incr': 0.1, '*-upperleg-scale-horiz-decr': 0.25, '*-lowerleg-muscle-incr': 0.3,
    },
    'sculpt': lk.chain(lk.cauliflower((1,), 0.7, 9), lk.belly(0.108, 0.18, 0.15, 0.016), handles, lk.broaden(0.010, 0.10, 0.004)),
    'skin': {
        'seed': 41, 'base': {'middleage_caucasian_male': 0.55, 'old_caucasian_male': 0.45}, 'tone': '#cb9876', 'contrast': 1.05, 'muscle': 0.35, 'ripped': 0.2, 'tank_tan': 0.75, 'tan_color': '#b9744c',
        'redness': 0.55, 'flush': '#c2492f', 'lips': '#9c5a4e', 'nipple': '#84503f', 'socket': '#a0695c', 'eye_shadow': 0.75, 'veins': 0.3, 'sweat': 1.0,
        'eyes': {'iris': '#3a2412', 'inner': '#6a4220', 'red': 0.6, 'sclera': '#ddcfc0'},
        'teeth': '#cfbf9c', 'missing_teeth': [2], 'mouthguard': None,
        'scars': [{'pts': [(-0.050, -0.132, 0.757), (-0.044, -0.140, 0.7515), (-0.041, -0.143, 0.744)], 'r': 0.0013, 'brow': 1}, {'pts': [(0.020, -0.148, 0.637), (0.028, -0.142, 0.630)], 'r': 0.0011}],
        'wrinkles': [{'pts': [(-0.040, -0.146, 0.789), (0, -0.154, 0.792), (0.040, -0.146, 0.789)], 'depth': 0.0006}, {'pts': [(-0.040, -0.150, 0.778), (0, -0.157, 0.780), (0.040, -0.150, 0.778)], 'depth': 0.0007},
                     {'pts': [(-0.0065, -0.158, 0.757), (-0.0080, -0.157, 0.746)], 'depth': 0.0008}, {'pts': [(0.0065, -0.158, 0.757), (0.0080, -0.157, 0.746)], 'depth': 0.0008}],
        'moles': [(0.044, -0.133, 0.683, 0.0018), (0.10, -0.10, 0.30, 0.0022)],
        'tattoos': [ink.decal(ink.heart_banner('MAMMA'), (0.276, -0.036, 0.474), (-0.64, 0, 0.77), 0.040, '#27343a', age=1.0)],
        'hair_paint': [
            {'field': lk.scalp(recede=REC, temple=TEM, soft=0.014), 'count': 60000, 'length': 0.005, 'flow': lk.back, 'color': HAIR[0], 'shade': 0.62, 'weight': 0.7, 'mess': 0.25},
            {'field': lk.beard(cheek=0.004, neck=0.012), 'count': 60000, 'length': 0.0016, 'flow': sk.beard_flow, 'color': '#1b1614', 'shade': 0.42, 'weight': 0.6, 'mess': 0.4},
            {'field': lk.moustache(), 'count': 9000, 'length': 0.006, 'flow': tash_flow, 'color': HAIR[0], 'shade': 0.7, 'weight': 0.9},
            {'field': lk.brows(thick=0.95, shift=-0.0008, slope=-0.0022, inner=0.0105), 'count': 5100, 'length': 0.0085, 'flow': sk.brow_flow, 'color': HAIR[0], 'shade': 0.16, 'weight': 0.75, 'tones': (0.7, 1.0, 1.9), 'mess': 0.3},
            {'field': lk.chest(1.0, 1.6), 'count': 90000, 'length': 0.019, 'flow': lk.chest_flow, 'color': '#15100e', 'shade': 0.24, 'weight': 0.95, 'mess': 0.9, 'bend': 0.7},
            {'field': lk.limbs(1.0, 1.0), 'count': 24000, 'length': 0.013, 'flow': lk.down, 'color': '#1d1613', 'shade': 0.04, 'weight': 0.5, 'mess': 0.5},
        ],
    },
    'hair': {
        'colors': HAIR, 'lash': '#0f0a08', 'rough': 0.55, 'cutoff': 0.25, 'wave': 0.008, 'beard_wave': 0.03,
        'cards': [
            {'field': lambda c: np.minimum(sk.scalp_field(c, recede=REC, temple=TEM), np.where((c[:, 1] < -0.028) & (np.abs(c[:, 0]) > 0.05), c[:, 2] - 0.757, c[:, 2] - 0.700)), 'spacing': 0.0112, 'length': lambda c: 0.045 + 0.020 * smoothstep(c[:, 2], 0.77, 0.82), 'width': 0.023, 'flow': lk.back, 'lift': 0.3,
             'follow': lambda f: 0.0012 + 0.0050 * np.sin(min(f * 1.1, 1) * np.pi) ** 0.7 + 0.001, 'cells': ['straight'], 'segs': 4, 'mess': 0.10, 'roll': 0.10, 'taper': 0.2},
            {'field': lambda c: sk.moustache_field(c), 'spacing': 0.0027, 'length': lambda c: 0.016 + 0.55 * np.maximum(np.abs(c[:, 0]) - 0.008, 0), 'width': 0.0095, 'flow': tash_flow, 'lift': 0.55, 'cells': ['coarse', 'thin'],
             'segs': 3, 'curve': 0.75, 'mess': 0.10, 'taper': 0.5},
            {'field': lk.brows(thick=0.70, shift=-0.0004, slope=-0.0022, inner=0.0120), 'spacing': 0.0036, 'length': 0.0105, 'width': 0.0050, 'flow': sk.brow_flow, 'lift': 0.30, 'cells': ['coarse'], 'segs': 1, 'roll': 0.3, 'mess': 0.22},
        ],
    },
    'gloves': {'scale': 1.045, 'cuff': 0.128, 'fat': 1.02, 'accent': '#5b1a22', 'trim': '#e9dcc0', 'panels': ('palm',), 'closure': 'laces', 'patch': 'SM', 'patch_color': '#e9dcc0', 'binding': '#e9dcc0', 'gloss': 0.44, 'scuff': 0.20, 'worn': 1.4, 'lace': '#e7dcc4',
               'cuff_scale': 1.10, 'thread': '#e9dcc0'},
    'trunks': {
        'waist': 0.632, 'skin_under': 0.004, 'hem': 0.390, 'full': 1.06, 'seed': 33, 'color': '#6b1426', 'thread': '#e9dcc0', 'slit': 0.05, 'piping': '#e9dcc0', 'ease': 0.018, 'leg_ease': 0.034, 'lean': 0.10,
        'side_bands': [(0.0, 0.012, '#e9dcc0')], 'hem_bands': [(0.0, 0.010, '#e9dcc0')],
        'band_color': '#e9dcc0', 'band_lines': [(0.12, 0.16, '#6b1426'), (0.84, 0.88, '#6b1426')], 'name': 'MORETTI', 'name_color': '#6b1426', 'name_h': 0.37, 'band': 0.078, 'ribs': 15, 'band_share': 0.19, 'rows': 22,
    },
    'boots': {'top': 0.120, 'color': '#2a1c17', 'accent': '#4a2f22', 'accents': ('heel', 'toe'), 'bars': 0, 'lace': '#e7dcc4', 'sole': '#7c5a3a', 'tongue': '#2a1c17', 'rough': 0.55, 'cutoff': 0.25, 'dirt': 0.5},
    'bands': [
        {'from': 'calf_', 'to': 'foot_', 't0': 0.50, 't1': 0.745, 'off': 0.0055, 'seg': 22, 'box': 'sock', 'allow': ['calf_', 'foot_'], 'paint': cotton('#e6ddc9', stripes=[(0.62, 0.72, '#6b1426'), (0.80, 0.90, '#6b1426')]), 'rows': 4},
        {'from': 'lowerarm_', 'to': 'hand_', 't0': 0.45, 't1': 0.64, 'off': 0.0042, 'box': 'wrap', 'allow': ['lowerarm_', 'hand_'], 'paint': cotton('#ded5bf', wrap=True, dirt=0.3)},
    ],
}
