"""Walt Cutler: sixty-year-old veteran, grey crew cut and beard, tank top, sweat shorts, taped and braced."""
import numpy as np
from lib import ink, looks as lk, skin as sk
from lib.core import smoothstep
from lib.garments import cotton_top, top
from lib.kit import cotton

HAIR = ['#7a7773', '#8f8c87', '#64615e', '#a19e99', '#706d6a']
REC, TEM = 0.010, 0.016
hairline = lk.scalp(recede=REC, temple=TEM, soft=0.014)


def crow(s):
    return [{'pts': [(s * 0.0530, -0.130, 0.731), (s * 0.0600, -0.121, 0.736), (s * 0.0655, -0.112, 0.742)], 'depth': 0.0004}, {'pts': [(s * 0.0535, -0.129, 0.727), (s * 0.0610, -0.119, 0.726), (s * 0.0665, -0.109, 0.727)], 'depth': 0.0004},
            {'pts': [(s * 0.0525, -0.130, 0.722), (s * 0.0590, -0.121, 0.715), (s * 0.0640, -0.112, 0.710)], 'depth': 0.0004}, {'pts': [(s * 0.0190, -0.145, 0.696), (s * 0.0270, -0.144, 0.684), (s * 0.0330, -0.140, 0.670)], 'depth': 0.0011, 'r': 0.0014},
            {'pts': [(s * 0.0065, -0.158, 0.758), (s * 0.0080, -0.157, 0.745)], 'depth': 0.0007}, {'pts': [(s * 0.018, -0.146, 0.716), (s * 0.030, -0.143, 0.7115), (s * 0.043, -0.136, 0.7145)], 'depth': 0.0004}]


FIGHTER = {
    'id': 'cutler', 'seed': 71, 'height': 1.76,
    'macro': {'gender': 1.0, 'age': 0.84, 'muscle': 0.74, 'weight': 0.52, 'height': 0.56, 'proportions': 0.42, 'race': {'caucasian': 1.0}},
    'targets': {
        'head-rectangular': 0.4, 'head-age-incr': 0.35, 'chin-width-incr': 0.35, 'chin-prominent-incr': 0.2, '*-cheek-bones-incr': 0.4, '*-cheek-volume-decr': 0.55, 'nose-scale-horiz-incr': 0.4, 'nose-width1-incr': 0.6, 'nose-volume-incr': 0.35, 'nose-compression-compress': 0.4,
        'asym-nose-3-l': 0.8, 'asym-nose-1-r': 0.6, '*-ear-scale-incr': 0.6, '*-ear-lobe-incr': 0.5, '*-eye-bag-incr': 0.6, '*-eye-eyefold-down': 0.6, '*-eye-scale-decr': 0.2, 'eyebrows-trans-forward': 0.4, 'eyebrows-trans-down': 0.25,
        'mouth-upperlip-volume-decr': 0.5, 'mouth-lowerlip-volume-decr': 0.3, 'mouth-angles-down': 0.2, 'neck-scale-horiz-incr': 0.45, 'neck-scale-depth-incr': 0.2, 'neck-trans-forward': 0.2, 'torso-scale-horiz-incr': 0.3, 'torso-muscle-dorsi-incr': 0.2,
        '*-upperarm-muscle-incr': 0.35, '*-lowerarm-muscle-incr': 0.8, '*-lowerarm-scale-horiz-incr': 0.2, 'stomach-pregnant-incr': 0.08, 'stomach-tone-decr': 0.2,
    },
    'sculpt': lk.cauliflower((1, -1), 0.9, 3),
    'cut': {'boot': 0.150}, 'refine': 0.0016, 'refine_body': 0.0025, 'glove_tris': 1300,
    'skin': {
        'seed': 71, 'base': {'old_caucasian_male': 1.0}, 'tone': '#c8967a', 'contrast': 1.15, 'muscle': 0.6, 'ripped': 0.3, 'tan': 0.55, 'tan_color': '#b87750', 'photo_relief': 0.95,
        'redness': 0.75, 'flush': '#bd4c37', 'lips': '#9d6257', 'nipple': '#8a5648', 'socket': '#a3706a', 'eye_shadow': 0.85, 'veins': 1.3, 'sweat': 0.55, 'freckles': 0.18, 'freckle_color': '#9a6848',
        'eyes': {'iris': '#4a6a86', 'inner': '#8fa9b8', 'sclera': '#dccfc0', 'red': 0.6},
        'teeth': '#cdbd98', 'mouthguard': None, 'missing_teeth': [3],
        'scars': [{'pts': [(-0.052, -0.134, 0.756), (-0.044, -0.141, 0.7535), (-0.036, -0.146, 0.7555)], 'r': 0.0013, 'k': 0.8, 'brow': 1}, {'pts': [(-0.034, -0.146, 0.760), (-0.037, -0.145, 0.748), (-0.039, -0.143, 0.740)], 'r': 0.0011, 'brow': 1},
                  {'pts': [(0.042, -0.143, 0.758), (0.046, -0.140, 0.7495), (0.048, -0.138, 0.741)], 'r': 0.0013, 'k': 0.8, 'brow': 1}, {'pts': [(0.030, -0.148, 0.7515), (0.040, -0.145, 0.7545)], 'r': 0.0010, 'brow': 1}, {'pts': [(0.007, -0.163, 0.712), (-0.006, -0.164, 0.707)], 'r': 0.0010}],
        'wrinkles': crow(1) + crow(-1) + [{'pts': [(-0.045, -0.143, 0.792), (0, -0.153, 0.795), (0.045, -0.143, 0.792)], 'depth': 0.0008}, {'pts': [(-0.046, -0.147, 0.782), (0, -0.156, 0.784), (0.046, -0.147, 0.782)], 'depth': 0.0010},
                                         {'pts': [(-0.040, -0.151, 0.772), (0, -0.158, 0.773), (0.040, -0.151, 0.772)], 'depth': 0.0008}],
        'moles': [(0.057, -0.105, 0.690, 0.0016)],
        'tattoos': [ink.decal(ink.anchor, (0.274, -0.038, 0.472), (-0.64, 0, 0.77), 0.042, '#33474f', age=1.6)],
        'hair_paint': [
            {'field': hairline, 'count': 70000, 'length': 0.0040, 'flow': lk.forward, 'color': '#8d8a86', 'shade': 0.34, 'weight': 0.7, 'mess': 0.35},
            {'field': lk.beard(cheek=0.001, neck=0.005, soft=0.011), 'count': 70000, 'length': 0.0040, 'flow': sk.beard_flow, 'color': '#a3a09b', 'shade': 0.42, 'weight': 0.75, 'mess': 0.4},
            {'field': lk.brows(thick=0.90, shift=-0.0008, slope=-0.0014), 'count': 3536, 'length': 0.0085, 'flow': sk.brow_flow, 'color': '#8a8783', 'shade': 0.16, 'weight': 0.75, 'tones': (0.7, 1.0, 1.9), 'mess': 0.35},
            {'field': lk.times(lk.chest(0.9, 0.8), lambda c: 0.7 + 0 * c[:, 0]), 'count': 9000, 'length': 0.014, 'flow': lk.chest_flow, 'color': '#b5b2ad', 'shade': 0.02, 'weight': 0.5, 'mess': 0.8, 'bend': 0.6},
            {'field': lk.limbs(0.9, 1.0), 'count': 12000, 'length': 0.011, 'flow': lk.down, 'color': '#b09c8a', 'shade': 0.0, 'weight': 0.4, 'mess': 0.5},
        ],
    },
    'hair': {
        'colors': HAIR, 'lash': '#4a4340', 'rough': 0.75, 'cutoff': 0.25, 'shell': 'stub', 'beard_root': 0.75, 'beard_wave': 0.06, 'wave': 0.02,
        'shells': [{'field': lambda c: sk.scalp_field(c, recede=REC, temple=TEM) - 0.026 * (1 - lk.height(0.695, 0.735)(c)), 'length': lambda c: 0.0025 + 0.0035 * lk.height(0.73, 0.80)(c), 'layers': 2, 'soft': 0.010, 'dense': 0.34}],
        'cards': [
            {'field': lambda c: np.minimum(sk.scalp_field(c, recede=REC, temple=TEM), c[:, 2] - 0.775), 'spacing': 0.0068, 'length': 0.0150, 'width': 0.0105, 'tries': 16000, 'flow': lk.forward, 'lift': 0.75, 'cells': ['straight'], 'segs': 1, 'mess': 0.14, 'clump': 0.35, 'roll': 0.35},
            {'field': lambda c: sk.beard_field(c, -0.0035), 'spacing': 0.0043, 'length': lambda c: 0.0150 + 0.009 * smoothstep(-c[:, 2], -0.650, -0.622), 'width': 0.0130, 'flow': sk.beard_flow, 'lift': 0.26, 'cells': ['coarse'], 'segs': 1, 'curve': 0.5, 'mess': 0.25,
             'roll': 0.45, 'tries': 40000},
            {'field': lambda c: sk.moustache_field(c), 'spacing': 0.0028, 'length': 0.0140, 'width': 0.0075, 'flow': sk.beard_flow, 'lift': 0.30, 'cells': ['coarse'], 'segs': 1, 'curve': 0.8, 'mess': 0.16, 'gravity': 0.2},
            {'field': lk.brows(thick=0.72, shift=-0.0006, slope=-0.0014), 'spacing': 0.0036, 'length': 0.0110, 'width': 0.0048, 'flow': sk.brow_flow, 'lift': 0.38, 'cells': ['coarse'], 'segs': 1, 'roll': 0.3, 'mess': 0.24},
        ],
    },
    'garments': [top({'neck_w': 0.072, 'front_drop': 0.120, 'back_drop': 0.075, 'arm_w': 0.090, 'arm_h': 0.122, 'bottom': 0.130, 'off': 0.0055, 'smooth': 10, 'inset': 0.020,
                      'loose': lambda c: 0.006 * smoothstep(-c[:, 2], -0.42, -0.28), 'paint': cotton_top('#83858a', '#5a5c61')})],
    'gloves': {'scale': 1.02, 'cuff': 0.125, 'fat': 1.05, 'accent': '#4a3020', 'trim': '#6d5138', 'panels': ('palm', 'thumb'), 'closure': 'tape', 'bead': 0.0034, 'tape': '#8f9196', 'binding': '#5a4632', 'gloss': 0.50, 'scuff': 0.24, 'worn': 2.0, 'scuff_color': '#a08468',
               'leather': '#d8d0c8', 'thread': '#cbb994', 'cuff_scale': 1.04},
    'trunks': {
        'waist': 0.590, 'hem': 0.355, 'full': 1.10, 'seed': 63, 'color': '#8b8d91', 'thread': '#5e6064', 'ease': 0.026, 'leg_ease': 0.030, 'bend': 0.5, 'mass': 0.35, 'extra': lk.fleece, 'hem_fold': 0.026, 'weave': 0.5,
        'side_bands': [], 'band_color': '#85878b', 'ribs': 9, 'band': 0.042,
    },
    'boots': {'top': 0.115, 'color': '#2d2c2d', 'accent': '#3a3c40', 'accents': ('heel',), 'bars': 0, 'lace': '#b9b4a8', 'sole': '#8f8676', 'tongue': '#2d2c2d', 'rough': 0.6, 'dirt': 0.8},
    'bands': [
        {'from': 'calf_', 'to': 'foot_', 't0': 0.52, 't1': 0.765, 'off': 0.0055, 'seg': 22, 'box': 'sock', 'allow': ['calf_', 'foot_'], 'paint': cotton('#d3d0c8', stripes=[(0.70, 0.78, '#3a3c40')], dirt=0.3), 'rows': 4},
        {'from': 'lowerarm_', 'to': 'hand_', 't0': 0.40, 't1': 0.66, 'off': 0.0045, 'box': 'wrap', 'allow': ['lowerarm_', 'hand_'], 'paint': cotton('#d8d3c4', wrap=True, dirt=0.35)},
        {'from': 'thigh_', 'to': 'calf_', 't0': 0.80, 't1': 1.10, 'off': 0.0040, 'box': 'extra', 'allow': ['thigh_', 'calf_'], 'paint': cotton('#1d1e21', stripes=[(0.18, 0.24, '#5e6064'), (0.80, 0.86, '#5e6064')], rib=60), 'rows': 5, 'sides': 'r', 'seg': 20},
    ],
}
