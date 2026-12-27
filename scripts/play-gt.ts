// Hand-checked punches in the recorded play sessions (tests/fixtures/sessions/, not in git), read
// from plots of each wrist's path without any classifier output. Times are seconds from the first
// frame, at full extension. `unclear` marks motions that may or may not be a punch: they count
// neither as a miss nor as a false fire. Everything else inside [from, to] is not a punch.
import type { Hand } from '../shared/types.ts';

export interface PlayLabels {
  file: string;
  from: number;
  to: number;
  punches: [Hand, number][];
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
 * Labelled from the path of the arms alone, before looking at any detection.
 */
export const LIVE_LABELS: PlayLabels[] = [
  {
    file: 'session-play-2026-12-27T06-36-47-384Z.json',
    from: 22.3,
    to: 52.3,
    punches: [
      ['right', 22.75], ['right', 23.42], ['right', 26.85], ['left', 29.15], ['right', 30.08], ['right', 31.05], ['right', 32.3], ['left', 33.52],
      ['right', 34.5], ['right', 35.6], ['right', 36.62], ['right', 37.85], ['left', 39.18], ['right', 40.65], ['right', 41.72], ['right', 43.15],
      ['right', 44.12], ['right', 45.27], ['right', 48.25], ['left', 49.5], ['right', 50.35],
    ],
    unclear: [['left', 24.75], ['left', 30.7], ['left', 34.5], ['left', 35.75], ['left', 41.6], ['left', 44.85], ['right', 48.5], ['left', 51.2]],
  },
  {
    file: 'session-play-2026-12-27T07-07-55-001Z.json',
    from: 22.4,
    to: 55,
    punches: [
      ['right', 24], ['left', 24.5], ['right', 25.2], ['right', 26.03], ['right', 27.9], ['left', 28.55], ['right', 29.12], ['left', 29.92],
      ['right', 32.78], ['right', 35.53], ['right', 36.48], ['right', 47.27], ['right', 48.17], ['right', 49.5], ['right', 51.95], ['right', 53.55],
    ],
    unclear: [
      ['right', 22.1], ['left', 26.15], ['left', 26.5], ['right', 26.78], ['left', 29.2], ['right', 37.15], ['left', 37.75], ['right', 41.35],
      ['left', 48.4], ['left', 49.5], ['left', 50.6], ['right', 52.7], ['left', 54.1],
    ],
  },
];
