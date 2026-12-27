"""Dmitri Volkov: two metre heavyweight, shaved skull, full beard, black and red."""
import numpy as np
from lib import looks as lk, skin as sk
from lib.core import smoothstep
from lib.kit import cotton

HAIR = ['#4d3524', '#5e412c', '#3d2a1d', '#6d4d35']


def beard_len(c):
    return 0.021 + 0.022 * smoothstep(-c[:, 2], -0.655, -0.622) + 0.004 * smoothstep(-c[:, 1], 0.10, 0.14)


FIGHTER = {
    'id': 'volkov', 'seed': 21, 'height': 1.98,
    'macro': {'gender': 1.0, 'age': 0.58, 'muscle': 1.0, 'weight': 0.92, 'height': 0.80, 'proportions': 0.45, 'race': {'caucasian': 1.0}},
    'targets': {
        'head-square': 0.2, 'head-rectangular': 0.15, 'head-scale-horiz-incr': 0.25, 'head-scale-depth-incr': 0.2, 'chin-width-incr': 0.6, 'chin-height-incr': 0.4, 'chin-prominent-incr': 0.35, 'chin-bones-incr': 0.4,
        '*-cheek-bones-incr': 0.55, '*-cheek-volume-decr': 0.35, 'nose-scale-vert-incr': 0.2, 'nose-scale-horiz-incr': 0.35, 'nose-width1-incr': 0.55, 'nose-hump-incr': 0.65, 'asym-nose-1-r': 0.8, 'asym-nose-3-r': 0.4,
        'eyebrows-trans-forward': 0.7, 'eyebrows-trans-down': 0.6, 'eyebrows-angle-down': 0.35, '*-eye-scale-decr': 0.35, '*-eye-push1-in': 0.4, 'mouth-scale-horiz-incr': 0.15, 'mouth-upperlip-volume-decr': 0.4,
        'neck-scale-horiz-incr': 0.9, 'neck-scale-depth-incr': 0.6, 'neck-back-scale-depth-incr': 0.6, 'torso-scale-horiz-incr': 0.9, 'torso-scale-depth-incr': 0.6, 'torso-vshape-incr': 0.35, 'stomach-pregnant-incr': 0.10, 'torso-muscle-pectoral-incr': 0.5, 'torso-muscle-dorsi-incr': 0.4,
        '*-upperarm-shoulder-muscle-incr': 0.9, '*-upperarm-muscle-incr': 0.7, '*-lowerarm-muscle-incr': 0.6, '*-lowerarm-scale-horiz-incr': 0.2, '*-upperleg-muscle-incr': 0.4, 'stomach-tone-incr': 0.2, 'measure-lowerarm-length-incr': 0.3, 'measure-upperarm-length-incr': 0.3,
        'forehead-nubian-decr': 0.2, 'forehead-trans-forward': 0.15,
    },
    'sculpt': lk.chain(lk.cauliflower((1, -1), 0.8, 5), lk.dome(0.008)),
    'refine': 0.00050, 'refine_body': 0.0016,
    'skin': {
        'seed': 21, 'base': {'middleage_caucasian_male': 0.8, 'old_caucasian_male': 0.2}, 'tone': '#cf9f88', 'contrast': 1.05, 'muscle': 0.75, 'ripped': 0.35, 'tan': 0.0,
        'redness': 0.55, 'mottle': 1.5, 'flush': '#c4513f', 'lips': '#a8665c', 'nipple': '#9b5b4e', 'socket': '#a97a78', 'eye_shadow': 0.5, 'veins': 0.8, 'sweat': 0.75,
        'eyes': {'iris': '#5f7686', 'inner': '#9fb4bd', 'red': 0.5},
        'mouthguard': {'color': '#17171a', 'stripe': '#b3161f'},
        'scars': [{'pts': [(-0.030, -0.150, 0.772), (-0.036, -0.147, 0.760), (-0.040, -0.144, 0.746), (-0.043, -0.142, 0.738)], 'r': 0.0014, 'k': 0.75, 'brow': 1}, {'pts': [(0.010, -0.160, 0.708), (-0.008, -0.161, 0.704)], 'r': 0.0009},
                  {'pts': [(0.055, -0.095, 0.800), (0.048, -0.070, 0.822), (0.040, -0.055, 0.830)], 'r': 0.0013}],
        'wrinkles': [{'pts': [(-0.034, -0.150, 0.781), (0, -0.157, 0.783), (0.034, -0.150, 0.781)], 'depth': 0.0005}, {'pts': [(-0.0065, -0.158, 0.757), (-0.0075, -0.157, 0.747)], 'depth': 0.0008}, {'pts': [(0.0065, -0.158, 0.757), (0.0075, -0.157, 0.746)], 'depth': 0.0008}],
        'hair_paint': [
            {'field': lk.times(lk.scalp(recede=0.004, temple=0.012, soft=0.012), lambda c: 0.55 + 0 * c[:, 0]), 'count': 60000, 'length': 0.0009, 'flow': sk.hair_flow, 'color': '#3a2c25', 'shade': 0.22, 'weight': 0.55, 'mess': 0.8},
            {'field': lk.beard(cheek=0.001, neck=0.004, soft=0.011), 'count': 70000, 'length': 0.0045, 'flow': sk.beard_flow, 'color': HAIR[0], 'shade': 0.62, 'weight': 0.8, 'mess': 0.4},
            {'field': lambda c: lk.beard(cheek=0.007, neck=0.008, soft=0.012)(c) * 0.5, 'count': 9000, 'length': 0.0016, 'flow': sk.beard_flow, 'color': '#4a3527', 'shade': 0.10, 'weight': 0.5, 'mess': 0.5},
            {'field': lk.brows(thick=0.84, shift=-0.0022, slope=0.0030, outer=0.0535), 'count': 3536, 'length': 0.0068, 'flow': sk.brow_flow, 'color': HAIR[0], 'shade': 0.16, 'weight': 0.75, 'tones': (0.7, 1.0, 1.9), 'mess': 0.22},
            {'field': lk.times(lk.chest(0.8, 1.0), lambda c: 0.7 + 0 * c[:, 0]), 'count': 7000, 'length': 0.013, 'flow': lk.chest_flow, 'color': '#5a4030', 'shade': 0.05, 'weight': 0.5, 'mess': 0.8, 'bend': 0.5},
            {'field': lk.limbs(0.7, 1.0), 'count': 9000, 'length': 0.010, 'flow': lk.down, 'color': '#6a4c38', 'shade': 0.02, 'weight': 0.4, 'mess': 0.4},
        ],
    },
    'hair': {
        'colors': HAIR, 'lash': '#1a110c', 'rough': 0.72, 'cutoff': 0.25, 'beard_root': 0.80, 'beard_wave': 0.07,
        'cards': [
            {'field': lambda c: sk.beard_field(c, -0.0035), 'spacing': 0.0040, 'length': beard_len, 'width': 0.0150, 'flow': sk.beard_flow, 'lift': 0.26, 'cells': ['coarse'], 'segs': 1, 'curve': 0.55, 'mess': 0.22, 'gravity': 0.15, 'roll': 0.45, 'tries': 45000},
            {'field': lambda c: sk.moustache_field(c), 'spacing': 0.0030, 'length': 0.018, 'width': 0.0100, 'flow': sk.beard_flow, 'lift': 0.36, 'cells': ['coarse'], 'segs': 2, 'curve': 0.8, 'mess': 0.18, 'gravity': 0.25},
        ],
    },
    'gloves': {'scale': 1.09, 'fat': 1.04, 'accent': '#141417', 'trim': '#0f0f11', 'panels': ('palm', 'thumb_all'), 'closure': 'tape', 'bead': 0.0034, 'tape': '#17171a', 'binding': '#17171a', 'gloss': 0.30, 'scuff': 0.12, 'thread': '#d8d3c6', 'cuff_scale': 1.08},
    'trunks': {
        'waist': 0.590, 'hem': 0.325, 'full': 1.10, 'seed': 14, 'color': '#141418', 'thread': '#b3161f', 'slit': 0.09, 'piping': '#b3161f', 'ease': 0.030,
        'side_bands': [(0.0, 0.060, '#b3161f'), (0.066, 0.070, '#e8e4da')], 'hem_bands': [(0.0, 0.026, '#b3161f')],
        'band_color': '#b3161f', 'band_lines': [(0.0, 0.08, '#141418'), (0.92, 1.0, '#141418')], 'name': 'VOLKOV', 'name_color': '#f1eee6', 'name_edge': '#141418', 'name_h': 0.62, 'band': 0.056,
    },
    'boots': {'top': 0.170, 'color': '#17171a', 'accent': '#b3161f', 'accents': ('heel', 'toe'), 'bar': '#e8e4da', 'bars': 1, 'lace': '#b3161f', 'sole': '#141416', 'tongue': '#17171a', 'rough': 0.38},
    'bands': [
        {'from': 'calf_', 'to': 'foot_', 't0': 0.435, 't1': 0.560, 'off': 0.0055, 'seg': 22, 'box': 'sock', 'allow': ['calf_', 'foot_'], 'paint': cotton('#1b1b1e', stripes=[(0.55, 0.75, '#b3161f')]), 'rows': 4},
        {'from': 'lowerarm_', 'to': 'hand_', 't0': 0.52, 't1': 0.70, 'off': 0.0042, 'box': 'wrap', 'allow': ['lowerarm_', 'hand_'], 'paint': cotton('#d9d4c8', wrap=True)},
    ],
}
