import { describe, expect, it } from 'vitest';
import { bodyAt, coveredDuring, defenseOf, evadedDuring, evades, rawDamage, zoneFor, type BodySample } from '../shared/hit.ts';
import { RULES } from '../shared/rules.ts';
import { NEUTRAL, type Body, type Punch, type PunchType, type Target } from '../shared/types.ts';

const p = (type: PunchType, target: Target = 'head'): Punch => ({ type, hand: type === 'jab' || type.startsWith('left') ? 'left' : 'right', target });
const at = (x: number, y: number): Body => ({ x, y, guard: 'none' });

describe('dodging', () => {
  it('follows the table: straights by any move, hooks by ducking, uppercuts by slipping', () => {
    const side = at(0.5, 0), down = at(0, 0.5);
    for (const [type, s, d] of [
      ['jab', 'slip', 'duck'], ['cross', 'slip', 'duck'], ['leftHook', null, 'duck'], ['rightHook', null, 'duck'],
      ['leftUppercut', 'slip', null], ['rightUppercut', 'slip', null],
    ] as const) {
      expect(evades(p(type), NEUTRAL, side), `${type} against a slip`).toBe(s);
      expect(evades(p(type), NEUTRAL, at(-0.5, 0)), `${type} against a slip the other way`).toBe(s);
      expect(evades(p(type), NEUTRAL, down), `${type} against a duck`).toBe(d);
    }
  });

  it('body punches ignore ducking, and body hooks ignore slipping too', () => {
    expect(evades(p('jab', 'body'), NEUTRAL, at(0, 0.6))).toBeNull();
    expect(evades(p('cross', 'body'), NEUTRAL, at(0.5, 0))).toBe('slip');
    expect(evades(p('leftHook', 'body'), NEUTRAL, at(0.5, 0))).toBeNull();
  });

  it('is measured from where the punch was aimed, so staying in a slip does not help', () => {
    expect(evades(p('jab'), at(0.6, 0.4), at(0.6, 0.4))).toBeNull();
    expect(evades(p('jab'), at(0.6, 0), at(0.1, 0))).toBe('slip');
    // Standing up out of a crouch is not a duck.
    expect(evades(p('leftHook'), at(0, 0.5), at(0, 0))).toBeNull();
  });

  it('has one clear distance', () => {
    expect(evades(p('cross'), NEUTRAL, at(RULES.slipDistance - 0.01, 0))).toBeNull();
    expect(evades(p('cross'), NEUTRAL, at(RULES.slipDistance, 0))).toBe('slip');
  });

  it('counts any moment around the impact', () => {
    const h: BodySample[] = [{ at: 0, body: NEUTRAL }, { at: 100, body: at(0.5, 0) }, { at: 150, body: NEUTRAL }];
    expect(evadedDuring(p('jab'), NEUTRAL, h, 90, 160)).toBe('slip');
    expect(evadedDuring(p('jab'), NEUTRAL, h, 120, 130)).toBe('slip');
    expect(evadedDuring(p('jab'), NEUTRAL, h, 160, 200)).toBeNull();
    expect(evadedDuring(p('jab'), NEUTRAL, h, 20, 90)).toBeNull();
  });
});

describe('guard', () => {
  const h = (guard: Body['guard']): BodySample[] => [{ at: 0, body: NEUTRAL }, { at: 100, body: { ...NEUTRAL, guard } }];
  it('high covers the head only, low the body only, full both', () => {
    expect(coveredDuring(p('cross'), h('high'), 50, 150)).toBe(true);
    expect(coveredDuring(p('cross', 'body'), h('high'), 50, 150)).toBe(false);
    expect(coveredDuring(p('cross', 'body'), h('low'), 50, 150)).toBe(true);
    expect(coveredDuring(p('cross'), h('low'), 50, 150)).toBe(false);
    expect(coveredDuring(p('leftHook', 'body'), h('full'), 50, 150) && coveredDuring(p('leftHook'), h('full'), 50, 150)).toBe(true);
    expect(coveredDuring(p('cross'), h('high'), 10, 90)).toBe(false);
  });
});

describe('numbers', () => {
  it('scales damage by target, tiredness and counters', () => {
    expect(rawDamage(p('rightUppercut'), false)).toBeCloseTo(6.5 * 1.3, 1);
    expect(rawDamage(p('rightUppercut', 'body'), false)).toBe(6.5);
    expect(rawDamage(p('cross'), true)).toBeCloseTo(4.5 * 1.3 * 0.6, 1);
    expect(rawDamage(p('cross'), false, true)).toBeCloseTo(4.5 * 1.3 * 1.5, 1);
  });
  it('lands on the side facing the hand', () => {
    expect(zoneFor(p('jab'))).toBe('head-right');
    expect(zoneFor(p('cross', 'body'))).toBe('body-left');
  });
  it('reads the body at a time and turns it into flags', () => {
    const h: BodySample[] = [{ at: -Infinity, body: NEUTRAL }, { at: 10, body: at(-0.6, 0) }];
    expect(bodyAt(h, 5)).toBe(NEUTRAL);
    expect(defenseOf(bodyAt(h, 10))).toEqual({ guard: false, low: false, duck: false, slip: 'right' });
    expect(defenseOf({ x: 0.1, y: 0.5, guard: 'low' })).toEqual({ guard: false, low: true, duck: true, slip: 'none' });
  });
});
