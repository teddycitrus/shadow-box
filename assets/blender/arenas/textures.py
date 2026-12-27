"""Draws and prepares every arena texture that is not a plain download.

python assets/blender/arenas/textures.py <CC0 texture dir> <out dir>

Tiles get their normal and occlusion maps baked into the colour as soft relief, because the arenas are
unlit at runtime. Canvases, aprons, posters, neon and screens are original designs drawn here.
"""
import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

SRC, OUT = sys.argv[1:3]
ONLY = set(sys.argv[3:])
os.makedirs(OUT, exist_ok=True)


def font(name, size):
    return ImageFont.truetype(os.path.join(SRC, 'fonts', name + '.ttf'), size)


def noise(w, h, beta, seed, tile=True):
    """1/f noise in 0..1, tileable."""
    r = np.random.default_rng(seed)
    f = np.fft.fft2(r.normal(size=(h, w)))
    fy, fx = np.meshgrid(np.fft.fftfreq(h) * h, np.fft.fftfreq(w) * w, indexing='ij')
    k = np.hypot(fx, fy)
    k[0, 0] = 1
    n = np.real(np.fft.ifft2(f / k ** beta))
    lo, hi = np.percentile(n, [1, 99])
    return np.clip((n - lo) / (hi - lo), 0, 1)


def arr(im):
    return np.asarray(im.convert('RGB')).astype(float) / 255


def img(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255).astype('uint8'))


def lerp(a, b, k):
    if k.ndim == 2:
        k = k[..., None]
    return a * (1 - k) + b * k


def save(im, name, size=None):
    if size:
        im = im.resize(size if isinstance(size, tuple) else (size, size), Image.LANCZOS)
    im.save(os.path.join(OUT, name + '.png'))
    print('wrote', name, im.size, flush=True)


def tile(src, name, relief=.5, light=(-.45, .55), size=1024, tint=(1, 1, 1), sat=1.0, gain=1.0, gamma=1.0, flat=0.0):
    """light is the tangent space direction the relief is shaded from."""
    d = arr(Image.open(f'{SRC}/{src}_diff.jpg'))
    n = arr(Image.open(f'{SRC}/{src}_nor.jpg')) * 2 - 1
    shade = 1 + relief * (n[..., 0] * light[0] + n[..., 1] * light[1]) * 1.6
    if os.path.exists(f'{SRC}/{src}_ao.jpg'):
        shade *= .35 + .65 * arr(Image.open(f'{SRC}/{src}_ao.jpg'))[..., 0]
    d = d * shade[..., None]
    g = d.mean(2, keepdims=True)
    d = (g + (d - g) * sat) * np.array(tint) * gain
    d = d * (1 - flat) + d.mean((0, 1)) * flat
    save(img(np.clip(d, 0, 1) ** gamma), name, size)


def want(name):
    return not ONLY or name in ONLY


def text(d, xy, s, f, fill, anchor='mm', spacing=0, **k):
    if not spacing:
        d.text(xy, s, font=f, fill=fill, anchor=anchor, **k)
        return
    w = sum(d.textlength(c, font=f) + spacing for c in s) - spacing
    x = xy[0] - (w / 2 if anchor[0] == 'm' else 0)
    for c in s:
        d.text((x, xy[1]), c, font=f, fill=fill, anchor='l' + anchor[1], **k)
        x += d.textlength(c, font=f) + spacing


def emblem(size, main=(163, 24, 32), dark=(20, 21, 28), gold=(222, 178, 72), white=(240, 236, 226)):
    """The game's centre ring mark: ring, star, KW."""
    im = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    c = size / 2

    def disc(r, col):
        d.ellipse([c - r * size, c - r * size, c + r * size, c + r * size], fill=col)
    disc(.49, gold)
    disc(.475, main)
    disc(.375, gold)
    disc(.365, dark)
    pts = []
    for i in range(16):
        a = i / 16 * math.tau - math.pi / 2
        r = (.335 if i % 2 == 0 else .17) * size
        pts.append((c + math.cos(a) * r, c + math.sin(a) * r))
    d.polygon(pts, fill=main)
    text(d, (c, c), 'KW', font('RussoOne-Regular', int(size * .25)), white, stroke_width=int(size * .012), stroke_fill=dark)
    f = font('RussoOne-Regular', int(size * .066))
    word = 'KEYBOARD WARRIOR'
    for half, flip in ((word, False), ('CHAMPIONSHIP BOXING', True)):
        n = len(half)
        for i, ch in enumerate(half):
            a = (i - (n - 1) / 2) * (.166 if not flip else -.150)
            t = Image.new('RGBA', (int(size * .12),) * 2, (0, 0, 0, 0))
            text(ImageDraw.Draw(t), (t.width / 2, t.height / 2), ch, f, white)
            t = t.rotate(-math.degrees(a) if not flip else -math.degrees(a), resample=Image.BICUBIC)
            r = .422 * size
            x, y = (c + math.sin(a) * r, c - math.cos(a) * r) if not flip else (c - math.sin(a) * r, c + math.cos(a) * r)
            im.alpha_composite(t, (int(x - t.width / 2), int(y - t.height / 2)))
    return im


def splats(w, h, n, seed, rmin, rmax, soft=2.0):
    """Irregular stain mask, 0..1."""
    r = random.Random(seed)
    m = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(m)
    for _ in range(n):
        x, y, rad = r.gauss(w / 2, w * .24), r.gauss(h / 2, h * .24), r.uniform(rmin, rmax) * r.random()
        for _ in range(int(3 + rad / 2)):
            a, q = r.random() * math.tau, r.random() * rad
            s = rad * r.uniform(.2, .7)
            d.ellipse([x + math.cos(a) * q - s, y + math.sin(a) * q - s, x + math.cos(a) * q + s, y + math.sin(a) * q + s], fill=int(r.uniform(90, 255)))
    return np.asarray(m.filter(ImageFilter.GaussianBlur(soft))).astype(float) / 255


def scuffs(w, h, n, seed, width=(2, 9), length=(20, 170)):
    """Shoe scuffs: short curved strokes, densest in the middle."""
    r = random.Random(seed)
    m = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(m)
    for _ in range(n):
        x, y = r.gauss(w / 2, w * .22), r.gauss(h / 2, h * .22)
        a, k, L = r.random() * math.tau, r.gauss(0, .006), r.uniform(*length)
        pts = []
        for i in range(10):
            pts.append((x, y))
            x += math.cos(a) * L / 10
            y += math.sin(a) * L / 10
            a += k * L / 10
        d.line(pts, fill=int(r.uniform(14, 105)), width=r.randint(*width))
    broken = .35 + .65 * noise(w, h, .9, seed + 60)
    return np.asarray(m.filter(ImageFilter.GaussianBlur(1.8))).astype(float) / 255 * broken


def canvas(name, base, seed, wear, mark, tape, stain=(.36, .2, .13), S=2048):
    """Ring floor seen from above, 7.9 m across including the apron strip."""
    weave = arr(Image.open(f'{SRC}/rough_linen_diff.jpg').resize((512, 512))).mean(2)
    weave = np.tile(weave / weave.mean(), (S // 512, S // 512))
    a = np.ones((S, S, 3)) * np.array(base)
    big, mid = noise(S, S, 1.7, seed), noise(S, S, 1.1, seed + 1)
    a *= (1 - .16 * wear * big - .12 * wear * mid)[..., None] * (1 + (weave - 1) * .35)[..., None]
    # Creases pulled from the corners and lacing.
    yy, xx = np.mgrid[0:S, 0:S] / S - .5
    edge = np.maximum(np.abs(xx), np.abs(yy))
    folds = np.sin((np.arctan2(yy, xx) * 40) + noise(S, S, 2, seed + 2) * 9) * np.clip((edge - .33) * 5, 0, 1)
    a *= (1 + .05 * folds)[..., None]
    if mark:
        for m, (cx, cy), sz, rot, op in mark:
            m = m.resize((int(sz * S),) * 2, Image.LANCZOS).rotate(rot, resample=Image.BICUBIC, expand=True)
            x0, y0 = int(cx * S - m.width / 2), int(cy * S - m.height / 2)
            full = Image.new('RGBA', (S, S), (0, 0, 0, 0))
            full.paste(m, (x0, y0))
            f = np.asarray(full).astype(float) / 255
            worn = np.clip(1.25 - wear * (.35 * mid + .75 * scuffs(S, S, 900, seed + 9, (2, 7)) * 1.2), 0, 1)
            k = f[..., 3] * op * worn
            a = lerp(a, f[..., :3] * (1 + (weave - 1) * .3)[..., None], k)
    # Seams every 2.6 m with stitching, taped on some rings.
    im = img(a)
    d = ImageDraw.Draw(im, 'RGBA')
    for sx in (.335, .665):
        x = sx * S
        d.rectangle([x - 9, 0, x + 9, S], fill=(0, 0, 0, 14))
        d.line([x - 9, 0, x - 9, S], fill=(0, 0, 0, 80), width=2)
        d.line([x + 9, 0, x + 9, S], fill=(255, 255, 255, 40), width=2)
        for y in range(0, S, 9):
            d.line([x - 5, y, x - 5, y + 5], fill=(255, 255, 255, 70), width=1)
            d.line([x + 5, y, x + 5, y + 5], fill=(0, 0, 0, 80), width=1)
    r = random.Random(seed)
    for (x0, y0, L, ang, col) in tape:
        t = Image.new('RGB', (int(L * S), 46), col)
        td = ImageDraw.Draw(t, 'RGBA')
        for _ in range(60):
            x = r.random() * t.width
            td.line([x, 0, x + r.uniform(-12, 12), 46], fill=(0, 0, 0, r.randint(3, 14)), width=r.randint(1, 5))
        t.putalpha(238)
        t = t.rotate(ang, expand=True, resample=Image.BICUBIC)
        im.paste(t, (int(x0 * S), int(y0 * S)), t)
    a = arr(im)
    a = lerp(a, a * np.array([.62, .6, .6]), np.clip(scuffs(S, S, int(1500 * wear), seed + 3) * .75, 0, 1))
    a = lerp(a, a * np.array([.8, .78, .7]), splats(S, S, int(26 * wear), seed + 4, 20, 150, 14) * .5)
    a = lerp(a, a * np.array(stain) * 1.7, splats(S, S, int(60 * wear), seed + 5, 2, 15, 1.4) * .55)
    a = lerp(a, a * np.array([.80, .77, .72]), np.clip((edge - .40) * 6, 0, 1) * mid * .7)
    save(img(a), name)


def strip(name, w, h, draw, grime=.25, seed=5):
    im = Image.new('RGB', (w, h))
    draw(im, ImageDraw.Draw(im))
    a = arr(im)
    n = noise(w, h, 1.4, seed)
    folds = np.sin(np.linspace(0, math.tau * 16, w) + n[0] * 5)[None, :]
    a *= (1 + .045 * folds)[..., None]
    a *= (1 - grime * n)[..., None]
    a *= (1 - grime * .9 * np.clip(np.linspace(-1.2, 1, h), 0, 1) ** 2)[:, None, None]
    save(img(a), name)


def apron_grand(im, d):
    w, h = im.size
    cols = [((122, 14, 24), (222, 178, 72)), ((17, 20, 40), (240, 236, 226)), ((18, 52, 140), (240, 236, 226)), ((17, 20, 40), (222, 178, 72))]
    for i in range(4):
        x0, x1 = i * w // 4, (i + 1) * w // 4
        base, acc = cols[i]
        d.rectangle([x0, 0, x1, h], fill=base)
        d.rectangle([x0, 0, x1, 12], fill=(222, 178, 72))
        d.rectangle([x0, h - 9, x1, h], fill=(222, 178, 72))
        cx = (x0 + x1) / 2
        text(d, (cx, h * .44), 'KEYBOARD WARRIOR', font('RussoOne-Regular', int(h * .27)), acc)
        text(d, (cx, h * .74), 'WORLD CHAMPIONSHIP', font('BebasNeue-Regular', int(h * .17)), (240, 236, 226), spacing=14)
        for s in (-1, 1):
            x = cx + s * w * .096
            for k in range(3):
                q = x + s * k * h * .11
                d.polygon([(q, h * .28), (q + s * h * .07, h * .28), (q + s * h * .16, h * .48), (q + s * h * .07, h * .68), (q, h * .68), (q + s * h * .09, h * .48)], fill=acc)


def poster(i, w=384, h=576):
    """Eight fight bills. Fictional names only."""
    r = random.Random(i * 31 + 5)
    papers = [(226, 208, 168), (214, 60, 44), (238, 226, 196), (28, 34, 62), (234, 190, 62), (222, 216, 204), (38, 38, 40), (190, 40, 38)]
    inks = [(150, 26, 24), (246, 232, 200), (26, 28, 34), (236, 190, 70), (150, 24, 24), (24, 60, 130), (232, 224, 206), (250, 236, 200)]
    bouts = [('ORTEGA', 'VOLKOV', 'SATURDAY JUNE 14', 'CIVIC HALL'), ('REED', 'MORETTI', '12 ROUNDS', 'HARBOR ARENA'), ('CUTLER', 'BYRNE', 'FRIDAY OCT 3', 'UNION HALL'),
             ('OKAFOR', 'DIALLO', 'WORLD TITLE', 'THE GRAND'), ('TANAKA', 'REYES', 'FLYWEIGHTS', 'PIER 9'), ('GOLDEN', 'BELT', 'AMATEUR FINALS', 'DOORS AT SIX'),
             ('VOLKOV', 'BANKS', 'HEAVYWEIGHTS', 'THE FOUNDRY'), ('FIGHT', 'NIGHT', 'TEN BOUTS', 'EVERY FRIDAY')]
    paper, ink = papers[i], inks[i]
    a, b, line, place = bouts[i]
    im = Image.new('RGB', (w, h), paper)
    d = ImageDraw.Draw(im)
    fig = os.path.join(OUT, f'boxer_{i % 4}.png')
    hero = i in (0, 1, 3, 4, 6)
    if hero and os.path.exists(fig):
        f = Image.open(fig).convert('RGBA')
        s = h * .74 / f.height
        f = f.resize((int(f.width * s), int(f.height * s)), Image.LANCZOS)
        if i % 2:
            f = f.transpose(Image.FLIP_LEFT_RIGHT)
        g = f.convert('RGB').convert('L')
        g = ImageEnhance.Contrast(g).enhance(1.5)
        hi = Image.new('RGB', f.size, tuple(int(c * .97) for c in paper) if sum(paper) > 330 else (228, 200, 150))
        lo = Image.new('RGB', f.size, (20, 18, 22))
        duo = Image.composite(hi, lo, g)
        sun = [w / 2 - w * .42, h * .2, w / 2 + w * .42, h * .2 + w * .84]
        d.ellipse(sun, fill=ink)
        im.paste(duo, ((w - f.width) // 2, int(h * .15)), f.split()[3])
    elif not hero:
        for k in range(24):
            a0 = k * 15 + i * 4
            d.pieslice([-w, -h * .55, 2 * w, h * 1.45], a0, a0 + 7.5, fill=tuple(int(paper[c] * .86 + ink[c] * .14) for c in range(3)))
    f1 = font('Anton-Regular', 96)
    while max(d.textlength(a, font=f1), d.textlength(b, font=f1)) > w * .86:
        f1 = font('Anton-Regular', f1.size - 4)
    if hero:
        band = Image.new('RGB', (w, int(h * .345)), ink)
        im.paste(band, (0, int(h * .60)))
        f1 = font('Anton-Regular', min(f1.size, 74))
        text(d, (w / 2, h * .672), a, f1, paper)
        d.line([w * .1, h * .757, w * .41, h * .757], fill=paper, width=4)
        d.line([w * .59, h * .757, w * .9, h * .757], fill=paper, width=4)
        text(d, (w / 2, h * .757), 'VS', font('AlfaSlabOne-Regular', 25), paper)
        text(d, (w / 2, h * .842), b, f1, paper)
        text(d, (w / 2, h * .065), line, font('BebasNeue-Regular', 54), ink)
        text(d, (w / 2, h * .125), 'LIVE BOXING', font('BebasNeue-Regular', 26), ink, spacing=8)
    else:
        text(d, (w / 2, h * .12), line, font('BebasNeue-Regular', 50), ink)
        text(d, (w / 2, h * .33), a, f1, ink)
        text(d, (w / 2, h * .49), 'VS' if i == 2 else '*', font('AlfaSlabOne-Regular', 34), ink)
        text(d, (w / 2, h * .62), b, f1, ink)
        d.line([w * .1, h * .76, w * .9, h * .76], fill=ink, width=5)
        text(d, (w / 2, h * .83), 'TICKETS AT THE DOOR', font('BebasNeue-Regular', 34), ink)
    text(d, (w / 2, h * .965), place, font('BebasNeue-Regular', 30), ink, spacing=5)
    q = arr(im)
    n, m = noise(w, h, 1.5, i + 50), noise(w, h, 1.0, i + 90)
    q = lerp(q, np.ones_like(q) * np.array([.80, .72, .55]), n * .34)
    q *= (1 - .18 * m)[..., None]
    im = img(q)
    d = ImageDraw.Draw(im, 'RGBA')
    for t in (.33, .66):
        d.line([0, h * t, w, h * t + r.uniform(-2, 2)], fill=(255, 255, 255, 46), width=2)
        d.line([0, h * t + 2, w, h * t + 2], fill=(0, 0, 0, 46), width=2)
    # Tape or missing corners.
    for cx, cy in ((0, 0), (w, 0), (0, h), (w, h)):
        if r.random() < .6:
            s = r.uniform(26, 44)
            d.polygon([(cx - s, cy), (cx, cy - s), (cx + s, cy), (cx, cy + s)], fill=(226, 214, 176, 190))
    return im


def posters():
    im = Image.new('RGB', (1536, 1152))
    for i in range(8):
        im.paste(poster(i), ((i % 4) * 384, (i // 4) * 576))
    save(im, 'posters')


def glow_text(s, f, col, w, h, core=(255, 255, 255), stroke=0):
    """Neon tube lettering: hollow bright outline with a soft halo, on black."""
    m = Image.new('L', (w, h), 0)
    text(ImageDraw.Draw(m), (w / 2, h / 2), s, f, 255, stroke_width=stroke)
    return neon(m, col, core)


def neon(mask, col, core=(255, 255, 255), halo=1.0):
    k = np.asarray(mask).astype(float) / 255
    s = mask.size[1] / 256
    out = np.zeros(mask.size[::-1] + (3,))
    col = np.array(col) / 255
    for rad, g in ((26 * s, .55 * halo), (10 * s, .6 * halo), (3 * s, .8)):
        out += np.asarray(mask.filter(ImageFilter.GaussianBlur(rad))).astype(float)[..., None] / 255 * col * g
    return np.clip(out + k[..., None] * (np.array(core) / 255 * .75 + col * .35), 0, 1)


def led():
    """Four strips that scroll sideways: title, chevrons, house ads, colour bars."""
    w, h = 2048, 256
    im = Image.new('RGB', (w, h), (0, 0, 0))
    d = ImageDraw.Draw(im)
    f = font('RussoOne-Regular', 46)
    d.rectangle([0, 0, w, 63], fill=(10, 8, 22))
    for i in range(2):
        text(d, ((i + .5) * w / 2, 32), 'KEYBOARD WARRIOR', f, (255, 255, 255))
        text(d, (i * w / 2 + 2, 32), '*', font('RussoOne-Regular', 80), (250, 190, 60), anchor='lm')
    d.rectangle([0, 64, w, 127], fill=(6, 8, 26))
    for i in range(32):
        x = i * 64
        c = (30, 90, 255) if i % 2 else (215, 26, 44)
        d.polygon([(x + 8, 68), (x + 36, 68), (x + 58, 96), (x + 36, 124), (x + 8, 124), (x + 30, 96)], fill=c)
    d.rectangle([0, 128, w, 191], fill=(18, 6, 8))
    for i, (s, c) in enumerate((('CORNER COFFEE', (255, 196, 90)), ('IRON ROPE GYM', (240, 240, 240)), ('LAST BELL DINER', (110, 220, 255)), ('NIGHT BUS TAXI', (255, 220, 70)))):
        text(d, ((i + .5) * w / 4, 160), s, font('BebasNeue-Regular', 54), c, spacing=3)
    for x in range(0, w, 16):
        k = .5 + .5 * math.sin(x / w * math.tau * 2)
        d.rectangle([x, 192, x + 13, 255], fill=(int(30 + 190 * k), 24, int(60 + 190 * (1 - k))))
    a = arr(im)
    yy, xx = np.mgrid[0:h, 0:w]
    a *= (.72 + .28 * ((xx % 4 < 3) & (yy % 4 < 3)))[..., None]
    save(img(a), 'led')


def boxer(i, height, tint):
    p = os.path.join(OUT, f'boxer_{i}.png')
    if not os.path.exists(p):
        return None
    f = Image.open(p).convert('RGBA')
    f = f.resize((int(f.width * height / f.height), height), Image.LANCZOS)
    g = np.asarray(ImageEnhance.Contrast(f.convert('RGB').convert('L')).enhance(1.35)).astype(float) / 255
    c = lerp(np.zeros(g.shape + (3,)), np.ones(g.shape + (3,)) * np.array(tint) / 255 * 1.02, np.clip(g * 1.1 - .06, 0, 1) ** 1.25)
    out = img(c).convert('RGBA')
    out.putalpha(f.split()[3])
    return out


def screens():
    """Two big screen pictures, stacked; the runtime flips between them."""
    w, h = 1024, 1024
    im = Image.new('RGB', (w, h))
    d = ImageDraw.Draw(im)
    for y in range(512):
        k = y / 512
        d.line([0, y, w // 2, y], fill=(int(90 - 60 * k), 6, 14))
        d.line([w // 2, y, w, y], fill=(6, 18, int(110 - 70 * k)))
    for k in range(-6, 22):
        d.polygon([(k * 60, 0), (k * 60 + 18, 0), (k * 60 - 122, 512), (k * 60 - 140, 512)], fill=(120, 16, 26) if k * 60 < w * .5 else (16, 36, 130))
    for i, x, t, flip in ((0, .20, (255, 196, 170), False), (1, .80, (176, 206, 255), True)):
        b = boxer(i, 560, t)
        if b:
            b = b.transpose(Image.FLIP_LEFT_RIGHT) if flip else b
            im.paste(b, (int(x * w - b.width / 2), 26), b)
    d.polygon([(w * .40, 0), (w * .66, 0), (w * .60, 512), (w * .34, 512)], fill=(10, 10, 18))
    text(d, (w / 2, 150), 'TITLE', font('Anton-Regular', 104), (250, 200, 80))
    text(d, (w / 2, 270), 'FIGHT', font('Anton-Regular', 104), (245, 242, 235))
    d.rectangle([w * .5 - 84, 372, w * .5 + 60, 424], fill=(214, 22, 36))
    text(d, (w * .5 - 12, 398), 'LIVE', font('RussoOne-Regular', 38), (255, 255, 255))
    two = Image.new('RGB', (w, 512), (8, 9, 18))
    dt = ImageDraw.Draw(two)
    for k in range(36):
        dt.pieslice([w / 2 - 800, 256 - 800, w / 2 + 800, 256 + 800], k * 10, k * 10 + 5, fill=(18, 20, 44))
    im.paste(two, (0, 512))
    e = emblem(430)
    im.paste(e, (w // 2 - 215, 768 - 215), e)
    for s in (-1, 1):
        text(d, (w / 2 + s * 360, 735), 'ROUND' if s < 0 else 'BY', font('BebasNeue-Regular', 74), (222, 178, 72))
        text(d, (w / 2 + s * 360, 805), 'BY' if s < 0 else 'ROUND', font('BebasNeue-Regular', 74), (240, 236, 226))
    a = arr(im)
    yy, xx = np.mgrid[0:h, 0:w]
    a *= (.8 + .2 * ((xx % 3 < 2) & (yy % 3 < 2)))[..., None]
    save(img(a), 'screens')


def glove_mask(w, h):
    m = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(m)
    s = h / 256
    X = lambda *p: [(w / 2 + (x - 128) * s, y * s) for x, y in p]
    lw = int(7 * s)
    d.arc([w / 2 - 78 * s, 26 * s, w / 2 + 62 * s, 166 * s], 150, 405, fill=255, width=lw)
    d.line(X((57, 112), (62, 160), (74, 178)), fill=255, width=lw, joint='curve')
    d.line(X((180, 138), (166, 166), (160, 180)), fill=255, width=lw, joint='curve')
    d.arc([w / 2 - 104 * s, 84 * s, w / 2 - 36 * s, 150 * s], 60, 300, fill=255, width=lw)
    d.rounded_rectangle([w / 2 - 58 * s, 180 * s, w / 2 + 38 * s, 230 * s], int(8 * s), outline=255, width=lw)
    d.line(X((92, 180), (92, 230)), fill=255, width=lw // 2)
    return m


def neon_signs():
    """Rooftop neon atlas on black: 0 BOXING with glove, 1 vertical HOTEL, 2 LATE ROUNDS script, 3 arrow, 4 NOODLES, 5 24 H."""
    W = 1024
    a = np.zeros((W, W, 3))

    def put(x, y, block):
        h, w, _ = block.shape
        a[y:y + h, x:x + w] = np.maximum(a[y:y + h, x:x + w], block)
    m = Image.new('L', (768, 256), 0)
    text(ImageDraw.Draw(m), (384, 140), 'BOXING', font('Monoton-Regular', 146), 255)
    put(0, 0, neon(m, (255, 36, 62), (255, 190, 180)))
    put(768, 0, neon(glove_mask(256, 256), (255, 120, 30), (255, 230, 190)))
    m = Image.new('L', (192, 768), 0)
    dd = ImageDraw.Draw(m)
    dd.rounded_rectangle([14, 14, 178, 754], 24, outline=255, width=7)
    for i, c in enumerate('HOTEL'):
        text(dd, (96, 90 + i * 146), c, font('TiltNeon', 150), 255)
    put(0, 256, neon(m, (40, 150, 255), (215, 240, 255), .8))
    m = Image.new('L', (640, 256), 0)
    text(ImageDraw.Draw(m), (320, 118), 'Late Rounds', font('Pacifico-Regular', 104), 0, stroke_width=4, stroke_fill=255)
    put(224, 256, neon(m, (255, 60, 190), (255, 215, 245)))
    m = Image.new('L', (256, 160), 0)
    dd = ImageDraw.Draw(m)
    dd.line([(20, 80), (200, 80)], fill=255, width=9)
    dd.line([(160, 34), (226, 80), (160, 126)], fill=255, width=9, joint='curve')
    put(224, 540, neon(m, (255, 180, 40), (255, 240, 200)))
    m = Image.new('L', (512, 160), 0)
    text(ImageDraw.Draw(m), (256, 78), 'NOODLES', font('TiltNeon', 108), 255)
    put(500, 540, neon(m, (60, 255, 150), (225, 255, 235)))
    m = Image.new('L', (256, 220), 0)
    dd = ImageDraw.Draw(m)
    dd.ellipse([24, 10, 232, 210], outline=255, width=8)
    text(dd, (128, 108), '24H', font('TiltNeon', 104), 255)
    put(224, 740, neon(m, (255, 70, 40), (255, 225, 205)))
    m = Image.new('L', (512, 220), 0)
    text(ImageDraw.Draw(m), (256, 105), 'LAST BELL', font('Monoton-Regular', 84), 255)
    put(500, 740, neon(m, (120, 80, 255), (230, 220, 255)))
    save(img(a), 'neon')


def facades():
    """City windows at night: four building styles, 8 px per window, 64 by 64 windows each."""
    S = 1024
    r = np.random.default_rng(12)
    a = np.zeros((S, S, 3))
    warm = np.array([[255, 176, 92], [255, 200, 130], [255, 152, 70], [235, 226, 205], [190, 214, 255], [255, 214, 150]]) / 255
    for q in range(4):
        ox, oy = (q % 2) * 512, (q // 2) * 512
        wall = [(.030, .026, .034), (.020, .024, .036), (.040, .030, .030), (.016, .020, .032)][q]
        a[oy:oy + 512, ox:ox + 512] = wall
        floor_lit = np.clip(r.normal([.30, .42, .26, .55][q], .2, 64), .03, .95)
        for fy in range(64):
            office = r.random() < [.05, .35, .03, .5][q]
            tone = warm[r.integers(3, 5)] if office else None
            for fx in range(64):
                p = floor_lit[fy] if not office else .8
                on = r.random() < p * .62
                c = tone if tone is not None and on else warm[r.choice(6, p=[.3, .24, .14, .16, .06, .1])]
                v = (r.random() ** 1.7 * .85 + .15) if on else .012 + .03 * r.random()
                x, y = ox + fx * 8, oy + fy * 8
                ww, hh = [(4, 5), (7, 4), (3, 5), (7, 6)][q]
                x0, y0 = x + (8 - ww) // 2, y + (8 - hh) // 2
                cc = c * v if on else np.array([.35, .5, .75]) * v
                a[y0:y0 + hh, x0:x0 + ww] = cc
                if on and r.random() < .4:
                    a[y0:y0 + hh // 2, x0:x0 + ww] *= .45
            if q == 2 and fy % 8 == 0:
                a[oy + fy * 8, ox:ox + 512] = (.07, .055, .05)
    save(img(a), 'facades')


def sky():
    """Night sky over a city, 360 degrees by 0 to 90. Clouds take the street glow from below."""
    w, h = 2048, 512
    y = np.linspace(1, 0, h)[:, None]
    base = np.array([.013, .020, .050]) + np.array([.25, .105, .075]) * np.exp(-y[..., None] * 9) + np.array([.07, .035, .10]) * np.exp(-y[..., None] * 3.2)
    n = noise(w, h * 2, 1.75, 41)[:h]
    m = noise(w, h * 2, 1.35, 42)[:h]
    c = np.clip((n * .7 + m * .45 - .55) * 2.2, 0, 1) * (.25 + .75 * np.exp(-y * 1.6))
    cloud = np.array([.24, .13, .15]) * np.exp(-y[..., None] * 3.0) + np.array([.045, .040, .075])
    a = lerp(base * np.ones((h, w, 3)), cloud * (.65 + .7 * m[..., None]), c * .75)
    r = np.random.default_rng(4)
    for _ in range(420):
        sx, sy = r.integers(0, w), int(r.random() ** 1.6 * h * .75)
        if c[sy, sx] < .15:
            a[sy, sx] += r.random() ** 3 * .7
    save(img(a), 'sky')


def gym_signs():
    """RGBA atlas: chalk board, painted notices, mural lettering."""
    im = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Chalk board 0..640 x 0..448.
    n = noise(640, 448, 1.3, 8)
    b = np.ones((448, 640, 3)) * np.array([.075, .10, .088]) + n[..., None] * .055 + noise(640, 448, 1.9, 9)[..., None] * .045
    im.paste(img(b), (0, 0))
    f = lambda s: font('PermanentMarker-Regular', s)
    chalk = (226, 228, 220, 215)
    d.text((36, 22), 'TODAY', font=f(52), fill=(240, 216, 120, 220))
    d.line([36, 88, 240, 84], fill=chalk, width=4)
    for i, s in enumerate(('rope  3 x 3', 'shadow  4 rds', 'heavy bag  6 rds', 'spar  cutler / reed', 'abs  300')):
        d.text((40, 104 + i * 62), s, font=f(38), fill=chalk)
        d.rectangle([400, 118 + i * 62, 424, 142 + i * 62], outline=chalk, width=3)
        if i in (0, 1, 3):
            d.line([(402, 130 + i * 62), (411, 142 + i * 62), (432, 108 + i * 62)], fill=chalk, width=4)
    d.text((468, 30), 'KEEP YOUR', font=f(27), fill=(150, 200, 235, 210))
    d.text((468, 62), 'HANDS UP', font=f(27), fill=(150, 200, 235, 210))
    for i, y in enumerate((150, 190, 230, 270, 310)):
        d.text((478, y), ('mon 6', 'tue 6', 'wed 7', 'thu 6', 'fri SPAR')[i], font=f(24), fill=(214, 216, 210, 190))
    # Notices.
    def plate(x, y, w, h, bg, lines, col):
        d.rounded_rectangle([x, y, x + w, y + h], 8, fill=bg)
        d.rounded_rectangle([x + 6, y + 6, x + w - 6, y + h - 6], 6, outline=col, width=3)
        for k, (s, sz) in enumerate(lines):
            text(d, (x + w / 2, y + h * (k + 1) / (len(lines) + 1)), s, font('BebasNeue-Regular', sz), col)
    plate(656, 0, 360, 140, (226, 220, 200, 255), [('NO SPITTING', 62), ('USE THE BUCKET', 40)], (150, 26, 24, 255))
    plate(656, 152, 360, 140, (24, 60, 110, 255), [('WRAP YOUR HANDS', 54), ('EVERY TIME', 44)], (236, 230, 214, 255))
    plate(656, 304, 170, 144, (200, 44, 34, 255), [('EXIT', 88)], (246, 240, 226, 255))
    plate(846, 304, 170, 144, (232, 190, 60, 255), [('DUES', 50), ('FRIDAY', 50)], (30, 26, 24, 255))
    # Mural, white and worn, 1024 x 330.
    mm = Image.new('L', (1024, 330), 0)
    md = ImageDraw.Draw(mm)
    text(md, (512, 128), 'IRON CORNER', font('AlfaSlabOne-Regular', 112), 255)
    text(md, (512, 262), 'BOXING CLUB', font('BebasNeue-Regular', 104), 255, spacing=22)
    md.rectangle([30, 206, 994, 213], fill=255)
    worn = np.clip(1.25 - 1.1 * noise(1024, 330, 1.0, 77) * noise(1024, 330, 1.6, 78), 0, 1) * np.clip(noise(1024, 330, .7, 79) * 2.4 + .12, 0, 1)
    al = np.asarray(mm).astype(float) / 255 * np.clip(worn, .0, .94)
    mural = np.zeros((330, 1024, 4))
    mural[..., :3] = (.90, .87, .78)
    mural[..., 3] = al
    im.paste(Image.fromarray((mural * 255).astype('uint8'), 'RGBA'), (0, 470))
    # Flag style pennant and a faded round bell label.
    e = emblem(200)
    im.paste(e, (12, 812), e)
    for k, (c, s) in enumerate((((150, 26, 24, 255), 'CITY 1978'), ((24, 50, 110, 255), 'STATE 1984'), ((26, 90, 60, 255), 'CITY 1991'), ((190, 140, 40, 255), 'NATIONAL 2003'))):
        x = 226 + k * 200
        d.polygon([(x, 812), (x + 180, 812), (x + 180, 972), (x + 90, 1016), (x, 972)], fill=c)
        d.rectangle([x, 812, x + 180, 824], fill=(230, 220, 190, 255))
        for j, t in enumerate(s.split()):
            text(d, (x + 90, 866 + j * 56), t, font('BebasNeue-Regular', 46), (238, 230, 206, 255))
    save(im, 'gym_signs')


def graffiti():
    """Rooftop paint: tag lettering and a wheatpaste strip, RGBA."""
    im = Image.new('RGBA', (1024, 512), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    f = font('PermanentMarker-Regular', 190)
    for dx, dy, c in ((9, 10, (16, 14, 24, 235)), (0, 0, (238, 76, 150, 240))):
        d.text((24 + dx, 2 + dy), 'ROUND 12', font=f, fill=c, stroke_width=7, stroke_fill=(16, 14, 24, 240) if dx else (250, 235, 240, 240))
    d.text((60, 268), 'no judges up here', font=font('PermanentMarker-Regular', 74), fill=(120, 220, 230, 225))
    d.text((640, 396), 'KW', font=font('RussoOne-Regular', 100), fill=(240, 200, 70, 225))
    a = np.asarray(im).astype(float) / 255
    a[..., 3] *= np.clip(1.45 - noise(1024, 512, 1.0, 5) * .9, 0, 1) * np.clip(.35 + noise(1024, 512, .8, 6) * 1.4, 0, 1)
    save(Image.fromarray((a * 255).astype('uint8'), 'RGBA'), 'graffiti')


def daylight():
    """What is outside the gym windows: burnt out sky with soft roof shapes."""
    w, h = 512, 512
    y = np.linspace(0, 1, h)[:, None, None]
    a = np.ones((h, w, 3)) * (np.array([.93, .965, 1.0]) * (1 - y) + np.array([1.0, .965, .90]) * y)
    im = img(a)
    d = ImageDraw.Draw(im)
    r = random.Random(3)
    x = 0
    while x < w:
        bw, top = r.randint(50, 130), r.randint(300, 420)
        c = r.randint(176, 214)
        d.rectangle([x, top, x + bw, h], fill=(c, c - 6, c - 14))
        x += bw
    save(im.filter(ImageFilter.GaussianBlur(7)), 'daylight')


if __name__ == '__main__':
    TILES = {
        'brick_red': ('red_brick_plaster_patch_02', dict(relief=.8, gain=.92)),
        'brick_old': ('brick_wall_005', dict(relief=.7, gain=.9, sat=.9)),
        'brick_dark': ('brick_wall_10', dict(relief=.8, gain=1.15)),
        'brick_paint': ('painted_worn_brick', dict(relief=.8, sat=.35, gain=1.1)),
        'plaster': ('damaged_plaster', dict(relief=.6)),
        'floor_wood': ('old_wood_floor', dict(relief=.5, gain=1.35)),
        'planks': ('wooden_planks', dict(relief=.6)),
        'ply': ('plywood', dict(relief=.4)),
        'concrete': ('concrete_floor_worn_001', dict(relief=.6)),
        'concrete_wall': ('concrete_wall_008', dict(relief=.6)),
        'roof_felt': ('bitumen', dict(relief=.7)),
        'asphalt': ('asphalt_02', dict(relief=.7, gain=.8, tint=(1, .98, 1.04))),
        'rubber': ('rubber_tiles', dict(relief=.6)),
        'leather': ('fabric_leather_01', dict(relief=.6, sat=0, gain=3.4, size=512, flat=.78)),
        'cloth': ('rough_linen', dict(relief=.5, sat=0, gain=1.5, size=512)),
        'metal': ('rusty_painted_metal', dict(relief=.6, sat=.9)),
        'metal_flat': ('green_metal_rust', dict(relief=.6, sat=.12, gain=3.6, size=512, flat=.35)),
        'corrugated': ('corrugated_iron_02', dict(relief=.9, gain=1.1)),
        'tread': ('metal_plate', dict(relief=.8, sat=.4, size=512)),
        'carpet': ('dirty_carpet', dict(relief=.5, sat=.3, gain=3.2, size=512)),
    }
    for name, (src, k) in TILES.items():
        if want(name):
            if os.path.exists(f'{SRC}/{src}_diff.jpg') and os.path.exists(f'{SRC}/{src}_nor.jpg'):
                tile(src, name, **k)
            else:
                print('missing', src)
    if want('canvas_grand'):
        gold = emblem(1024)
        canvas('canvas_grand', (.80, .785, .75), 11, .45, [(gold, (.5, .5), .34, 0, .93)], [])
    if want('canvas_gym'):
        e = emblem(1024, main=(120, 30, 32), gold=(190, 180, 160), white=(214, 210, 196))
        canvas('canvas_gym', (.50, .545, .50), 21, 1.0, [(e, (.5, .5), .26, 0, .55)],
               [(.33, .30, .22, 3, (168, 170, 170)), (.61, .55, .14, 86, (168, 170, 170)), (.45, .70, .17, -20, (60, 62, 66)), (.24, .58, .10, 40, (168, 170, 170))])
    if want('canvas_roof'):
        e = emblem(1024, main=(30, 34, 46), gold=(232, 70, 120), white=(240, 236, 226), dark=(16, 18, 28))
        canvas('canvas_roof', (.37, .43, .53), 31, .95, [(e, (.5, .5), .30, 0, .8)],
               [(.66, .28, .16, 12, (190, 176, 60)), (.28, .66, .20, -4, (150, 152, 156))])
    if want('apron_grand'):
        strip('apron_grand', 4096, 256, apron_grand, grime=.16)
    for name, fn in (('posters', posters), ('led', led), ('screens', screens), ('neon', neon_signs), ('facades', facades), ('sky', sky),
                     ('gym_signs', gym_signs), ('graffiti', graffiti), ('daylight', daylight)):
        if want(name):
            fn()
