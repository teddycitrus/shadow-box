"""Turns a CMU take into the body solver's controls (see Rig.solve), so mocap and keyed motion share one format."""
import numpy as np
import quat as Q
from rig import B


def yaw_of(q):
    f = Q.rot(q, np.broadcast_to(np.array([0, 0, 1.0]), (len(q), 3)))
    return np.degrees(np.arctan2(f[:, 0], f[:, 2]))


def steady(deg, bend, sigma=5):
    """A swivel angle means nothing while the limb is straight: average it over time, trusting bent frames."""
    w = np.maximum(bend, 0.02) ** 2
    z = np.exp(1j * np.radians(deg)) * w
    r = np.arange(-3 * sigma, 3 * sigma + 1)
    k = np.exp(-0.5 * (r / sigma) ** 2)
    pad = lambda x: np.concatenate([np.repeat(x[:1], 3 * sigma), x, np.repeat(x[-1:], 3 * sigma)])
    return np.degrees(np.unwrap(np.angle(np.convolve(pad(z), k, 'valid'))))


def retarget(rig, bvh, a, b, step=2, face=None):
    """Frames a to b (120 Hz) as controls. The body is turned so that `face` degrees (default: mean chest yaw) is +z."""
    sl = slice(a, b, step)
    keep_l, keep_r = bvh.local, bvh.root
    bvh.local, bvh.root = keep_l[sl], keep_r[sl]
    P, R = bvh.fk()
    bvh.local, bvh.root = keep_l, keep_r
    n = len(P)
    J = bvh.idx
    off = lambda name: np.linalg.norm(bvh.offsets[J(name)])
    leg = (rig.limb['leg_l']['a'] + rig.limb['leg_l']['b']) / (off('LeftLeg') + off('LeftFoot'))
    arm = (rig.limb['arm_l']['a'] + rig.limb['arm_l']['b']) / (off('LeftForeArm') + off('LeftHand'))
    head = R[:, J('Head')]
    if face is None:
        f = np.radians(yaw_of(R[:, J('Spine1')]))
        face = np.degrees(np.arctan2(np.sin(f).mean(), np.cos(f).mean()))
    turn = Q.axis('y', -face)
    hipc = (P[:, J('LeftUpLeg')] + P[:, J('RightUpLeg')]) / 2
    org = np.array([hipc[:, 0].mean(), 0, hipc[:, 2].mean()])
    T = lambda p: Q.rot(np.broadcast_to(turn, (n, 4)), (p - org) * leg)
    TR = lambda q: Q.mul(np.broadcast_to(turn, (n, 4)), q)
    bb = lambda x: np.broadcast_to(np.asarray(x, float), (n, 3))
    c = dict(pel=T(hipc), pelR=Q.cont(TR(R[:, J('Hips')])), chestR=Q.cont(TR(R[:, J('Spine1')])), headR=Q.cont(TR(head)))
    for s, S, sx in (('l', 'Left', 1), ('r', 'Right', -1)):
        d = Q.rot(Q.inv(R[:, J('Spine1')]), Q.norm(P[:, J(S + 'Arm')] - P[:, J(S + 'Shoulder')]))
        d0 = Q.norm(bvh.offsets[J(S + 'Arm')])
        a0 = np.array([np.degrees(np.arctan2(d0[2], d0[0] * sx)), np.degrees(np.arcsin(d0[1]))])
        az = np.stack([np.degrees(np.arctan2(d[:, 2], d[:, 0] * sx)), np.degrees(np.arcsin(d[:, 1]))], 1) - a0
        c['clav_' + s] = np.clip(az, [-25, -15], [35, 35])
    tor = rig.torso(c)
    Cq = c['chestR']
    for s, S, sx in (('l', 'Left', 1), ('r', 'Right', -1)):
        sh, el, wr = P[:, J(S + 'Arm')], P[:, J(S + 'ForeArm')], P[:, J(S + 'Hand')]
        tq = np.broadcast_to(turn, (n, 4))
        v, e = Q.rot(tq, wr - sh) * arm, Q.rot(tq, el - sh) * arm
        c['hand_' + s] = tor[s] + v
        d = Q.norm(v)
        ref = rig.elbow_ref(Cq, d, sx)
        pol = Q.norm(e - d * np.sum(e * d, 1, keepdims=True))
        ang = np.degrees(np.arctan2(np.sum(Q.cross(ref, pol) * d, 1), np.sum(ref * pol, 1)))
        c['sw_' + s] = steady(ang * sx, np.linalg.norm(e - d * np.sum(e * d, 1, keepdims=True), axis=1), max(1, 6 // step))
        f = Q.norm(v - e)
        hr = TR(R[:, J(S + 'Hand')])
        H = Q.basis(Q.cross(Q.rot(hr, bb([0, 0, 1])), Q.rot(hr, bb([sx, 0, 0]))), Q.rot(hr, bb([0, 0, 1])), Q.rot(hr, bb([sx, 0, 0])))
        H0 = rig.hand_frame(Cq, f, np.zeros(n), np.zeros(n), np.zeros(n), sx)
        m = Q.mat(Q.mul(Q.inv(H0), H))
        # rel = Rz(sx roll) Ry(-sx flex) Rx(dev)
        c['roll_' + s] = np.degrees(np.unwrap(np.arctan2(m[:, 1, 0], m[:, 0, 0]))) * sx
        c['flex_' + s] = np.clip(np.degrees(np.arcsin(np.clip(-m[:, 2, 0], -1, 1))) * -sx, -30, 30)
        c['dev_' + s] = np.clip(np.degrees(np.arctan2(m[:, 2, 1], m[:, 2, 2])), -25, 25)
        fr = Q.cont(TR(R[:, J(S + 'Foot')]))
        c['footR_' + s] = fr
        c['foot_' + s] = T(P[:, J(S + 'Foot')])
        tr = Q.mul(Q.inv(fr), TR(R[:, J(S + 'ToeBase')]))
        c['toe_' + s] = np.clip(-np.degrees(Q.log(tr)[:, 0]), -10, 50)
        hp, kn, an = c['pel'], T(P[:, J(S + 'Leg')]), c['foot_' + s]
        hp = T(P[:, J(S + 'UpLeg')])
        d = Q.norm(an - hp)
        fw = Q.rot(fr, bb([0.12 * sx, 0.35, 1.0]))
        fw = Q.norm(fw - d * np.sum(fw * d, 1, keepdims=True))
        k = kn - hp
        k = k - d * np.sum(k * d, 1, keepdims=True)
        bend = np.linalg.norm(k, axis=1)
        k = Q.norm(k)
        ang = np.degrees(np.arctan2(np.sum(Q.cross(fw, k) * d, 1), np.sum(fw * k, 1)))
        c['knee_' + s] = steady(-ang * sx, bend, max(1, 10 // step))
    # Heel height differs between subjects; put the lowest sole on the floor.
    low = min(np.percentile(c['foot_' + s][:, 1], 2) for s in 'lr') - rig.ankle_h
    for k in ('pel', 'foot_l', 'foot_r', 'hand_l', 'hand_r'):
        c[k] = c[k] - np.array([0, low, 0])
    return c


def punches(bvh, hand):
    """Candidate punches of one hand: peaks of the wrist's reach from the chest."""
    P, R = bvh.fk()
    J = bvh.idx
    S = 'Left' if hand == 'l' else 'Right'
    ch, wr, sh, el = P[:, J('Spine1')], P[:, J(S + 'Hand')], P[:, J(S + 'Arm')], P[:, J(S + 'ForeArm')]
    v = np.gradient(wr, bvh.dt, axis=0)
    k = np.ones(5) / 5
    v = np.stack([np.convolve(v[:, i], k, 'same') for i in range(3)], 1)
    hv = np.gradient((P[:, J('LeftUpLeg')] + P[:, J('RightUpLeg')]) / 2, bvh.dt, axis=0)
    sp = np.linalg.norm(v - hv, axis=1)
    fw = yaw_of(R[:, J('Head')])
    out, i = [], 0
    while i < len(sp):
        if sp[i] < 3.5:
            i += 1
            continue
        j = i
        while j < len(sp) and sp[j] > 1.5:
            j += 1
        pk = i + int(np.argmax(sp[i:j]))
        a, b = max(0, pk - 30), min(len(sp), pk + 24)
        reach = np.linalg.norm(wr - sh, axis=1)
        far = pk + int(np.argmax(reach[pk:b]))
        d = wr[far] - wr[max(0, pk - 12)]
        y = np.radians(fw[pk])
        fwd = d[0] * np.sin(y) + d[2] * np.cos(y)
        side = d[0] * np.cos(y) - d[2] * np.sin(y)
        L = np.linalg.norm(bvh.offsets[J('LeftForeArm')]) + np.linalg.norm(bvh.offsets[J('LeftHand')])
        out.append((pk, far, sp[pk], reach[far] / L, fwd, side, d[1], wr[far, 1] / P[far, J('Head'), 1], el[far, 1] - sh[far, 1]))
        i = max(j, pk + 12)
    return out
