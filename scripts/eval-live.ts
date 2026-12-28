// Replays the labelled live rounds through exactly what the game runs, and scores what a player would
// notice: punches found, punches made up, and whether each one got the right name.
// Usage: npx tsx scripts/eval-live.ts [--verbose] [--as-recorded]
import { existsSync, readFileSync } from 'node:fs';
import { untangle, type BodyFrame } from '../client/src/tracking/keypoints.ts';
import { PlayerReader, type InputTick } from '../client/src/tracking/player.ts';
import type { Stance2D } from '../client/src/tracking/reader.ts';
import type { PunchType } from '../shared/types.ts';
import type { Kind } from '../client/src/tracking/names.ts';
import { LIVE_LABELS, type PlayLabels } from './play-gt.ts';

const DIR = 'tests/fixtures/sessions/';
export const kindOfType = (t: PunchType): Kind => (t === 'jab' || t === 'cross' ? 'straight' : t.endsWith('Hook') ? 'hook' : 'uppercut');

export interface Session {
  frames: BodyFrame[];
  shown: Stance2D;
  /** Capture time of the frame on which the guard was measured. */
  ready: number;
}

/**
 * A recorded round. Rounds from before the worker told left from right hold pictures with the sides
 * swapped; those are put right here, and the network's reading of them, which looked at the wrong
 * arm, is replaced by the one before.
 */
export function session(file: string, asRecorded = false): Session | null {
  if (!existsSync(DIR + file)) return null;
  const s = JSON.parse(readFileSync(DIR + file, 'utf8')) as { frames: BodyFrame[]; marks: { t: number; kind: string; data: Stance2D }[] };
  const cal = s.marks.find((m) => m.kind === 'calibrated')!;
  if (!asRecorded) s.frames.forEach((f, i) => {
    const p = untangle(f.p);
    if (p !== f.p) s.frames[i] = { ...f, p, net: s.frames[i - 1]?.net ?? f.net };
  });
  return { frames: s.frames, shown: cal.data, ready: cal.t };
}

export interface Seen {
  hand: string;
  t: number;
  first: Kind;
  kind: Kind;
}

export function play(s: Session): { seen: Seen[]; ticks: InputTick[] } {
  const r = new PlayerReader(s.shown), t0 = s.frames[0].t, seen: Seen[] = [], ticks: InputTick[] = [];
  for (const f of s.frames) {
    if (f.t < s.ready) continue;
    const k = r.read(f, 'orthodox');
    ticks.push(k);
    for (const l of k.launched) seen.push({ hand: l.hand, t: (l.at - t0) / 1000, first: kindOfType(l.type), kind: kindOfType(l.type) });
    for (const p of k.punches) seen.filter((x) => x.hand === p.hand && Math.abs(x.t - (p.at - t0) / 1000) < 1e-6).forEach((x) => (x.kind = kindOfType(p.type)));
  }
  return { seen, ticks };
}

export function judge(l: PlayLabels, seen: Seen[]) {
  const free = new Set(seen), missed: string[] = [], named: { truth: Kind; got: Seen }[] = [], early: number[] = [];
  for (const [hand, t, kind] of l.punches) {
    const best = [...free].filter((k) => k.hand === hand && k.t > t - 0.35 && k.t < t + 0.2).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0];
    if (!best) {
      missed.push(`${hand[0]}${t}`);
      continue;
    }
    free.delete(best);
    early.push((t - best.t) * 1000);
    if (kind) named.push({ truth: kind, got: best });
  }
  const extra = [...free].filter((k) => k.t >= l.from && k.t <= l.to && !l.unclear.some(([h, t]) => h === k.hand && Math.abs(k.t - t) < 0.35));
  return { missed, named, extra, early, minutes: (l.to - l.from) / 60 };
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('eval-live.ts')) {
  const verbose = process.argv.includes('--verbose');
  for (const l of LIVE_LABELS) {
    const s = session(l.file, process.argv.includes('--as-recorded'));
    if (!s) continue;
    const r = judge(l, play(s).seen), right = r.named.filter((x) => x.got.kind === x.truth).length, first = r.named.filter((x) => x.got.first === x.truth).length;
    console.log(`${l.file.slice(13, 29)}  found ${l.punches.length - r.missed.length}/${l.punches.length}  made up ${r.extra.length} (${(r.extra.length / r.minutes).toFixed(1)} a minute)  named right ${right}/${r.named.length}, at first sight ${first}/${r.named.length}`);
    const table = new Map<string, number>();
    for (const x of r.named) if (x.got.kind !== x.truth) table.set(`${x.truth} called ${x.got.kind}`, (table.get(`${x.truth} called ${x.got.kind}`) ?? 0) + 1);
    for (const [k, n] of table) console.log(`    ${n} ${k}`);
    if (!verbose) continue;
    console.log('    missed', r.missed.join(' ') || '-');
    console.log('    made up', r.extra.map((k) => `${k.hand[0]}${k.t.toFixed(2)} ${k.kind}`).join(', ') || '-');
    console.log('    wrong name', r.named.filter((x) => x.got.kind !== x.truth).map((x) => `${x.got.hand[0]}${x.got.t.toFixed(2)} ${x.truth}>${x.got.kind}`).join(', ') || '-');
  }
}
