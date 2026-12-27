import { evades } from '../../../shared/hit.ts';
import { NEUTRAL, type Body, type Miss, type Punch, type Target } from '../../../shared/types.ts';

export interface Spot {
  x: number;
  y: number;
}

/** The opponent as the player sees them right now, in metres on the plane facing the player (x to the player's right, y up). */
export interface FoeSpots {
  /** Where the head is when they stand still. */
  home: Spot;
  head: Spot;
  body: Spot;
  /** The same as the rules know it, in shoulder widths. */
  at: Body;
}

export interface Aimed {
  target: Target;
  /** For the rules: where the fist goes from the middle of the head, in shoulder widths. */
  off: Spot;
  /** Where the glove meets them, or where it passes. */
  point: Spot;
  miss: Miss | null;
}

/** They count as having moved off their spot from here on (shoulder widths). */
const MOVED = { x: 0.3, y: 0.25 };
/** The glove lands this far from the middle at most, so it always meets something solid (metres). */
const HEAD = { x: 0.07, y: 0.08 }, TRUNK = { x: 0.11, y: 0.1 };

/** Below this share of the way from head to body a fist is meant for the body. Past the middle, since fists are judged while still rising. */
const SPLIT = 0.6;
/** An uppercut is judged this far below where it ends, metres. */
const STILL_RISING = 0.1;

const near = (f: Spot, c: Spot, r: Spot): Spot => ({ x: c.x + Math.min(r.x, Math.max(-r.x, f.x - c.x)), y: c.y + Math.min(r.y, Math.max(-r.y, f.y - c.y)) });
const dist = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * A fist hits what it goes at. High is the head and low the body, split between the two as they are
 * now. Somebody standing still is always met. Somebody who has slipped or ducked is met by
 * a fist that goes closer to where the head is than to where it was; a fist at the old spot finds air.
 */
export function aimAt(fist: Spot, type: Punch['type'], hand: Punch['hand'], foe: FoeSpots): Aimed {
  if (type.endsWith('Uppercut')) fist = { x: fist.x, y: fist.y + STILL_RISING };
  const target: Target = fist.y >= foe.head.y + (foe.body.y - foe.head.y) * SPLIT ? 'head' : 'body';
  const moved = Math.abs(foe.at.x) >= MOVED.x || foe.at.y >= MOVED.y;
  // A trunk only leaves its place sideways.
  const f = target === 'head' ? fist : { x: fist.x, y: foe.head.y }, home = target === 'head' ? foe.home : { x: foe.home.x, y: foe.head.y };
  const late = moved && dist(f, home) < dist(f, foe.head);
  const off = late ? { x: -foe.at.x, y: target === 'head' ? -foe.at.y : 0 } : { x: 0, y: 0 };
  const miss = evades({ type, hand, target }, { ...NEUTRAL, ...off }, NEUTRAL);
  const point = miss ? fist : target === 'head' ? near(fist, foe.head, HEAD) : near(fist, foe.body, TRUNK);
  return { target, off, point, miss };
}
