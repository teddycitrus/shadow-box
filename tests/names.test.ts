import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { handFor, kindOf, punchType, type Kind } from '../client/src/tracking/names.ts';

/** 164 punches of eight people as the game saw them when it named them (see assets/strike-net/). */
const real = JSON.parse(readFileSync('tests/fixtures/shapes/punches.json', 'utf8')) as { clip: string; type: Kind; x: number[] }[];

describe('naming punches', () => {
  it('knows every kind on the recordings it was made from', () => {
    for (const kind of ['straight', 'hook', 'uppercut'] as const) {
      const of = real.filter((r) => r.type === kind);
      expect(of.filter((r) => kindOf(r.x) === kind).length / of.length, kind).toBeGreaterThan(0.75);
    }
  });

  it('serves the owner no worse than the limits that were fitted on their drills', () => {
    const mine = real.filter((r) => r.clip.startsWith('owner'));
    expect(mine.filter((r) => kindOf(r.x) === r.type).length).toBeGreaterThanOrEqual(43);
  });

  it('always gives a name, whatever the numbers', () => {
    for (const v of [0, 1e6, -1e6]) expect(['straight', 'hook', 'uppercut']).toContain(kindOf(Array(real[0].x.length).fill(v)));
  });

  it('turns kind and hand into a punch for either stance', () => {
    expect(punchType('straight', 'left', 'orthodox')).toBe('jab');
    expect(punchType('straight', 'left', 'southpaw')).toBe('cross');
    expect(punchType('hook', 'right', 'southpaw')).toBe('rightHook');
    expect(handFor('jab', 'southpaw')).toBe('right');
  });
});
