import { describe, expect, it } from 'vitest';
import { aimAt, type FoeSpots } from '../client/src/views/aim.ts';

const home = { x: 0, y: 1.5 };
const still: FoeSpots = { home, head: home, body: { x: 0, y: 1.15 }, at: { x: 0, y: 0, guard: 'none' } };
const slipped: FoeSpots = { home, head: { x: 0.3, y: 1.45 }, body: { x: 0.14, y: 1.13 }, at: { x: 0.75, y: 0, guard: 'none' } };
const ducked: FoeSpots = { home, head: { x: 0, y: 1.2 }, body: { x: 0, y: 0.95 }, at: { x: 0, y: 0.72, guard: 'none' } };
const go = (x: number, y: number, foe: FoeSpots, type: 'jab' | 'leftHook' | 'leftUppercut' = 'jab') => aimAt({ x, y }, type, 'left', foe);

describe('what a fist hits', () => {
  it('always meets somebody who stands still, high or low', () => {
    for (let x = -0.35; x <= 0.35; x += 0.05) for (let y = 0.8; y <= 1.9; y += 0.05) {
      const a = go(x, y, still);
      expect(a.miss).toBeNull();
      if (Math.abs(y - 1.29) > 0.02) expect(a.target).toBe(y >= 1.29 ? 'head' : 'body');
      expect(Math.abs(a.point.x)).toBeLessThan(0.12);
    }
  });

  it('finds air where a slipped head used to be, and the head where it is now', () => {
    expect(go(0, 1.5, slipped)).toMatchObject({ target: 'head', miss: 'slip', point: { x: 0, y: 1.5 } });
    expect(go(0.28, 1.48, slipped)).toMatchObject({ target: 'head', miss: null, off: { x: 0, y: 0 } });
  });

  it('goes over a ducked head, unless it goes down after it', () => {
    expect(go(0, 1.5, ducked).miss).toBe('duck');
    expect(go(0, 1.22, ducked)).toMatchObject({ target: 'head', miss: null });
    expect(go(0, 0.98, ducked)).toMatchObject({ target: 'body', miss: null });
  });

  it('leaves the sweep of a hook and the rise of an uppercut to the rules', () => {
    expect(go(0, 1.5, slipped, 'leftHook').miss).toBeNull();
    expect(go(0, 1.5, ducked, 'leftHook').miss).toBe('duck');
    expect(go(0, 1.5, ducked, 'leftUppercut').miss).toBeNull();
  });

  it('counts small sway as standing still', () => {
    expect(go(-0.1, 1.5, { ...still, head: { x: 0.1, y: 1.5 }, at: { x: 0.25, y: 0.1, guard: 'none' } }).miss).toBeNull();
  });
});
