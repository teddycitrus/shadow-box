"""Spectator poses as bone directions. x is the person's left, -y is forward, z is up."""
from mathutils import Vector


def _legs_sit(p, spread=0.18, tuck=0.12):
    for s, k in (('L', 1), ('R', -1)):
        p.aim(f'upperleg01.{s}', (k * spread, -1, -0.06))
        p.aim(f'upperleg02.{s}', (k * spread, -1, -0.06))
        p.aim(f'lowerleg01.{s}', (k * 0.05, tuck, -1))
        p.aim(f'lowerleg02.{s}', (k * 0.05, tuck, -1))
        p.aim(f'foot.{s}', (k * 0.25, -1, -0.45))


def _arm(p, s, upper, lower, hand=None):
    """Directions are given for the left arm; the right arm mirrors x."""
    k = 1 if s == 'L' else -1
    f = lambda v: Vector((v[0] * k, v[1], v[2]))
    p.aim(f'upperarm01.{s}', f(upper))
    p.aim(f'upperarm02.{s}', f(upper))
    p.aim(f'lowerarm01.{s}', f(lower))
    p.aim(f'lowerarm02.{s}', f(lower))
    p.aim(f'wrist.{s}', f(hand or lower))


def _torso(p, lean=0.0, twist=0.0, side=0.0):
    for b in ('spine05', 'spine04', 'spine03', 'spine02', 'spine01'):
        if lean:
            p.turn(b, (1, 0, 0), lean / 5)
        if side:
            p.turn(b, (0, 1, 0), side / 5)
        if twist:
            p.turn(b, (0, 0, 1), twist / 5)


def _head(p, yaw=0.0, pitch=0.0):
    for b in ('neck01', 'head'):
        if yaw:
            p.turn(b, (0, 0, 1), yaw / 2)
        if pitch:
            p.turn(b, (1, 0, 0), pitch / 2)


def sit_rest(p):
    _legs_sit(p)
    _torso(p, lean=4)
    for s in 'LR':
        _arm(p, s, (0.22, -0.35, -1), (-0.15, -1, -0.12))


def sit_lean(p):
    _legs_sit(p, spread=0.3)
    _torso(p, lean=26, twist=6)
    _head(p, yaw=-10, pitch=-18)
    for s in 'LR':
        _arm(p, s, (0.2, -0.8, -0.75), (-0.42, -0.9, 0.1))


def clap_open(p):
    _legs_sit(p)
    _torso(p, lean=7)
    for s in 'LR':
        _arm(p, s, (0.35, -0.55, -0.9), (-0.12, -0.75, 0.72))


def clap_shut(p):
    _legs_sit(p)
    _torso(p, lean=7)
    for s in 'LR':
        _arm(p, s, (0.18, -0.6, -0.9), (-0.42, -0.75, 0.68))


def cheer(p):
    _torso(p, lean=-6)
    _head(p, pitch=-8)
    _arm(p, 'L', (0.55, -0.1, 0.85), (0.1, -0.1, 1))
    _arm(p, 'R', (0.6, -0.2, 0.75), (-0.05, -0.2, 1))


def film(p):
    _torso(p, lean=-2)
    _arm(p, 'R', (0.25, -0.9, -0.05), (-0.25, -0.75, 0.75))
    _arm(p, 'L', (0.25, -0.75, -0.5), (-0.35, -0.8, 0.65))


FRAMES = [sit_rest, sit_lean, clap_open, clap_shut, cheer, film]


def cheer_fist(p):
    _torso(p, lean=4, side=6)
    _head(p, pitch=-6)
    _arm(p, 'R', (0.4, -0.35, 0.9), (0.05, -0.25, 1))
    _arm(p, 'L', (0.45, -0.3, -0.8), (-0.1, -0.7, 0.75))


def cheer_shout(p):
    _torso(p, lean=10)
    _head(p, pitch=-14)
    for s in 'LR':
        _arm(p, s, (0.55, -0.7, -0.25), (-0.5, -0.35, 0.8))


def stand_rest(p):
    _torso(p, side=3)
    for s, k in (('L', 1), ('R', -1)):
        p.aim(f'upperleg01.{s}', (k * .09, -.04, -1))
        p.aim(f'upperleg02.{s}', (k * .09, -.04, -1))
    _arm(p, 'L', (.24, -.08, -1), (.02, -.42, -1))
    _arm(p, 'R', (.26, -.12, -1), (-.62, -.72, .35))


def stand_fold(p):
    _torso(p, lean=-3)
    _arm(p, 'L', (.28, -.25, -1), (-1, -.42, .24))
    _arm(p, 'R', (.28, -.34, -1), (-1, -.62, .08))


CHEERS = [cheer, cheer_fist, cheer_shout]


def frames(spec):
    return [sit_rest, sit_lean, clap_open, clap_shut, CHEERS[spec['cheer']], film, stand_rest, stand_fold]
