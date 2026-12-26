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
