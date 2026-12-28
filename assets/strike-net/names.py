"""Trains the small networks that tell straights, hooks and uppercuts apart (client/src/tracking/names.json).

  1. The data folder of train.py (syn/).
  2. npx tsx assets/strike-net/describe.ts <data> <rows.json>            or in parts: <rows-0.json> 0/4 and so on
  3. python names.py <rows.json ...> --cv [part/parts]                   every real person and live round held out in turn
  4. python names.py <rows.json ...> --final client/src/tracking/names.json

The synthetic punches bring numbers and certain labels, the few real ones bring real people, so three in eight of
every batch are real.
"""
import json, sys
import numpy as np, torch, torch.nn.functional as F

A = sys.argv[1:]
KINDS = ['straight', 'hook', 'uppercut']
HIDDEN, NETS, STEPS, BATCH, REAL = 32, 3, 400, 512, 192
# As in names.ts.
LEAN = np.array([1, .65, 1])


def balance(y):
    return np.array([len(y) / 3 / max(1, (y == k).sum()) for k in range(3)])[y]


def fit(x, y, groups, seed):
    """`groups` is 0 for synthetic punches, 1 for other recordings, 2 for the player's live rounds; kinds are balanced within each."""
    w = np.zeros(len(y))
    for g in set(groups):
        w[groups == g] = balance(y[groups == g])
    mean, std = x.mean(0), x.std(0) + 1e-6
    a, t, w = torch.tensor(np.clip((x - mean) / std, -4, 4), dtype=torch.float32), torch.tensor(y), torch.tensor(w, dtype=torch.float32)
    real, synthetic = torch.tensor(np.flatnonzero(groups > 0)), torch.tensor(np.flatnonzero(groups == 0))
    torch.manual_seed(seed)
    net = torch.nn.Sequential(torch.nn.Linear(x.shape[1], HIDDEN), torch.nn.ReLU(), torch.nn.Dropout(.2), torch.nn.Linear(HIDDEN, 3))
    opt = torch.optim.AdamW(net.parameters(), 4e-3, weight_decay=.05)
    for _ in range(STEPS):
        i = torch.cat([real[torch.randint(len(real), (REAL,))], synthetic[torch.randint(len(synthetic), (BATCH - REAL,))]])
        q = a[i] + .15 * torch.randn(BATCH, a.shape[1])
        v = torch.cat([w[i[:REAL]] / w[i[:REAL]].mean(), w[i[REAL:]]])
        loss = (F.cross_entropy(net(q), t[i], reduction='none') * v).mean()
        opt.zero_grad(); loss.backward(); opt.step()
    return net.eval(), mean, std


def vote(nets, x):
    return LEAN * np.mean([n(torch.tensor(np.clip((x - m) / s, -4, 4), dtype=torch.float32)).softmax(1).detach().numpy() for n, m, s in nets], 0)


def train(rows):
    x, y = np.array([r['x'] for r in rows], float), np.array([KINDS.index(r['y']) for r in rows])
    groups = np.array([0 if r['synthetic'] else 2 if r['clip'].startswith('live-') else 1 for r in rows])
    return [fit(x, y, groups, seed) for seed in range(NETS)]


files = [a for a in A if a.endswith('.json') and a != (A[A.index('--final') + 1] if '--final' in A else None)]
rows = [r for f in files for r in json.load(open(f))]
if '--cv' in A:
    torch.set_num_threads(1)
    share = A[A.index('--cv') + 1] if A[-1] != '--cv' and '/' in A[A.index('--cv') + 1] else '0/1'
    part, parts = map(int, share.split('/'))
    for c in sorted({r['clip'] for r in rows if not r['synthetic']})[part::parts]:
        # A live round counts only at the moment the game named each punch.
        test = [r for r in rows if r['clip'] == c and (r['live'] or not c.startswith('live-'))]
        p = vote(train([r for r in rows if r['clip'] != c]), np.array([r['x'] for r in test])).argmax(1)
        print(f"{c:22} {sum(KINDS[k] == r['y'] for k, r in zip(p, test))}/{len(test)}", flush=True)
if '--final' in A:
    r = lambda a: np.round(np.asarray(a, float), 4).tolist()
    nets = train(rows)
    # One scale for all: they were fitted on the same rows.
    json.dump({'mean': r(nets[0][1]), 'std': np.maximum(1e-4, np.round(nets[0][2], 5)).tolist(),
               'nets': [{'w1': r(n[0].weight.detach()), 'b1': r(n[0].bias.detach()), 'w2': r(n[3].weight.detach()), 'b2': r(n[3].bias.detach())} for n, _, _ in nets]},
              open(A[A.index('--final') + 1], 'w'), separators=(',', ':'))
