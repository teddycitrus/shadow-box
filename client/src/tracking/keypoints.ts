import type { Hand } from '../../../shared/types.ts';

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
  /** Width of the picture over its height; 4:3 when left out. */
  aspect?: number;
  /** What the strike network saw in the picture itself; missing for recordings that hold joints only. */
  net?: Record<Hand, Reading>;
}

/** What the strike network makes of one hand on one frame. */
export interface Reading {
  /** Probability that this hand is being thrown right now. */
  p: number;
  straight: number;
  hook: number;
  uppercut: number;
}

export const ARM: Record<Hand, { shoulder: Joint; elbow: Joint; wrist: Joint }> = {
  left: { shoulder: 'lShoulder', elbow: 'lElbow', wrist: 'lWrist' },
  right: { shoulder: 'rShoulder', elbow: 'rElbow', wrist: 'rWrist' },
};

export const pdist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
