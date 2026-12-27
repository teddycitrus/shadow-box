"""Mesh parts and a small GLB writer: skinned, quantized, WebP textures, morph targets as sparse accessors."""
import json
import os
import struct
import tempfile
import bpy
import numpy as np
from .core import BONES, unit

# Blender (z up, facing -y) to glTF (y up, facing +z).
C = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)


def tri(faces):
    """Triangles and, per triangle, the corner numbers they came from, for quads (or passes triangles through)."""
    f = np.asarray(faces)
    if f.shape[1] == 3:
        return f, np.stack([np.arange(len(f)), np.zeros(len(f), int), np.ones(len(f), int), np.full(len(f), 2)], 1)
    n = len(f)
    t = np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]])
    c = np.concatenate([np.tile([0, 1, 2], (n, 1)), np.tile([0, 2, 3], (n, 1))])
    return t, np.concatenate([np.tile(np.arange(n), 2)[:, None], c], 1)


def vertex_normals(v, t):
    a, b, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
    fn = np.cross(b - a, c - a)
    fu = unit(fn)
    n = np.zeros_like(v)
    for i, (p, q, r) in enumerate(((a, b, c), (b, c, a), (c, a, b))):
        ang = np.arccos(np.clip((unit(q - p) * unit(r - p)).sum(1), -1, 1))
        w = fu * ang[:, None]
        for k in range(3):
            n[:, k] += np.bincount(t[:, i], weights=w[:, k], minlength=len(v))
    return unit(n)


class Part:
    """Triangles with per corner UVs. Everything per vertex lives in arrays as long as v."""

    def __init__(self, name, material, v, faces, uv=None, w=None, n=None, morphs=None, color=None, attrs=None):
        self.name, self.material = name, material
        self.v = np.asarray(v, float)
        self.t, src = tri(faces)
        if uv is not None:
            uv = np.asarray(uv, float)
            self.uv = uv[src[:, 0][:, None], src[:, 1:]] if uv.ndim == 3 else uv[self.t]
        else:
            self.uv = np.zeros((len(self.t), 3, 2))
        self.w = w
        self.n = vertex_normals(self.v, self.t) if n is None else n
        self.morphs = morphs or {}
        self.color = color
        self.attrs = attrs or {}
        self.src = src[:, 0]

    def subset(self, mask, name=None, morphs=None):
        """The triangles in mask as a new part, keeping normals."""
        t = self.t[mask]
        used, inv = np.unique(t, return_inverse=True)
        p = Part.__new__(Part)
        p.name, p.material = name or self.name, self.material
        p.v, p.t, p.uv = self.v[used], inv.reshape(-1, 3), self.uv[mask]
        p.w = self.w[used] if self.w is not None else None
        p.n = self.n[used]
        ms = self.morphs if morphs is None else {}
        p.morphs = {k: (d[used], dn[used]) for k, (d, dn) in ms.items()}
        p.color = self.color[used] if self.color is not None else None
        p.attrs = {k: a[used] for k, a in self.attrs.items()}
        p.src = self.src[mask]
        return p


def join(name, parts):
    """Merges parts of one material. Missing morphs are zero."""
    p = Part.__new__(Part)
    p.name, p.material = name, parts[0].material
    off = np.cumsum([0] + [len(q.v) for q in parts])
    p.v = np.concatenate([q.v for q in parts])
    p.t = np.concatenate([q.t + o for q, o in zip(parts, off)])
    p.uv = np.concatenate([q.uv for q in parts])
    p.w = np.concatenate([q.w for q in parts])
    p.n = np.concatenate([q.n for q in parts])
    p.attrs = {}
    p.src = np.zeros(len(p.t), int)
    names = sorted({k for q in parts for k in q.morphs})
    p.morphs = {k: tuple(np.concatenate([q.morphs[k][i] if k in q.morphs else np.zeros_like(q.v) for q in parts]) for i in (0, 1)) for k in names}
    p.color = np.concatenate([q.color if q.color is not None else np.ones((len(q.v), 4)) for q in parts]) if any(q.color is not None for q in parts) else None
    return p


def split_edges(p, a, b, inv, split, off):
    """Splits the marked edges (vertex pairs a, b; inv maps triangle sides to edges) and moves the midpoints by off."""
    t = p.t
    nid = np.full(len(a), -1)
    nid[split] = len(p.v) + np.arange(split.sum())
    S = nid[inv]
    T, U = [], []
    uv = p.uv
    mu = (uv + uv[:, [1, 2, 0]]) / 2
    cnt = (S >= 0).sum(1)
    T.append(t[cnt == 0])
    U.append(uv[cnt == 0])
    for i in np.nonzero(cnt)[0]:
        s, k = S[i], cnt[i]
        A, B, C_ = t[i]
        ua, ub, uc = uv[i]
        if k == 3:
            x, y, z = s
            T.append(np.array([[A, x, z], [x, B, y], [z, y, C_], [x, y, z]]))
            U.append(np.array([[ua, mu[i, 0], mu[i, 2]], [mu[i, 0], ub, mu[i, 1]], [mu[i, 2], mu[i, 1], uc], [mu[i, 0], mu[i, 1], mu[i, 2]]]))
            continue
        # Rotate so the split side (or the side after the whole one) comes first.
        r = int(np.nonzero(s >= 0)[0][0]) if k == 1 else (int(np.nonzero(s < 0)[0][0]) + 1) % 3
        o = [(r + j) % 3 for j in range(3)]
        P, uu, ss, mm = t[i][o], uv[i][o], s[o], mu[i][o]
        if k == 1:
            T.append(np.array([[P[0], ss[0], P[2]], [ss[0], P[1], P[2]]]))
            U.append(np.array([[uu[0], mm[0], uu[2]], [mm[0], uu[1], uu[2]]]))
        else:
            T.append(np.array([[ss[0], P[1], ss[1]], [P[0], ss[0], ss[1]], [P[0], ss[1], P[2]]]))
            U.append(np.array([[mm[0], uu[1], mm[1]], [uu[0], mm[0], mm[1]], [uu[0], mm[1], uu[2]]]))
    a, b = a[split], b[split]

    def lerp(x):
        return np.concatenate([x, (x[a] + x[b]) / 2])
    q = Part.__new__(Part)
    q.__dict__.update(p.__dict__)
    q.v = lerp(p.v)
    q.v[len(p.v):] += off[split]
    q.n, q.w = unit(lerp(p.n)), lerp(p.w)
    q.t, q.uv = np.concatenate(T), np.concatenate(U)
    q.morphs = {k: (lerp(d), lerp(dn)) for k, (d, dn) in p.morphs.items()}
    q.attrs = {k: lerp(x) for k, x in p.attrs.items()}
    q.src = np.zeros(len(q.t), int)
    return q


def sides(p):
    t = p.t
    e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
    eu, inv = np.unique(e, axis=0, return_inverse=True)
    a, b = eu[:, 0], eu[:, 1]
    m = (p.v[a] + p.v[b]) / 2
    # Phong tessellation of the midpoint: where a round surface would really pass.
    pa = m - ((m - p.v[a]) * p.n[a]).sum(1, keepdims=True) * p.n[a]
    pb = m - ((m - p.v[b]) * p.n[b]).sum(1, keepdims=True) * p.n[b]
    return a, b, inv.reshape(3, -1).T, 0.6 * ((pa + pb) / 2 - m)


def refine(p, tol=0.00035):
    """Splits edges that are visibly straight on a round surface."""
    a, b, inv, off = sides(p)
    sharp = (p.n[a] * p.n[b]).sum(1) < 0.55
    return split_edges(p, a, b, inv, (np.linalg.norm(off, axis=1) > tol) & ~sharp, off)


def sharpen_edge(p, field, passes=2):
    """Finer triangles where field(canonical points) changes sign, so a cut along it comes out smooth."""
    for _ in range(passes):
        f = field(p.attrs['c'])
        a, b, inv, off = sides(p)
        near = (f[p.t].min(1) <= 0) & (f[p.t].max(1) > 0)
        m = np.zeros(len(a), bool)
        m[inv[near].ravel()] = True
        p = split_edges(p, a, b, inv, m, off)
    return p


def webp(img, quality):
    path = os.path.join(tempfile.gettempdir(), f'fighter_{os.getpid()}.webp')
    img.file_format = 'WEBP'
    img.filepath_raw = path
    img.save(filepath=path, quality=quality)
    with open(path, 'rb') as f:
        data = f.read()
    os.remove(path)
    return data


class Writer:
    def __init__(self):
        self.bin = bytearray()
        self.g = {'asset': {'version': '2.0', 'generator': 'boxing fighters'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [],
                  'meshes': [], 'accessors': [], 'bufferViews': [], 'materials': [], 'textures': [], 'images': [],
                  'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}], 'skins': [],
                  'extensionsUsed': ['EXT_texture_webp', 'KHR_mesh_quantization'], 'extensionsRequired': ['EXT_texture_webp', 'KHR_mesh_quantization']}

    def view(self, data, stride=None, target=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        v = {'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': len(data)}
        if stride:
            v['byteStride'] = stride
        if target:
            v['target'] = target
        self.bin += data
        self.g['bufferViews'].append(v)
        return len(self.g['bufferViews']) - 1

    def acc(self, a, ctype, kind, norm=False, minmax=False, target=34962, count=None):
        """a: (n, k) array already in its storage type; padded to 4 byte rows."""
        a = np.ascontiguousarray(a)
        row = a.shape[1] * a.itemsize if a.ndim > 1 else a.itemsize
        stride = None
        data = a
        if target == 34962 and row % 4:
            pad = np.zeros((len(a), (4 - row % 4) // a.itemsize), a.dtype)
            data = np.concatenate([a, pad], 1)
            stride = row + 4 - row % 4
        d = {'bufferView': self.view(data.tobytes(), stride, target), 'componentType': ctype, 'count': len(a), 'type': kind}
        if norm:
            d['normalized'] = True
        if minmax:
            d['min'], d['max'] = a.min(0).tolist(), a.max(0).tolist()
        self.g['accessors'].append(d)
        return len(self.g['accessors']) - 1

    def sparse(self, a, ctype, kind, norm, eps, full_type):
        """Sparse accessor for rows with any component above eps; None if nothing moves."""
        rows = np.nonzero(np.abs(a.astype(float)).max(1) > eps)[0]
        d = {'componentType': ctype, 'count': len(a), 'type': kind}
        if norm:
            d['normalized'] = True
        if kind == 'VEC3' and not norm:
            d['min'], d['max'] = np.minimum(a.min(0), 0).astype(float).tolist(), np.maximum(a.max(0), 0).astype(float).tolist()
        if len(rows) == 0:
            rows = np.array([0])
        d['sparse'] = {'count': len(rows),
                       'indices': {'bufferView': self.view(rows.astype(np.uint16).tobytes()), 'componentType': 5123},
                       'values': {'bufferView': self.view(np.ascontiguousarray(a[rows]).astype(full_type).tobytes())}}
        self.g['accessors'].append(d)
        return len(self.g['accessors']) - 1

    def image(self, img, quality):
        self.g['images'].append({'bufferView': self.view(webp(img, quality)), 'mimeType': 'image/webp', 'name': img.name})
        self.g['textures'].append({'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': len(self.g['images']) - 1}}})
        return len(self.g['textures']) - 1

    def material(self, name, base=None, normal=None, orm=None, q=(88, 90, 82), **extra):
        m = {'name': name, 'pbrMetallicRoughness': {'metallicFactor': 0.0 if orm is None else 1.0, 'roughnessFactor': 1.0 if orm is not None else 0.6}}
        if base is not None:
            m['pbrMetallicRoughness']['baseColorTexture'] = {'index': self.image(base, q[0])}
        if normal is not None:
            m['normalTexture'] = {'index': self.image(normal, q[1])}
        if orm is not None:
            t = self.image(orm, q[2])
            m['pbrMetallicRoughness']['metallicRoughnessTexture'] = {'index': t}
            m['occlusionTexture'] = {'index': t}
        m.update(extra)
        self.g['materials'].append(m)

    def skeleton(self, rig, only=None):
        """Bones in the fixed order; `only` keeps a few, whose parents may be gone (they then hang off the armature)."""
        self.bones = only or BONES
        nodes = self.g['nodes']
        nodes.append({'name': 'Armature', 'children': []})
        M = {b.name: np.array(b.matrix_local) for b in rig.data.bones}
        # The skin does not care how a bone is turned at rest, but shared clips do: ends of limbs take the base rig's turn.
        with open(os.path.join(os.path.dirname(__file__), '..', 'rest.json')) as f:
            base = {k: np.array(v) for k, v in json.load(f).items()}
        for n in ('head', 'foot_l', 'foot_r', 'ball_l', 'ball_r'):
            M[n][:3, :3] = base[n]
        for s in 'lr':
            M[f'hand_{s}'][:3, :3] = M[f'lowerarm_{s}'][:3, :3] @ base[f'lowerarm_{s}'].T @ base[f'hand_{s}']
        C4 = np.eye(4)
        C4[:3, :3] = C
        self.bone_node = {}
        ibm = []
        for name in self.bones:
            b = rig.data.bones[name]
            up = b.parent.name if b.parent and b.parent.name in self.bones else None
            L = np.linalg.inv(M[up]) @ M[name] if up else C4 @ M[name]
            q = quat(L[:3, :3])
            self.bone_node[name] = len(nodes)
            nodes.append({'name': name, 'translation': L[:3, 3].tolist(), 'rotation': q.tolist()})
            parent = nodes[self.bone_node[up]] if up else nodes[0]
            parent.setdefault('children', []).append(self.bone_node[name])
            ibm.append(np.linalg.inv(C4 @ M[name]).T.ravel())
        a = self.acc(np.array(ibm, np.float32), 5126, 'MAT4', target=None)
        self.g['skins'].append({'inverseBindMatrices': a, 'joints': [self.bone_node[b] for b in self.bones], 'name': 'Armature'})

    def mesh(self, p):
        """Splits vertices along UV seams and writes the part."""
        t = p.t
        key = np.concatenate([t.reshape(-1, 1).astype(np.int64), np.round(p.uv.reshape(-1, 2) * 65535).astype(np.int64)], 1)
        packed = (key[:, 0] << 34) | (np.clip(key[:, 1], 0, 65535) << 17) | np.clip(key[:, 2], 0, 65535)
        uq, first, inv = np.unique(packed, return_index=True, return_inverse=True)
        vi = key[first, 0]
        uv = key[first, 1:].astype(np.uint16)
        uv = np.stack([uv[:, 0], 65535 - uv[:, 1]], 1).astype(np.uint16)
        idx = inv.reshape(-1, 3)
        # Order vertices by first use, which keeps the GPU vertex cache warm.
        order = np.full(len(uq), -1)
        flat = idx.ravel()
        u, f = np.unique(flat, return_index=True)
        order[u[np.argsort(f)]] = np.arange(len(u))
        back = np.argsort(order)
        vi, uv, idx = vi[back], uv[back], order[idx]
        assert len(vi) < 65536
        at = {'POSITION': self.acc((p.v[vi] @ C.T).astype(np.float32), 5126, 'VEC3', minmax=True),
              'NORMAL': self.acc(np.round(p.n[vi] @ C.T * 127).astype(np.int8), 5120, 'VEC3', norm=True),
              'TEXCOORD_0': self.acc(uv, 5123, 'VEC2', norm=True)}
        if p.color is not None:
            at['COLOR_0'] = self.acc(np.round(np.clip(p.color[vi], 0, 1) * 255).astype(np.uint8), 5121, 'VEC4', norm=True)
        if p.w is not None:
            w = p.w[vi][:, [BONES.index(b) for b in self.bones]]
            if w.shape[1] < 4:
                w = np.pad(w, ((0, 0), (0, 4 - w.shape[1])))
            j = np.argsort(-w, 1)[:, :4]
            jw = np.take_along_axis(w, j, 1)
            jw[jw < 0.004] = 0
            jw /= jw.sum(1, keepdims=True)
            q = np.floor(jw * 255 + 1e-6).astype(int)
            q[:, 0] += 255 - q.sum(1)
            j = np.where(q > 0, j, 0)
            at['JOINTS_0'] = self.acc(j.astype(np.uint8), 5121, 'VEC4')
            at['WEIGHTS_0'] = self.acc(q.astype(np.uint8), 5121, 'VEC4', norm=True)
        prim = {'attributes': at, 'indices': self.acc(idx.astype(np.uint16).reshape(-1, 1), 5123, 'SCALAR', target=34963),
                'material': next(i for i, m in enumerate(self.g['materials']) if m['name'] == p.material)}
        mesh = {'name': p.name, 'primitives': [prim]}
        if p.morphs:
            prim['targets'] = [{'POSITION': self.sparse((d[vi] @ C.T).astype(np.float32), 5126, 'VEC3', False, 2e-5, np.float32),
                                'NORMAL': self.sparse((dn[vi] @ C.T).astype(np.float32), 5126, 'VEC3', False, 6e-3, np.float32)}
                               for d, dn in p.morphs.values()]
            mesh['weights'] = [0.0] * len(p.morphs)
            mesh['extras'] = {'targetNames': list(p.morphs)}
        self.g['meshes'].append(mesh)
        node = {'name': p.name, 'mesh': len(self.g['meshes']) - 1}
        if p.w is not None:
            node['skin'] = 0
        self.g['nodes'].append(node)
        self.g['nodes'][0].setdefault('children', []).append(len(self.g['nodes']) - 1)
        return len(idx)

    def save(self, path):
        while len(self.bin) % 4:
            self.bin.append(0)
        g = {k: v for k, v in self.g.items() if v != []}
        g['buffers'] = [{'byteLength': len(self.bin)}]
        js = json.dumps(g, separators=(',', ':')).encode()
        js += b' ' * (-len(js) % 4)
        with open(path, 'wb') as f:
            f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(self.bin)))
            f.write(struct.pack('<I4s', len(js), b'JSON') + js)
            f.write(struct.pack('<I4s', len(self.bin), b'BIN\0') + self.bin)
        return os.path.getsize(path)


def quat(R):
    from mathutils import Matrix
    q = Matrix(R.tolist()).to_quaternion().normalized()
    return np.array([q.x, q.y, q.z, q.w])
