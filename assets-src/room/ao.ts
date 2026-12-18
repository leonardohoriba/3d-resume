/**
 * Fake ambient occlusion, baked into vertex colors at build time. The realtime room has no AO
 * pass, so these few gradients do the grounding: darker where the floor meets the walls, at the
 * base of furniture and deep under the desk. All functions take world positions (meters) and
 * return a factor to multiply the color by.
 */
import type { Vector3 } from 'three';
import { smoothstep } from './generators/shapes.ts';
import type { Cavity } from './types.ts';

/** The room shell's surfaces: the floor (y = 0) and the two walls (x = 0 and z = 0). */
export type ShellSurface = 'floor' | 'windowWall' | 'deskWall';

/** 1 far from a plane, 1 - strength right at it, easing out over `radius`. */
function nearPlane(distance: number, strength: number, radius: number): number {
  return 1 - strength * Math.exp(-Math.max(0, distance) / radius);
}

/** The shell darkens toward the other two planes, never toward the one it lies on. */
export function shellOcclusion(p: Vector3, surface: ShellSurface): number {
  switch (surface) {
    case 'floor':
      return nearPlane(p.x, 0.3, 0.2) * nearPlane(p.z, 0.3, 0.2);
    case 'windowWall':
      return nearPlane(p.y, 0.22, 0.25) * nearPlane(p.z, 0.25, 0.22);
    case 'deskWall':
      return nearPlane(p.y, 0.22, 0.25) * nearPlane(p.x, 0.25, 0.22);
  }
}

/** Furniture and props: a little darker where they touch the floor or come close to a wall. */
export function contactOcclusion(p: Vector3): number {
  return nearPlane(p.y, 0.2, 0.06) * nearPlane(p.x, 0.14, 0.07) * nearPlane(p.z, 0.14, 0.07);
}

const MARGIN = 0.03;

/** Soft 0..1 membership of `value` in [min, max]. */
function within(value: number, min: number, max: number): number {
  return (
    smoothstep(min - MARGIN, min + MARGIN, value) *
    (1 - smoothstep(max - MARGIN, max + MARGIN, value))
  );
}

/** Darkening inside open boxes (the knee space, the desk's pedestal), deeper is darker. */
export function cavityOcclusion(p: Vector3, cavities: readonly Cavity[]): number {
  let factor = 1;
  for (const cavity of cavities) {
    const depth = cavity.max[2] - p.z;
    if (depth <= 0 || p.z < cavity.min[2] - MARGIN) continue;
    const inside =
      within(p.x, cavity.min[0], cavity.max[0]) * within(p.y, cavity.min[1], cavity.max[1]);
    factor *= 1 - cavity.strength * inside * smoothstep(0, cavity.depth, depth);
  }
  return factor;
}
