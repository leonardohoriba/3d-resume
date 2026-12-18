import type { CameraPose } from '../../src/room/contract.ts';

/**
 * Suggested default view: standing a few steps back from the open corner, at standing eye height,
 * looking diagonally into the corner and slightly down at the desk. The desk and hutch fill the
 * right half, the window and curtain the left, the chair sits in front.
 *
 * As an orbit around `target`: distance 4.06 m, polar angle 1.32 rad, azimuth 0.60 rad (from +Z
 * toward +X). Copied into room.meta.json for the runtime.
 */
export const defaultCamera: CameraPose = {
  position: [3.5, 1.97, 3.9],
  target: [1.3, 0.95, 0.65],
  fov: 35,
};
