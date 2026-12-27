// Where do the player's fists end up? Runs the 3D arm solver over labelled drills and prints the
// height and side of each fist at full reach, relative to the eyes. Run: npx tsx scripts/eval-aim.ts
import { ArmSolver, FACE_BELOW_EYE, WARM_UP, type P3 } from '../client/src/tracking/arms3d.ts';
import { Namer, punchType } from '../client/src/tracking/names.ts';
import { StrikeDetector } from '../client/src/tracking/strike.ts';
import { measureStance } from '../client/src/tracking/reader.ts';
import { aimAt, type FoeSpots } from '../client/src/views/aim.ts';
import type { Hand, Target } from '../shared/types.ts';
import { recorded } from './strike-data.ts';

const pct = (a: number[], q: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))];
const line = (a: number[]) => [0.1, 0.5, 0.9].map((q) => pct(a, q).toFixed(2).padStart(6)).join('');
// One player, one session: the first clip is the warm-up for all that follow.
const s = new ArmSolver();
let clock = 0;
const clips = recorded().filter((c) => c.group === 'fixture' && c.truth.length);
const order = ['jab-head', 'cross-head', 'lhook-head', 'rhook-head', 'jab-body', 'cross-body', 'luppercut', 'ruppercut'];
/** An opponent of average height who stands still. */
const FOE: FoeSpots = { home: { x: 0, y: 1.5 }, head: { x: 0, y: 1.5 }, body: { x: 0, y: 1.15 }, at: { x: 0, y: 0, guard: 'none' } };
let right = 0, all = 0;
console.log('clip'.padEnd(12), 'found              rise   height p10/50/90      side p10/50/90      reach p10/50/90');
for (const name of order) {
  const c = clips.find((x) => x.name === name);
  if (!c) continue;
  const t0 = c.frames[0].t;
  const namer = new Namer();
  const d = new StrikeDetector(measureStance(c.frames.slice(5, 25)).sw);
  const teach = s.warm < WARM_UP;
  const ends: { hand: Hand; t: number; p: P3; target: Target }[] = [];
  const shift = clock - t0;
  clock += c.frames.at(-1)!.t - t0 + 2_000;
  for (const g of c.frames) {
    const f = { ...g, t: g.t + shift };
    const fresh = d.update(f);
    for (const k of fresh) s.threw(k.t);
    const arms = s.update(f);
    // The same steps as in the game: named NAME_MS after the strike, from where the fist got to by then.
    for (const { strike, kind } of namer.update(f, arms, fresh, d.scale)) {
      const p = s.fist(strike.hand, strike.startT)!;
      const { target } = aimAt({ x: p.x, y: FOE.home.y + p.y + FACE_BELOW_EYE }, punchType(kind, strike.hand, 'orthodox'), strike.hand, FOE);
      ends.push({ hand: strike.hand, t: (strike.t - shift - t0) / 1000, p, target });
    }
  }
  const found = c.truth.map((r) => ends.find((e) => e.hand === r.hand && Math.abs(e.t - r.t) < 0.3)).filter((e) => !!e);
  const good = found.filter((e) => e.target === (name.endsWith('body') ? 'body' : 'head')).length;
  if (!teach) [right, all] = [right + good, all + found.length];
  console.log(name.padEnd(12), `${found.length}/${c.truth.length} level right ${good}`.padEnd(19), s.rise.toFixed(2).padStart(6), line(found.map((e) => e.p.y)), ' ', line(found.map((e) => e.p.x)), ' ', line(found.map((e) => e.p.z)));
}
console.log(`head or body right: ${right} of ${all} punches after the first clip`);
