"""Makes MakeHuman outfits tintable: shirts become neutral grey, printed logos go, and a tint mask is written.

python assets/blender/arenas/crowd_textures.py <makehuman assets dir>
"""
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

root = os.path.join(sys.argv[1], 'clothes')
# Regions are x0, y0, x1, y1 in texture fractions from the top left.
ALL = [(0, 0, 1, 1)]
OUTFITS = {
    'female_casualsuit01': dict(shirt=[(0, 0, 1, .43), (.72, .55, 1, .88)], logo=[(.70, .14, .90, .33)]),
    'female_casualsuit02': dict(shirt=[(0, 0, 1, .405), (.70, .55, 1, .88)], logo=[(.70, .14, .90, .33)]),
    'female_sportsuit01': dict(shirt=[(0, 0, 1, .43), (.72, .55, 1, .88)], logo=[]),
    'female_elegantsuit01': dict(shirt=ALL, logo=[]),
    'male_casualsuit01': dict(shirt=[(0, .3, .34, 1), (.71, .18, 1, 1)], logo=[]),
    'male_casualsuit02': dict(shirt=[(0, 0, 1, .405), (.72, 0, 1, 1)], logo=[(.48, .09, .64, .26)]),
    'male_casualsuit03': dict(shirt=[(0, .59, 1, 1), (.785, 0, 1, 1), (.04, .24, .125, .55), (.42, .28, .475, .56)], logo=[]),
    'male_casualsuit04': dict(shirt=[(0, 0, 1, .405), (.70, 0, 1, 1)], logo=[(.48, .09, .64, .26)]),
    'male_casualsuit05': dict(shirt=[(0, 0, 1, .54), (.6, 0, 1, 1)], logo=[]),
    'male_casualsuit06': dict(shirt=[(0, 0, 1, .42)], logo=[(.18, .09, .30, .19), (.42, .09, .65, .21), (.71, .13, .77, .20)]),
    'male_elegantsuit01': dict(shirt=ALL, logo=[], keep_bright=True),
    'male_worksuit01': dict(shirt=ALL, logo=[], keep_bright=True),
}
for name, o in OUTFITS.items():
    path = os.path.join(root, name, f'{name}_diffuse.png')
    src = path + '.orig'
    if not os.path.exists(src):
        os.replace(path, src)
    with open(src, 'rb') as f:
        im = np.asarray(Image.open(f).convert('RGB').resize((1024, 1024), Image.LANCZOS)).astype(float) / 255
    h, w, _ = im.shape
    mask = np.zeros((h, w))
    for x0, y0, x1, y1 in o['shirt']:
        mask[int(y0 * h):int(y1 * h), int(x0 * w):int(x1 * w)] = 1
    lum = im @ [.3, .59, .11]
    if o.get('keep_bright'):
        sat = im.max(2) - im.min(2)
        mask *= ~((lum > .72) & (sat < .16))
    for x0, y0, x1, y1 in o['logo']:
        X0, Y0, X1, Y1 = int(x0 * w), int(y0 * h), int(x1 * w), int(y1 * h)
        patch = lum[Y0:Y1, X0:X1]
        ref = np.median(np.concatenate([patch[0], patch[-1], patch[:, 0], patch[:, -1]]))
        lum[Y0:Y1, X0:X1] = ref + np.random.default_rng(1).normal(0, .008, patch.shape)
    ref = np.median(lum[(mask > 0) & (lum > .05)])
    grey = np.clip(.62 * (lum / ref) ** .8, 0, .95)[..., None].repeat(3, 2)
    out = im * (1 - mask[..., None]) + grey * mask[..., None]
    Image.fromarray((out * 255).astype('uint8')).save(path)
    Image.fromarray((mask * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(1)).save(path.replace('_diffuse', '_tint'))
    print(name, 'grey ref', round(float(ref), 3))
