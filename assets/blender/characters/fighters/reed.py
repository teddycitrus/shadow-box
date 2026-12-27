"""Marcus Reed: lean counter-puncher, razor-lined fade, black and gold."""
import numpy as np
from lib import looks as lk, skin as sk
from lib.core import smoothstep
from lib.kit import cotton

LINE = [(-0.165, 0.800), (-0.146, 0.7995), (-0.128, 0.7975), (-0.1185, 0.7955), (-0.1165, 0.772), (-0.1145, 0.760), (-0.098, 0.756), (-0.0885, 0.752),
        (-0.0865, 0.735), (-0.0855, 0.700), (-0.068, 0.698), (-0.0655, 0.742), (-0.036, 0.742), (-0.030, 0.722), (-0.022, 0.695), (-0.008, 0.676), (0.004, 0.668), (0.03, 0.664)]
hairline = lk.scalp(line=LINE, soft=0.0025)
fade = lk.height(0.705, 0.775)

FIGHTER = {
    'id': 'reed', 'seed': 3, 'height': 1.80,
    'macro': {'gender': 1.0, 'age': 0.47, 'muscle': 0.80, 'weight': 0.28, 'height': 0.72, 'proportions': 1.0, 'race': {'african': 1.0}},
    'targets': {
        'head-scale-vert|-decr|-incr': -0.35, 'head-oval': 0.5, 'chin-width|-decr|-incr': 0.15, 'chin-jaw-drop|-decr|-incr': 0.2, '*-cheek-bones-incr': 0.55, '*-cheek-volume-decr': 0.5,
        'nose-scale-horiz|-decr|-incr': 0.15, 'nose-hump-incr': 0.25, 'mouth-scale-horiz-incr': 0.15, 'neck-scale-horiz-incr': 0.15, 'neck-scale-depth-incr': 0.1,
        'torso-vshape-incr': 0.6, 'neck-scale-vert-incr': 0.55, 'upperlegs-height-incr': 0.35, 'lowerlegs-height-incr': 0.35, 'measure-upperarm-length-incr': 0.45, 'measure-lowerarm-length-incr': 0.45, 'torso-scale-depth-decr': 0.25, 'hip-scale-horiz-decr': 0.3, 'torso-muscle-dorsi-incr': 0.4, '*-upperarm-shoulder-muscle-incr': 0.5, '*-upperarm-muscle-incr': 0.3, '*-lowerarm-muscle-incr': 0.4, 'stomach-tone-incr': 0.7,
        '*-eye-height2-decr': 0.35, 'forehead-scale-vert-decr': 0.4,
    },
    'cut': {'glove': 0.05},
    'skin': {
        'seed': 3, 'base': {'young_african_male': 0.65, 'mindfront_skin_male_african_middleage': 0.35}, 'tone': '#6b4531', 'contrast': 0.9, 'muscle': 1.0, 'ripped': 0.85,
        'redness': 0.16, 'flush': '#7c3526', 'lips': '#734640', 'nipple': '#3a201a', 'socket': '#8a5a50', 'eye_shadow': 0.5, 'veins': 0.9, 'sweat': 0.85, 'photo_relief': 0.55,
        'eyes': {'iris': '#2c170c', 'inner': '#4a2a14', 'sclera': '#ddd0c2'},
        'scars': [{'pts': [(0.0395, -0.145, 0.7565), (0.0405, -0.143, 0.7485), (0.0425, -0.141, 0.7425)], 'r': 0.0009, 'color': '#b08468', 'k': 0.6, 'brow': 1}],
        'mouthguard': {'color': '#c9962b', 'stripe': '#1a1a1c'},
        'hair_paint': [
            {'field': lk.times(hairline, lambda c: 0.25 + 0.75 * fade(c)), 'count': 90000, 'length': 0.0016, 'flow': sk.hair_flow, 'color': '#0c0908', 'shade': 0.93, 'weight': 0.8, 'mess': 0.8, 'relief': 0.00012},
            {'field': lk.times(lk.goatee(0.024), lambda c: 0.0 * c[:, 0] + 0.8), 'count': 9000, 'length': 0.0022, 'flow': sk.beard_flow, 'color': '#0c0908', 'shade': 0.45, 'weight': 0.8, 'mess': 0.5},
            {'field': lambda c: 0.35 * lk.beard()(c), 'count': 12000, 'length': 0.0011, 'flow': sk.beard_flow, 'color': '#120d0b', 'shade': 0.25, 'weight': 0.5},
            {'field': lk.brows(thick=0.86, arch=-0.0004, slope=0.0008), 'count': 3536, 'length': 0.0062, 'flow': sk.brow_flow, 'color': '#0b0807', 'shade': 0.16, 'weight': 0.75, 'tones': (0.7, 1.0, 1.9), 'mess': 0.16},
        ],
    },
    'hair': {
        'colors': ['#0d0a09', '#15100e', '#1d1613'], 'lash': '#080504', 'shell': 'curl', 'shell_count': 60000, 'rough': 0.8, 'cutoff': 0.3,
        'shells': [{'field': hairline_field, 'length': lambda c: 0.0012 + 0.0085 * lk.height(0.742, 0.805)(c), 'layers': 4, 'soft': 0.004, 'dense': 0.32} for hairline_field in [lambda c: np.minimum(sk.scalp_field(c, LINE), c[:, 2] - 0.7 - 0.10 * np.maximum(c[:, 1] + 0.02, 0) - 0.035)]],
    },
    'gloves': {'scale': 0.985, 'accent': '#121214', 'trim': '#d9a93a', 'panels': ('palm', 'thumb'), 'closure': 'tape', 'bead': 0.0034, 'tape': '#e8e2d2', 'thread': '#d9a93a', 'gloss': 0.33, 'scuff': 0.10, 'quilt': ()},
    'trunks': {
        'waist': 0.585, 'hem': 0.345, 'full': 1.12, 'seed': 5, 'color': '#101013', 'rough': 0.50, 'slit': 0.10, 'piping': '#d9a93a', 'thread': '#d9a93a',
        'side_bands': [(0.0, 0.030, '#d9a93a'), (0.036, 0.042, '#d9a93a')], 'hem_bands': [(0.0, 0.016, '#d9a93a')],
        'band_color': '#0e0e10', 'band_lines': [(0.0, 0.10, '#d9a93a'), (0.90, 1.0, '#d9a93a')], 'name': 'REED', 'name_color': '#e2b548', 'name_h': 0.62, 'band': 0.047,
    },
    'boots': {'top': 0.165, 'color': '#121214', 'accent': '#d9a93a', 'accents': ('heel',), 'bar': '#d9a93a', 'lace': '#e9e4d4', 'sole': '#d8d2c2', 'tongue': '#1a1a1d'},
    'bands': [
        {'from': 'calf_', 'to': 'foot_', 't0': 0.455, 't1': 0.590, 'off': 0.0055, 'seg': 22, 'box': 'sock', 'allow': ['calf_', 'foot_'], 'paint': cotton('#ece8df', stripes=[(0.55, 0.68, '#15151a')]), 'rows': 4},
        {'from': 'lowerarm_', 'to': 'hand_', 't0': 0.50, 't1': 0.70, 'off': 0.0042, 'box': 'wrap', 'allow': ['lowerarm_', 'hand_'], 'paint': cotton('#e6e0d0', wrap=True)},
    ],
}
