"""python assets/blender/arenas/people_skin.py <work dir> client/public/arenas"""
import os
import sys

import numpy as np
from PIL import Image

a = np.load(f'{sys.argv[1]}/people_skin.npy')[::-1]
p = f'{sys.argv[2]}/people_skin.webp'
Image.fromarray(a, 'RGBA').save(p, quality=82, method=6, exact=True, alpha_quality=70)
print(p, os.path.getsize(p) // 1024, 'KB')
