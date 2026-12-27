"""Connor Byrne: wiry southpaw, red hair and beard, freckles, inked arms, emerald."""
import numpy as np
from lib import ink, looks as lk, skin as sk
from lib.core import smoothstep
from lib.kit import cotton

HAIR = ['#8a3a17', '#a34a1e', '#6f2c12', '#bb5f2b']
hairline = lk.scalp(temple=0.008, soft=0.013)
fade = lk.height(0.710, 0.765)


def sweep(c):
    """Pushed back and over to one side."""
    d = np.stack([0.55 + c[:, 0] * 4, 0.75 + 0 * c[:, 0], 0.15 - 1.4 * smoothstep(c[:, 1], -0.02, 0.03)], 1)
    return d / np.linalg.norm(d, axis=1, keepdims=True)


FIGHTER = {
    'id': 'byrne', 'seed': 61, 'height': 1.77,
    'macro': {'gender': 1.0, 'age': 0.50, 'muscle': 0.66, 'weight': 0.20, 'height': 0.70, 'proportions': 0.80, 'race': {'caucasian': 1.0}},
    'targets': {
        'head-diamond': 0.45, 'head-scale-horiz-decr': 0.3, 'head-scale-vert-incr': 0.2, 'chin-width-decr': 0.2, 'chin-height-incr': 0.25, 'chin-prominent-incr': 0.4, '*-cheek-bones-incr': 0.8, '*-cheek-inner-decr': 0.5, '*-cheek-volume-decr': 0.7,
        'nose-scale-vert-incr': 0.3, 'nose-scale-depth-incr': 0.25, 'nose-hump-incr': 0.45, 'nose-width1-decr': 0.1, 'asym-nose-1-l': 0.9, 'asym-nose-4-l': 0.5, 'mouth-scale-horiz-incr': 0.3, 'mouth-upperlip-volume-decr': 0.5, 'mouth-angles-up': 0.3,
        '*-ear-wing-incr': 0.7, '*-ear-scale-incr': 0.2, '*-eye-scale-decr': 0.1, '*-eye-push1-in': 0.3, 'eyebrows-angle-down': 0.08, 'eyebrows-trans-down': 0.2, 'asym-brown-1-l': 0.6,
        'neck-scale-horiz-incr': 0.15, 'neck-scale-vert-incr': 0.6, 'upperlegs-height-incr': 0.2, 'lowerlegs-height-incr': 0.25, 'torso-vshape-incr': 0.35, 'torso-scale-depth-decr': 0.3, 'torso-muscle-dorsi-incr': 0.3, 'stomach-tone-incr': 0.9, '*-upperarm-shoulder-muscle-incr': 0.25, '*-lowerarm-muscle-incr': 0.55,
        'measure-lowerarm-length-incr': 0.6, 'measure-upperarm-length-incr': 0.5, '*-lowerleg-muscle-incr': 0.4,
    },
    'skin': {
        'seed': 61, 'base': {'young_caucasian_male': 0.6, 'middleage_caucasian_male': 0.4}, 'tone': '#daa992', 'contrast': 1.05, 'muscle': 1.05, 'ripped': 1.0, 'tan': 0.0,
        'redness': 0.62, 'mottle': 1.7, 'flush': '#d2553f', 'lips': '#b86a5e', 'nipple': '#b0695c', 'socket': '#c08b84', 'eye_shadow': 0.6, 'veins': 1.1, 'sweat': 0.8, 'freckles': 1.35, 'freckle_color': '#b06a3e',
        'eyes': {'iris': '#3f7a63', 'inner': '#8fb487', 'sclera': '#ece2da', 'red': 0.45},
        'mouthguard': {'color': '#17a05f', 'stripe': '#f7f7f2'}, 'missing_teeth': [-2],
        'scars': [{'pts': [(0.049, -0.137, 0.7445), (0.046, -0.140, 0.7505), (0.047, -0.139, 0.758)], 'r': 0.0011, 'brow': 1}, {'pts': [(-0.012, -0.158, 0.672), (-0.0135, -0.157, 0.6665)], 'r': 0.0008}],
        'tattoos': [ink.knot_band('l', 0.120, 0.044, 4), ink.knot_band('l', 0.075, 0.010, 7), ink.decal(ink.triskele, (0.215, -0.060, 0.530), (-0.6, 0, 1), 0.046, '#16241f', reach=0.075),
                    ink.vine('r', '#16241f', ('elbow', 'hand'), 0.00, 0.19), ink.decal(ink.swallow, (-0.085, -0.100, 0.505), (0.2, 0, 1), 0.044, '#1b2a2c'), ink.decal(ink.star(8), (0.360, 0.030, 0.345), (0, 0, 1), 0.030, '#16241f', reach=0.05),
                    ink.decal(ink.script('Aoife'), (-0.112, -0.040, 0.300), (0, 0, 1), 0.050, '#16241f', reach=0.09)],
        'hair_paint': [
            {'field': lk.times(hairline, lambda c: 0.35 + 0.65 * fade(c)), 'count': 80000, 'length': 0.0032, 'flow': sk.hair_flow, 'color': HAIR[2], 'shade': 0.55, 'weight': 0.75, 'mess': 0.35},
            {'field': lk.beard(cheek=0.001, neck=0.005, soft=0.011), 'count': 70000, 'length': 0.0060, 'flow': sk.beard_flow, 'color': HAIR[0], 'shade': 0.62, 'weight': 0.8, 'mess': 0.4},
            {'field': lambda c: lk.beard(cheek=0.007, neck=0.008, soft=0.012)(c) * 0.5, 'count': 8000, 'length': 0.0016, 'flow': sk.beard_flow, 'color': '#a5552a', 'shade': 0.10, 'weight': 0.5, 'mess': 0.5},
            {'field': lk.brows(thick=0.95, arch=-0.0008, shift=-0.0008, slope=-0.0018, outer=0.0530), 'count': 3400, 'length': 0.0070, 'flow': sk.brow_flow, 'color': HAIR[0], 'shade': 0.16, 'weight': 0.75, 'tones': (0.7, 1.0, 1.9), 'mess': 0.2},
            {'field': lk.times(lk.chest(0.35, 0.6), lambda c: 0.6 + 0 * c[:, 0]), 'count': 3000, 'length': 0.010, 'flow': lk.chest_flow, 'color': HAIR[0], 'shade': 0.02, 'weight': 0.4, 'mess': 0.7, 'bend': 0.5},
            {'field': lk.limbs(0.7, 1.0), 'count': 8000, 'length': 0.010, 'flow': lk.down, 'color': HAIR[1], 'shade': 0.0, 'weight': 0.35, 'mess': 0.4},
        ],
    },
    'hair': {
        'colors': HAIR, 'lash': '#4a2212', 'rough': 0.68, 'cutoff': 0.25, 'shell': 'stub', 'wave': 0.045, 'beard_root': 0.75, 'beard_wave': 0.07,
        'cards': [
            {'field': lambda c: np.minimum(sk.scalp_field(c, temple=0.008), c[:, 2] - 0.764 - 0.12 * np.maximum(c[:, 1] + 0.02, 0)), 'spacing': 0.0068, 'length': lambda c: 0.032 + 0.022 * smoothstep(-c[:, 1], 0.03, 0.12), 'width': 0.0110, 'clump': 0.32, 'tries': 16000, 'flow': sweep,
             'lift': lambda c: 0.45 + 0.55 * smoothstep(-c[:, 1], 0.08, 0.13), 'cells': ['straight'], 'segs': 3, 'curve': 1.1, 'mess': 0.10, 'lift_mess': 0.08, 'taper': 0.40, 'roll': 0.25},
            {'field': lambda c: np.minimum(sk.scalp_field(c, temple=0.004), 0.011 - np.abs(c[:, 2] - 0.768)), 'spacing': 0.0075, 'length': 0.018, 'width': 0.0092, 'clump': 0.2, 'flow': sk.hair_flow, 'lift': 0.26, 'cells': ['straight'], 'segs': 2, 'mess': 0.12, 'roll': 0.2},
            {'field': lambda c: sk.beard_field(c, -0.0035), 'spacing': 0.0042, 'length': lambda c: 0.0165 + 0.012 * smoothstep(-c[:, 2], -0.650, -0.622), 'width': 0.0130, 'flow': sk.beard_flow, 'lift': 0.26, 'cells': ['coarse'], 'segs': 1, 'curve': 0.5,
             'mess': 0.26, 'roll': 0.45, 'tries': 40000},
            {'field': lambda c: sk.moustache_field(c), 'spacing': 0.0027, 'length': 0.0155, 'width': 0.0075, 'flow': sk.beard_flow, 'lift': 0.30, 'cells': ['coarse'], 'segs': 1, 'curve': 0.7, 'mess': 0.18, 'gravity': 0.15},
        ],
    },
    'gloves': {'scale': 0.985, 'accent': '#0d6b41', 'trim': '#f7f7f2', 'panels': ('palm', 'thumb'), 'closure': 'strap', 'strap': '#0d6b41', 'patch': 'CB', 'patch_color': '#f7f7f2', 'binding': '#f7f7f2', 'gloss': 0.36, 'scuff': 0.14},
    'trunks': {
        'waist': 0.582, 'hem': 0.352, 'full': 1.13, 'seed': 53, 'color': '#0b8f55', 'thread': '#f7f7f2', 'slit': 0.095, 'piping': '#f7f7f2', 'ease': 0.032,
        'side_bands': [(0.0, 0.014, '#f7f7f2'), (0.022, 0.036, '#f7f7f2')], 'hem_bands': [(0.0, 0.012, '#f7f7f2'), (0.018, 0.026, '#f7f7f2')],
        'band_color': '#0a7a48', 'band_lines': [(0.0, 0.10, '#f7f7f2'), (0.90, 1.0, '#f7f7f2')], 'name': 'BYRNE', 'name_color': '#f7f7f2', 'name_h': 0.62, 'band': 0.047,
    },
    'boots': {'top': 0.158, 'color': '#0b8f55', 'accent': '#f7f7f2', 'accents': ('heel', 'collar'), 'bar': '#f7f7f2', 'bars': 2, 'lace': '#f7f7f2', 'sole': '#ece8dc', 'tongue': '#0a5f3a', 'dirt': 0.35},
    'bands': [
        {'from': 'calf_', 'to': 'foot_', 't0': 0.40, 't1': 0.600, 'off': 0.0055, 'seg': 22, 'box': 'sock', 'allow': ['calf_', 'foot_'], 'paint': cotton('#f2f1ea', stripes=[(0.58, 0.68, '#0b8f55'), (0.76, 0.86, '#0b8f55')]), 'rows': 4},
        {'from': 'lowerarm_', 'to': 'hand_', 't0': 0.52, 't1': 0.70, 'off': 0.0042, 'box': 'wrap', 'allow': ['lowerarm_', 'hand_'], 'paint': cotton('#e6e0d0', wrap=True)},
    ],
}
