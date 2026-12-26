// Replays labelled recordings through the strike detector: punches found, missed, false strikes and
// how soon each one is seen relative to full extension.
// Usage: npx tsx scripts/eval-strikes.ts [--verbose] [--lm=<dir> --model=<name>] [--set key=value ...]
import { STRIKE, StrikeDetector, type Strike } from '../client/src/tracking/strike.ts';
import { pdist } from '../client/src/tracking/keypoints.ts';
import { external, recorded, type Clip } from './strike-data.ts';

/** A strike belongs to a labelled punch when it fires this long before or after its full extension. */
export const EARLY = 0.42, LATE = 0.2;

export function shoulderWidth(c: Clip): number {
  const w = c.frames.slice(0, 90).map((f) => pdist(f.p.lShoulder, f.p.rShoulder)).sort((a, b) => a - b);
  return w[Math.floor(w.length * 0.6)];
}

export function replay(c: Clip, cfg = STRIKE): (Strike & { s: number })[] {
  const d = new StrikeDetector(shoulderWidth(c), cfg);
  const t0 = c.frames[0].t;
  const out: (Strike & { s: number })[] = [];
  for (const f of c.frames) for (const s of d.update(f)) out.push({ ...s, s: (f.t - t0) / 1000 });
  return out.filter((s) => s.s >= c.from && s.s <= c.to);
}

export interface Result {
  n: number;
  hit: number;
  wrongHand: number;
  extra: { hand: string; s: number }[];
  missed: { hand: string; t: number; type?: string }[];
  delays: number[];
  secs: number;
}

export function score(c: Clip, fired: { hand: string; s: number }[]): Result {
  const truth = c.truth.filter((t) => t.t >= c.from && t.t <= c.to);
  const used = new Set<number>();
  const r: Result = { n: truth.length, hit: 0, wrongHand: 0, extra: [], missed: [], delays: [], secs: Math.max(0, c.to - c.from) };
  for (const p of truth) {
    let best = -1;
    fired.forEach((f, i) => {
      if (used.has(i) || f.hand !== p.hand || f.s < p.t - EARLY || f.s > p.t + LATE) return;
      if (best < 0 || Math.abs(f.s - p.t) < Math.abs(fired[best].s - p.t)) best = i;
    });
    if (best < 0) r.missed.push(p);
    else {
      used.add(best);
      r.hit++;
      r.delays.push((fired[best].s - p.t) * 1000);
    }
  }
  fired.forEach((f, i) => {
    if (used.has(i)) return;
    if (c.unclear.some((u) => u.hand === f.hand && f.s >= u.t - EARLY && f.s <= u.t + LATE)) return;
    r.extra.push(f);
  });
  return r;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('eval-strikes.ts')) {
  const args = process.argv.slice(2);
  const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const cfg = { ...STRIKE };
  for (const a of args) if (/^\w+=/.test(a)) (cfg as Record<string, number>)[a.split('=')[0]] = Number(a.split('=')[1]);
  const clips = opt('lm') ? external(opt('lm')!, opt('model') ?? 'mp-full-video') : recorded();
  const sum: Record<string, Result> = {};
  for (const c of clips) {
    const r = score(c, replay(c, cfg));
    const g = (sum[c.group] ??= { n: 0, hit: 0, wrongHand: 0, extra: [], missed: [], delays: [], secs: 0 });
    g.n += r.n; g.hit += r.hit; g.extra.push(...r.extra); g.missed.push(...r.missed); g.delays.push(...r.delays); g.secs += r.secs;
    const med = [...r.delays].sort((a, b) => a - b)[r.delays.length >> 1];
    console.log(`${c.name.padEnd(22)} ${String(r.hit).padStart(3)}/${String(r.n).padEnd(3)} extra ${String(r.extra.length).padStart(2)}  median ${med?.toFixed(0) ?? '-'} ms`);
    if (args.includes('--verbose')) {
      if (r.missed.length) console.log('    missed', r.missed.map((m) => `${m.hand[0]}${m.t.toFixed(2)}${m.type ? m.type[0] : ''}`).join(' '));
      if (r.extra.length) console.log('    extra ', r.extra.map((m) => `${m.hand[0]}${m.s.toFixed(2)}`).join(' '));
    }
  }
  for (const [k, r] of Object.entries(sum)) {
    const d = [...r.delays].sort((a, b) => a - b);
    console.log(`== ${k}: found ${r.hit}/${r.n} (${((100 * r.hit) / Math.max(1, r.n)).toFixed(1)}%), false strikes ${r.extra.length} (${((60 * r.extra.length) / r.secs).toFixed(1)} per min), fires at median ${d[d.length >> 1]?.toFixed(0)} ms, p90 ${d[Math.floor(d.length * 0.9)]?.toFixed(0)} ms from full extension`);
  }
}
