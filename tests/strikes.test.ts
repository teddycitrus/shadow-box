import { describe, expect, it } from 'vitest';
import type { BodyFrame } from '../client/src/tracking/keypoints.ts';
import { StrikeDetector } from '../client/src/tracking/strike.ts';
import { BodyReader, measureStance } from '../client/src/tracking/reader.ts';
import { RULES } from '../shared/rules.ts';
import { recorded, type Clip } from '../scripts/strike-data.ts';
import { replay, score } from '../scripts/eval-strikes.ts';
import { frame, SW, type Pose, type Throw } from './synthetic.ts';

/** Runs poses at a frame rate and returns the strikes, in ms from the start. */
function run(ms: number, pose: (t: number) => Pose, fps = 30, net?: (t: number) => number) {
  const d = new StrikeDetector(SW);
  const out: { hand: string; t: number }[] = [];
  for (let t = 0; t < ms; t += 1000 / fps) {
    const f: BodyFrame = frame(t, pose(t), 0.015);
    const none = { straight: 1, hook: 0, uppercut: 0 };
    if (net) f.net = { left: { p: net(t), ...none }, right: { p: 0.01, ...none } };
    out.push(...d.update(f).map((s) => ({ hand: s.hand, t })));
  }
  return out;
}
const one = (hand: 'left' | 'right', kind: Throw['kind'], ms: number, at = 500): Throw => ({ hand, kind, ms, at });

describe('strikes from the joints', () => {
  it('catches every punch at any human speed and camera rate, before full extension or right at it', () => {
    for (const fps of [25, 30, 60]) for (const kind of ['straight', 'hook', 'uppercut'] as const) for (const hand of ['left', 'right'] as const) for (const ms of kind === 'uppercut' ? [110, 150] : [80, 110, 150]) {
      const s = run(1600, () => ({ throws: [one(hand, kind, ms)] }), fps);
      expect(s.map((x) => x.hand), `${kind} ${hand} ${ms} ms at ${fps} fps`).toEqual([hand]);
      expect(s[0].t - 500, `${kind} ${hand} ${ms} ms at ${fps} fps`).toBeLessThanOrEqual(ms + 1000 / fps + 1);
    }
  });

  it('still catches nearly all of them on a dim 20 fps camera', () => {
    let all = 0, hit = 0;
    for (const kind of ['straight', 'hook', 'uppercut'] as const) for (const ms of [80, 110, 150, 190]) for (const at of [500, 512, 525, 537]) {
      all++;
      if (run(1600, () => ({ throws: [one('left', kind, ms, at)] }), 20).length === 1) hit++;
    }
    expect(hit / all).toBeGreaterThan(0.8);
  });

  it('catches fast combinations with no pause between the hands', () => {
    const throws = [one('left', 'straight', 100, 400), one('right', 'straight', 100, 560), one('left', 'hook', 120, 760), one('right', 'uppercut', 130, 960)];
    expect(run(1800, () => ({ throws })).map((s) => s.hand)).toEqual(['left', 'right', 'left', 'right']);
  });

  it('catches a double jab', () => {
    const throws = [one('left', 'straight', 90, 400), one('left', 'straight', 90, 680)];
    expect(run(1400, () => ({ throws }))).toHaveLength(2);
  });

  it('is not fooled by standing, raising or dropping the guard, ducking or slipping', () => {
    const ramp = (t: number, a: number, b: number) => Math.max(0, Math.min(1, (t - a) / (b - a)));
    expect(run(4000, () => ({}))).toEqual([]);
    expect(run(2000, (t) => ({ y: 0.7 * ramp(t, 500, 650) }))).toEqual([]);
    expect(run(2000, (t) => ({ x: 0.8 * ramp(t, 500, 650) - 0.8 * ramp(t, 1000, 1150) }))).toEqual([]);
  });
});

describe('strikes from the picture', () => {
  it('counts a punch straight at the lens that hardly moves on screen, once', () => {
    expect(run(1500, () => ({}), 30, (t) => (t > 600 && t < 760 ? 0.9 : 0.02))).toHaveLength(1);
  });
  it('lets a soft push through when the picture agrees', () => {
    const throws = [one('left', 'straight', 260)];
    expect(run(1400, () => ({ throws }), 20)).toHaveLength(0);
    expect(run(1400, () => ({ throws }), 20, (t) => (t > 500 && t < 780 ? 0.45 : 0.02))).toHaveLength(1);
  });

  it('and joints jumping while nothing moves in the picture do not count', () => {
    const throws = [one('left', 'straight', 90)];
    expect(run(1200, () => ({ throws }), 30, () => 0.01)).toEqual([]);
    expect(run(1200, () => ({ throws }), 30, (t) => (t > 480 && t < 640 ? 0.2 : 0.01))).toHaveLength(1);
  });
});

describe('recorded player', () => {
  const clips = recorded();
  const total = (cs: Clip[]) => cs.map((c) => score(c, replay(c))).reduce((a, r) => ({ n: a.n + r.n, hit: a.hit + r.hit, extra: a.extra + r.extra.length }), { n: 0, hit: 0, extra: 0 });
  it('finds at least 85% of the drill punches in the joints alone', () => {
    const r = total(clips.filter((c) => c.group === 'fixture'));
    expect(r.n).toBe(39);
    expect(r.hit / r.n).toBeGreaterThan(0.85);
  });
  it('sees every duck and slip of the drills, well before a punch could land', () => {
    for (const [name, count] of [['duck', 4], ['slip-left', 3], ['slip-right', 5]] as const) {
      const c = clips.find((x) => x.name === name)!, r = new BodyReader(measureStance(c.frames.slice(5, 25)));
      // As a share of what the rules ask for.
      const far = c.frames.map((f) => {
        const { x, y } = r.update(f).body;
        return { t: f.t, k: name === 'duck' ? y / RULES.duckDistance : (name === 'slip-left' ? x : -x) / RULES.slipDistance };
      });
      const took: number[] = [];
      let began = 0, out = false;
      far.forEach((q, i) => {
        if (i && far[i - 1].k < 0.25 && q.k >= 0.25) began = q.t;
        if (!out && q.k >= 1) took.push(q.t - began);
        out = q.k >= (out ? 0.4 : 1);
      });
      expect(took.length, name).toBe(count);
      expect(took.sort((a, b) => a - b)[took.length >> 1], name).toBeLessThan(150);
    }
  });
  // The play sessions are not in the repository; this runs where they exist.
  it.skipIf(!clips.some((c) => c.group === 'play'))('finds at least 95% of the punches in real play sessions', () => {
    const r = total(clips.filter((c) => c.group === 'play'));
    expect(r.hit / r.n).toBeGreaterThan(0.95);
    expect(r.extra).toBeLessThanOrEqual(4);
  });
});
