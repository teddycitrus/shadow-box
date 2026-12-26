"""Contact sheets: skins the base mesh for chosen frames and hands them to Blender for drawing."""
import glob
import os
import subprocess
import tempfile
import numpy as np
from rig import B

BLENDER = os.environ.get('BLENDER') or next(iter(glob.glob(os.path.join(tempfile.gettempdir(), 'claude', '*', '*', 'scratchpad', 'tools', 'blender', '*', 'blender.exe'))), 'blender')
MATS = ['skin', 'trunks', 'shoes', 'face', 'glove_l', 'glove_r']


class Sheets:
    def __init__(self, rig, out_dir, px=150):
        self.rig, self.out, self.px = rig, out_dir, px
        os.makedirs(out_dir, exist_ok=True)
        self.items = []
        faces, fmat, base = [], [], 0
        P0 = rig.P0
        for p in rig.parts:
            f = p['f']
            c = p['v'][f].mean(1)
            m = np.zeros(len(f), int)
            if p['name'].startswith('Glove'):
                m[:] = 4 if p['name'].endswith('_l') else 5
            else:
                top = np.take_along_axis(p['j'], p['w'].argmax(1)[:, None], 1)[:, 0][f[:, 0]]
                legs = np.isin(top, [B['thigh_l'], B['thigh_r'], B['pelvis']])
                m[legs & (c[:, 1] < P0[B['spine_01']][1] + 0.02) & (c[:, 1] > 0.62)] = 1
                m[c[:, 1] < 0.16] = 2
                m[(c[:, 1] > P0[B['head']][1] + 0.03) & (c[:, 1] < P0[B['head']][1] + 0.05) & (c[:, 2] > 0.1)] = 3
            faces.append(f + base)
            fmat.append(m)
            base += len(p['v'])
        self.faces, self.fmat = np.concatenate(faces), np.concatenate(fmat)

    def verts(self, P, R):
        return np.concatenate([self.rig.skin(P, R, p) for p in self.rig.parts])

    def add(self, name, P, R, labels, marks=None, views=(0, 90), cell=(1.5, 2.1)):
        V = np.stack([self.verts(P[i], R[i]) for i in range(len(P))]).astype('f4')
        if marks is None:
            marks = np.full((len(P), 1, 3), np.nan)
        self.items.append((name, V, labels, marks, views, cell))

    def flush(self):
        if not self.items:
            return
        for k in range(0, len(self.items), 24):
            d = dict(names=np.array([i[0] for i in self.items[k:k + 24]]), faces=self.faces, fmat=self.fmat, mats=np.array(MATS), px=self.px)
            for n, (_, V, lab, mk, views, cell) in enumerate(self.items[k:k + 24]):
                d[f'v{n}'], d[f'l{n}'], d[f'm{n}'], d[f'views{n}'], d[f'cell{n}'] = V, np.array(lab), mk, np.array(views), np.array(cell)
            job = os.path.join(self.out, 'job.npz')
            np.savez(job, **d)
            r = subprocess.run([BLENDER, '-b', '--factory-startup', '-P', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'render_sheets.py'), '--', job, self.out],
                               capture_output=True, text=True)
            if 'sheets ' not in r.stdout:
                raise RuntimeError(r.stdout[-3000:] + r.stderr[-3000:])
            os.remove(job)
        self.items = []


def review(rig, clips, out_dir, px=92, rows=8):
    """One picture per clip under clips/, and overview pages with several clips each: front on the left, side on the right."""
    from PIL import Image, ImageDraw
    from motion import FPS, HEAD, BODY
    single = os.path.join(out_dir, 'clips')
    sh = Sheets(rig, single, px=px)
    for c in clips:
        n, dur = len(c['P']), c['dur']
        if c['impact'] is not None:
            i, l = c['impact'], c['load']
            t = [0, l * 0.6, l, (l + i) / 2, i - 0.05, i, i + 0.05, i + 0.13, i + 0.24, dur]
        else:
            t = np.linspace(0, dur, 6 if c['loop'] else 10)
        idx = np.array([min(n - 1, int(round(x * FPS))) for x in t])
        mk = np.full((len(idx), 1, 3), np.nan)
        lab = [f'{j / FPS:.2f}' for j in idx]
        if c['impact'] is not None:
            mk[:, 0] = BODY if 'body' in c['name'] else HEAD
            lab[5] += '*'
        lying = c['name'].startswith(('ko_', 'down_', 'getup'))
        acts = c['name'].startswith(('win', 'intro', 'taunt', 'lose'))
        sh.add(c['name'], c['P'][idx], c['R'][idx], lab, marks=mk, cell=(2.1, 1.9) if lying else (1.35, 2.45) if acts else (1.05, 1.95))
    sh.flush()
    pages = {}
    for c in clips:
        g = c['name'].split('_')[0]
        g = {'lupper': 'uppers', 'rupper': 'uppers', 'slipl': 'slips', 'slipr': 'slips', 'ko': 'falls', 'down': 'falls', 'getup': 'falls', 'tired': 'tired', 'hurt': 'tired', 'lose': 'win', 'blockhit': 'blockhit'}.get(g, g)
        pages.setdefault(g, []).append(c)
    for g, cs in pages.items():
        for k in range(0, len(cs), rows):
            ims = [Image.open(os.path.join(single, c['name'] + '.jpg')) for c in cs[k:k + rows]]
            w = max(i.width for i in ims)
            O = Image.new('RGB', (2 * w + 6, sum(i.height // 2 for i in ims)), (255, 255, 255))
            d, y = ImageDraw.Draw(O), 0
            for im, c in zip(ims, cs[k:k + rows]):
                h = im.height // 2
                O.paste(im.crop((0, 0, im.width, h)), (0, y))
                O.paste(im.crop((0, h, im.width, 2 * h)), (w + 6, y))
                d.text((3, y + h - 13), f"{c['name']}   {c['src']}", fill=(255, 255, 255))
                y += h
            O.save(os.path.join(out_dir, f'page_{g}_{k // rows}.jpg'), quality=88)
