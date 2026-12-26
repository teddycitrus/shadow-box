"""Reads the cgspeed BVH conversion of the CMU motion capture database into metres, y up, facing +z at rest."""
import numpy as np
import quat as Q

UNIT = 0.0254 / 0.45  # the database stores inches scaled by 0.45


class Bvh:
    def __init__(self, path):
        names, parents, offsets, order = [], [], [], []
        stack, end = [], False
        with open(path) as f:
            for line in f:
                w = line.split()
                if not w:
                    continue
                if w[0] in ('ROOT', 'JOINT'):
                    names.append(w[1])
                    parents.append(stack[-1] if stack else -1)
                    offsets.append([0, 0, 0])
                    stack.append(len(names) - 1)
                elif w[0] == 'End':
                    names.append(names[stack[-1]] + '_end')
                    parents.append(stack[-1])
                    offsets.append([0, 0, 0])
                    stack.append(len(names) - 1)
                    end = True
                elif w[0] == 'OFFSET':
                    offsets[stack[-1]] = [float(x) for x in w[1:4]]
                elif w[0] == 'CHANNELS':
                    order.append((stack[-1], w[2:]))
                elif w[0] == '}':
                    stack.pop()
                elif w[0] == 'Frame':
                    self.dt = float(w[2])
                    break
            data = np.loadtxt(f)
        self.names, self.parents = names, parents
        self.offsets = np.array(offsets) * UNIT
        n = len(data)
        self.local = Q.identity(n, len(names))
        self.root = None
        c = 0
        for j, ch in order:
            q = Q.identity(n)
            pos = np.zeros((n, 3))
            for k, name in enumerate(ch):
                col = data[:, c + k]
                if name.endswith('position'):
                    pos[:, 'XYZ'.index(name[0])] = col
                else:
                    q = Q.mul(q, Q.axis(name[0].lower(), col))
            c += len(ch)
            self.local[:, j] = q
            if parents[j] < 0:
                self.root = pos * UNIT
        # Frame 0 is a synthetic T pose.
        self.local, self.root = self.local[1:], self.root[1:]
        self.fps = 1 / self.dt

    def fk(self):
        n = len(self.root)
        pos = np.zeros((n, len(self.names), 3))
        rot = Q.identity(n, len(self.names))
        for j, p in enumerate(self.parents):
            if p < 0:
                pos[:, j] = self.root + self.offsets[j]
                rot[:, j] = self.local[:, j]
            else:
                pos[:, j] = pos[:, p] + Q.rot(rot[:, p], np.broadcast_to(self.offsets[j], (n, 3)))
                rot[:, j] = Q.mul(rot[:, p], self.local[:, j])
        return pos, rot

    def idx(self, name):
        return self.names.index(name)
