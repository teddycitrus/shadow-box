"""Standing loops: one guard per fighter, the tired and the hurt ones."""
import numpy as np
from motion import Seq, NEUTRAL, pose, noise

W = 2 * np.pi
sin, cos = np.sin, np.cos


def make(rig, take):
    out = []

    def loop(name, dur, base, src='keyed', life=0.5, breath=(0.45, 1.0), **kw):
        q = Seq(name, dur, base=base, loop=True, src=src, **kw)
        q.life, q.breath = life, breath
        out.append(q)
        return q, lambda n: W * n / dur      # n whole cycles per loop keep it seamless

    # ortega: chest over the front knee, rocking from hip to hip, shoulders never still
    q, c = loop('idle_ortega', 3.2, pose(NEUTRAL, pel=(0.05, 0.845, -0.02), pelR=(-34, 11, 0), chest=(-25, 23, -2), head=(-3, 17, 0), clav_l=(12, 9), clav_r=(8, 9),
        hand_l=('h', (0.186, -0.232, 0.195), 12, 8, 0), hand_r=('h', (-0.180, -0.238, 0.150), 14, 0, 0)))
    a, b = c(3), c(6)
    q.f('pel', lambda t: (0.036 * sin(a * t), -0.012 + 0.014 * cos(b * t), 0.012 * sin(a * t + 0.6)))
    q.f('chest', lambda t: (6 * sin(a * t + 0.35), 1.6 * cos(b * t), -4.5 * sin(a * t + 0.2)))
    q.f('head', lambda t: (1.5 * sin(a * t + 1.0), 1.2 * cos(b * t + 0.8), -5 * sin(a * t + 0.7)))
    q.f('pelR', lambda t: (3 * sin(a * t), 0 * t, -2 * sin(a * t)))
    q.f('hoff_l', lambda t: (0 * t, 0.012 * sin(b * t + 1), 0.014 * sin(a * t + 1.6)))
    q.f('hoff_r', lambda t: (0 * t, 0.012 * sin(b * t + 2), 0.012 * sin(a * t + 3.2)))
    q.f('foot_r', lambda t: (0 * t, 0 * t, 0 * t, 3 * sin(a * t), 5 + 5 * sin(a * t), 0 * t))

    # volkov: tall and upright, measures the distance with a long lead hand
    q, c = loop('idle_volkov', 4.2, pose(NEUTRAL, pel=(0.05, 0.935, -0.055), pelR=(-46, 1, 0), chest=(-44, 4, -2), head=(-5, 7, 0), clav_l=(12, 4), clav_r=(2, 5),
        hand_l=('c', (0.535, -0.135, 0.215), 2, 34, 0), hand_r=('h', (-0.150, -0.242, 0.120), 6, -8, 0)), breath=(0.33, 1.0), life=0.4)
    a, b = c(2), c(4)
    q.f('pel', lambda t: (0.010 * sin(a * t), 0.004 * sin(b * t), 0.022 * sin(a * t + 1)))
    q.f('chest', lambda t: (2.4 * sin(a * t + 0.6), 1.0 * sin(a * t + 1.4), -1.2 * sin(a * t)))
    q.f('head', lambda t: (1.4 * sin(c(1) * t), 0.6 * sin(b * t), -1.0 * sin(a * t)))
    paw = lambda t: np.clip(sin(c(3) * t + 0.4 * sin(c(1) * t)), 0, 1) ** 2      # a lazy measuring tap
    q.f('hoff_l', lambda t: (0.010 * sin(a * t), 0.012 * sin(b * t) + 0.02 * paw(t), 0.065 * paw(t)))
    q.f('clav_l', lambda t: (7 * paw(t), 2 * paw(t)))

    # reed: side on, lead hand across the belt, rear glove at the chin, weight on the back leg
    q, c = loop('idle_reed', 3.6, pose(NEUTRAL, pel=(0.045, 0.895, -0.085), pelR=(-58, -1, 0), chest=(-60, 2, 5), head=(-8, 11, 4), clav_l=(14, 20), clav_r=(4, 4),
        hand_l=('c', (-0.02, -0.315, 0.245), 22, 30, 0), hand_r=('h', (-0.152, -0.245, 0.125), 6, -6, 0), foot_l=(0.165, 0, 0.255, -34, 4, 0)), life=0.6)
    a, b = c(3), c(6)
    q.f('pel', lambda t: (0.022 * sin(a * t), -0.008 + 0.013 * cos(b * t + 0.4), 0.026 * sin(a * t + 1.2)))
    q.f('chest', lambda t: (5 * sin(a * t + 0.7), 2.4 * sin(a * t + 1.8), 3.6 * sin(a * t)))
    q.f('head', lambda t: (3 * sin(a * t + 1.4), 1.5 * sin(b * t), 3.4 * sin(a * t + 0.5)))
    q.f('pelR', lambda t: (3 * sin(a * t + 0.2), 0 * t, 0 * t))
    q.f('hoff_l', lambda t: (0.028 * sin(a * t + 0.9), 0.018 * sin(b * t + 0.2), 0.014 * cos(a * t)))
    q.f('clav_l', lambda t: (0 * t, 4 * sin(a * t + 0.7)))
    q.f('foot_l', lambda t: (0 * t, 0 * t, 0 * t, 3 * sin(a * t), 5 + 5 * sin(a * t + 2.2), 0 * t))

    # tanaka: square, gloves glued to the cheekbones, on his toes, never lands flat
    q, c = loop('idle_tanaka', 2.4, pose(NEUTRAL, pel=(0.06, 0.865, -0.01), pelR=(-22, 10, 0), chest=(-14, 18, 0), head=(-1, 20, 0), clav_l=(14, 12), clav_r=(14, 12),
        hand_l=('h', (0.074, -0.262, 0.170), -24, -6, 0), hand_r=('h', (-0.074, -0.266, 0.160), -24, -6, 0),
        foot_l=(0.165, 0, 0.255, -12, 13, 0), foot_r=(-0.13, 0, -0.185, -36, 20, 0)), breath=(0.8, 0.7), life=0.4)
    a, b = c(6), c(3)      # six hops
    hop = lambda t, p=0.0: np.abs(sin(a * t / 2 + p)) ** 1.3
    q.f('pel', lambda t: (0.020 * sin(b * t), -0.024 + 0.050 * hop(t), 0.012 * sin(b * t + 0.9)))
    q.f('chest', lambda t: (5 * sin(b * t + 0.5), 1.8 * cos(a * t + 0.6), -3.6 * sin(b * t)))
    q.f('head', lambda t: (1.5 * sin(b * t + 1), 1.8 * cos(a * t + 1.2), -4 * sin(b * t + 0.5)))
    q.f('foot_l', lambda t: (0 * t, 0.016 * np.clip(hop(t) - 0.55, 0, 1) / 0.45, 0 * t, 0 * t, 12 * hop(t), 0 * t))
    q.f('foot_r', lambda t: (0 * t, 0.016 * np.clip(hop(t) - 0.55, 0, 1) / 0.45, 0 * t, 0 * t, 10 * hop(t), 0 * t))
    q.f('hoff_l', lambda t: (0 * t, 0.010 * cos(a * t + 1.4), 0.008 * sin(b * t)))
    q.f('hoff_r', lambda t: (0 * t, 0.010 * cos(a * t + 1.7), -0.008 * sin(b * t)))

    # moretti: flat-footed, belly first, hands wherever they happen to hang
    q, c = loop('idle_moretti', 4.0, pose(NEUTRAL, pel=(0.05, 0.915, -0.03), pelR=(-26, -5, 0), chest=(-20, 4, 0), head=(-3, 9, 0), clav_l=(4, 3), clav_r=(4, 3),
        hand_l=('c', (0.245, -0.185, 0.300), 12, 10, 0), hand_r=('c', (-0.215, -0.215, 0.26), 16, 6, 0),
        foot_l=(0.165, 0, 0.255, -8, 0, 0), foot_r=(-0.13, 0, -0.185, -38, 2, 0)), breath=(0.5, 1.7), life=0.7)
    a, b = c(2), c(4)
    q.f('pel', lambda t: (0.040 * sin(a * t), -0.008 + 0.009 * cos(b * t), 0.008 * sin(a * t + 1)))
    q.f('chest', lambda t: (4 * sin(a * t + 0.5), 1.2 * sin(b * t), -3.4 * sin(a * t + 0.3)))
    q.f('head', lambda t: (2.4 * sin(a * t + 1.2), 2.2 * sin(b * t + 0.8), -1.5 * sin(a * t)))
    q.f('hoff_l', lambda t: (0.012 * sin(a * t), 0.026 * sin(a * t + 0.8), 0.022 * cos(a * t + 0.8)))
    q.f('hoff_r', lambda t: (0.012 * sin(a * t), 0.026 * sin(a * t + 2.4), 0.022 * cos(a * t + 2.4)))

    # okafor: the picture in the manual, a light step in and out
    q, c = loop('idle_okafor', 2.8, pose(NEUTRAL, pel=(0.045, 0.905, -0.03), chest=(-35, 11, -2), head=(-3, 11, 0),
        hand_l=('h', (0.160, -0.226, 0.255), -8, 16, 0), hand_r=('h', (-0.150, -0.238, 0.125), 2, -8, 0), foot_l=(0.165, 0, 0.255, -20, 5, 0), foot_r=(-0.13, 0, -0.185, -48, 16, 0)), breath=(0.5, 0.8), life=0.35)
    a, b = c(4), c(2)
    q.f('pel', lambda t: (0.008 * sin(b * t), -0.010 + 0.016 * cos(a * t), 0.034 * sin(b * t)))
    q.f('chest', lambda t: (2.6 * sin(b * t + 0.6), 1.2 * cos(a * t + 0.5), -1.0 * sin(b * t)))
    q.f('head', lambda t: (0.8 * sin(b * t + 1), 1.0 * cos(a * t + 1.0), 0 * t))
    q.f('foot_l', lambda t: (0 * t, 0 * t, 0 * t, 0 * t, 5 - 6 * sin(b * t), 0 * t))
    q.f('foot_r', lambda t: (0 * t, 0 * t, 0 * t, 0 * t, 7 * sin(b * t), 0 * t))
    q.f('hoff_l', lambda t: (0 * t, 0.008 * cos(a * t + 1), 0.018 * sin(b * t + 0.5)))
    q.f('hoff_r', lambda t: (0 * t, 0.006 * cos(a * t + 1.3), 0 * t))

    # byrne (mirrored in the game): hips and hands on different clocks, lead hand draws circles
    q, c = loop('idle_byrne', 3.8, pose(NEUTRAL, pel=(0.05, 0.875, -0.06), pelR=(-52, 6, 4), chest=(-46, 13, 9), head=(-9, 13, 9), clav_l=(10, 6), clav_r=(2, 2),
        hand_l=('c', (0.495, -0.115, 0.215), 14, 24, 0), hand_r=('c', (-0.115, -0.085, 0.200), 4, -4, 0), foot_l=(0.165, 0, 0.255, -28, 0, 0), foot_r=(-0.13, 0, -0.185, -56, 12, 0)), life=0.8)
    a, b = c(3), c(5)
    q.f('pel', lambda t: (0.034 * sin(a * t), 0.012 * sin(c(2) * t + 1), 0.024 * sin(c(2) * t)))
    q.f('chest', lambda t: (5 * sin(c(2) * t + 1), 2.6 * sin(a * t + 0.4), -5 * sin(a * t + 0.5)))
    q.f('head', lambda t: (4 * sin(c(2) * t + 2), 1.8 * sin(b * t), 5 * sin(a * t + 1.8)))
    q.f('hoff_l', lambda t: (0.045 * cos(b * t), 0.050 * sin(b * t), 0.034 * sin(a * t)))
    q.f('hoff_r', lambda t: (0.018 * sin(b * t + 1), 0.024 * cos(a * t + 1), 0.012 * sin(b * t)))
    q.f('foot_r', lambda t: (0 * t, 0 * t, 0 * t, 5 * sin(a * t), 6 * sin(a * t), 0 * t))

    # cutler: does nothing he does not have to. Palms open to parry, eyes up.
    q, c = loop('idle_cutler', 4.6, pose(NEUTRAL, pel=(0.06, 0.905, -0.05), pelR=(-34, 4, 0), chest=(-29, 15, -1), head=(-4, 9, 0), clav_l=(10, 2), clav_r=(6, 2),
        hand_l=('c', (0.315, -0.025, 0.270), -12, 32, 0), hand_r=('c', (-0.115, -0.025, 0.195), -8, 22, 0)), breath=(0.43, 1.35), life=0.35)
    a = c(1)
    q.f('pel', lambda t: (0.013 * sin(a * t), 0.003 * sin(2 * a * t), 0.012 * sin(a * t + 1)))
    q.f('chest', lambda t: (1.6 * sin(a * t + 0.6), 0.7 * sin(2 * a * t), -1.0 * sin(a * t)))
    q.f('head', lambda t: (1.6 * sin(2 * a * t + 1), 0.7 * sin(a * t), 0.8 * sin(a * t + 2)))
    q.f('hoff_l', lambda t: (0.006 * sin(2 * a * t), 0.008 * sin(a * t + 1), 0.010 * sin(2 * a * t)))

    # ---- tired: breath runs the body, hands sink
    q, c = loop('tired_a', 3.0, pose(NEUTRAL, pel=(0.055, 0.875, -0.055), pelR=(-32, 9, 0), chest=(-26, 23, -3), head=(-3, 13, 0), clav_l=(6, 1), clav_r=(4, 1),
        hand_l=('c', (0.255, -0.15, 0.26), 2, 10, 0), hand_r=('c', (-0.165, -0.155, 0.21), 2, 0, 0)), breath=(1.0, 4.2), life=0.9)
    b1 = c(3)
    q.f('hoff_l', lambda t: (0 * t, 0.020 * sin(b1 * t - 0.4), 0.006 * sin(b1 * t)))
    q.f('hoff_r', lambda t: (0 * t, 0.018 * sin(b1 * t - 0.6), 0.006 * sin(b1 * t)))
    q.f('pel', lambda t: (0.020 * sin(c(1) * t), 0 * t, 0.010 * sin(c(1) * t + 1)))
    q, c = loop('tired_b', 3.6, pose(NEUTRAL, pel=(0.05, 0.85, -0.085), pelR=(-26, 17, 0), chest=(-20, 36, 2), head=(-2, 13, 3), clav_l=(8, -4), clav_r=(8, -4),
        hand_l=('c', (0.235, -0.33, 0.27), 14, 14, 0), hand_r=('c', (-0.165, -0.28, 0.24), 8, 6, 0)), breath=(0.84, 5.0), life=1.0)
    b2 = c(3)
    q.f('hoff_l', lambda t: (0 * t, 0.022 * sin(b2 * t - 0.5), 0 * t))
    q.f('hoff_r', lambda t: (0 * t, 0.026 * sin(b2 * t - 0.7), 0 * t))
    q.f('pel', lambda t: (0.030 * sin(c(1) * t), 0 * t, 0.012 * sin(c(2) * t)))
    q.f('chest', lambda t: (2 * sin(c(1) * t), 0 * t, -4 * sin(c(1) * t + 0.4)))
    # c: up on straight legs, arms like lead, head tips back for air
    q, c = loop('tired_c', 3.2, pose(NEUTRAL, pel=(0.055, 0.935, -0.045), pelR=(-28, -2, 0), chest=(-22, 6, -2), head=(-3, -2, -3), clav_l=(0, -3), clav_r=(0, -3),
        hand_l=('c', (0.25, -0.375, 0.21), 12, 12, 0), hand_r=('c', (-0.195, -0.41, 0.15), 12, 8, 0)), breath=(0.94, 4.6), life=1.0)
    b3 = c(3)
    q.f('hoff_l', lambda t: (0.01 * sin(c(1) * t), 0.020 * sin(b3 * t - 0.6), 0.02 * sin(c(1) * t)))
    q.f('hoff_r', lambda t: (0.01 * sin(c(1) * t), 0.020 * sin(b3 * t - 0.8), 0.02 * sin(c(1) * t + 1)))
    q.f('head', lambda t: (0 * t, -3 * sin(b3 * t - 0.6), 0 * t))
    q.f('pel', lambda t: (0.024 * sin(c(1) * t), 0 * t, 0.020 * sin(c(1) * t + 1.5)))

    # ---- hurt: covering a bad side, legs unsure
    q, c = loop('hurt_a', 3.4, pose(NEUTRAL, pel=(0.045, 0.85, -0.09), pelR=(-40, 12, 6), chest=(-38, 27, 13), head=(-6, 11, 9), clav_l=(12, 6), clav_r=(12, -8),
        hand_l=('c', (0.300, -0.175, 0.235), 10, 12, 0), hand_r=('c', (-0.115, -0.325, 0.155), -16, 20, 0), knee_r=-8), breath=(0.88, 3.2), life=1.4)
    q.f('pel', lambda t: (0.030 * sin(c(1) * t) + 0.012 * sin(c(3) * t), 0.010 * sin(c(2) * t), 0.022 * sin(c(1) * t + 1.3)))
    q.f('chest', lambda t: (2 * sin(c(1) * t + 1), 2 * sin(c(2) * t), 3 * sin(c(1) * t + 0.3)))
    q.f('head', lambda t: (3 * sin(c(1) * t + 2), 2.5 * sin(c(2) * t + 1), 3 * sin(c(1) * t + 0.9)))
    q.f('knee_l', lambda t: (-6 + 6 * sin(c(2) * t),))
    q, c = loop('hurt_b', 3.8, pose(NEUTRAL, pel=(0.06, 0.865, -0.075), pelR=(-30, 6, -3), chest=(-24, 19, -7), head=(-4, 21, -8), clav_l=(12, 12), clav_r=(12, 12),
        hand_l=('h', (0.190, -0.262, 0.160), 10, 8, 0), hand_r=('h', (-0.186, -0.282, 0.130), 14, 0, 0)), breath=(0.8, 3.0), life=1.6)
    q.f('pel', lambda t: (0.048 * sin(c(1) * t) + 0.010 * sin(c(3) * t + 1), 0.012 * sin(c(2) * t + 1), 0.034 * sin(c(2) * t)))
    q.f('chest', lambda t: (4 * sin(c(1) * t + 0.8), 2.4 * sin(c(2) * t + 1), -6 * sin(c(1) * t + 0.4)))
    q.f('head', lambda t: (3 * sin(c(1) * t + 1.6), 3 * sin(c(3) * t), -5 * sin(c(1) * t + 1.0)))
    q.f('foot_r', lambda t: (0 * t, 0 * t, 0 * t, 0 * t, 6 + 6 * sin(c(1) * t), 0 * t))
    return out
