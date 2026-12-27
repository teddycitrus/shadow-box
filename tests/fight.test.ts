import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BodyFrame } from '../client/src/tracking/keypoints.ts';
import { RULES } from '../shared/rules.ts';
import type { LandEvent, MatchEvent, MatchSnapshot } from '../shared/types.ts';
import { frame, type Pose, type Throw } from './synthetic.ts';

// The whole chain a camera player goes through: hold a guard, be measured, press Ready, box a bot.
const DT = 1000 / 30;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance', 'Date'] });
  let seed = 11;
  vi.spyOn(Math, 'random').mockImplementation(() => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646);
  vi.stubGlobal('document', { createElement: () => ({}) });
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a camera player in a practice fight', () => {
  it('is measured from a guard, and every punch thrown reaches the match and is answered for', async () => {
    const { CameraInput } = await import('../client/src/tracking/input.ts');
    const { PracticeLink } = await import('../client/src/practice/links.ts');
    const input = new CameraInput();
    const handle = (input as unknown as { handle(f: BodyFrame): void }).handle.bind(input);
    const link = new PracticeLink('moretti', 'easy');
    const events: MatchEvent[] = [];
    let snap: MatchSnapshot | null = null;
    link.handlers.event = (e) => void events.push(e);
    link.handlers.state = (s) => void (snap = s);
    const named: string[] = [];
    const { aimAt } = await import('../client/src/views/aim.ts');
    const { FACE_BELOW_EYE } = await import('../client/src/tracking/arms3d.ts');
    // An opponent of average height who stands still.
    const home = { x: 0, y: 1.5 }, foe = { home, head: home, body: { x: 0, y: 1.15 }, at: { x: 0, y: 0, guard: 'none' as const } };
    input.onTick = (t) => {
      link.body(t.body, t.t);
      for (const { type, hand, at, fist } of t.punches) {
        const { target, off } = aimAt({ x: fist!.x, y: home.y + fist!.y + FACE_BELOW_EYE }, type, hand, foe);
        named.push(`${hand} ${target}`);
        link.punch({ type, hand, target, off }, at);
      }
    };
    const step = (p: Pose = {}) => {
      vi.advanceTimersByTime(DT);
      // The picture is a little older than the moment it is handled.
      handle(frame(performance.now() - 30, p, 0.01));
    };
    for (let i = 0; i < 60; i++) step();
    expect(input.calibrated).toBe(true);
    link.ready(true, true, 'orthodox', 'ortega');
    while ((snap as MatchSnapshot | null)?.phase !== 'round') step();

    // The first three, at the face, set the height everything after them is compared with.
    const plan: [Throw['kind'], Throw['hand'], boolean][] = [
      ['straight', 'left', false], ['straight', 'right', false], ['hook', 'left', false], ['hook', 'right', false], ['uppercut', 'left', false], ['uppercut', 'right', false],
      ['straight', 'left', true], ['straight', 'right', true],
    ];
    for (const [kind, hand, low] of plan) for (const ms of [90, 130, 180]) {
      for (let i = 0; i < 8; i++) step();
      const at = performance.now();
      for (let i = 0; i < 16; i++) step({ throws: [{ hand, kind, at, ms, low }] });
    }
    // A stick figure moves too little like a person for its punches to be named; names.test.ts uses real ones.
    const want = plan.flatMap(([, hand, low]) => Array(3).fill(`${hand} ${low ? 'body' : 'head'}`));
    expect(named).toEqual(want);
    const mine = events.filter((e): e is LandEvent => e.e === 'land' && e.attacker === 0);
    const thrown = events.filter((e) => e.e === 'throw' && e.slot === 0).length;
    expect(thrown).toBeGreaterThanOrEqual(want.length - 6);
    expect(Math.abs(mine.length - thrown)).toBeLessThanOrEqual(1);
    expect(mine.filter((e) => e.outcome === 'hit').length).toBeGreaterThan(5);
    expect(mine.every((e) => e.outcome === 'hit' || e.outcome === 'block' || !!e.miss)).toBe(true);
    expect(RULES.maxHp).toBe(100);
  });
});
