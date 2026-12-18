/**
 * The backdrop photo's surface: a slice of a vertical cylinder around the window's axis, built in
 * scene space from the window `opening` and the photo's meta (`pnpm backdrop`). A curved surface
 * keeps the photo from flattening in oblique views, and its distance from the window gives the
 * parallax of a real view as the camera orbits.
 *
 * Angles turn around the vertical line through the opening's center: 0 points out of the window
 * (`-normal`) and positive angles turn toward `normal × up` (the left, looking out). The image's
 * left edge lies at `image.to` and its top at `image.top`; the texture's first row is the photo's
 * top (`flipY` off). Beyond the image the UVs leave 0..1, and the texture repeats its edges, which
 * `pnpm backdrop` fades to the sky above and to the haze below and at the sides.
 */

import {
  BufferGeometry,
  Float32BufferAttribute,
  MeshBasicMaterial,
  type Texture,
  Vector3,
} from 'three';
import type { BackdropPhotoMeta } from '../contract';
import type { BackdropOpening } from './backdrop';

const UP = new Vector3(0, 1, 0);

/** The photo's surface in scene space: `segments` columns of two triangles, facing the axis. */
export function createPhotoSurface(
  opening: BackdropOpening,
  meta: BackdropPhotoMeta,
  segments = 40,
): BufferGeometry {
  const { radius, image, surface } = meta;
  const normal = new Vector3(...opening.normal).setY(0).normalize();
  const out = normal.clone().negate();
  const left = normal.clone().cross(UP).normalize();
  const [cx, , cz] = opening.center;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const u = (angle: number): number => (image.to - angle) / (image.to - image.from);
  const v = (y: number): number => (image.top - y) / (image.top - image.bottom);

  for (let i = 0; i <= segments; i++) {
    const angle = surface.from + ((surface.to - surface.from) * i) / segments;
    const x = cx + radius * (Math.cos(angle) * out.x + Math.sin(angle) * left.x);
    const z = cz + radius * (Math.cos(angle) * out.z + Math.sin(angle) * left.z);
    // Row 0 at the bottom, row 1 at the top.
    positions.push(x, surface.bottom, z, x, surface.top, z);
    uvs.push(u(angle), v(surface.bottom), u(angle), v(surface.top));
  }
  for (let i = 0; i < segments; i++) {
    // Seen from the axis, column i is right of column i + 1: counter-clockwise from there.
    const [bottomRight, topRight] = [i * 2, i * 2 + 1];
    const [bottomLeft, topLeft] = [(i + 1) * 2, (i + 1) * 2 + 1];
    indices.push(bottomLeft, bottomRight, topRight, bottomLeft, topRight, topLeft);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * The photo's material: unlit and as it is in the file (no tone mapping; the script graded it).
 * It stays transparent after its fade, so the same shader program serves the fade and the rest of
 * the visit; without depth writes, the sheer curtain, drawn after it, still shows over it. The
 * behavior masks it to the window (`maskedMaterial`).
 */
export function createPhotoMaterial(texture: Texture): MeshBasicMaterial {
  const material = new MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
  material.name = 'BackdropPhoto';
  return material;
}
