// Hand-checked punches in the recorded play sessions (tests/fixtures/sessions/, not in git), read
// from plots of each wrist's path without any classifier output. Times are seconds from the first
// frame, at full extension. `unclear` marks motions that may or may not be a punch: they count
// neither as a miss nor as a false fire. Everything else inside [from, to] is not a punch.
import type { Kind } from '../client/src/tracking/names.ts';
import type { Hand } from '../shared/types.ts';

export interface PlayLabels {
  file: string;
  from: number;
  to: number;
  /** The kind is given where the drawn joints leave no doubt about it. */
  punches: [Hand, number, Kind?][];
  unclear: [Hand, number][];
}

export const PLAY_LABELS: PlayLabels[] = [
  {
    // About 25 fps tracked.
    file: 'session-play-2026-11-14T21-06-04-525Z.json',
    from: 73,
    to: 139,
    punches: [
      ['left', 75.36], ['right', 78.98], ['right', 81.79], ['left', 85.3], ['right', 88.06], ['right', 89.1], ['right', 90.25],
      ['right', 91.46], ['right', 92.76], ['left', 93.64], ['left', 94.58], ['right', 95.28], ['right', 96.48], ['right', 97.77],
      ['right', 99.1], ['left', 100.2], ['right', 121.14], ['right', 122.08], ['right', 123.05], ['left', 124.95], ['left', 126.59],
      ['right', 133.76], ['right', 134.8], ['left', 135.84], ['right', 135.95], ['left', 136.82], ['left', 138.18],
    ],
    unclear: [
      ['left', 75.0], ['left', 76.15], ['left', 78.85], ['left', 82.55], ['left', 83.1], ['left', 84.42], ['left', 85.95], ['left', 92.75],
      ['left', 94.25], ['left', 95.0], ['left', 96.3], ['left', 97.75], ['left', 99.05], ['left', 101.2], ['right', 101.2], ['left', 110.35],
      ['right', 110.25], ['left', 121.05], ['left', 122.98], ['right', 126.6], ['right', 138.2], ['left', 138.75], ['right', 139.0],
      ['right', 86.45], ['right', 114.1], ['left', 114.1],
    ],
  },
  {
    // 12 to 20 fps tracked: the session where most fast punches were lost.
    file: 'session-play-2026-11-18T21-06-02-955Z.json',
    from: 135.5,
    to: 168,
    punches: [
      ['right', 136.52], ['left', 137.1], ['right', 138.08], ['left', 138.51], ['right', 138.97], ['left', 138.98], ['right', 139.93],
      ['left', 140.62], ['right', 141.03], ['right', 141.73], ['left', 142.52], ['right', 143.17], ['right', 144.51], ['right', 150.04],
      ['left', 150.61], ['right', 151.1], ['right', 151.58], ['left', 152.25], ['right', 152.72], ['left', 153.52], ['right', 153.95],
      ['right', 159.9], ['right', 160.8], ['right', 161.18], ['left', 162.09], ['left', 162.56], ['right', 163.07], ['left', 163.74],
      ['right', 164.46], ['right', 165.66], ['left', 165.68], ['left', 166.28], ['right', 166.95],
    ],
    unclear: [
      ['left', 139.55], ['left', 141.8], ['left', 143.75], ['right', 143.87], ['left', 144.15], ['left', 145.05], ['left', 145.45], ['left', 146.65],
      ['right', 147.63], ['left', 148.6], ['left', 150.05], ['left', 150.24], ['right', 150.75], ['left', 151.95], ['left', 153.08], ['right', 153.08],
      ['left', 154.12], ['left', 155.4], ['left', 156.24], ['left', 156.7], ['right', 156.33], ['right', 156.6], ['right', 159.21], ['left', 159.87],
      ['left', 160.0], ['left', 160.2], ['left', 160.45], ['right', 160.05], ['right', 160.3], ['right', 160.45], ['left', 160.86], ['left', 161.5],
      ['left', 161.75], ['right', 161.9], ['left', 163.35], ['left', 164.4], ['left', 164.64], ['left', 165.5], ['left', 166.05], ['left', 167.0], ['left', 167.6],
    ],
  },
];

/**
 * Stretches of rounds played with today's tracker, whose recordings hold the network's live readings.
 * Labelled from the path of the arms alone, before looking at any detection. A hook swings out wide
 * first and then across, an uppercut drops below the elbow and rises past the chin with the forearm
 * upright, a straight leaves the guard and comes straight in.
 */
export const LIVE_LABELS: PlayLabels[] = [
  {
    file: 'session-play-2026-12-27T06-36-47-384Z.json',
    from: 22.3,
    to: 52.3,
    punches: [
      ['right', 22.75, 'straight'], ['right', 23.42, 'straight'], ['right', 26.85, 'straight'], ['left', 29.15], ['right', 30.08, 'straight'],
      ['right', 31.05, 'straight'], ['right', 32.3], ['left', 33.52, 'straight'], ['right', 34.5, 'straight'], ['right', 35.6], ['right', 36.62, 'hook'],
      ['right', 37.85], ['left', 39.18], ['right', 40.65, 'straight'], ['right', 41.72], ['right', 43.15, 'straight'], ['right', 44.12, 'straight'],
      ['right', 45.27], ['right', 48.25], ['left', 49.5, 'straight'], ['right', 50.35],
    ],
    unclear: [['left', 24.75], ['left', 30.7], ['left', 34.5], ['left', 35.75], ['left', 41.6], ['left', 44.85], ['right', 48.5], ['left', 51.2]],
  },
  {
    file: 'session-play-2026-12-27T07-07-55-001Z.json',
    from: 22.4,
    to: 55,
    punches: [
      ['right', 24, 'straight'], ['left', 24.5, 'straight'], ['right', 25.2, 'straight'], ['right', 26.03, 'straight'], ['right', 27.9, 'hook'],
      ['left', 28.55, 'hook'], ['right', 29.12, 'hook'], ['left', 29.92, 'hook'], ['right', 32.78], ['right', 35.53], ['right', 36.48, 'straight'],
      ['right', 47.27], ['right', 48.17], ['right', 49.5], ['right', 51.95, 'hook'], ['right', 53.55],
    ],
    unclear: [
      ['right', 22.1], ['left', 26.15], ['left', 26.5], ['right', 26.78], ['left', 29.2], ['right', 37.15], ['left', 37.75], ['right', 41.35],
      ['left', 48.4], ['left', 49.5], ['left', 50.6], ['right', 52.7], ['left', 54.1],
    ],
  },
  {
    // The first one with every kind of punch in it, and with arms that are only waved about (27.3 to 30, 41 to 46.4).
    file: 'session-play-2026-12-28T06-11-08-939Z.json',
    from: 7,
    to: 77,
    punches: [
      ['left', 7.45, 'straight'], ['right', 8.21, 'straight'], ['right', 8.77, 'straight'], ['right', 13.05, 'straight'], ['right', 14.65, 'straight'],
      ['left', 15.55, 'straight'], ['right', 16.33, 'straight'], ['right', 17.57, 'hook'], ['right', 18.62, 'hook'], ['right', 19.68, 'hook'],
      ['left', 20.42, 'hook'], ['right', 20.96, 'hook'], ['right', 24.25, 'straight'], ['left', 24.95, 'straight'], ['right', 25.53, 'straight'], ['right', 26.46],
      ['left', 27.1, 'straight'], ['right', 30.42, 'hook'], ['left', 30.76, 'hook'], ['right', 31.46, 'hook'], ['left', 32.87, 'straight'],
      ['right', 34.03, 'straight'], ['left', 35.22, 'straight'], ['right', 35.98, 'hook'], ['right', 36.8, 'hook'], ['left', 37.69, 'straight'],
      ['left', 37.88, 'straight'], ['left', 38.27, 'straight'], ['right', 46.67, 'hook'], ['left', 47.18, 'straight'], ['right', 47.7],
      ['left', 48.4, 'straight'], ['right', 49.03], ['right', 49.9], ['left', 50.63, 'straight'], ['right', 51.5], ['right', 52.4],
      ['right', 53.48, 'straight'], ['left', 54.52, 'straight'], ['left', 54.95, 'straight'], ['left', 56.9, 'straight'], ['right', 60.17, 'uppercut'],
      ['right', 64.17, 'hook'], ['right', 65.08, 'uppercut'], ['right', 65.93, 'uppercut'], ['left', 67.1], ['left', 67.81, 'uppercut'],
      ['right', 68.5, 'uppercut'], ['left', 69.02, 'straight'], ['right', 69.42, 'uppercut'], ['right', 70.95, 'hook'],
    ],
    unclear: [
      ['left', 12.6], ['left', 14.2], ['right', 21.95], ['right', 27.45], ['left', 36.45], ['right', 43.7], ['right', 45.8], ['left', 56.15], ['right', 58.2],
      ['right', 59], ['right', 61.4], ['left', 64.7], ['right', 70.28], ['left', 50.95], ['right', 48.7],
    ],
  },
];
