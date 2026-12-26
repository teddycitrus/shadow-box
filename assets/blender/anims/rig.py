"""The fighter skeleton, read from the base GLB: rest pose, forward kinematics, skinning and the
body solver that turns a small set of controls (hips, chest, head, hands, feet) into bone rotations.

World axes are glTF's: y up, the fighter faces +z, +x is the fighter's own left.
A bone's "delta" D is its world rotation relative to rest, so D is the identity in the rest pose."""
import json
import struct
import numpy as np
import quat as Q

SPINE = ['spine_01', 'spine_02', 'spine_03']
BONES = ['Root', 'pelvis', *SPINE, 'neck_01', 'head',
         'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l',
         'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r',
         'thigh_l', 'calf_l', 'foot_l', 'ball_l',
         'thigh_r', 'calf_r', 'foot_r', 'ball_r']
B = {n: i for i, n in enumerate(BONES)}

CT = {5120: 'i1', 5121: 'u1', 5122: 'i2', 5123: 'u2', 5125: 'u4', 5126: 'f4'}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read_glb(path):
    raw = open(path, 'rb').read()
    n = struct.unpack('<I', raw[12:16])[0]
    j = json.loads(raw[20:20 + n])
    blob = raw[20 + n + 8:]

    def acc(i):
        a = j['accessors'][i]
        v = j['bufferViews'][a['bufferView']]
        dt = np.dtype('<' + CT[a['componentType']])
        nc = NC[a['type']]
        off = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = v.get('byteStride', dt.itemsize * nc)
        if stride == dt.itemsize * nc:
            arr = np.frombuffer(blob, dt, a['count'] * nc, off).reshape(a['count'], nc)
        else:
            arr = np.stack([np.frombuffer(blob, dt, nc, off + k * stride) for k in range(a['count'])])
        if a.get('normalized'):
            arr = arr / {1: 255 if dt.kind == 'u' else 127, 2: 65535 if dt.kind == 'u' else 32767}[dt.itemsize]
        return arr
    return j, acc


class Rig:
    def __init__(self, path):
        if path.endswith('.npz'):
            z = np.load(path)
            self.parent, self.t, self.r, self.ibm = z['parent'], z['t'], z['r'], z['ibm']
            self.parts = [{'name': str(n), 'v': z[f'v{i}'].astype(float), 'j': z[f'j{i}'].astype(int), 'w': z[f'w{i}'].astype(float) / 255, 'f': z[f'f{i}'].astype(int)}
                          for i, n in enumerate(z['names'])]
            for p in self.parts:
                p['w'] /= p['w'].sum(1, keepdims=True)
        else:
            self._load(path)
        self.P0, self.R0 = self.fk(self.r[None], self.t[None, B['pelvis']])
        self.P0, self.R0 = self.P0[0], self.R0[0]
        self._limbs()
        self._hands()

    def save(self, path):
        """Skeleton and review mesh in one small file, so the clips can be rebuilt without the character sources."""
        d = dict(parent=self.parent, t=self.t, r=self.r, ibm=self.ibm, names=np.array([p['name'] for p in self.parts]))
        for i, p in enumerate(self.parts):
            d.update({f'v{i}': p['v'].astype('f4'), f'j{i}': p['j'].astype('u1'), f'w{i}': np.round(p['w'] * 255).astype('u1'), f'f{i}': p['f'].astype('u2')})
        np.savez_compressed(path, **d)

    def _load(self, path):
        j, acc = read_glb(path)
        nodes = j['nodes']
        parent = {c: i for i, x in enumerate(nodes) for c in x.get('children', [])}
        byname = {x.get('name'): i for i, x in enumerate(nodes)}
        self.parent = np.full(len(BONES), -1)
        self.t = np.zeros((len(BONES), 3))
        self.r = Q.identity(len(BONES))
        for n, i in B.items():
            x = nodes[byname[n]]
            self.t[i] = x.get('translation', [0, 0, 0])
            self.r[i] = x.get('rotation', [0, 0, 0, 1])
            p = parent.get(byname[n])
            pn = nodes[p].get('name') if p is not None else None
            if pn in B:
                self.parent[i] = B[pn]
        self.r = Q.norm(self.r)
        self._mesh(j, acc, nodes)

    # ---- kinematics -------------------------------------------------
    def fk(self, local, pelvis_t, root_t=None, root_r=None):
        """local (n, bones, 4), pelvis_t (n, 3) in the Root's space. Returns world positions and rotations."""
        n = len(local)
        P = np.zeros((n, len(BONES), 3))
        R = Q.identity(n, len(BONES))
        for i in range(len(BONES)):
            p = self.parent[i]
            t = pelvis_t if i == B['pelvis'] else np.broadcast_to(self.t[i], (n, 3))
            if p < 0:
                P[:, i], R[:, i] = t, local[:, i]
            else:
                P[:, i] = P[:, p] + Q.rot(R[:, p], t)
                R[:, i] = Q.mul(R[:, p], local[:, i])
        return P, R

    def to_local(self, R):
        """World rotations (n, bones, 4) to parent-relative ones."""
        L = R.copy()
        for i in range(len(BONES)):
            p = self.parent[i]
            if p >= 0:
                L[:, i] = Q.mul(Q.inv(R[:, p]), R[:, i])
        return Q.norm(L)

    def _mesh(self, j, acc, nodes):
        self.parts = []
        if not j.get('skins'):
            return
        skin = j['skins'][0]
        order = [B.get(nodes[i].get('name'), 0) for i in skin['joints']]
        ibm = acc(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        inv = np.tile(np.eye(4), (len(BONES), 1, 1))
        for k, b in enumerate(order):
            inv[b] = ibm[k]
        self.ibm = inv
        for x in nodes:
            if 'mesh' not in x or 'skin' not in x:
                continue
            for prim in j['meshes'][x['mesh']]['primitives']:
                a = prim['attributes']
                self.parts.append({
                    'name': x['name'], 'v': acc(a['POSITION']).astype(float),
                    'j': np.array(order)[acc(a['JOINTS_0']).astype(int)], 'w': acc(a['WEIGHTS_0']).astype(float),
                    'f': acc(prim['indices']).reshape(-1, 3).astype(int),
                })

    def skin(self, P, R, part):
        """Skins one part for a single frame of world bone transforms."""
        M = np.tile(np.eye(4), (len(BONES), 1, 1))
        M[:, :3, :3] = Q.mat(R)
        M[:, :3, 3] = P
        M = M @ self.ibm
        vh = np.concatenate([part['v'], np.ones((len(part['v']), 1))], 1)
        m = np.einsum('vk,vkab->vab', part['w'], M[part['j']])
        return np.einsum('vab,vb->va', m, vh)[:, :3]

    # ---- limbs ------------------------------------------------------
    def _limbs(self):
        P, R = self.P0, self.R0
        self.hipc = (P[B['thigh_l']] + P[B['thigh_r']]) / 2
        self.hip_off = P[B['pelvis']] - self.hipc
        self.limb = {}
        for s, sx in (('l', 1), ('r', -1)):
            sh, el, wr = (P[B[n + s]] for n in ('upperarm_', 'lowerarm_', 'hand_'))
            u, f = Q.norm(el - sh), Q.norm(wr - el)
            # The hinge points out of the plane so that the forearm folds toward the front.
            h = Q.norm(Q.cross(u, f))
            hd = Q.rot(R[B['hand_' + s]], np.array([0, 1.0, 0]))
            self.limb['arm_' + s] = dict(a=np.linalg.norm(el - sh), b=np.linalg.norm(wr - el),
                                         F0=self._frame(u, h), F1=self._frame(f, h), hand=hd)
            hp, kn, an = (P[B[n + s]] for n in ('thigh_', 'calf_', 'foot_'))
            u, f = Q.norm(kn - hp), Q.norm(an - kn)
            h = Q.norm(Q.cross(np.array([0, 0, 1.0]), -Q.norm(an - hp)))
            self.limb['leg_' + s] = dict(a=np.linalg.norm(kn - hp), b=np.linalg.norm(an - kn),
                                         F0=self._frame(u, h), F1=self._frame(f, h))
        self.ankle_h = P[B['foot_l']][1]
        self.ball_h = P[B['ball_l']][1]

    @staticmethod
    def _frame(d, h):
        h = Q.norm(h - d * np.sum(h * d, -1, keepdims=True))
        return Q.basis(h, d, Q.cross(h, d))

    def _hands(self):
        # Glove frame: z along the fist, y toward the thumb side.
        P = self.P0
        for s, sx in (('l', 1), ('r', -1)):
            g = next((p for p in self.parts if p['name'] == 'Glove_' + s), None)
            w = P[B['hand_' + s]]
            z = Q.norm(g['v'].mean(0) - w) if g else self.limb['arm_' + s]['hand']
            H = Q.look(z, np.array([-0.505 * sx, 0.55, 0.66]))
            self.limb['arm_' + s]['H0'] = H
            if g:
                ext = Q.rot(Q.inv(H), g['v'] - w)
                self.limb['arm_' + s]['glove'] = float(ext[:, 2].max())
        self.fist = 0.1  # wrist to the middle of the fist

    # ---- body solver ------------------------------------------------
    def torso(self, c):
        """World positions of both shoulders and the head joint for the torso controls alone."""
        n = len(c['pel'])
        bb = lambda x: np.broadcast_to(x, (n, 3))
        p = c['pel'] + Q.rot(c['pelR'], bb(self.hip_off))
        dv = Q.log(Q.mul(Q.inv(c['pelR']), c['chestR']))
        q = Q.mul(c['pelR'], self.R0[B['pelvis']])
        for k, name in zip((0.28, 0.62, 1.0), SPINE):
            p = p + Q.rot(q, bb(self.t[B[name]]))
            q = Q.mul(Q.mul(c['pelR'], Q.exp(dv * k)), self.R0[B[name]])
        out = {}
        nk = p + Q.rot(q, bb(self.t[B['neck_01']]))
        qn = Q.mul(Q.slerp(c['chestR'], c['headR'], 0.5), self.R0[B['neck_01']])
        out['head'] = nk + Q.rot(qn, bb(self.t[B['head']]))
        for s, sx in (('l', 1), ('r', -1)):
            cp = p + Q.rot(q, bb(self.t[B['clavicle_' + s]]))
            cq = Q.mul(Q.axis('y', -sx * c['clav_' + s][:, 0]), Q.axis('z', sx * c['clav_' + s][:, 1]))
            cr = Q.mul(Q.mul(c['chestR'], cq), self.R0[B['clavicle_' + s]])
            out[s] = cp + Q.rot(cr, bb(self.t[B['upperarm_' + s]]))
        return out

    def solve(self, c):
        """Controls to world rotations. c is a dict of arrays over n frames:
        pel (hip centre), pelR, chestR, headR (world deltas); per side s: clav_s (protract, raise; degrees),
        hand_s (wrist), sw_s (elbow swivel, 0 down, + out), roll_s (0 thumb up, 90 palm down, -90 palm in),
        flex_s, dev_s (wrist bend); foot_s (ankle), footR_s (world delta), toe_s (degrees), knee_s (swivel, + out)."""
        n = len(c['pel'])
        R = np.broadcast_to(self.R0, (n, len(BONES), 4)).copy()
        P = np.zeros((n, len(BONES), 3))
        bb = lambda x: np.broadcast_to(x, (n, 3))
        P[:, B['pelvis']] = c['pel'] + Q.rot(c['pelR'], bb(self.hip_off))
        R[:, B['pelvis']] = Q.mul(c['pelR'], self.R0[B['pelvis']])
        D = {'pelvis': c['pelR']}
        dv = Q.log(Q.mul(Q.inv(c['pelR']), c['chestR']))
        for k, name in zip((0.28, 0.62, 1.0), SPINE):
            D[name] = Q.mul(c['pelR'], Q.exp(dv * k))
        D['neck_01'] = Q.slerp(c['chestR'], c['headR'], 0.5)
        D['head'] = c['headR']

        def place(name):
            i = B[name]
            p = self.parent[i]
            P[:, i] = P[:, p] + Q.rot(R[:, p], bb(self.t[i]))

        for name in (*SPINE, 'neck_01', 'head'):
            place(name)
            R[:, B[name]] = Q.mul(D[name], self.R0[B[name]])
        reach = {}
        for s, sx in (('l', 1), ('r', -1)):
            L = self.limb['arm_' + s]
            C = c['chestR']
            cl = np.radians(c['clav_' + s])
            q = Q.mul(Q.axis('y', -sx * c['clav_' + s][:, 0]), Q.axis('z', sx * c['clav_' + s][:, 1]))
            place('clavicle_' + s)
            R[:, B['clavicle_' + s]] = Q.mul(Q.mul(C, q), self.R0[B['clavicle_' + s]])
            place('upperarm_' + s)
            sh = P[:, B['upperarm_' + s]]
            v = c['hand_' + s] - sh
            dist = np.linalg.norm(v, axis=1)
            reach['arm_' + s] = dist / (L['a'] + L['b'])
            d = v / np.maximum(dist, 1e-6)[:, None]
            dl = np.clip(dist, 0.137, (L['a'] + L['b']) * 0.9985)     # the elbow folds to 150 degrees
            pole = Q.rot(Q.axis_n(d, sx * c['sw_' + s]), self.elbow_ref(C, d, sx))
            ca = (L['a'] ** 2 + dl ** 2 - L['b'] ** 2) / (2 * L['a'] * dl)
            sa = np.sqrt(np.clip(1 - ca ** 2, 0, 1))
            el = sh + (d * ca[:, None] + pole * sa[:, None]) * L['a']
            wr = sh + d * dl[:, None]
            u, f = Q.norm(el - sh), Q.norm(wr - el)
            h = Q.norm(Q.cross(pole, d))   # hinge: elbow side to hand side
            R[:, B['upperarm_' + s]] = Q.mul(Q.mul(self._frame(u, h), Q.inv(L['F0'])), self.R0[B['upperarm_' + s]])
            P[:, B['lowerarm_' + s]] = el
            Df = Q.mul(self._frame(f, h), Q.inv(L['F1']))
            P[:, B['hand_' + s]] = wr
            H = self.hand_frame(C, f, c['roll_' + s], c['flex_' + s], c['dev_' + s], sx)
            Dh = Q.mul(H, Q.inv(L['H0']))
            # Half of the forearm's twist goes into the forearm bone, the rest into the wrist under the glove.
            rel = Q.mul(Dh, Q.inv(Df))
            tw = 2 * np.arctan2(np.sum(rel[:, :3] * f, 1), rel[:, 3])
            tw = np.unwrap((tw + np.pi) % (2 * np.pi) - np.pi)
            tw -= 2 * np.pi * np.round(np.median(tw) / (2 * np.pi))
            reach['twist_' + s] = np.degrees(tw)
            Df = Q.mul(Q.axis_n(f, np.clip(np.degrees(tw) * 0.5, -70, 70)), Df)
            R[:, B['lowerarm_' + s]] = Q.mul(Df, self.R0[B['lowerarm_' + s]])
            R[:, B['hand_' + s]] = Q.mul(Dh, self.R0[B['hand_' + s]])

            L = self.limb['leg_' + s]
            place('thigh_' + s)
            hp = P[:, B['thigh_' + s]]
            v = c['foot_' + s] - hp
            dist = np.linalg.norm(v, axis=1)
            reach['leg_' + s] = dist / (L['a'] + L['b'])
            d = v / np.maximum(dist, 1e-6)[:, None]
            dl = np.clip(dist, 0.2, (L['a'] + L['b']) * 0.9985)
            fw = Q.rot(c['footR_' + s], bb(np.array([0.12 * sx, 0.35, 1.0])))
            fw = Q.norm(fw - d * np.sum(fw * d, 1, keepdims=True))
            pole = Q.rot(Q.axis_n(d, -sx * c['knee_' + s]), fw)
            ca = (L['a'] ** 2 + dl ** 2 - L['b'] ** 2) / (2 * L['a'] * dl)
            sa = np.sqrt(np.clip(1 - ca ** 2, 0, 1))
            kn = hp + (d * ca[:, None] + pole * sa[:, None]) * L['a']
            an = hp + d * dl[:, None]
            h = Q.norm(Q.cross(d, pole))
            R[:, B['thigh_' + s]] = Q.mul(Q.mul(self._frame(Q.norm(kn - hp), h), Q.inv(L['F0'])), self.R0[B['thigh_' + s]])
            R[:, B['calf_' + s]] = Q.mul(Q.mul(self._frame(Q.norm(an - kn), h), Q.inv(L['F1'])), self.R0[B['calf_' + s]])
            P[:, B['calf_' + s]] = kn
            P[:, B['foot_' + s]] = an
            R[:, B['foot_' + s]] = Q.mul(c['footR_' + s], self.R0[B['foot_' + s]])
            place('ball_' + s)
            R[:, B['ball_' + s]] = Q.mul(Q.mul(c['footR_' + s], Q.axis('x', -c['toe_' + s])), self.R0[B['ball_' + s]])
        self.info = reach
        return P, R

    @staticmethod
    def elbow_ref(C, d, sx):
        """Where the elbow hangs for a hand in direction d: down for a hand in front, back for a hanging arm,
        forward for a raised one. Only a hand straight behind the back is ambiguous."""
        n = len(d)
        z = np.broadcast_to(np.array([0, 0, 1.0]), (n, 3))
        k = Q.norm(np.array([0.18 * sx, -1.0, 0]))
        return Q.rot(Q.mul(C, Q.between(z, Q.rot(Q.inv(C), d))), np.broadcast_to(k, (n, 3)))

    @staticmethod
    def hand_frame(C, f, roll, flex, dev, sx):
        n = len(f)
        z = np.broadcast_to(np.array([0, 0, 1.0]), (n, 3))
        H = Q.mul(C, Q.between(z, Q.rot(Q.inv(C), f)))
        H = Q.mul(H, Q.axis('z', sx * roll))
        return Q.mul(Q.mul(H, Q.axis('y', -sx * flex)), Q.axis('x', dev))

    def finish(self, P, R):
        """World pose to what a clip stores: local rotations and the pelvis translation in Root space."""
        L = self.to_local(R)
        L[:, B['Root']] = self.r[B['Root']]
        root = np.broadcast_to(self.R0[B['Root']], (len(P), 4))
        # Re-derive the pelvis against the fixed Root.
        L[:, B['pelvis']] = Q.mul(Q.inv(root), R[:, B['pelvis']])
        t = Q.rot(Q.inv(root), P[:, B['pelvis']] - self.P0[B['Root']])
        return Q.norm(L), t
