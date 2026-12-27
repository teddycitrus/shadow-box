"""Keeps slow, unchanged pieces between runs when FIGHTER_CACHE names a folder. Keys cover inputs and source."""
import hashlib
import os
import pickle
import numpy as np


def digest(sources, *a):
    here = os.path.dirname(__file__)
    m = hashlib.md5()
    for n in sources:
        with open(os.path.join(here, n), 'rb') as f:
            m.update(f.read())
    for x in a:
        m.update(np.ascontiguousarray(x).tobytes() if isinstance(x, np.ndarray) else repr(x).encode())
    return m.hexdigest()[:14]


def cached(name, key, fn):
    root = os.environ.get('FIGHTER_CACHE')
    path = root and os.path.join(root, f'{name}_{key}.pkl')
    if path and os.path.exists(path):
        with open(path, 'rb') as f:
            return pickle.load(f)
    out = fn()
    if path:
        with open(path, 'wb') as f:
            pickle.dump(out, f)
    return out
