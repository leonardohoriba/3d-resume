/**
 * Framing helpers for the orbit camera. Pure math, no three.js, so they are cheap to unit-test.
 */

export interface FitDistanceInput {
  /** The orbit distance the room was framed for (landscape). */
  baseDistance: number;
  /** Vertical field of view, in degrees. */
  fov: number;
  /** Viewport width / height. */
  aspect: number;
  /** Width in meters that must stay visible across the target (the desk and the hutch). */
  width: number;
  /** The distance never grows past `baseDistance * maxScale`. */
  maxScale: number;
}

/**
 * The orbit distance for a viewport. A landscape screen keeps `baseDistance`. A portrait screen
 * sees a narrow slice of the room at that distance, so the camera backs off until `width` meters
 * fit across the target, up to `maxScale` times the base distance.
 */
export function fitDistance({
  baseDistance,
  fov,
  aspect,
  width,
  maxScale,
}: FitDistanceInput): number {
  if (!(aspect > 0) || !(fov > 0)) return baseDistance;
  const halfHeight = Math.tan((fov * Math.PI) / 360);
  const needed = width / 2 / (halfHeight * aspect);
  return Math.min(Math.max(needed, baseDistance), baseDistance * maxScale);
}

/**
 * Scale for the largest orbit distance on screens wider than `referenceAspect`. A wider view
 * sees more of the sides, so the camera must stay closer to keep the cut-away walls out of
 * frame: the visible width grows with distance times aspect, so their product stays constant.
 */
export function wideDistanceScale(aspect: number, referenceAspect: number): number {
  return aspect > referenceAspect ? referenceAspect / aspect : 1;
}

export interface FrameShift {
  /** Fraction of the width the image moves right. */
  x: number;
  /** Fraction of the height the image moves up. */
  y: number;
}

const ramp = (value: number, from: number, to: number): number =>
  Math.min(Math.max((value - from) / (to - from), 0), 1);

/**
 * A lens shift that moves the room clear of the hero. Landscape views shift the image right, so
 * the desk sits right of center and the hero at the bottom left covers mostly wall and floor.
 * Portrait views shift it up, so the room fills the top and the hero, which spans the width,
 * covers the floor; it also keeps the open space above the walls out of the tall view. Both
 * ramp in from a square viewport, so a resize never jumps.
 */
export function frameShift(
  aspect: number,
  shift: { landscape: number; portrait: number },
): FrameShift {
  return {
    x: shift.landscape * ramp(aspect, 1, 4 / 3),
    y: shift.portrait * ramp(aspect, 1, 0.75),
  };
}

/**
 * An orbit around a target. The angles follow three.js's `Spherical`: polar from +Y, azimuth
 * from +Z toward +X.
 */
export interface OrbitPose {
  distance: number;
  polar: number;
  azimuth: number;
}

/** Converts an offset from the target (camera position minus target) into an orbit pose. */
export function poseFromOffset(x: number, y: number, z: number): OrbitPose {
  const distance = Math.hypot(x, y, z);
  if (distance === 0) return { distance: 0, polar: 0, azimuth: 0 };
  const polar = Math.acos(Math.min(1, Math.max(-1, y / distance)));
  const azimuth = Math.atan2(x, z);
  return { distance, polar, azimuth };
}

/** The camera offset from the target for an orbit pose. */
export function offsetFromPose({ distance, polar, azimuth }: OrbitPose): [number, number, number] {
  const ring = distance * Math.sin(polar);
  return [ring * Math.sin(azimuth), distance * Math.cos(polar), ring * Math.cos(azimuth)];
}
