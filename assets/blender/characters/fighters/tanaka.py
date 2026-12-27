"""Kenji Tanaka: small, fast flyweight, bleached crop over dark sides, white and blue."""
import numpy as np
from lib import looks as lk, skin as sk
from lib.core import smoothstep
from lib.kit import cotton

hairline = lk.scalp(recede=-0.004, soft=0.013)
fade = lk.height(0.715, 0.765)


def tousle(c):
    d = lk.forward(c)
    # Pushed forward and over to his left, turning up at the crown.
    d[:, 0] += 0.55
    d[:, 2] += 0.25
    return d / np.linalg.norm(d, axis=1, keepdims=True)


FIGHTER = {
    'id': 'tanaka', 'seed': 31, 'height': 1.64,
    'macro': {'gender': 1.0, 'age': 0.48, 'muscle': 0.90, 'weight': 0.50, 'height': 0.24, 'proportions': 0.42, 'race': {'asian': 1.0}},
    'targets': {
        'head-oval': 0.35, 'head-fat-decr': 0.6, 'head-scale-horiz-decr': 0.25, 'chin-bones-incr': 0.35, 'chin-prominent-incr': 0.2, '*-cheek-bones-incr': 0.45, '*-cheek-volume-decr': 0.6, '*-cheek-inner-decr': 0.3, 'mouth-upperlip-volume-decr': 0.45, 'mouth-lowerlip-volume-decr': 0.35, 'mouth-scale-vert-decr': 0.2, 'eyebrows-trans-down': 0.3,
        'nose-scale-horiz-decr': 0.2, 'nose-hump-incr': 0.25, 'nose-scale-depth-incr': 0.2, 'mouth-scale-horiz-decr': 0.1, '*-eye-scale-incr': 0.1, '*-eye-corner2-up': 0.15,
        '*-ear-scale-incr': 0.35, '*-ear-wing-incr': 0.55, 'neck-scale-horiz-incr': 0.35, 'neck-scale-vert-incr': 0.1, 'torso-vshape-incr': 0.35, 'upperlegs-height-decr': 0.35, 'lowerlegs-height-decr': 0.35, 'torso-scale-vert-decr': 0.15, 'torso-muscle-dorsi-incr': 0.35, 'stomach-tone-incr': 0.9,
        '*-upperarm-shoulder-muscle-incr': 0.4, '*-lowerarm-muscle-incr': 0.5, '*-upperleg-muscle-incr': 0.8, '*-lowerleg-muscle-incr': 0.6,
    },
    'sculpt': lk.scale_head(1.04),
    'skin': {
        'seed': 31, 'base': {'young_asian_male': 0.8, 'young_caucasian_male2': 0.2}, 'tone': '#d3a27e', 'contrast': 0.95, 'muscle': 1.1, 'ripped': 1.0, 'tan': 0.12,
        'redness': 0.42, 'flush': '#c9604a', 'lips': '#ad7060', 'lip_amount': 0.55, 'nipple': '#8c5445', 'socket': '#b07c6e', 'eye_shadow': 0.45, 'veins': 1.0, 'sweat': 0.9,
        'eyes': {'iris': '#22130b', 'inner': '#3e2413', 'sclera': '#d8cbc0'},
        'mouthguard': {'color': '#2a6fe0', 'stripe': '#f2f3f5'},
        'scars': [{'pts': [(0.026, -0.150, 0.744), (0.0275, -0.149, 0.7505), (0.028, -0.150, 0.757)], 'r': 0.0008, 'brow': 1}],
        'moles': [(0.030, -0.140, 0.700, 0.0012), (-0.020, -0.150, 0.640, 0.0010)],
        'hair_paint': [
            {'field': lk.times(hairline, lk.height(0.768, 0.782)), 'count': 60000, 'length': 0.006, 'flow': tousle, 'color': '#6b4f2e', 'shade': 0.90, 'weight': 0.8, 'mess': 0.4},
            {'field': lk.times(hairline, lambda c: (0.30 + 0.70 * fade(c)) * (1 - lk.height(0.768, 0.782)(c))), 'count': 90000, 'length': 0.0026, 'flow': sk.hair_flow, 'color': '#15100e', 'shade': 0.72, 'weight': 0.8, 'mess': 0.4},
            {'field': lk.times(lk.moustache(), lambda c: 0.35 + 0 * c[:, 0]), 'count': 1800, 'length': 0.0020, 'flow': sk.beard_flow, 'color': '#241a16', 'shade': 0.10, 'weight': 0.4},
            {'field': lk.times(lk.goatee(0.016), lambda c: 0.4 + 0 * c[:, 0]), 'count': 1500, 'length': 0.0024, 'flow': sk.beard_flow, 'color': '#241a16', 'shade': 0.10, 'weight': 0.5},
            {'field': lk.brows(thick=0.80, slope=0.0004, inner=0.0140, outer=0.0540, shift=-0.0006), 'count': 2856, 'length': 0.0066, 'flow': sk.brow_flow, 'color': '#19120f', 'shade': 0.16, 'weight': 0.75, 'tones': (0.7, 1.0, 1.9), 'mess': 0.14},
        ],
    },
    'hair': {
        'colors': ['#cfae72', '#e2ca96', '#b98f50', '#ecd9ae', '#a67d42'], 'root': '#5b4126', 'root_to': 0.16, 'root_shade': 0.55, 'lash': '#0a0706', 'shell': 'stub', 'rough': 0.6, 'cutoff': 0.27, 'wave': 0.03,
        'cards': [
            {'field': lambda c: np.minimum(sk.scalp_field(c, recede=-0.002), c[:, 2] - 0.770 - 0.05 * np.maximum(c[:, 1] + 0.02, 0)), 'spacing': 0.0064, 'length': lambda c: 0.034 + 0.016 * smoothstep(-c[:, 1], 0.02, 0.12), 'width': 0.0125, 'clump': 0.38, 'tries': 18000,
             'flow': tousle, 'lift': lambda c: 0.52 + 0.10 * smoothstep(-c[:, 1], 0.09, 0.14), 'cells': ['straight'], 'segs': 2, 'curve': 0.95, 'mess': 0.12, 'lift_mess': 0.09, 'taper': 0.45, 'roll': 0.28, 'vary': 0.25},
            {'field': lambda c: np.minimum(sk.scalp_field(c, recede=0.0), 0.010 - np.abs(c[:, 2] - 0.773)), 'spacing': 0.0072, 'length': 0.020, 'width': 0.0090, 'clump': 0.25, 'flow': sk.hair_flow, 'lift': 0.32, 'cells': ['straight'], 'segs': 2, 'curve': 0.4, 'mess': 0.12, 'roll': 0.2},
        ],
    },
    'gloves': {'scale': 0.925, 'accent': '#f2f3f5', 'trim': '#1f5fd0', 'panels': ('palm', 'side'), 'closure': 'strap', 'strap': '#f2f3f5', 'patch': 'KT', 'patch_color': '#1f5fd0', 'binding': '#f2f3f5', 'thread': '#1f5fd0', 'gloss': 0.30, 'scuff': 0.06},
    'trunks': {
        'waist': 0.588, 'hem': 0.385, 'full': 1.12, 'seed': 23, 'color': '#f0f1f3', 'thread': '#1f5fd0', 'slit': 0.085, 'slit_color': '#17387c', 'piping': '#1f5fd0', 'ease': 0.030, 'leg_ease': 0.029, 'flare': 0.004,
        'side_bands': [(0.0, 0.026, '#1f5fd0'), (0.031, 0.036, '#1f5fd0')], 'extra': lk.scales(None, '#1f5fd0', 0.080, 0.032),
        'band_color': '#1f5fd0', 'band_lines': [(0.0, 0.09, '#f2f3f5'), (0.91, 1.0, '#f2f3f5')], 'name': 'TANAKA', 'name_color': '#f6f7f9', 'name_h': 0.60, 'band': 0.045,
    },
    'boots': {'top': 0.160, 'color': '#f2f3f5', 'accent': '#1f5fd0', 'accents': ('heel', 'collar', 'toe'), 'bar': '#1f5fd0', 'bars': 3, 'lace': '#f7f7f7', 'sole': '#1f5fd0', 'tongue': '#1f5fd0', 'rough': 0.36, 'dirt': 0.2},
    'bands': [
        {'from': 'calf_', 'to': 'foot_', 't0': 0.465, 't1': 0.595, 'off': 0.0055, 'seg': 22, 'box': 'sock', 'allow': ['calf_', 'foot_'], 'paint': cotton('#f3f4f6', stripes=[(0.6, 0.72, '#1f5fd0')]), 'rows': 4},
        {'from': 'lowerarm_', 'to': 'hand_', 't0': 0.50, 't1': 0.68, 'off': 0.0042, 'box': 'wrap', 'allow': ['lowerarm_', 'hand_'], 'paint': cotton('#e9ecf2', wrap=True)},
    ],
}
