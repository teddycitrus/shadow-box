"""Trains the strike network: is this hand being thrown right now, judged from a fifth of a second of
picture around the player and the tracked joints. Needs numpy and torch (CPU is enough).

  1. Serve a folder that stores what is posted to /save/<name>, then open on the dev server
       /dev/clips.html?save=<url>/save/                       the labelled clips, after tests/fixtures/external/fetch.mjs;
                                                              delete them and their .u8 files when done
       /dev/synth.html?clips=200&seed=1&save=<url>/save/      the game's own fighters, filmed
     and put the files into <data>/real and <data>/syn.
  2. npx tsx assets/strike-net/joints.ts <data>/joints.json   recordings that hold joints only
  3. python train.py <data> --cv                              honest scores: every person held out in turn
  4. python train.py <data> --final client/public/models/strike.bin
"""
import glob, json, math, os, struct, sys, time
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F

A = sys.argv[1:]
arg = lambda k, d: type(d)(A[A.index(k) + 1]) if k in A else d
DATA = A[0] if A and not A[0].startswith('-') else '.'
# Keep in step with client/src/tracking/strike-net.ts.
N, SPAN, UP, STEPS = 48, 3.6, 1.95, [0, .034, .068, .102, .17]
# The game averages this many networks.
COUNT = arg('--nets', 3)
KIND = {'straight': 0, 'hook': 1, 'uppercut': 2}
JOINTS = ['nose', 'lEar', 'rEar', 'lShoulder', 'rShoulder', 'lElbow', 'rElbow', 'lWrist', 'rWrist']
SWAP = [0, 2, 1, 4, 3, 6, 5, 8, 7]
# Clips of the same person are held out together.
PERSON = {'neg-dorm-talk': 'dorm-webcam', 'neg-cap-and-glove': 'hangout-slips', 'neg-hands-talk': 'hangout-slips'}
# A punch counts as going out from this long before full extension to this long after; around that is unclear.
GOING, UNCLEAR = (-.105, .036), (-.22, .13)
torch.set_num_threads(arg('--threads', 6))
if sys.platform == 'win32':
    # Windows moves background work to slow cores and clocks; ask it not to.
    import ctypes
    k32 = ctypes.windll.kernel32
    k32.GetCurrentProcess.restype = ctypes.c_void_p
    k32.SetProcessInformation(ctypes.c_void_p(k32.GetCurrentProcess()), 4, (ctypes.c_uint32 * 3)(1, 1, 0), 12)
rng = np.random.default_rng(arg('--seed', 1))


def follow(kp, t):
    """Neck position and player size per frame, exactly as the game follows them."""
    ls, rs, no = kp[:, 3, :2], kp[:, 4, :2], kp[:, 0, :2]
    mid = (ls + rs) / 2
    size = np.maximum(np.hypot(*(ls - rs).T), np.hypot(*(no - mid).T) * 1.15)
    neck, sc = np.zeros((len(t), 2)), np.zeros(len(t))
    m, s, last = mid[0].copy(), size[0], t[0]
    for i in range(len(t)):
        dt, last = t[i] - last, t[i]
        s += (np.clip(size[i], s * .6, s * 1.5) - s) * (1 - math.exp(-dt / 1.2))
        m += (mid[i] - m) * (1 - math.exp(-dt / .09))
        neck[i], sc[i] = m, s
    return neck, sc


class Clip:
    def __init__(s, name, t, kp, imgs, punches, person, frm=.1, to=1e9, ignore=(), synthetic=False):
        s.name, s.t, s.kp, s.imgs, s.person, s.synthetic = name, t, kp, imgs, person, synthetic
        s.pun = [(p['t'], p['hand'], p.get('type') or 'unclear') for p in punches]
        s.frm, s.to = max(frm, .1), min(to, t[-1])
        s.ignore = [(g['from'], g['to']) for g in ignore if g.get('what', 'punch') != 'defense']
        s.H = imgs.shape[1] if imgs is not None else 1
        s.neck, s.sc = follow(kp, t)

    def idx(s, t):
        return np.clip(np.searchsorted(s.t, np.asarray(t) + 1e-4) - 1, 0, len(s.t) - 1)

    def label(s, i, hand):
        t = s.t[i]
        if t < s.frm or t > s.to or any(a - .1 <= t <= b + .1 for a, b in s.ignore): return -1, -1
        y = 0
        for tp, h, kind in s.pun:
            if h != hand: continue
            if GOING[0] <= t - tp <= GOING[1]: return 1, KIND.get(kind, -1)
            if UNCLEAR[0] < t - tp < UNCLEAR[1]: y = -1
        return y, -1


def load():
    out = []
    for f in sorted(glob.glob(f'{DATA}/real/*.json') + glob.glob(f'{DATA}/syn/*.json')):
        m = json.load(open(f))
        kp = np.array(m['pts'], np.float32).reshape(len(m['pts']), -1, 3)[:, [m['joints'].index(j) for j in JOINTS]]
        # The clips of other people are kept as joints only; their pictures are there only right after /dev/clips.html.
        pix = f[:-5] + '.u8'
        imgs = np.fromfile(pix, np.uint8).reshape(-1, m['h'], m['w']) if os.path.exists(pix) else None
        syn = not m.get('real')
        out.append(Clip(m['name'], np.arange(len(kp)) / m['fps'], kp, imgs, m['punches'], 'synthetic' if syn else PERSON.get(m['name'], m['name']),
                        m.get('from', .1), m.get('to', 1e9), m.get('ignore') or (), syn))
    if os.path.exists(f'{DATA}/joints.json'):
        for u in json.load(open(f'{DATA}/joints.json')):
            out.append(Clip(u['name'], np.array(u['t']), np.array(u['kp'], np.float32), None, u['punches'], u['person'], u['from'], u['to'],
                            [{'from': q['t'] - .2, 'to': q['t'] + .15} for q in u['unclear']]))
    return out


class Bank:
    """All pictures in one array, cropped a batch at a time."""
    def __init__(s, clips):
        s.base, n, px = {}, 0, []
        for c in clips:
            s.base[id(c)] = n
            if c.imgs is not None: px.append(c.imgs.reshape(-1)); n += c.imgs.size
        s.px = torch.from_numpy(np.concatenate(px)) if px else torch.zeros(1, dtype=torch.uint8)
        g = ((np.arange(N) + .5) / N * SPAN).astype(np.float32)
        s.gx, s.gy = np.meshgrid(g - SPAN / 2, g - UP)

    def batch(s, items, aug):
        B, T = len(items), len(STEPS)
        speed, size, off, turn = np.ones(B), np.ones(B), np.zeros((B, 2)), np.zeros(B)
        if aug: speed, size, off, turn = rng.uniform(.65, 1.45, B), np.exp(rng.normal(0, .13, B)), rng.normal(0, .09, (B, 2)), rng.normal(0, .07, B)
        base, hw, neck, sc, H = np.zeros((B, T), np.int64), np.ones((B, 2), np.int64), np.zeros((B, 2)), np.zeros(B), np.zeros(B)
        kp, has, flip = np.zeros((B, T, 9, 3), np.float32), np.zeros(B, bool), np.zeros(B, bool)
        for b, (c, i, hand) in enumerate(items):
            ids = c.idx(c.t[i] - np.array(STEPS) * speed[b])
            sc[b], neck[b], flip[b], kp[b] = c.sc[i] * size[b], c.neck[i], hand == 'right', c.kp[ids]
            if c.imgs is not None:
                has[b], hw[b], H[b] = True, c.imgs.shape[1:], c.H
                base[b] = s.base[id(c)] + ids * c.imgs[0].size
        f4 = lambda a: a.astype(np.float32)[:, None, None]
        gx, gy = np.where(flip[:, None, None], -s.gx, s.gx), s.gy
        co, si, S = f4(np.cos(turn)), f4(np.sin(turn)), f4(sc * H)
        x0, y0 = f4((neck[:, 0] + off[:, 0] * sc) * H), f4((neck[:, 1] + off[:, 1] * sc) * H)
        hh, ww = hw[:, 0][:, None, None], hw[:, 1][:, None, None]
        # A close player covers several picture pixels per crop pixel; the game averages four of them then.
        step = sc * H * SPAN / N
        tap = np.where(step > 1.6, step / 4, 0)
        im = 0
        for ty in (-1, 1):
            for tx in (-1, 1):
                x = np.floor(x0 + (gx * co - gy * si) * S + f4(tap * tx)).astype(np.int32)
                y = np.floor(y0 + (gx * si + gy * co) * S + f4(tap * ty)).astype(np.int32)
                ok = (x >= 0) & (y >= 0) & (x < ww) & (y < hh) & has[:, None, None]
                at = np.where(ok, y * ww + x, 0)[:, None] + base[:, :, None, None]
                im = im + s.px[torch.from_numpy(at)].float() * torch.from_numpy(ok)[:, None]
            if not tap.any(): break
        im = im / (255 * (4 if tap.any() else 2))
        if aug:
            u = lambda a, b: torch.from_numpy(rng.uniform(a, b, (B, 1, 1, 1)).astype(np.float32))
            im = ((im - .5) * u(.6, 1.4) + .5 + u(-.15, .15)).clamp(0, 1) ** torch.exp(u(-.4, .4))
            im = im + torch.randn_like(im) * u(0, .03)
            im[torch.from_numpy(~has)] = 0
        kp[..., :2] = (kp[..., :2] - neck[:, None, None]) / sc[:, None, None, None]
        if aug:
            kp[..., :2] += rng.normal(0, .025, kp[..., :2].shape)
            X, Y = kp[..., 0] * co + kp[..., 1] * si, -kp[..., 0] * si + kp[..., 1] * co
            kp[..., 0], kp[..., 1] = X, Y
        kp[flip] = kp[flip][:, :, SWAP]
        kp[flip, :, :, 0] *= -1
        im = im - im.mean((1, 2, 3), keepdim=True)
        im = im / (im.std((1, 2, 3), keepdim=True) + .05)
        kp[..., :2] = np.clip(kp[..., :2], -6, 6)
        return im.float(), torch.from_numpy(kp.reshape(B, -1))


class Net(nn.Module):
    def __init__(s):
        super().__init__()
        s.c1, s.c2 = nn.Conv2d(len(STEPS), 12, 5, 2, 2), nn.Conv2d(12, 24, 3, 2, 1)
        s.c3, s.c4 = nn.Conv2d(24, 32, 3, 2, 1), nn.Conv2d(32, 32, 3, 2, 1)
        s.f1, s.k1, s.k2 = nn.Linear(32 * 9, 48), nn.Linear(len(STEPS) * 27, 64), nn.Linear(64, 48)
        s.m, s.o, s.d = nn.Linear(96, 48), nn.Linear(48, 4), nn.Dropout(.3)

    def forward(s, im, kp):
        x = im
        for c in (s.c1, s.c2, s.c3, s.c4): x = F.relu(c(x))
        a, b = F.relu(s.f1(s.d(x.flatten(1)))), F.relu(s.k2(F.relu(s.k1(kp))))
        return s.o(s.d(F.relu(s.m(torch.cat([a, b], 1)))))


def train(clips, epochs, mix=.5, per=6000, size=(40, 56, 32), seed=1):
    torch.manual_seed(seed)
    net, bank, B = Net(), Bank(clips), sum(size)
    opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=2e-2)
    sch = torch.optim.lr_scheduler.OneCycleLR(opt, 4e-3, epochs * (per // B))
    items = [(c, i, h) + c.label(i, h) for c in clips for i in range(6, len(c.t)) for h in ('left', 'right')]

    def fast(x):
        c, i, h = x[:3]
        j, a = 7 if h == 'left' else 8, int(c.idx(c.t[i] - .07))
        return np.hypot(*(c.kp[i, j, :2] - c.kp[a, j, :2])) / c.sc[i] > .18
    pos, neg = [x for x in items if x[3] == 1], [x for x in items if x[3] == 0]
    # Fast hands that are not punches are the hard ones.
    pools = [([x for x in p if not x[0].synthetic], [x for x in p if x[0].synthetic]) for p in (pos, [x for x in neg if fast(x)], neg)]

    def draw(k):
        real, syn = pools[k]
        m = int(round(size[k] * mix)) if syn else 0
        return [real[j] for j in rng.integers(len(real), size=size[k] - m)] + ([syn[j] for j in rng.integers(len(syn), size=m)] if m else [])
    for _ in range(epochs * (per // B)):
        net.train()
        b = draw(0) + draw(1) + draw(2)
        im, k = bank.batch([x[:3] for x in b], True)
        # Either half alone has to be enough: recordings without pictures, frames with lost joints.
        r = torch.rand(B)
        im[r < .12] = 0
        k[r > .85] = 0
        y, kind = torch.tensor([x[3] for x in b], dtype=torch.float32), torch.tensor([x[4] for x in b])
        o = net(im, k)
        # Easy frames soon teach nothing; weigh each by how wrong it still is.
        each = F.binary_cross_entropy_with_logits(o[:, 0], y * .96 + .02, reduction='none')
        loss = (each * (torch.sigmoid(o[:, 0].detach()) - y).abs().clamp(.15)).mean() * 2.5
        if (kind >= 0).any(): loss = loss + .5 * F.cross_entropy(o[kind >= 0, 1:], kind[kind >= 0])
        opt.zero_grad(); loss.backward(); opt.step(); sch.step()
    return net.eval()


@torch.no_grad()
def run(nets, c):
    """Per hand and frame: probability of a strike, then the three kinds."""
    bank, P = Bank([c]), {}
    for h in ('left', 'right'):
        o = 0
        for net in nets:
            y = torch.cat([net(*bank.batch([(c, i, h) for i in range(a, min(len(c.t), a + 256))], False)) for a in range(0, len(c.t), 256)])
            o = o + torch.cat([y[:, :1], y[:, 1:].log_softmax(1)], 1)
        o = o / len(nets)
        P[h] = np.c_[torch.sigmoid(o[:, 0]).numpy(), o[:, 1:].softmax(1).numpy()]
    return P


def fires(c, P, th, rearm=.35, gap=.17):
    out = []
    for h, p in P.items():
        armed, last = True, -9
        for i in range(len(c.t)):
            if p[i, 0] < rearm: armed = True
            if armed and p[i, 0] >= th and c.t[i] - last >= gap and c.frm <= c.t[i] <= c.to:
                out.append((c.t[i], h, i)); armed, last = False, c.t[i]
    return sorted(out)


def score(c, fs, early=.3, late=.15):
    used, miss, delay = set(), [], []
    truth = [p for p in c.pun if c.frm <= p[0] <= c.to]
    for tp, h, k in truth:
        q = [j for j, f in enumerate(fs) if j not in used and f[1] == h and tp - early <= f[0] <= tp + late]
        if not q: miss.append(f'{tp:.2f}{h[0]}{k[0]}'); continue
        j = min(q, key=lambda j: abs(fs[j][0] - tp)); used.add(j); delay.append((fs[j][0] - tp) * 1000)
    extra = [f'{f[0]:.2f}{f[1][0]}' for j, f in enumerate(fs) if j not in used and not any(a - .2 <= f[0] <= b + .2 for a, b in c.ignore)]
    return dict(n=len(truth), hit=len(truth) - len(miss), miss=miss, extra=extra, delay=delay, sec=c.to - c.frm)


def summary(rs):
    n, h, e, s = (sum(f(r) for r in rs) for f in (lambda r: r['n'], lambda r: r['hit'], lambda r: len(r['extra']), lambda r: r['sec']))
    d = sorted(x for r in rs for x in r['delay']) or [0]
    return f'found {h}/{n} ({100 * h / max(1, n):.1f}%), false {e} ({60 * e / s:.1f} a minute), median {d[len(d) // 2]:.0f} ms from full extension'


def export(nets, path):
    head, body, at = [], [], 0
    for k, v in [(f'{i}.{k}', v) for i, net in enumerate(nets) for k, v in net.state_dict().items()]:
        v = v.numpy().astype(np.float32)
        s = max(1e-8, float(np.abs(v).max()) / 32767)
        q = np.round(v.reshape(-1) / s).astype('<i2')
        head.append(dict(name=k, shape=list(v.shape), at=at))
        body += [np.frombuffer(struct.pack('<f', s), '<i2'), q]
        at += 2 + q.size
        if at & 1: body.append(np.zeros(1, '<i2')); at += 1
    h = json.dumps(head, separators=(',', ':')).encode()
    h += b' ' * (-(len(h) + 4) % 4)
    open(path, 'wb').write(struct.pack('<I', len(h)) + h + np.concatenate(body).tobytes())


if __name__ == '__main__':
    clips, epochs, t0 = load(), arg('--epochs', 12), time.time()
    syn, real = [c for c in clips if c.synthetic], [c for c in clips if not c.synthetic]
    print(f"{len(real)} recordings with {sum(len(c.pun) for c in real)} punches, {len(syn)} synthetic with {sum(len(c.pun) for c in syn)}", flush=True)
    if '--cv' in A:
        res = {}
        for who in arg('--folds', '').split(',') if '--folds' in A else sorted({c.person for c in real}):
            nets = [train([c for c in real if c.person != who] + syn, epochs, seed=i) for i in range(COUNT)]
            for c in real:
                if c.person == who: res[c.name] = (c, run(nets, c))
            print(f'  held out {who} ({time.time() - t0:.0f} s)', flush=True)
        for name, sel in (('video', lambda c: c.imgs is not None), ('joints only', lambda c: c.imgs is None)):
            for th in (.4, .5, .6, .7, .8):
                rs = [score(c, fires(c, P, th)) for c, P in res.values() if sel(c)]
                if rs: print(f'{name} at {th}: {summary(rs)}')
        for c, P in res.values():
            r = score(c, fires(c, P, .65)); print(f"  {c.name:26} {r['hit']}/{r['n']} missed {' '.join(r['miss'])} extra {' '.join(r['extra'])}")
        np.save(f"{DATA}/{arg('--out', 'cv.npy')}", {n: P for n, (c, P) in res.items()}, allow_pickle=True)
    if '--final' in A:
        nets = [train(real + syn, epochs, seed=i) for i in range(COUNT)]
        export(nets, arg('--final', ''))
        print('on its own training data (not a score):', summary([score(c, fires(c, run(nets, c), .65)) for c in real if c.imgs is not None]))
