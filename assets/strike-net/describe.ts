// Describes every labelled punch the way the game sees it when it names one, for names.py.
// Usage: npx tsx assets/strike-net/describe.ts <data> <out.json>
// <data> holds real/, syn/ and joints.json as made for train.py.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { ArmSolver } from '../../client/src/tracking/arms3d.ts';
import { JOINTS, type BodyFrame, type Joint, type Pt } from '../../client/src/tracking/keypoints.ts';
import { describe, NAME_MS } from '../../client/src/tracking/names.ts';
import { measureStance } from '../../client/src/tracking/reader.ts';
import type { Hand } from '../../shared/types.ts';

/** The detector sees a punch this long before full extension (ms), and its stroke began about this long before that. */
const EARLY = [150, 110, 70], STROKE_MS = 90;

interface Clip {
  name: string;
  fps: number;
  w: number;
  h: number;
  joints: string[];
  pts: number[][];
  punches: { t: number; hand: Hand; type?: string }[];
}

const [data, out] = process.argv.slice(2);
/** A recording that holds joints only (joints.ts). */
interface Recorded {
  name: string;
  t: number[];
  kp: number[][][];
  punches: Clip['punches'];
}

const TRACKED: Joint[] = ['nose', 'lEar', 'rEar', 'lShoulder', 'rShoulder', 'lElbow', 'rElbow', 'lWrist', 'rWrist'];
const rows: { clip: string; synthetic: boolean; y: string; x: number[] }[] = [];

function add(clip: string, synthetic: boolean, frames: BodyFrame[], punches: Clip['punches']): void {
  if (frames.length < 30) return;
  const { sw } = measureStance(frames.slice(3, 25)), solver = new ArmSolver(), arms = frames.map((f) => solver.update(f));
  for (const p of punches) {
    if (!['straight', 'hook', 'uppercut'].includes(p.type ?? '')) continue;
    for (const early of EARLY) {
      const seen = p.t * 1000 - early;
      const from = frames.findIndex((f) => f.t >= seen - STROKE_MS), to = frames.findIndex((f) => f.t >= seen + NAME_MS);
      if (from < 3 || to <= from) continue;
      const x = describe(frames, arms, from, to, p.hand, sw);
      if (x.every(Number.isFinite)) rows.push({ clip, synthetic, y: p.type!, x: x.map((v) => Math.round(v * 1e4) / 1e4) });
    }
  }
}

const none: Pt = { x: 0, y: 0, c: 0 };
const body = (at: (j: Joint) => Pt) => Object.fromEntries(JOINTS.map((j) => [j, at(j)])) as Record<Joint, Pt>;
for (const kind of ['real', 'syn']) for (const file of readdirSync(`${data}/${kind}`).filter((f) => f.endsWith('.json'))) {
  const c = JSON.parse(readFileSync(`${data}/${kind}/${file}`, 'utf8')) as Clip;
  add(c.name, kind === 'syn', c.pts.map((p, i) => {
    const flat = p.flat();
    return { t: (i * 1000) / c.fps, aspect: c.w / c.h, p: body((j) => {
      const k = c.joints.indexOf(j);
      return k < 0 ? none : { x: flat[k * 3], y: flat[k * 3 + 1], c: flat[k * 3 + 2] };
    }) };
  }), c.punches);
}
for (const c of JSON.parse(readFileSync(`${data}/joints.json`, 'utf8')) as Recorded[]) {
  add(c.name, false, c.kp.map((p, i) => ({ t: c.t[i] * 1000, p: body((j) => {
    const q = p[TRACKED.indexOf(j)];
    return q ? { x: q[0], y: q[1], c: q[2] } : none;
  }) })), c.punches);
}
writeFileSync(out, JSON.stringify(rows));
console.log(`${rows.filter((r) => !r.synthetic).length} descriptions of real punches, ${rows.filter((r) => r.synthetic).length} of synthetic ones`);
