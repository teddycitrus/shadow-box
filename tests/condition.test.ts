import { describe, expect, it } from 'vitest';
import { ConditionTracker, Vitals, hurtFrom, tiredFrom, type Breath } from '../client/src/scene/condition.ts';
import { FrameGovernor, HeadPredictor, LEVELS, Spring } from '../client/src/scene/motion.ts';
import { RULES } from '../shared/rules.ts';
import type { FighterSnapshot } from '../shared/types.ts';

const fighter = (hp = 100, stamina = 100): FighterSnapshot => ({
  hp, stamina, gassed: stamina < RULES.gassedBelow, exhausted: stamina === 0, knockdowns: 0, status: 'up', count: 0,
  getUpProgress: 0, protectedMs: 0, guardBroken: false, counterMs: 0,
});
const DT = 1 / 60;

function run(t: ConditionTracker, seconds: number, f: FighterSnapshot) {
  let c = t.update(0, f), biggest = 0;
  for (let i = 0; i < seconds * 60; i++) {
    const n = t.update(DT, f);
    biggest = Math.max(biggest, Math.abs(n.hurt - c.hurt), Math.abs(n.tired - c.tired), Math.abs(n.dazed - c.dazed));
    c = n;
  }
  return { c, biggest };
}

describe('ConditionTracker', () => {
  it('is clean for a fresh fighter', () => {
    expect(run(new ConditionTracker(), 3, fighter()).c).toEqual({ hurt: 0, tired: 0, dazed: 0 });
  });

  it('hurts below about half health and most near zero', () => {
    expect(hurtFrom(60)).toBe(0);
    expect(hurtFrom(45)).toBeGreaterThan(0.05);
    expect(hurtFrom(25)).toBeGreaterThan(hurtFrom(45));
    expect(hurtFrom(3)).toBeGreaterThan(0.95);
  });

  it('is well tired where the rules call a fighter gassed', () => {
    expect(tiredFrom(85)).toBe(0);
    expect(tiredFrom(RULES.gassedBelow)).toBeGreaterThan(0.6);
    expect(tiredFrom(0)).toBe(1);
  });

  it('never pops, whatever happens to health and stamina', () => {
    const t = new ConditionTracker();
    run(t, 1, fighter());
    expect(run(t, 3, fighter(4, 0)).biggest).toBeLessThan(0.07);
    expect(run(t, 3, fighter(100, 100)).biggest).toBeLessThan(0.05);
  });

  it('gives the same result at 30 and 120 frames per second', () => {
    const at = (hz: number) => {
      const t = new ConditionTracker();
      t.hit(1, 'head-left', true);
      let c = t.update(0, fighter(20, 20));
      for (let i = 0; i < hz * 1.5; i++) c = t.update(1 / hz, fighter(20, 20));
      return c;
    };
    const a = at(30), b = at(120);
    for (const k of ['hurt', 'tired', 'dazed'] as const) expect(Math.abs(a[k] - b[k])).toBeLessThan(0.03);
  });

  it('is dazed by heavy head shots only', () => {
    for (const [strength, zone, stagger] of [[0.3, 'head-left', false], [1, 'body-left', true]] as const) {
      const t = new ConditionTracker();
      t.hit(strength, zone, stagger);
      expect(run(t, 0.3, fighter()).c.dazed).toBe(0);
    }
    const t = new ConditionTracker();
    t.hit(0.95, 'head-right', false);
    expect(run(t, 0.2, fighter()).c.dazed).toBeGreaterThan(0.5);
  });

  it('fades a daze over two to five seconds, longer for harder hits', () => {
    const fade = (strength: number, stagger: boolean) => {
      const t = new ConditionTracker();
      t.hit(strength, 'head-left', stagger);
      let s = 0;
      while (s < 9) {
        s += DT;
        if (t.update(DT, fighter()).dazed < 0.03 && s > 0.3) break;
      }
      return s;
    };
    const light = fade(0.6, false), heavy = fade(1, true);
    expect(light).toBeGreaterThan(1.6);
    expect(heavy).toBeGreaterThan(light);
    expect(heavy).toBeLessThan(5.2);
  });

  it('adds up quick heavy shots but stays within 1', () => {
    const t = new ConditionTracker();
    for (let i = 0; i < 5; i++) {
      t.hit(0.8, 'head-left', true);
      run(t, 0.2, fighter());
    }
    const d = run(t, 0.1, fighter()).c.dazed;
    expect(d).toBeGreaterThan(0.9);
    expect(d).toBeLessThanOrEqual(1);
  });

  it('forgets everything on reset', () => {
    const t = new ConditionTracker();
    t.hit(1, 'head-left', true);
    run(t, 1, fighter(5, 5));
    t.reset();
    expect(t.update(DT, fighter())).toEqual({ hurt: 0, tired: 0, dazed: 0 });
  });
});

describe('Vitals', () => {
  const live = (c: { hurt: number; tired: number; dazed: number }, seconds: number, setup?: (v: Vitals) => void) => {
    const v = new Vitals(() => 0.5);
    const beats: number[] = [], breaths: (Breath & { at: number })[] = [];
    let t = 0, top = 0, step = 0;
    v.set(c);
    v.onBeat = (inS) => beats.push(t + inS);
    v.onBreath = (b) => breaths.push({ ...b, at: t });
    setup?.(v);
    let was = v.breath;
    for (; t < seconds; t += DT) {
      v.update(DT);
      top = Math.max(top, v.heart);
      step = Math.max(step, Math.abs(v.breath - was));
      was = v.breath;
    }
    return { beats, breaths, top, step };
  };

  it('beats faster the more it hurts', () => {
    const calm = live({ hurt: 0, tired: 0, dazed: 0 }, 30).beats.length, bad = live({ hurt: 1, tired: 0.5, dazed: 0 }, 30).beats.length;
    expect(calm / 30).toBeCloseTo(1.2, 1);
    expect(bad / 30).toBeGreaterThan(2.3);
  });

  it('announces beats ahead of the pulse, evenly spaced', () => {
    const { beats, top } = live({ hurt: 1, tired: 0, dazed: 0 }, 10);
    const gaps = beats.slice(1).map((b, i) => b - beats[i]);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.02);
    expect(top).toBeGreaterThan(0.6);
  });

  it('pants when tired: faster and deeper, in and out in turn, without jumps', () => {
    const calm = live({ hurt: 0, tired: 0, dazed: 0 }, 30), gone = live({ hurt: 0, tired: 1, dazed: 0 }, 30);
    expect(gone.breaths.length).toBeGreaterThan(calm.breaths.length * 2.5);
    expect(gone.breaths[4].depth).toBeGreaterThan(0.7);
    gone.breaths.slice(1).forEach((b, i) => expect(b.kind).not.toBe(gone.breaths[i].kind));
    expect(gone.step).toBeLessThan(0.2);
  });

  it('loses its breath for a moment when winded, then gasps', () => {
    const { breaths } = live({ hurt: 0, tired: 0.5, dazed: 0 }, 3, (v) => v.wind(0.9));
    expect(breaths[0].at).toBeGreaterThan(0.85);
    expect(breaths[0]).toMatchObject({ kind: 'in', gasp: true, depth: 1 });
    expect(breaths[1].gasp).toBeFalsy();
  });
});

describe('Spring', () => {
  it('peaks near the push and comes back, also on slow frames', () => {
    for (const hz of [60, 20]) {
      const s = new Spring(3.4, 0.72);
      s.push(0.15);
      let peak = 0;
      for (let i = 0; i < hz; i++) peak = Math.max(peak, s.update(1 / hz));
      expect(peak).toBeGreaterThan(0.12);
      expect(peak).toBeLessThan(0.18);
      expect(Math.abs(s.x)).toBeLessThan(0.004);
    }
  });
});

describe('HeadPredictor', () => {
  /** Head samples at 30 Hz with 60 Hz frames. */
  const follow = (head: (t: number) => number, seconds: number) => {
    const p = new HeadPredictor(), out: { t: number; x: number; true: number }[] = [];
    let seen = head(0);
    for (let i = 0; i < seconds * 60; i++) {
      const t = 1 + i / 60;
      if (i % 2 === 0) seen = head(i / 60);
      p.update(t, 1 / 60, seen, 0);
      out.push({ t: i / 60, x: p.x, true: head(i / 60) });
    }
    return out;
  };

  it('keeps up with a fast slip and does not overshoot much', () => {
    const slip = (t: number) => 0.7 * Math.min(1, Math.max(0, (t - 0.2) / 0.16));
    const o = follow(slip, 1);
    const late = o.find((s) => s.x > 0.4)!.t - o.find((s) => s.true > 0.4)!.t;
    expect(late).toBeLessThan(0.034);
    expect(Math.max(...o.map((s) => s.x))).toBeLessThan(0.82);
    expect(o.at(-1)!.x).toBeCloseTo(0.7, 2);
  });

  it('turns a key press into a quick move instead of a jump', () => {
    const o = follow((t) => (t < 0.2 ? 0 : 0.7), 1);
    const steps = o.slice(1).map((s, i) => Math.abs(s.x - o[i].x));
    expect(Math.max(...steps)).toBeLessThan(0.25);
    expect(o.find((s) => s.t > 0.34)!.x).toBeGreaterThan(0.6);
  });

  it('calms tracking noise', () => {
    let seed = 1;
    const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.02;
    const o = follow(() => noise(), 4).slice(60);
    const spread = Math.max(...o.map((s) => s.x)) - Math.min(...o.map((s) => s.x));
    expect(spread).toBeLessThan(0.014);
  });
});

describe('FrameGovernor', () => {
  const frames = (g: FrameGovernor, seconds: number, ms: number) => {
    for (let t = 0; t < seconds * 1000; t += ms) g.frame(ms);
  };

  it('leaves a steady picture alone', () => {
    const g = new FrameGovernor();
    frames(g, 60, 16.7);
    expect(g.level).toBe(0);
  });

  it('steps down while frames run long, down to no effects', () => {
    const g = new FrameGovernor();
    frames(g, 7, 33);
    expect(g.level).toBeGreaterThanOrEqual(1);
    frames(g, 20, 33);
    expect(g.level).toBe(LEVELS.length - 1);
    expect(LEVELS[g.level].post).toBe(false);
  });

  it('comes back slowly, and more slowly when that failed', () => {
    const g = new FrameGovernor();
    frames(g, 5, 33);
    const low = g.level;
    expect(low).toBeGreaterThan(0);
    frames(g, 8, 16.7);
    expect(g.level).toBe(low);
    frames(g, 5, 16.7);
    expect(g.level).toBe(low - 1);
    frames(g, 1.2, 33);
    expect(g.level).toBe(low);
    frames(g, 15, 16.7);
    expect(g.level).toBe(low);
    frames(g, 8, 16.7);
    expect(g.level).toBe(low - 1);
  });

  it('gives pixels to a tracker that skips frames, and takes them back when that did not help', () => {
    const g = new FrameGovernor();
    frames(g, 4, 16.7);
    const second = (skipped: number) => {
      frames(g, 1, 16.7);
      return g.track(skipped, 20);
    };
    second(9);
    expect(second(9)).toBe(true);
    expect(g.level).toBe(1);
    for (let i = 0; i < 4; i++) second(1);
    expect(g.level).toBe(1);

    const h = new FrameGovernor();
    frames(h, 4, 16.7);
    for (let i = 0; i < 12; i++) {
      frames(h, 1, 16.7);
      h.track(9, 20);
    }
    expect(h.level).toBe(0);
  });

  it('ignores hidden tabs and loading', () => {
    const g = new FrameGovernor();
    for (let i = 0; i < 50; i++) g.frame(1000);
    expect(g.level).toBe(0);
  });
});
