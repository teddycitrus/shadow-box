// Describes every labelled punch the way the game sees it when it names one, for names.py.
// Usage: npx tsx assets/strike-net/describe.ts <data> <out.json> [part/parts]
//        npx tsx assets/strike-net/describe.ts --shapes          rewrites tests/fixtures/shapes/punches.json
// <data> holds syn/ as made for train.py. The other people come from tests/fixtures/external/joints/, the player's
// drills and labelled live rounds from tests/fixtures/.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { ArmSolver } from '../../client/src/tracking/arms3d.ts';
import { JOINTS, type BodyFrame, type Joint, type Pt } from '../../client/src/tracking/keypoints.ts';
import { describe, NAME_MS } from '../../client/src/tracking/names.ts';
import { BodyReader, measureStance } from '../../client/src/tracking/reader.ts';
import { judge, session } from '../../scripts/eval-live.ts';
import { LIVE_LABELS } from '../../scripts/play-gt.ts';
import { external, recorded } from '../../scripts/strike-data.ts';
import type { Hand } from '../../shared/types.ts';

/** Only the short list the tests use. */
const shapes = process.argv[2] === '--shapes';
/** The detector sees a punch this long before full extension (ms), and its stroke began about this long before that. */
const EARLY = shapes ? [110] : [150, 110, 70], STROKE_MS = 90;
/** Webcams deliver between these; the films are thinned out to match. */
const RATES = shapes ? [30] : [20, 30];

interface Clip {
  name: string;
  fps: number;
  w: number;
  h: number;
  joints: string[];
  pts: number[][];
  punches: Punch[];
}
type Punch = { t: number; hand: Hand; type?: string };

const [data, out, share = '0/1'] = process.argv.slice(2), [part, parts] = share.split('/').map(Number);
const rows: { clip: string; synthetic: boolean; live: boolean; y: string; x: number[] }[] = [];

function row(clip: string, synthetic: boolean, live: boolean, y: string, x: number[]): void {
  if (x.every(Number.isFinite)) rows.push({ clip, synthetic, live, y, x: x.map((v) => Math.round(v * 1e4) / 1e4) });
}

function add(clip: string, synthetic: boolean, all: BodyFrame[], punches: Punch[]): void {
  if (all.length < 30) return;
  const rate = (1000 * (all.length - 1)) / (all.at(-1)!.t - all[0].t);
  RATES.forEach((fps, i) => {
    // Every film once per rate, and every other phase of it, so no picture is special.
    const step = Math.max(1, Math.round(rate / fps));
    if (i && step === Math.max(1, Math.round(rate / RATES[0]))) return;
    const frames = all.filter((_, k) => k % step === i % step);
    const { sw } = measureStance(frames.slice(3, 25)), solver = new ArmSolver(), arms = frames.map((f) => solver.update(f));
    for (const p of punches) {
      if (!['straight', 'hook', 'uppercut'].includes(p.type ?? '')) continue;
      for (const early of EARLY) {
        const seen = p.t * 1000 - early;
        const from = frames.findIndex((f) => f.t >= seen - STROKE_MS), to = frames.findIndex((f) => f.t >= seen + NAME_MS);
        if (from >= 3 && to > from) row(clip, synthetic, false, p.type!, describe(frames, arms, from, to, p.hand, sw));
      }
    }
  });
}

const none: Pt = { x: 0, y: 0, c: 0 };
const body = (at: (j: Joint) => Pt) => Object.fromEntries(JOINTS.map((j) => [j, at(j)])) as Record<Joint, Pt>;
if (!shapes) readdirSync(`${data}/syn`).filter((f) => f.endsWith('.json')).forEach((file, n) => {
  if (n % parts !== part) return;
  const c = JSON.parse(readFileSync(`${data}/syn/${file}`, 'utf8')) as Clip;
  add(c.name, true, c.pts.map((p, i) => ({ t: (i * 1000) / c.fps, aspect: c.w / c.h, p: body((j) => {
    const k = c.joints.indexOf(j);
    return k < 0 ? none : { x: p[k * 3], y: p[k * 3 + 1], c: p[k * 3 + 2] };
  }) })), c.punches);
});
if (part === 0) {
  for (const c of external()) add(c.name, false, c.frames, c.truth);
  for (const c of recorded()) add(`owner-${c.name}`, false, c.frames.map((f) => ({ ...f, t: f.t - c.frames[0].t })), c.truth);
  // Live rounds: at the very moments the game named them.
  for (const l of shapes ? [] : LIVE_LABELS) {
    const s = session(l.file);
    if (!s) continue;
    const r = new BodyReader(s.shown), solver = new ArmSolver(), t0 = s.frames[0].t, frames = s.frames.filter((f) => f.t >= s.ready);
    const arms: ReturnType<ArmSolver['update']>[] = [], seen: { hand: string; t: number; from: number; at: number; sw: number }[] = [];
    frames.forEach((f, i) => {
      for (const k of r.update(f).strikes) seen.push({ hand: k.hand, t: (k.t - t0) / 1000, from: frames.findIndex((q) => q.t >= k.startT), at: i, sw: r.strikes.scale });
      arms.push(solver.update(f));
    });
    for (const { truth, got } of judge(l, seen as never).named) {
      const k = got as unknown as (typeof seen)[number], to = frames.findIndex((f) => f.t - frames[k.at].t >= NAME_MS);
      for (const end of [to, to + 1, k.at]) row(`live-${l.file.slice(13, 29)}`, false, end === to, truth, describe(frames, arms, k.from, end, k.hand as Hand, k.sw));
    }
  }
}
if (shapes) writeFileSync('tests/fixtures/shapes/punches.json', JSON.stringify(rows.map(({ clip, y, x }) => ({ clip, type: y, x }))));
else writeFileSync(out, JSON.stringify(rows));
console.log(`${rows.filter((r) => !r.synthetic).length} descriptions of real punches, ${rows.filter((r) => r.synthetic).length} of synthetic ones`);
