"""Arena kit: collects primitives into parts, packs lightmap UVs, bakes with Cycles and exports a GLB.

Blender axes while modelling: x right, y away from the player (three's -z), z up, metres.
Every static surface ends up as tiled colour (uv 0) times vertex colour times a baked lightmap (uv 1).
The lightmap travels in the glTF emissive slot; client/src/scene/arena.ts turns it back into a lightMap.
"""
import json
import math
import os
import random
import time

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

GROUPS = ['static', 'sway', 'rope', 'receive', 'emit']


def lin(c):
    if isinstance(c, str):
        c = [int(c[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return np.array([(v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for v in c])


def rot(rx=0, ry=0, rz=0):
    return Euler([math.radians(a) for a in (rx, ry, rz)]).to_matrix().to_4x4()


def T(x=0, y=0, z=0):
    return Matrix.Translation((x, y, z))


class Mat:
    def __init__(self, name, tex, tile, kind, rough, size, alpha, k, glow, clamp):
        self.__dict__.update(name=name, tex=tex, tile=tile, kind=kind, rough=rough, size=size, alpha=alpha, k=k, glow=glow, clamp=clamp)


class Part:
    def __init__(self, name, weight, grp):
        self.name, self.weight, self.grp = name, weight, grp
        self.v, self.f, self.uv, self.col, self.m, self.s, self.sw = [], [], [], [], [], [], []


class Kit:
    def __init__(self, arena, work):
        self.arena, self.work = arena, work
        self.mats, self.parts, self.lights = {}, {}, []
        self.stack = [Matrix()]
        self.rnd = random.Random(7)
        self.cur = None
        self.sway = None
        self.cache = {}
        self.people, self.seats, self.halos = [], [], []
        f = f'{work}/tex/atlas_{arena}.json'
        self.cells = json.load(open(f)) if os.path.exists(f) else {}

    # ----- materials, parts, transforms

    def mat(self, name, tex=None, tile=1.0, kind='lm', rough=.85, size=None, alpha=False, k=1.0, glow=0.0, clamp=False):
        """tile: metres covered by one repeat (number or pair). k: brightness of an emissive at runtime. glow: its strength in the bake."""
        self.mats[name] = Mat(name, tex, tile if isinstance(tile, tuple) else (tile, tile), kind, rough, size, alpha, k, glow, clamp)

    def part(self, name, weight=1.0, grp='static'):
        kit = self

        class Ctx:
            def __enter__(s):
                s.old = kit.cur
                kit.cur = kit.parts.setdefault(name, Part(name, weight, grp))

            def __exit__(s, *a):
                kit.cur = s.old
        return Ctx()

    def at(self, m):
        kit = self

        class Ctx:
            def __enter__(s):
                kit.stack.append(kit.stack[-1] @ m)

            def __exit__(s, *a):
                kit.stack.pop()
        return Ctx()

    def swaying(self, pivot, amp, phase=None):
        """Vertices added inside swing about pivot; amp is radians at rest wind."""
        kit = self

        class Ctx:
            def __enter__(s):
                p = kit.stack[-1] @ Vector(pivot)
                kit.sway = (p.x, p.z, -p.y, amp, kit.rnd.random() * 6.28 if phase is None else phase)

            def __exit__(s, *a):
                kit.sway = None
        return Ctx()

    # ----- raw mesh input

    def add(self, verts, faces, mat, uvs=None, col='#ffffff', smooth=False, m=None, tile=None, off=None, sway=None, fcols=None):
        """uvs: per face lists of (u, v); omitted means box projection in metres divided by the tile size."""
        p = self.cur
        M = self.stack[-1] @ (m or Matrix())
        base = sum(len(a) for a in p.v)
        V = np.asarray(verts, float).reshape(-1, 3)
        R = np.array(M)
        W = V @ R[:3, :3].T + R[:3, 3]
        p.v.append(W)
        t = tile or self.mats[mat].tile
        if not isinstance(t, tuple):
            t = (t, t)
        if off is None:
            off = (self.rnd.random(), self.rnd.random())
        flip = np.linalg.det(R[:3, :3]) < 0
        c = lin(col)
        sw = sway if sway is not None else np.tile(self.sway or (0, 0, 0, 0, 0), (len(V), 1))
        p.sw.append(np.asarray(sw, float))
        for i, f in enumerate(faces):
            if uvs is not None:
                uv = uvs[i]
            else:
                a, b, d = V[f[0]], V[f[1]], V[f[2]]
                n = np.abs(np.cross(b - a, d - a))
                k = int(np.argmax(n))
                q = V[list(f)]
                q = q[:, [1, 2]] if k == 0 else q[:, [0, 2]] if k == 1 else q[:, [0, 1]]
                uv = q / np.array(t) + off
            f = [base + j for j in f]
            uv = [tuple(x) for x in uv]
            if flip:
                f, uv = f[::-1], uv[::-1]
            p.f.append(f)
            p.uv.append(uv)
            p.col.append(lin(fcols[i]) if fcols else c)
            p.m.append(mat)
            p.s.append(smooth)

    # ----- primitives

    def box(self, c, s, mat, col='#ffffff', r=None, b=0.0, off=None, tile=None, skip=''):
        """Centre and size. b chamfers every edge. skip drops faces: any of x X y Y z Z (lower case is the negative side)."""
        h = np.array(s, float) / 2
        m = T(*c) @ (rot(*r) if r else Matrix())
        S = [(x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
        ix = {q: i for i, q in enumerate(S)}

        def ring(k, sg):
            a, d = [(1, 2), (2, 0), (0, 1)][k]
            out = []
            for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                q = [0, 0, 0]
                q[k], q[a], q[d] = sg, u, v
                out.append(ix[tuple(q)])
            return out if sg > 0 else out[::-1]
        faces = [ring(k, sg) for k in range(3) for sg in (-1, 1) if 'xyz'[k] != skip and ('xyz' if sg < 0 else 'XYZ')[k] not in skip]
        if b <= 0:
            self.add([h * q for q in S], faces, mat, col=col, m=m, off=off, tile=tile)
            return
        b = min(b, *(h * .49))
        V = [h * q - b * np.array(q) * (np.arange(3) != k) for q in S for k in range(3)]
        F = []
        for k in range(3):
            for sg in (-1, 1):
                if ('xyz' if sg < 0 else 'XYZ')[k] not in skip:
                    F.append([i * 3 + k for i in ring(k, sg)])
        cen = lambda f: np.mean([V[i] for i in f], 0)
        for e in range(3):
            a, d = [q for q in range(3) if q != e]
            for sa in (-1, 1):
                for sd in (-1, 1):
                    q0, q1 = [0, 0, 0], [0, 0, 0]
                    q0[e], q1[e] = -1, 1
                    q0[a] = q1[a] = sa
                    q0[d] = q1[d] = sd
                    i0, i1 = ix[tuple(q0)], ix[tuple(q1)]
                    f = [i0 * 3 + a, i1 * 3 + a, i1 * 3 + d, i0 * 3 + d]
                    n = np.cross(np.array(V[f[1]]) - V[f[0]], np.array(V[f[2]]) - V[f[0]])
                    F.append(f if np.dot(n, cen(f)) > 0 else f[::-1])
        for q in S:
            i = ix[q]
            f = [i * 3, i * 3 + 1, i * 3 + 2]
            n = np.cross(np.array(V[f[1]]) - V[f[0]], np.array(V[f[2]]) - V[f[0]])
            F.append(f if np.dot(n, cen(f)) > 0 else f[::-1])
        self.add(V, F, mat, col=col, m=m, off=off, tile=tile)

    def loft(self, rings, mat, col='#ffffff', closed=True, caps=(False, False), smooth=True, tile=None, uvrect=None, sway=None, cols=None):
        """Skin over rings of equal point count. uvrect maps u around and v along; otherwise metres."""
        n = len(rings[0])
        V = np.concatenate([np.asarray(r, float) for r in rings])
        t = tile or self.mats[mat].tile
        t = t if isinstance(t, tuple) else (t, t)
        around = np.zeros(n + 1)
        big = max(rings, key=lambda r: np.linalg.norm(np.diff(np.vstack([r, r[:1]]), axis=0), axis=1).sum())
        big = np.asarray(big)
        for i in range(n):
            around[i + 1] = around[i] + np.linalg.norm(big[(i + 1) % n] - big[i])
        along = [0]
        for a, b in zip(rings, rings[1:]):
            along.append(along[-1] + np.linalg.norm(np.mean(b, 0) - np.mean(a, 0)) + abs(np.linalg.norm(b[0] - np.mean(b, 0)) - np.linalg.norm(a[0] - np.mean(a, 0))) * .7)
        o = (self.rnd.random(), self.rnd.random())
        if uvrect:
            u0, v0, u1, v1 = uvrect
            U = u0 + (u1 - u0) * around / around[-1]
            Vv = v0 + (v1 - v0) * np.array(along) / max(along[-1], 1e-9)
        else:
            U, Vv = around / t[0] + o[0], np.array(along) / t[1] + o[1]
        F, UV, FC = [], [], []
        for j in range(len(rings) - 1):
            for i in range(n if closed else n - 1):
                k = (i + 1) % n
                F.append([j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i])
                UV.append([(U[i], Vv[j]), (U[i + 1], Vv[j]), (U[i + 1], Vv[j + 1]), (U[i], Vv[j + 1])])
                if cols:
                    FC.append(cols[j])
        for e, on in enumerate(caps):
            if on:
                idx = list(range(n)) if e else list(range(n))[::-1]
                f = [(len(rings) - 1) * n + i if e else i for i in idx]
                F.append(f)
                c = V[f].mean(0)
                UV.append([((V[q] - c)[0] / t[0], ((V[q] - c)[1] + (V[q] - c)[2]) / t[1]) for q in f])
                if cols:
                    FC.append(cols[-1 if e else 0])
        self.add(V, F, mat, uvs=UV, col=col, smooth=smooth, sway=sway, fcols=FC or None)

    def tube(self, pts, r, n, mat, col='#ffffff', closed=False, caps=True, tile=None, sway=None, cols=None):
        """Round bar along points. r may be a list."""
        P = [Vector(p) for p in pts]
        R = r if isinstance(r, (list, tuple, np.ndarray)) else [r] * len(P)
        rings, up = [], None
        for i, p in enumerate(P):
            a = P[(i - 1) % len(P)] if (i or closed) else p
            b = P[(i + 1) % len(P)] if (i < len(P) - 1 or closed) else p
            d = (b - a).normalized()
            if up is None:
                up = d.orthogonal().normalized()
            up = (up - d * up.dot(d)).normalized()
            s = d.cross(up)
            rings.append(np.array([p + (up * math.cos(q) + s * math.sin(q)) * R[i] for q in (k / n * math.tau for k in range(n))]))
        if closed:
            rings.append(rings[0])
        self.loft(rings, mat, col, caps=(caps and not closed, caps and not closed), tile=tile, sway=sway, cols=cols)

    def cyl(self, a, b, r, n, mat, col='#ffffff', r1=None, caps=True, tile=None):
        self.tube([a, b], [r, r if r1 is None else r1], n, mat, col, caps=caps, tile=tile)

    def lathe(self, prof, n, at, mat, col='#ffffff', caps=(True, True), axis='z', tile=None, cols=None, smooth=True):
        """prof: (radius, height) pairs."""
        rings = []
        for r, z in prof:
            pts = np.array([(math.cos(q) * r, math.sin(q) * r, z) for q in (k / n * math.tau for k in range(n))])
            if axis == 'x':
                pts = pts[:, [2, 0, 1]]
            elif axis == 'y':
                pts = pts[:, [1, 2, 0]]
            rings.append(pts + np.array(at))
        self.loft(rings, mat, col, caps=caps, tile=tile, cols=cols, smooth=smooth)

    def quad(self, a, b, c, d, mat, uv=None, col='#ffffff', nx=1, ny=1, off=None, bend=None):
        """Corners counter clockwise from lower left. uv = (u0, v0, u1, v1) or metres when omitted."""
        a, b, c, d = (np.array(q, float) for q in (a, b, c, d))
        t = self.mats[mat].tile
        if uv is None:
            o = off or (0, 0)
            uv = (o[0], o[1], o[0] + np.linalg.norm(b - a) / t[0], o[1] + np.linalg.norm(d - a) / t[1])
        V, UV = [], []
        for j in range(ny + 1):
            for i in range(nx + 1):
                u, v = i / nx, j / ny
                q = (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v
                V.append(q if bend is None else q + np.array(bend(u, v)))
                UV.append((uv[0] + (uv[2] - uv[0]) * u, uv[1] + (uv[3] - uv[1]) * v))
        F = [[j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i] for j in range(ny) for i in range(nx)]
        self.add(V, F, mat, uvs=[[UV[k] for k in f] for f in F], col=col, smooth=bend is not None)

    def prop(self, name, x=0, y=0, z=0, rz=0, s=1.0, col='#ffffff', piece=None, m=None):
        """Places a scanned prop; its colours come from the arena's prop atlas."""
        if name not in self.cache:
            d = np.load(f'{self.work}/props/{name}.npz')
            self.cache[name] = {k: d[k] for k in d.files}
        d = self.cache[name]
        M = m or (T(x, y, z) @ rot(0, 0, rz) @ Matrix.Scale(s, 4))
        for i in range(int(d['n'])):
            if piece is not None and i not in (piece if isinstance(piece, (list, tuple)) else [piece]):
                continue
            o = np.zeros(3) if piece is not None else d[f'o{i}']
            uv, mi, imgs = d[f'u{i}'].copy(), d[f'm{i}'], d[f'i{i}']
            uv -= np.floor(uv.mean(1, keepdims=True))
            uv = np.clip(uv, 0.004, .996)
            keep = np.ones(len(mi), bool)
            for j, im in enumerate(imgs):
                c = self.cells.get(os.path.basename(str(im)))
                if c is None:
                    # Clear glass has no colour map; without a cell it would show the whole atlas.
                    if str(im) and (mi == j).any():
                        print('KIT no atlas cell for', name, im)
                    keep &= mi != j
                    continue
                k = mi == j
                uv[k] = uv[k] * (c[2], c[3]) + (c[0], c[1])
            self.add(d[f'v{i}'] + o, d[f't{i}'][keep].tolist(), 'props', uvs=uv[keep], col=col, smooth=True, m=M)

    def person(self, model, x, y, z, rz=0, tint=None):
        """A 3D person from people3d.py standing or sitting at floor height z, facing the player when rz is 0."""
        self.people.append([model, round(x, 3), round(z, 3), round(-y, 3), round(math.radians(rz), 3), self.rnd.randrange(14) if tint is None else tint])

    def seat(self, x, y, z, stand=0):
        """One spectator card at floor height z."""
        self.seats += [round(x, 2), round(z, 2), round(-y, 2), stand]

    def halo(self, x, y, z, col, size, k=1.0):
        """Soft glow sprite around a light source; size is its radius in metres."""
        p = self.stack[-1] @ Vector((x, y, z))
        self.halos += [round(p.x, 2), round(p.z, 2), round(-p.y, 2), *(round(float(c * k), 3) for c in lin(col)), size]

    # ----- lights for the bake

    def area(self, at, to, size, power, col='#ffffff', sy=None, spread=180):
        l = bpy.data.lights.new('a', 'AREA')
        l.energy, l.color, l.size = power, lin(col), size
        l.spread = math.radians(spread)
        if sy:
            l.shape, l.size_y = 'RECTANGLE', sy
        self._place(l, at, to)

    def spot(self, at, to, angle, power, col='#ffffff', blend=.4, radius=.12):
        l = bpy.data.lights.new('s', 'SPOT')
        l.energy, l.color, l.spot_size, l.spot_blend, l.shadow_soft_size = power, lin(col), math.radians(angle), blend, radius
        self._place(l, at, to)

    def point(self, at, power, col='#ffffff', radius=.1):
        l = bpy.data.lights.new('p', 'POINT')
        l.energy, l.color, l.shadow_soft_size = power, lin(col), radius
        self._place(l, at, None)

    def sun(self, direction, power, col='#ffffff', angle=1.0):
        l = bpy.data.lights.new('sun', 'SUN')
        l.energy, l.color, l.angle = power, lin(col), math.radians(angle)
        self._place(l, (0, 0, 20), Vector((0, 0, 20)) + Vector(direction))

    def _place(self, l, at, to):
        o = bpy.data.objects.new(l.name, l)
        o.location = at
        if to is not None:
            o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.scene.collection.objects.link(o)
        self.lights.append(o)

    # ----- assembly

    def _bake_mat(self, m, lm):
        b = bpy.data.materials.new(m.name)
        b.use_nodes = True
        nt = b.node_tree
        nt.nodes.clear()
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        col = nt.nodes.new('ShaderNodeVertexColor')
        col.layer_name = 'Color'
        src = col.outputs['Color']
        t = None
        if m.tex:
            t = nt.nodes.new('ShaderNodeTexImage')
            t.image = bpy.data.images.load(f'{self.work}/tex/{m.tex}.png', check_existing=True)
            t.extension = 'EXTEND' if m.clamp else 'REPEAT'
            uv = nt.nodes.new('ShaderNodeUVMap')
            uv.uv_map = 'uv0'
            nt.links.new(uv.outputs[0], t.inputs[0])
            mix = nt.nodes.new('ShaderNodeMix')
            mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
            mix.inputs['Factor'].default_value = 1
            nt.links.new(t.outputs['Color'], mix.inputs['A'])
            nt.links.new(src, mix.inputs['B'])
            src = mix.outputs['Result']
        if m.kind == 'em':
            sh = nt.nodes.new('ShaderNodeEmission')
            sh.inputs['Strength'].default_value = m.glow
            nt.links.new(src, sh.inputs['Color'])
        else:
            sh = nt.nodes.new('ShaderNodeBsdfDiffuse')
            nt.links.new(src, sh.inputs['Color'])
        surf = sh.outputs[0]
        if m.alpha and t:
            tr, mx = nt.nodes.new('ShaderNodeBsdfTransparent'), nt.nodes.new('ShaderNodeMixShader')
            nt.links.new(t.outputs['Alpha'], mx.inputs[0])
            nt.links.new(tr.outputs[0], mx.inputs[1])
            nt.links.new(surf, mx.inputs[2])
            surf = mx.outputs[0]
        nt.links.new(surf, out.inputs[0])
        if lm:
            n = nt.nodes.new('ShaderNodeTexImage')
            n.image = lm
            n.select = True
            nt.nodes.active = n
        return b

    def _object(self, p, mats):
        V = np.concatenate(p.v)
        me = bpy.data.meshes.new(p.name)
        me.from_pydata(V.tolist(), [], p.f)
        used = sorted(set(p.m), key=list(self.mats).index)
        for n in used:
            me.materials.append(mats[n])
        me.polygons.foreach_set('material_index', [used.index(n) for n in p.m])
        me.polygons.foreach_set('use_smooth', p.s)
        uv = me.uv_layers.new(name='uv0')
        uv.data.foreach_set('uv', np.array([q for f in p.uv for q in f], float).ravel())
        c = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
        cols = np.concatenate([np.tile(np.append(k, 1), (len(f), 1)) for k, f in zip(p.col, p.f)])
        c.data.foreach_set('color', cols.ravel())
        sw = np.concatenate(p.sw)
        a = me.attributes.new('_pivot', 'FLOAT_VECTOR', 'POINT')
        a.data.foreach_set('vector', sw[:, :3].ravel())
        a = me.attributes.new('_sway', 'FLOAT2', 'POINT')
        a.data.foreach_set('vector', sw[:, 3:5].ravel())
        g = me.attributes.new('grp', 'INT', 'FACE')
        g.data.foreach_set('value', [GROUPS.index(p.grp)] * len(p.f))
        o = bpy.data.objects.new(p.name, me)
        bpy.context.scene.collection.objects.link(o)
        return o

    def bake(self, out, size=2048, samples=64, world='#000000', world_k=0.0, bounces=4, margin=.0016, expose=None):
        t0 = time.time()
        sc = bpy.context.scene
        w = bpy.data.worlds.new('w')
        w.use_nodes = True
        w.node_tree.nodes['Background'].inputs[0].default_value = (*lin(world), 1)
        w.node_tree.nodes['Background'].inputs[1].default_value = world_k
        sc.world = w
        lm = bpy.data.images.new('lm', size, size, float_buffer=True)
        lm.colorspace_settings.name = 'Non-Color'
        mats = {n: self._bake_mat(m, lm if m.kind == 'lm' else None) for n, m in self.mats.items()}
        lit, emit = [], []
        for p in self.parts.values():
            if not p.f:
                continue
            o = self._object(p, mats)
            (emit if p.grp == 'emit' else lit).append(o)
            if p.grp != 'emit':
                self._unwrap(o, p.weight)
        ob = self._join(lit, 'lit')
        print('KIT', self.arena, 'faces', len(ob.data.polygons), 'verts', len(ob.data.vertices), f'unwrapped {time.time() - t0:.0f}s', flush=True)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.pack_islands(udim_source='CLOSEST_UDIM', rotate=True, rotate_method='AXIS_ALIGNED', scale=True, margin_method='FRACTION', margin=margin, shape_method='AABB')
        bpy.ops.object.mode_set(mode='OBJECT')
        print(f'KIT packed {time.time() - t0:.0f}s', flush=True)
        for o in emit:
            o.visible_shadow = False
        sc.render.engine = 'CYCLES'
        sc.cycles.device = 'CPU'
        sc.cycles.samples = samples
        sc.cycles.max_bounces = bounces
        sc.cycles.diffuse_bounces = bounces
        sc.cycles.sample_clamp_indirect = 4
        sc.render.threads_mode, sc.render.threads = 'FIXED', 3
        sc.render.bake.margin_type = 'EXTEND'
        ob.data.uv_layers.active = ob.data.uv_layers['lm']
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        if os.environ.get('NOBAKE'):
            px = np.ones((size, size, 4), 'f')
        else:
            bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=5, use_clear=True)
            print(f'KIT baked {time.time() - t0:.0f}s', flush=True)
            px = self._denoise(lm, size)
            if expose:
                px[..., :3] *= expose / self._canvas_light(ob, px, size)
        self._export(ob, emit, px, size, out)
        print(f'KIT done {time.time() - t0:.0f}s', flush=True)

    def _unwrap(self, o, weight):
        me = o.data
        me.uv_layers.new(name='lm')
        me.uv_layers.active = me.uv_layers['lm']
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0, area_weight=0, scale_to_bounds=False)
        bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.average_islands_scale()
        bpy.ops.object.mode_set(mode='OBJECT')
        # Bring every part to the same texels per metre, then apply its weight.
        n = len(me.loops)
        uv = np.empty(n * 2)
        me.uv_layers['lm'].data.foreach_get('uv', uv)
        uv = uv.reshape(-1, 2)
        area = np.empty(len(me.polygons))
        me.polygons.foreach_get('area', area)
        ua = 0.0
        for p in me.polygons:
            q = uv[p.loop_start:p.loop_start + p.loop_total]
            x, y = q[:, 0], q[:, 1]
            ua += abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2
        k = math.sqrt(area.sum() / max(ua, 1e-12)) * weight * .01
        me.uv_layers['lm'].data.foreach_set('uv', (uv * k).ravel())

    def _join(self, obs, name):
        bpy.ops.object.select_all(action='DESELECT')
        for o in obs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        if len(obs) > 1:
            bpy.ops.object.join()
        o = bpy.context.view_layer.objects.active
        o.name = name
        o.data.uv_layers.active = o.data.uv_layers['lm']
        return o

    def _canvas_light(self, ob, px, size):
        """Mean light on the middle of the ring; arenas are exposed so that it hits a set value."""
        uv, vals = ob.data.uv_layers['lm'].data, []
        for p in ob.data.polygons:
            c = p.center
            if abs(c.z) < .001 and math.hypot(c.x, c.y) < 2.4:
                q = np.mean([uv[l].uv[:] for l in p.loop_indices], 0)
                vals.append(px[min(size - 1, int(q[1] * size)), min(size - 1, int(q[0] * size)), :3].mean())
        print('KIT canvas light', round(float(np.mean(vals)), 3))
        return float(np.mean(vals))

    def _denoise(self, im, size):
        sc = bpy.data.scenes.new('dn')
        sc.render.resolution_x = sc.render.resolution_y = size
        sc.render.resolution_percentage = 100
        sc.render.threads_mode, sc.render.threads = 'FIXED', 3
        sc.use_nodes = True
        nt = sc.node_tree
        nt.nodes.clear()
        a, d, c = nt.nodes.new('CompositorNodeImage'), nt.nodes.new('CompositorNodeDenoise'), nt.nodes.new('CompositorNodeComposite')
        a.image = im
        im.pack()
        d.use_hdr = True
        nt.links.new(a.outputs[0], d.inputs[0])
        nt.links.new(d.outputs[0], c.inputs[0])
        cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
        sc.collection.objects.link(cam)
        sc.camera = cam
        f = f'{self.work}/lm_{self.arena}.exr'
        sc.render.image_settings.file_format = 'OPEN_EXR'
        sc.render.image_settings.color_depth = '32'
        sc.render.filepath = f
        bpy.ops.render.render(write_still=True, scene='dn')
        r = bpy.data.images.load(f)
        r.colorspace_settings.name = 'Non-Color'
        px = np.empty(size * size * 4, 'f')
        r.pixels.foreach_get(px)
        return px.reshape(size, size, 4)

    def _export(self, ob, emit, px, size, out):
        rgb = np.maximum(px[..., :3], 0)
        lit = rgb[rgb.max(2) > 1e-4]
        scale = float(np.clip(np.percentile(lit.max(1), 99.7) if len(lit) else 1, .2, 16))
        v = np.clip(rgb / scale, 0, 1)
        v = np.where(v <= .0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - .055)
        # Half a step of noise hides banding in dark gradients.
        v = np.clip(v + np.random.default_rng(1).uniform(-.5, .5, v.shape[:2] + (1,)) / 255, 0, 1)
        im = bpy.data.images.new('lightmap', size, size, float_buffer=False)
        im.pixels.foreach_set(np.concatenate([v, np.ones(v.shape[:2] + (1,))], 2).astype('f').ravel())
        im.filepath_raw = f'{self.work}/lm_{self.arena}.png'
        im.file_format = 'PNG'
        im.save()
        print('KIT lightmap scale', round(scale, 3), 'median', np.median(lit, 0).round(3) if len(lit) else '')
        final = {}
        for n, m in self.mats.items():
            b = bpy.data.materials.new('x')
            b.use_nodes = True
            nt = b.node_tree
            p = nt.nodes['Principled BSDF']
            if m.tex:
                t = nt.nodes.new('ShaderNodeTexImage')
                src = bpy.data.images.load(f'{self.work}/tex/{m.tex}.png', check_existing=True)
                if m.size and max(src.size) > m.size:
                    k = m.size / max(src.size)
                    src.scale(max(1, int(src.size[0] * k)), max(1, int(src.size[1] * k)))
                t.image = src
                t.extension = 'EXTEND' if m.clamp else 'REPEAT'
                u = nt.nodes.new('ShaderNodeUVMap')
                u.uv_map = 'uv0'
                nt.links.new(u.outputs[0], t.inputs[0])
                nt.links.new(t.outputs[0], p.inputs['Base Color'])
                if m.alpha:
                    nt.links.new(t.outputs[1], p.inputs['Alpha'])
            if m.kind == 'lm':
                e = nt.nodes.new('ShaderNodeTexImage')
                e.image = im
                u = nt.nodes.new('ShaderNodeUVMap')
                u.uv_map = 'lm'
                nt.links.new(u.outputs[0], e.inputs[0])
                nt.links.new(e.outputs[0], p.inputs['Emission Color'])
                p.inputs['Emission Strength'].default_value = 1
                b['lm'] = scale
            else:
                b['k'] = m.k
            b.name = n
            final[n] = b
        for old in [m for m in bpy.data.materials if m not in final.values()]:
            old.name = '_' + old.name
        for n, b in final.items():
            b.name = n
        names = [s.material.name.lstrip('_').split('.')[0] for s in ob.material_slots]
        objs = []
        for gi, g in enumerate(GROUPS[:-1]):
            me = ob.data.copy()
            bm = bmesh.new()
            bm.from_mesh(me)
            lay = bm.faces.layers.int['grp']
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[lay] != gi], context='FACES')
            n = len(bm.faces)
            bm.to_mesh(me)
            bm.free()
            if not n:
                continue
            o = bpy.data.objects.new(g, me)
            objs.append((o, g, names))
        for i, e in enumerate(emit):
            objs.append((e, 'emit' if i == 0 else f'emit_{i}', [s.material.name.lstrip('_').split('.')[0] for s in e.material_slots]))
        bpy.ops.object.select_all(action='DESELECT')
        for o, g, nm in objs:
            me = o.data
            for i, n in enumerate(nm):
                me.materials[i] = final[n]
            for a in ('grp',) + (() if g in ('sway', 'rope') else ('_pivot', '_sway')):
                if a in me.attributes:
                    me.attributes.remove(me.attributes[a])
            if g.startswith('emit') and 'lm' in me.uv_layers:
                me.uv_layers.remove(me.uv_layers['lm'])
            me.uv_layers.active = me.uv_layers[0]
            me.uv_layers[0].active_render = True
            me.color_attributes.active_color = me.color_attributes['Color']
            me.color_attributes.render_color_index = me.color_attributes.find('Color')
            if o.name not in bpy.context.scene.collection.objects:
                bpy.context.scene.collection.objects.link(o)
            o.name = g
            o.select_set(True)
        objs[0][0]['people'] = json.dumps(self.people)
        if self.seats:
            objs[0][0]['crowd'] = [float(v) for v in self.seats]
        if self.halos:
            objs[0][0]['halos'] = [float(v) for v in self.halos]
        bpy.context.view_layer.objects.active = objs[0][0]
        os.makedirs(os.path.dirname(out), exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_image_format='WEBP', export_image_quality=86,
                                  export_normals=False, export_tangents=False, export_attributes=True, export_vertex_color='ACTIVE',
                                  export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True, export_extras=True,
                                  export_animations=False, export_yup=True, export_apply=False)
        tris = sum(len(p.vertices) - 2 for o, _, _ in objs for p in o.data.polygons)
        draws = sum(len({p.material_index for p in o.data.polygons}) for o, _, _ in objs)
        print('KIT', self.arena, 'triangles', tris, 'draws', draws, 'bytes', os.path.getsize(out), flush=True)
