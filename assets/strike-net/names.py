"""Trains the small networks that tell straights, hooks and uppercuts apart (client/src/tracking/names.json).

  1. The data folder of train.py (real/ and syn/).
  2. npx tsx assets/strike-net/describe.ts <data> <rows.json>
  3. python names.py <rows.json> --cv                                    every real person held out in turn
  4. python names.py <rows.json> --final client/src/tracking/names.json

The synthetic punches bring numbers and certain labels, the few real ones bring real people, so each real one counts
twenty times as much.
"""
import json, sys
import numpy as np, torch, torch.nn.functional as F

A = sys.argv[1:]
KINDS = ['straight', 'hook', 'uppercut']
HIDDEN, REAL_WEIGHT, NETS, STEPS = 32, 20, 3, 400


def balance(y):
    return np.array([len(y) / 3 / max(1, (y == k).sum()) for k in range(3)])[y]


def fit(x, y, w, seed):
    mean, std = x.mean(0), x.std(0) + 1e-6
    a, t, w = torch.tensor(np.clip((x - mean) / std, -4, 4), dtype=torch.float32), torch.tensor(y), torch.tensor(w, dtype=torch.float32)
    torch.manual_seed(seed)
    net = torch.nn.Sequential(torch.nn.Linear(x.shape[1], HIDDEN), torch.nn.ReLU(), torch.nn.Dropout(.2), torch.nn.Linear(HIDDEN, 3))
    opt = torch.optim.AdamW(net.parameters(), 4e-3, weight_decay=.05)
    for _ in range(STEPS):
        i = torch.randint(len(a), (512,))
        q = a[i] + .15 * torch.randn(512, a.shape[1])
        loss = (F.cross_entropy(net(q), t[i], reduction='none') * w[i]).mean()
        opt.zero_grad(); loss.backward(); opt.step()
    return net.eval(), mean, std


def vote(nets, x):
    return np.mean([n(torch.tensor(np.clip((x - m) / s, -4, 4), dtype=torch.float32)).softmax(1).detach().numpy() for n, m, s in nets], 0)


def train(rows):
    syn = np.array([r['synthetic'] for r in rows])
    x, y = np.array([r['x'] for r in rows], float), np.array([KINDS.index(r['y']) for r in rows])
    w = np.zeros(len(y))
    w[syn] = balance(y[syn])
    w[~syn] = balance(y[~syn]) * REAL_WEIGHT
    return [fit(x, y, w, seed) for seed in range(NETS)]


rows = json.load(open(A[0]))
if '--cv' in A:
    clips, right, n = sorted({r['clip'] for r in rows if not r['synthetic']}), 0, 0
    for c in clips:
        test = [r for r in rows if r['clip'] == c and not r['synthetic']]
        p = vote(train([r for r in rows if r['clip'] != c or r['synthetic']]), np.array([r['x'] for r in test])).argmax(1)
        ok = sum(KINDS[k] == r['y'] for k, r in zip(p, test))
        right, n = right + ok, n + len(test)
        print(f'{c:20} {ok}/{len(test)}')
    print(f'{right}/{n} = {100 * right / n:.0f}% of descriptions of people not trained on')
if '--final' in A:
    r = lambda a: np.round(np.asarray(a, float), 4).tolist()
    nets = train(rows)
    # One scale for all: they were fitted on the same rows.
    json.dump({'mean': r(nets[0][1]), 'std': np.maximum(1e-4, np.round(nets[0][2], 5)).tolist(),
               'nets': [{'w1': r(n[0].weight.detach()), 'b1': r(n[0].bias.detach()), 'w2': r(n[3].weight.detach()), 'b2': r(n[3].bias.detach())} for n, _, _ in nets]},
              open(A[A.index('--final') + 1], 'w'), separators=(',', ':'))
