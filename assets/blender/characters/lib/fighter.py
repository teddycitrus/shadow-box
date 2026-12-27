"""Assembles one fighter from its config and writes the GLB."""
import math
import os
import time
import numpy as np
from . import body, core, gloves, glb, hair, kit, paint, skin, trunks
from .cache import cached, digest
from .core import BI, BONES, N_BODY, smoothstep, unit
from .paint import F

# Kit atlas: trunks and waistband on top, boot below, strips for socks and wraps, and a corner for a garment.
KIT = {'trunks': (0.0, 0.58, 1.0, 1.0), 'boot': (0.0, 0.04, 0.54, 0.58), 'top': (0.545, 0.115, 0.995, 0.575),
       'sock': (0.55, 0.005, 0.995, 0.035), 'wrap': (0.55, 0.04, 0.995, 0.07), 'extra': (0.55, 0.075, 0.995, 0.11), 'misc': (0.0, 0.0, 0.54, 0.035)}


def log(msg, t0=[time.time()]):
    print(f'[fighter] {time.time() - t0[0]:6.1f}s {msg}', flush=True)


def human(cfg):
    core.reset()
    h = core.make_human(cfg['macro'], cfg['targets'], cfg['height'], cfg.get('sculpt'))
    h.group_ids = {}
    names = {i: n for n, i in h.groups.items()}
    for v in h.obj.data.vertices:
        for g in v.groups:
            h.group_ids.setdefault(names[g.group], []).append(v.index)
    return h


def part_ao(tree, p, rays, reach=0.30):
    """Occlusion per vertex; seams share the darker value."""
    return body.vertex_ao(tree, p.v, p.n, rays, reach, 0.0025)


def build(cfg, out, draft=False):
    if 'parts_only' in cfg:
        return cfg['parts_only'](out, draft)
    size = 1024 if draft else 2048
    ksize = 1024 if draft else cfg.get('kit_size', 2048)
    rays = 12 if draft else 36
    h = human(cfg)
    hz = cfg['height']
    log('human')
    cut = {'glove': 0.05, 'boot': 0.2, 'waist': 0.1, 'hem': 0.2, **cfg.get('cut', {})}
    race = cfg['macro'].get('race', {'caucasian': 1.0})
    tk = dict(cfg['trunks'])
    groin = h.head['thigh_l'][2] - 0.062 * hz
    tk.setdefault('crotch', groin - tk.get('drop', 0.03))
    for k in ('waist', 'hem'):
        tk[k] = tk[k] * hz
    bt = dict(cfg['boots'])
    bt['top'] = bt['top'] * hz
    # Skin stops inside the sock (or the boot when there is none), so nothing pokes through when the ankle bends.
    sock = next((b for b in cfg.get('bands', []) if b['box'] == 'sock'), None)
    if sock:
        a, b = h.head['calf_l'][2], h.head['foot_l'][2]
        cfg = {**cfg, 'cut': {**cfg.get('cut', {}), 'boot': (a + (b - a) * (sock['t0'] + 0.045)) / hz}}
    g = cfg['gloves']
    cut['glove'] = g.get('cuff', 0.112) * g.get('scale', 1.0) - 0.030
    cut.update(waist=tk['waist'] - tk.get('skin_under', 0.010) - 0.02, hem=tk['hem'] + 0.05, boot=bt['top'] - 0.045 if 'boot' not in cfg.get('cut', {}) else cfg['cut']['boot'] * hz)
    full, head, trunk = body.build_skin(h, cut, race)
    S = skin.Surface(h)
    extra_hide = []
    log(f'body {len(head.t)} + {len(trunk.t)} triangles')

    # Kit.
    kparts, painters = [], []
    tp, tpaint = trunks.build(h, tk, KIT['trunks'], ksize, 0 if draft and not os.environ.get('FIGHTER_SIM') else 45)
    kparts += tp
    log('trunks')
    bp, bpaint = kit.boots(h, bt, KIT['boot'], ksize)
    kparts += bp
    log('boots')
    for i, sl in enumerate(cfg.get('bands', [])):
        for s in sl.get('sides', 'lr'):
            p = kit.sleeve(h, h.head[sl['from'] + s], h.head[sl['to'] + s], sl['t0'], sl['t1'], sl['off'] + (0.002 if sl['box'] == 'sock' else 0), KIT[sl['box']], [b + s for b in sl['allow']], sl.get('rows', 2), sl.get('seg', 18), flare=sl.get('flare', 0), tuck=(h.head['calf_l'][2] - bt['top'] + 0.004) / (h.head['calf_l'][2] - h.head['foot_l'][2]) if sl['box'] == 'sock' else None)
            kparts.append(p)
            painters.append((p, kit.paint_band_part(p, ksize, sl['paint'])))
    for g in cfg.get('garments', []):
        made, paints, hide = g(h, S, full, KIT, ksize)
        kparts += made
        painters += paints
        extra_hide.append(hide)
    if extra_hide:
        hidden = np.any(extra_hide, 0)
        trunk = body.drop_hidden(h, full, trunk, hidden)

    # The skin ends on a clean line under the waistband.
    top = tk['waist'] - tk.get('skin_under', 0.010)
    trunk = kit.clip_part(trunk, np.where(trunk.v[:, 2] > (top + cut['hem']) / 2, trunk.v[:, 2] - top, 1.0))

    # Gloves share one texture; the right one is the left one mirrored.
    gd = dict(cfg['gloves'])
    # The cuff has to clear this fighter's forearm.
    o, R = core.glove_frame(h, 'l')
    q = (h.v[:N_BODY][h.weights[:N_BODY, BI['lowerarm_l']] > 0.5] - o) @ R
    k = gd.get('scale', 1.0)
    end = gd.get('cuff', 0.112) * k
    near = np.abs(q[:, 1] + end) < 0.022
    need = np.quantile(np.hypot(q[near][:, 0], q[near][:, 2] / 0.90), 0.97) + 0.0085
    have = np.interp(-end / k, [-0.16, -0.118, -0.085], [0.0555, 0.0520, 0.0480]) * k * gd.get('cuff_scale', 1.0)
    gd['cuff_scale'] = round(gd.get('cuff_scale', 1.0) * max(1.0, need / have), 3)
    gtris = cfg.get('glove_tris', 1450)
    gsize = 512 if draft else 1024
    gp, gmaps = cached(f"glove_{cfg['id']}_{gsize}", digest(('sdf.py', 'solid.py', 'gloves.py'), sorted(gd.items()), gtris), lambda: gloves.build(gd, gsize, gtris))
    gl = []
    for s in 'lr':
        o, R = core.glove_frame(h, s)
        p = gloves.place(gp, o, R, s == 'r')
        # The cuff follows the forearm toward its opening, so a bent wrist does not swing it off the arm.
        k = smoothstep(gp.v[:, 1], -0.105 * gd.get('scale', 1.0), -0.025)
        p.w = np.zeros((len(p.v), len(BONES)))
        p.w[:, BI[f'hand_{s}']] = k
        p.w[:, BI[f'lowerarm_{s}']] = 1 - k
        gl.append(p)
    log('gloves')

    # Hair.
    hd = cfg['hair']
    sc = hair.Scalp(h, S)
    rng = np.random.default_rng(cfg.get('seed', 1))
    hparts = [hair.lashes(h, hd)]
    for spec in hd.get('shells', []):
        hparts += hair.shells(sc, full, spec)
    for spec in hd.get('cards', []):
        hparts.append(hair.cards(sc, spec, rng))
    for fn in hd.get('custom', []):
        hparts += fn(h, sc, rng)
    for p in hparts:
        for n in body.EXPR | {'swellL': 0, 'swellR': 0}:
            p.morphs.setdefault(n, (np.zeros_like(p.v), np.zeros_like(p.v)))
        p.morphs = {n: p.morphs[n] for n in list(body.EXPR) + ['swellL', 'swellR']}
    hp = glb.join('Hair', hparts)
    ha, hn = hair.atlas(hd, 1024, cfg.get('seed', 1))
    log(f'hair {len(hp.t)} triangles')

    # Occlusion with everything in place (cards excluded: they would only speckle).
    solid_hair = [p for p in hparts if p.name == 'Braid']
    tree = body.bvh([full.subset(h.used[full.src]), *kparts, *gl, *solid_hair])
    ao = body.vertex_ao(tree, full.v, full.n, rays)
    for spec in hd.get('shade', []):
        ao = ao * (1 - spec[1] * np.clip(spec[0](S.c), 0, 1))
    log('occlusion')
    key = digest(('skin.py', 'paint.py', 'looks.py', 'ink.py', f"../fighters/{cfg['id']}.py"), np.round(h.v, 4), np.round(ao, 2), size)
    maps = cached(f"skin_{cfg['id']}", key, lambda: tuple(np.asarray(m, np.float16) for m in skin.paint_skin(h, S, full, ao, cfg['skin'], size)))
    base, nrm, orm, bruise = (m.astype(F) for m in maps)
    log('skin painted')
    KB = np.tile(np.array([0.2, 0.2, 0.2], F), (ksize, ksize, 1))
    KN = np.tile(np.array([0.5, 0.5, 1.0], F), (ksize, ksize, 1))
    KO = np.tile(np.array([1.0, 0.6, 0.0], F), (ksize, ksize, 1))
    aos = {id(p): part_ao(tree, p, rays) for p in kparts if p.name not in ('Boot',)}

    def cloth_ao(T, P, n):
        p = next(q for q in tp if T.v.shape == q.v.shape and np.allclose(T.v[:5], q.v[:5]))
        return np.clip(T.interp(aos[id(p)]), 0, 1)
    tpaint(KB, KN, KO, cloth_ao)
    bpaint(KB, KN, KO)
    for p, fn in painters:
        fn(KB, KN, KO, aos[id(p)])
    log('kit painted')

    w = glb.Writer()
    q = (70, 74, 70) if draft else cfg.get('quality', (86, 88, 80))
    w.material('skin', paint.to_image('skin_base', np.concatenate([paint.to_srgb(base), bruise[..., None]], -1), True), paint.to_image('skin_normal', nrm), paint.to_image('skin_orm', half(orm)), q=q)
    w.material('kit', paint.to_image('kit_base', paint.to_srgb(KB), True), paint.to_image('kit_normal', half(KN)), paint.to_image('kit_orm', half(KO)), q=q, doubleSided=True)
    w.material('glove', paint.to_image('glove_base', np.concatenate([paint.to_srgb(gmaps[0][..., :3]), gmaps[0][..., 3:]], -1), True), paint.to_image('glove_normal', gmaps[1]), paint.to_image('glove_orm', gmaps[2]), q=q)
    w.material('hair', paint.to_image('hair_base', np.concatenate([paint.to_srgb(ha[..., :3]), ha[..., 3:]], -1), True), paint.to_image('hair_normal', hn), q=q, alphaMode='MASK', alphaCutoff=hd.get('cutoff', 0.35), doubleSided=True)
    w.g['materials'][-1]['pbrMetallicRoughness']['roughnessFactor'] = hd.get('rough', 0.55)
    w.skeleton(h.rig)
    eyes, teeth = body.build_eyes(h), body.build_teeth(h, cfg['skin'].get('mouthguard'))
    headp = glb.join('Head', [glb.refine(head, cfg.get('refine', 0.0007)), *eyes, *teeth])
    parts = [headp, glb.refine(trunk, cfg.get('refine_body', 0.0014)), glb.join('Kit', kparts), glb.join('Gloves', gl), hp]
    parts[1].name = 'Body'
    n = 0
    for p in parts:
        k = w.mesh(p)
        n += k
        log(f'  {p.name}: {k}')
    path = os.path.join(out, cfg['id'] + '.glb')
    b = w.save(path)
    log(f'{path}: {n} triangles, {b / 1e6:.2f} MB')


def half(a):
    """Half resolution, box filtered; roughness and occlusion do not need more."""
    return (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
