"""Writes the clips as one GLB (skeleton and animations, no mesh) and the clip table the game reads."""
import json
import struct
import numpy as np
import quat as Q
from rig import B, BONES
from motion import FPS

FAST = ('jab', 'cross', 'lhook', 'rhook', 'lupper', 'rupper', 'hit', 'blockhit')
FIGHTERS = ('ortega', 'volkov', 'reed', 'tanaka', 'moretti', 'okafor', 'byrne', 'cutler')


def split(name):
    """jab_head_a -> (jab_head, a); down_back -> (down_back, None); idle_reed -> (idle, reed)."""
    head, _, tail = name.rpartition('_')
    if tail in FIGHTERS or (len(tail) == 1 and tail in 'abcd'):
        return head, tail
    return name, None


def table(clips):
    out = {}
    for c in clips:
        group, var = split(c['name'])
        e = dict(group=group, dur=round(c['dur'], 4), loop=c['loop'], src=c['src'])
        for k in ('impact', 'load'):
            if c[k] is not None:
                e[k] = round(round(c[k] * FPS) / FPS, 4)
        if c['hold']:
            e['hold'] = [round(x, 3) for x in c['hold']]
        for k in ('down', 'end'):
            if k in c['meta']:
                e[k] = c['meta'][k]
        if var in FIGHTERS:
            e['fighters'] = [var]
        out[c['name']] = e
    return out


def write(rig, clips, glb_path, json_path):
    blob = bytearray()
    views, accs = [], []

    def add(arr, ctype, atype, normalized=False, minmax=False):
        while len(blob) % 4:
            blob.append(0)
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=arr.nbytes))
        blob.extend(arr.tobytes())
        a = dict(bufferView=len(views) - 1, componentType=ctype, count=len(arr), type=atype)
        if normalized:
            a['normalized'] = True
        if minmax:
            a['min'], a['max'] = [float(arr.min())], [float(arr.max())]
        accs.append(a)
        return len(accs) - 1

    times, anims = {}, []
    n_frames = 0
    for c in clips:
        step = 1 if c['name'].startswith(FAST) else 2
        idx = np.arange(0, len(c['L']), step)
        if idx[-1] != len(c['L']) - 1:      # keep the exact end
            idx = np.append(idx, len(c['L']) - 1)
        t = idx / FPS
        key = tuple(np.round(t, 5))
        if key not in times:
            times[key] = add(np.asarray(t, '<f4'), 5126, 'SCALAR', minmax=True)
        L, pt = c['L'][idx], c['pt'][idx]
        n_frames += len(idx)
        samplers, channels = [], []

        def chan(node, path, acc):
            samplers.append(dict(input=times[key], output=acc, interpolation='LINEAR'))
            channels.append(dict(sampler=len(samplers) - 1, target=dict(node=node, path=path)))
        for b, name in enumerate(BONES):
            if name == 'Root':
                continue
            q = Q.cont(Q.norm(L[:, b]))
            if np.abs(q - q[0]).max() < 2e-4:
                q = q[:1]
                if np.abs(np.abs(np.sum(q[0] * rig.r[b])) - 1) < 1e-7:
                    continue                   # never leaves the rest pose
                q = np.repeat(q, len(idx), 0)
            chan(b, 'rotation', add(np.round(q * 32767).astype('<i2'), 5122, 'VEC4', normalized=True))
        chan(B['pelvis'], 'translation', add(pt.astype('<f4'), 5126, 'VEC3'))
        anims.append(dict(name=c['name'], samplers=samplers, channels=channels))
    nodes = []
    for b, name in enumerate(BONES):
        nd = dict(name=name, translation=[float(x) for x in rig.t[b]], rotation=[float(x) for x in rig.r[b]])
        kids = [i for i in range(len(BONES)) if rig.parent[i] == b]
        if kids:
            nd['children'] = kids
        nodes.append(nd)
    j = dict(asset=dict(version='2.0', copyright='teddycitrus, MIT. Motion data in part from mocap.cs.cmu.edu.'), scene=0, scenes=[dict(nodes=[0])],
             nodes=nodes, animations=anims, accessors=accs, bufferViews=views, buffers=[dict(byteLength=len(blob))])
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    blob.extend(b'\0' * (-len(blob) % 4))
    with open(glb_path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(blob)))
        f.write(struct.pack('<I4s', len(js), b'JSON') + js)
        f.write(struct.pack('<I4s', len(blob), b'BIN\0') + bytes(blob))
    with open(json_path, 'w', newline='\n') as f:
        rows = ',\n'.join(f'    {json.dumps(k)}: {json.dumps(v)}' for k, v in table(clips).items())
        f.write('{\n  "hip": %.4f,\n  "clips": {\n%s\n  }\n}\n' % (rig.P0[B['pelvis']][1], rows))
    return dict(clips=len(clips), frames=n_frames, json=len(js), bin=len(blob))
