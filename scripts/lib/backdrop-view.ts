/**
 * Where the backdrop photo must be: the part of its cylinder (around the window's vertical axis)
 * that the orbit can see through the window, and where the image goes on it. Pure math, used by
 * `pnpm backdrop` and its tests.
 *
 * Angles follow src/room/behaviors/backdropPhoto.ts: 0 points out of the window (`-normal`) and
 * positive angles turn toward `normal × up`. Heights are meters above the floor.
 */
import type { Document } from '@gltf-transform/core';
import { Vector3 } from 'three';
import type { BackdropPlacement, CameraPose } from '../../src/room/contract.ts';
import { ORBIT_LIMITS, type OrbitLimits, PORTRAIT_FIT } from '../../src/room/core/CameraRig.ts';

export type Vec3 = readonly [number, number, number];

/** The window opening, as in the backdrop node's extras (docs/room-contract.md). */
export interface WindowOpening {
  center: Vec3;
  size: readonly [number, number];
  normal: Vec3;
}

/** The orbit: its target and the ranges of its spherical pose (CameraRig's conventions). */
export interface OrbitRange {
  target: Vec3;
  /** Radians from +Y. */
  polar: readonly [number, number];
  /** Radians from +Z toward +X. */
  azimuth: readonly [number, number];
  /** Meters from the target. */
  distance: readonly [number, number];
}

const UP = new Vector3(0, 1, 0);

/**
 * The procedural skyline's nearest layer, in meters from the window's axis (the manifest's radius
 * 4.2, minus the generator's 0.36 inset): the photo must stand in front of it to fade in over it.
 */
export const SKYLINE_NEAREST = 3.84;

/** The window opening, from a room GLB's `backdrop` node; null when it has none. */
export function findBackdropOpening(document: Document): WindowOpening | null {
  const node = document
    .getRoot()
    .listNodes()
    .find((n) => (n.getExtras() as Record<string, unknown>).behavior === 'backdrop');
  return (node?.getExtras() as { opening?: WindowOpening } | undefined)?.opening ?? null;
}

/**
 * Every orbit the room allows around the default camera (room.meta.json): the limits, with the
 * distance range stretched to what portrait framing backs off to (`maxScale` times the home
 * distance).
 */
export function roomOrbitRange(
  camera: CameraPose,
  limits: OrbitLimits = ORBIT_LIMITS,
  portraitScale: number = PORTRAIT_FIT.maxScale,
): OrbitRange {
  const [near, far] = limits.distance;
  const home = new Vector3(...camera.position).distanceTo(new Vector3(...camera.target));
  const homeDistance = Math.min(Math.max(home, near), far);
  return {
    target: camera.target,
    polar: limits.polar,
    azimuth: limits.azimuth,
    distance: [near, Math.max(far, homeDistance * portraitScale)],
  };
}

/** Camera positions on a grid over the orbit's ranges, `steps` per range (ends included). */
export function orbitPositions(orbit: OrbitRange, steps = 7): Vector3[] {
  const at = ([min, max]: readonly [number, number], i: number): number =>
    steps <= 1 ? min : min + ((max - min) * i) / (steps - 1);
  const target = new Vector3(...orbit.target);
  const positions: Vector3[] = [];
  for (let p = 0; p < steps; p++) {
    for (let a = 0; a < steps; a++) {
      for (let d = 0; d < steps; d++) {
        const polar = at(orbit.polar, p);
        const azimuth = at(orbit.azimuth, a);
        const distance = at(orbit.distance, d);
        positions.push(
          new Vector3(
            distance * Math.sin(polar) * Math.sin(azimuth),
            distance * Math.cos(polar),
            distance * Math.sin(polar) * Math.cos(azimuth),
          ).add(target),
        );
      }
    }
  }
  return positions;
}

/** Points along the opening's outline, `perEdge` per edge. */
export function openingOutline(opening: WindowOpening, perEdge = 12): Vector3[] {
  const center = new Vector3(...opening.center);
  const normal = new Vector3(...opening.normal).normalize();
  const across = UP.clone().cross(normal).normalize();
  const [width, height] = opening.size;
  const points: Vector3[] = [];
  for (let i = 0; i <= perEdge; i++) {
    const t = i / perEdge - 0.5;
    for (const [s, u] of [
      [t, -0.5],
      [t, 0.5],
      [-0.5, t],
      [0.5, t],
    ] as const) {
      points.push(
        center
          .clone()
          .addScaledVector(across, s * width)
          .addScaledVector(UP, u * height),
      );
    }
  }
  return points;
}

/**
 * Where the ray from `eye` through `point` leaves the cylinder of `radius` around the opening's
 * vertical axis, beyond the window: its angle and height. Null when the ray misses it.
 */
export function hitCylinder(
  eye: Vector3,
  point: Vector3,
  opening: WindowOpening,
  radius: number,
): { angle: number; y: number } | null {
  const normal = new Vector3(...opening.normal).setY(0).normalize();
  const out = normal.clone().negate();
  const left = normal.clone().cross(UP).normalize();
  const [cx, , cz] = opening.center;
  const direction = point.clone().sub(eye);
  const ox = eye.x - cx;
  const oz = eye.z - cz;
  const a = direction.x ** 2 + direction.z ** 2;
  const b = 2 * (ox * direction.x + oz * direction.z);
  const c = ox ** 2 + oz ** 2 - radius ** 2;
  const discriminant = b * b - 4 * a * c;
  if (a === 0 || discriminant < 0) return null;
  // The far root: the ray leaves the cylinder there, on the window's outer side.
  const t = (-b + Math.sqrt(discriminant)) / (2 * a);
  if (t <= 0) return null;
  const hit = eye.clone().addScaledVector(direction, t);
  const offset = new Vector3(hit.x - cx, 0, hit.z - cz);
  if (offset.dot(out) <= 0) return null;
  return { angle: Math.atan2(offset.dot(left), offset.dot(out)), y: hit.y };
}

/** The part of the cylinder seen through the opening from any of `eyes`. */
export function visibleRegion(
  eyes: readonly Vector3[],
  opening: WindowOpening,
  radius: number,
): BackdropPlacement {
  const region = {
    from: Number.POSITIVE_INFINITY,
    to: Number.NEGATIVE_INFINITY,
    bottom: Number.POSITIVE_INFINITY,
    top: Number.NEGATIVE_INFINITY,
  };
  const outline = openingOutline(opening);
  for (const eye of eyes) {
    for (const point of outline) {
      const hit = hitCylinder(eye, point, opening, radius);
      if (!hit) continue;
      region.from = Math.min(region.from, hit.angle);
      region.to = Math.max(region.to, hit.angle);
      region.bottom = Math.min(region.bottom, hit.y);
      region.top = Math.max(region.top, hit.y);
    }
  }
  if (!Number.isFinite(region.from)) throw new Error('No camera position sees through the window.');
  return region;
}

/**
 * Where the image goes: across the whole visible width plus `margin` on each side, as tall as its
 * aspect ratio makes it, with its `horizon` row (a fraction from the top) at `horizonY`.
 */
export function placeImage(
  visible: BackdropPlacement,
  aspect: number,
  options: { horizon: number; horizonY: number; margin: number; radius: number },
): BackdropPlacement {
  const from = visible.from - options.margin;
  const to = visible.to + options.margin;
  const height = (options.radius * (to - from)) / aspect;
  const top = options.horizonY + options.horizon * height;
  return { from, to, bottom: top - height, top };
}

/** The surface: the visible region, `margin` radians wider on each side and `rise` meters taller. */
export function surfaceFor(
  visible: BackdropPlacement,
  margin: number,
  rise = 0.3,
): BackdropPlacement {
  return {
    from: visible.from - margin,
    to: visible.to + margin,
    bottom: visible.bottom - rise,
    top: visible.top + rise,
  };
}
