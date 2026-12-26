import type { Hand } from '../../../shared/types.ts';
import { L, type PoseFrame } from './frame.ts';

/** One tracked point. x and y share a unit (the frame height), y down; c is the confidence, 0 to 1. */
export interface Pt {
  x: number;
  y: number;
  c: number;
}

export const JOINTS = ['nose', 'lEar', 'rEar', 'lShoulder', 'rShoulder', 'lElbow', 'rElbow', 'lWrist', 'rWrist', 'lHip', 'rHip'] as const;
export type Joint = (typeof JOINTS)[number];

/**
 * One camera frame's upper body, from whichever pose model tracked it. Only on-screen positions:
 * every model agrees on those, and depth is wrong too often on fast punches. l and r are the
 * player's own left and right.
 */
export interface BodyFrame {
  /** Capture time in performance.now() milliseconds. */
  t: number;
  p: Record<Joint, Pt>;
}

export const ARM: Record<Hand, { shoulder: Joint; elbow: Joint; wrist: Joint }> = {
  left: { shoulder: 'lShoulder', elbow: 'lElbow', wrist: 'lWrist' },
  right: { shoulder: 'rShoulder', elbow: 'rElbow', wrist: 'rWrist' },
};

export const pdist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

/** MediaPipe Pose landmarks (recorded clips) as a BodyFrame. */
export function fromPoseFrame(f: PoseFrame): BodyFrame {
  const p = {} as Record<Joint, Pt>;
  for (const j of JOINTS) {
    const q = f.img[L[j]];
    p[j] = { x: q.x, y: q.y, c: q.v };
  }
  return { t: f.t, p };
}
