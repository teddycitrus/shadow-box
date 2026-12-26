"""Vectorised quaternion helpers. Quaternions are (x, y, z, w) arrays of shape (..., 4), as in glTF."""
import numpy as np


def norm(v):
    return v / np.maximum(np.sqrt(np.sum(v * v, -1, keepdims=True)), 1e-12)


def identity(*shape):
    q = np.zeros((*shape, 4))
    q[..., 3] = 1
    return q


def _join(*c):
    c = np.broadcast_arrays(*c)
    out = np.empty((*c[0].shape, len(c)))
    for i, x in enumerate(c):
        out[..., i] = x
    return out


def cross(a, b):
    ax, ay, az = a[..., 0], a[..., 1], a[..., 2]
    bx, by, bz = b[..., 0], b[..., 1], b[..., 2]
    return _join(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx)


def mul(a, b):
    ax, ay, az, aw = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    bx, by, bz, bw = b[..., 0], b[..., 1], b[..., 2], b[..., 3]
    return _join(aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                 aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz)


def inv(q):
    return q * np.array([-1, -1, -1, 1.0])


def rot(q, v):
    """Rotates vectors v by quaternions q."""
    u = q[..., :3]
    t = 2 * cross(u, v)
    return v + q[..., 3:4] * t + cross(u, t)


def axis(ax, deg):
    """Rotation of deg degrees about an axis ('x', 'y', 'z' or a vector)."""
    if isinstance(ax, str):
        ax = {'x': (1, 0, 0), 'y': (0, 1, 0), 'z': (0, 0, 1)}[ax]
    ax = norm(np.asarray(ax, float))
    h = np.radians(np.asarray(deg, float)) / 2
    return np.concatenate([ax * np.sin(h)[..., None], np.cos(h)[..., None]], -1)


def ypr(yaw, pitch, roll):
    """yaw about y (+ turns left), then pitch about x (+ leans forward), then roll about z (+ tips to the right)."""
    return mul(mul(axis('y', yaw), axis('x', pitch)), axis('z', roll))


def to_ypr(q):
    """Inverse of ypr, degrees."""
    m = mat(q)
    pitch = np.degrees(np.arcsin(np.clip(-m[..., 1, 2], -1, 1)))
    yaw = np.degrees(np.arctan2(m[..., 0, 2], m[..., 2, 2]))
    roll = np.degrees(np.arctan2(m[..., 1, 0], m[..., 1, 1]))
    return np.stack([yaw, pitch, roll], -1)


def mat(q):
    x, y, z, w = np.moveaxis(q, -1, 0)
    return np.stack([
        np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], -1),
        np.stack([2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], -1),
        np.stack([2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1),
    ], -2)


def from_mat(m):
    m = np.asarray(m, float)
    t = np.stack([
        1 + m[..., 0, 0] - m[..., 1, 1] - m[..., 2, 2],
        1 - m[..., 0, 0] + m[..., 1, 1] - m[..., 2, 2],
        1 - m[..., 0, 0] - m[..., 1, 1] + m[..., 2, 2],
        1 + m[..., 0, 0] + m[..., 1, 1] + m[..., 2, 2],
    ], -1)
    k = np.argmax(t, -1)
    a = m[..., 2, 1] - m[..., 1, 2]
    b = m[..., 0, 2] - m[..., 2, 0]
    c = m[..., 1, 0] - m[..., 0, 1]
    d = m[..., 1, 0] + m[..., 0, 1]
    e = m[..., 0, 2] + m[..., 2, 0]
    f = m[..., 2, 1] + m[..., 1, 2]
    cand = np.stack([
        np.stack([t[..., 0], d, e, a], -1),
        np.stack([d, t[..., 1], f, b], -1),
        np.stack([e, f, t[..., 2], c], -1),
        np.stack([a, b, c, t[..., 3]], -1),
    ], -2)
    return norm(np.take_along_axis(cand, k[..., None, None], -2)[..., 0, :])


def basis(xa, ya, za):
    return from_mat(np.stack([xa, ya, za], -1))


def look(fwd, up):
    """Frame whose +z is fwd and whose +y is as close to up as possible."""
    z = norm(np.asarray(fwd, float))
    x = norm(cross(np.asarray(up, float), z))
    return basis(x, cross(z, x), z)


def between(a, b):
    """Shortest rotation taking direction a to direction b."""
    a, b = norm(a), norm(b)
    d = np.sum(a * b, -1, keepdims=True)
    q = np.concatenate([cross(a, b), 1 + d], -1)
    flip = d[..., 0] < -0.99999
    if np.any(flip):
        q = np.where(flip[..., None], np.array([0, 1.0, 0, 0]), q)
    return norm(q)


def cont(q):
    """Flips signs along axis 0 so consecutive quaternions stay in one hemisphere."""
    q = q.copy()
    for i in range(1, len(q)):
        s = np.where(np.sum(q[i] * q[i - 1], -1, keepdims=True) < 0, -1, 1)
        q[i] = q[i] * s
    return q


def slerp(a, b, t):
    t = np.asarray(t, float)
    if t.ndim < a.ndim:
        t = t[..., None] if t.ndim else np.full((*np.broadcast_shapes(a.shape, b.shape)[:-1], 1), float(t))
    d = np.sum(a * b, -1, keepdims=True)
    b = np.where(d < 0, -b, b)
    d = np.clip(np.abs(d), 0, 1)
    th = np.arccos(d)
    s = np.sin(th)
    small = s < 1e-5
    s = np.where(small, 1, s)
    wa = np.where(small, 1 - t, np.sin((1 - t) * th) / s)
    wb = np.where(small, t, np.sin(t * th) / s)
    return norm(wa * a + wb * b)


def log(q):
    """Rotation vector, radians."""
    q = np.where(q[..., 3:4] < 0, -q, q)
    s = np.linalg.norm(q[..., :3], axis=-1, keepdims=True)
    a = 2 * np.arctan2(s, q[..., 3:4])
    return np.where(s < 1e-9, 2 * q[..., :3], q[..., :3] / np.maximum(s, 1e-12) * a)


def exp(v):
    a = np.linalg.norm(v, axis=-1, keepdims=True)
    s = np.where(a < 1e-9, 0.5, np.sin(a / 2) / np.maximum(a, 1e-12))
    return np.concatenate([v * s, np.cos(a / 2)], -1)


def angle(a, b):
    """Angle between two orientations, degrees."""
    return np.degrees(2 * np.arccos(np.clip(np.abs(np.sum(a * b, -1)), 0, 1)))


def axis_n(ax, deg):
    """Per-row rotation about unit axes ax (n, 3) by deg (n,)."""
    h = np.radians(np.asarray(deg, float)) / 2
    return np.concatenate([ax * np.sin(h)[..., None], np.cos(h)[..., None] * np.ones((*ax.shape[:-1], 1))], -1)
