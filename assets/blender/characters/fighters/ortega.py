"""Rafael Ortega: compact pressure fighter, bull neck, thick moustache, green and white."""
import numpy as np
from lib import ink, looks as lk, skin as sk
from lib.core import smoothstep, unit
from lib.kit import cotton

LINE = [(-0.165, 0.797), (-0.146, 0.7955), (-0.130, 0.792), (-0.120, 0.784), (-0.112, 0.770), (-0.100, 0.758), (-0.0885, 0.752), (-0.0865, 0.735), (-0.0855, 0.704),
        (-0.067, 0.702), (-0.0655, 0.742), (-0.036, 0.742), (-0.030, 0.722), (-0.022, 0.695), (-0.008, 0.676), (0.004, 0.668), (0.03, 0.664)]
hairline = lk.scalp(line=LINE, soft=0.011)
fade = lk.height(0.715, 0.775)
top = lk.height(0.765, 0.795)


def quiff(c):
    """Forward from the crown, brushed up and back at the front."""
    k = smoothstep(-c[:, 1], 0.085, 0.120)[:, None]
    return unit(lk.forward(c) * (1 - k) + (lk.back(c) + np.array([0.25, 0, 0])) * k)


HAIR = ['#0f0b09', '#17110e', '#1f1712']

FIGHTER = {
    'id': 'ortega', 'seed': 11, 'height': 1.70,
    'macro': {'gender': 1.0, 'age': 0.56, 'muscle': 0.97, 'weight': 0.72, 'height': 0.42, 'proportions': 0.55, 'race': {'caucasian': 0.55, 'asian': 0.45}},
    'targets': {
        'head-square': 0.55, 'head-scale-horiz-incr': 0.35, 'head-scale-vert-decr': 0.25, 'head-fat-incr': 0.15, 'chin-width-incr': 0.55, 'chin-jaw-drop-incr': 0.15, 'chin-prominent-incr': 0.25,
        '*-cheek-bones-incr': 0.6, '*-cheek-volume-incr': 0.1, 'nose-scale-horiz-incr': 0.45, 'nose-width1-incr': 0.4, 'nose-hump-incr': 0.5, 'nose-point-down': 0.25, 'nose-volume-incr': 0.2, 'asym-nose-2-l': 0.5,
        'mouth-scale-horiz-incr': 0.2, 'neck-scale-horiz-incr': 1.0, 'neck-scale-depth-incr': 0.7, 'neck-scale-vert-decr': 0.7, 'neck-back-scale-depth-incr': 0.5,
        'eyebrows-trans-down': 0.45, 'forehead-scale-vert-decr': 0.5, '*-eye-scale-decr': 0.25, '*-eye-height2-decr': 0.3,
        'torso-scale-horiz-incr': 0.6, 'torso-scale-depth-incr': 0.45, 'torso-muscle-pectoral-incr': 0.5, 'torso-muscle-dorsi-incr': 0.5, '*-upperarm-muscle-incr': 0.6, '*-upperarm-shoulder-muscle-incr': 0.6,
        '*-lowerarm-muscle-incr': 0.6, '*-lowerarm-scale-horiz-incr': 0.25, '*-upperleg-muscle-incr': 0.4, '*-lowerleg-muscle-incr': 0.5, 'measure-lowerarm-length-decr': 0.35, 'measure-upperarm-length-decr': 0.3,
    },
    'sculpt': lk.chain(lk.cauliflower((-1,), 0.7), lk.broaden(0.022, 0.13, 0.005)),
    'skin': {
        'seed': 11, 'base': {'middleage_caucasian_male': 0.75, 'middleage_asian_male': 0.25}, 'tone': '#b27e5b', 'contrast': 1.0, 'muscle': 0.95, 'ripped': 0.45, 'tan': 0.25, 'tan_color': '#b97a4e',
        'redness': 0.36, 'flush': '#b2543a', 'lips': '#96594b', 'nipple': '#70402f', 'socket': '#a3695a', 'veins': 0.7, 'sweat': 0.85,
        'eyes': {'iris': '#2a170b', 'inner': '#4c2b14'},
        'mouthguard': {'color': '#e9e7e0', 'stripe': '#0f7a43'},
        'scars': [{'pts': [(-0.046, -0.140, 0.7545), (-0.041, -0.144, 0.7485), (-0.038, -0.146, 0.7425)], 'r': 0.0011, 'brow': 1}, {'pts': [(0.046, -0.134, 0.712), (0.051, -0.129, 0.706)], 'r': 0.0009}],
        'moles': [(0.052, -0.120, 0.690, 0.0013), (-0.05, -0.12, 0.50, 0.0018)],
        'tattoos': [ink.decal(ink.script('Rosa'), (0.083, -0.105, 0.452), (0.05, 0, 1), 0.044, '#1c2321')],
        'hair_paint': [
            {'field': lk.times(hairline, lambda c: 0.35 + 0.65 * fade(c)), 'count': 80000, 'length': 0.0030, 'flow': sk.hair_flow, 'color': HAIR[0], 'shade': 0.88, 'weight': 0.8, 'mess': 0.4},
            {'field': lk.times(lk.beard(), lambda c: 0.5 + 0 * c[:, 0]), 'count': 26000, 'length': 0.0014, 'flow': sk.beard_flow, 'color': '#17110f', 'shade': 0.26, 'weight': 0.55, 'mess': 0.4},
            {'field': lk.moustache(), 'count': 9000, 'length': 0.005, 'flow': sk.beard_flow, 'color': HAIR[0], 'shade': 0.7, 'weight': 0.9},
            {'field': lk.brows(thick=0.82, shift=-0.0015, slope=-0.0010, inner=0.0125), 'count': 4420, 'length': 0.0068, 'flow': sk.brow_flow, 'color': HAIR[0], 'shade': 0.16, 'weight': 0.75, 'tones': (0.7, 1.0, 1.9), 'mess': 0.2},
            {'field': lk.times(lk.chest(0.55, 0.8), lambda c: 0.6 + 0 * c[:, 0]), 'count': 3800, 'length': 0.011, 'flow': lk.chest_flow, 'color': '#1c1411', 'shade': 0.06, 'weight': 0.55, 'mess': 0.7, 'bend': 0.4},
            {'field': lk.limbs(0.5, 0.9), 'count': 7000, 'length': 0.009, 'flow': lk.down, 'color': '#1c1411', 'shade': 0.03, 'weight': 0.45, 'mess': 0.4},
        ],
    },
    'hair': {
        'colors': HAIR, 'lash': '#0a0706', 'shell': 'stub', 'rough': 0.72, 'cutoff': 0.27, 'wave': 0.02,
        'shells': [{'field': lambda c: sk.scalp_field(c, LINE) - 0.028 * (1 - lk.height(0.70, 0.745)(c)), 'length': lambda c: 0.0015 + 0.005 * fade(c), 'layers': 2, 'soft': 0.006, 'dense': 0.30}],
        'cards': [
            {'field': lambda c: np.minimum(sk.scalp_field(c, LINE), c[:, 2] - 0.768 - 0.10 * np.maximum(c[:, 1] + 0.02, 0)), 'spacing': 0.0064, 'length': lambda c: 0.014 + 0.012 * top(c), 'width': 0.0108, 'clump': 0.30, 'flow': quiff,
             'lift': lambda c: 0.42 + 0.55 * smoothstep(-c[:, 1], 0.09, 0.13), 'cells': ['straight'], 'segs': 2, 'curve': 0.7, 'tries': 16000, 'mess': 0.12, 'roll': 0.25},
            {'field': lambda c: sk.moustache_field(c), 'spacing': 0.0027, 'length': lambda c: 0.0125 + 0.10 * np.maximum(np.abs(c[:, 0]) - 0.014, 0), 'width': 0.0070, 'flow': sk.beard_flow, 'lift': 0.42, 'cells': ['coarse'],
             'segs': 2, 'curve': 0.9, 'mess': 0.14, 'gravity': 0.2},
        ],
    },
    'gloves': {'scale': 0.965, 'cuff': 0.128, 'fat': 0.94, 'accent': '#f1ede4', 'trim': '#0f7a43', 'panels': ('thumb', 'cuff'), 'closure': 'laces', 'patch': 'RO', 'patch_color': '#0f7a43', 'binding': '#0f7a43', 'gloss': 0.38, 'scuff': 0.16,
               'lace': '#f3f0e8', 'thread': '#0f7a43', 'cuff_scale': 1.06},
    'trunks': {
        'waist': 0.590, 'hem': 0.350, 'full': 1.14, 'seed': 9, 'color': '#0f7a43', 'thread': '#f4f1e8', 'slit': 0.075, 'piping': '#f4f1e8', 'ease': 0.032,
        'side_bands': [(0.0, 0.034, '#f4f1e8'), (0.040, 0.046, '#c3202a')], 'hem_bands': [(0.0, 0.020, '#f4f1e8')],
        'band_color': '#f4f1e8', 'band_lines': [(0.0, 0.11, '#0f7a43'), (0.89, 1.0, '#0f7a43')], 'name': 'ORTEGA', 'name_color': '#0c6637', 'name_h': 0.60, 'band': 0.052, 'name_back': True,
    },
    'boots': {'top': 0.150, 'color': '#f0ede4', 'accent': '#0f7a43', 'accents': ('heel', 'collar'), 'bar': '#c3202a', 'bars': 2, 'lace': '#0f7a43', 'sole': '#2a2a2c', 'tongue': '#0f7a43', 'dirt': 0.4},
    'bands': [
        {'from': 'calf_', 'to': 'foot_', 't0': 0.50, 't1': 0.630, 'off': 0.0055, 'seg': 22, 'box': 'sock', 'allow': ['calf_', 'foot_'], 'paint': cotton('#efece4'), 'rows': 4},
        {'from': 'lowerarm_', 'to': 'hand_', 't0': 0.43, 't1': 0.62, 'off': 0.0042, 'box': 'wrap', 'allow': ['lowerarm_', 'hand_'], 'paint': cotton('#e6e0d0', wrap=True)},
    ],
}
