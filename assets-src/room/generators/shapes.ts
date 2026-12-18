/**
 * Small geometry toolkit for the room generators. Everything is built from flat polygons with
 * baked vertex colors: the room is flat-shaded, so there are no normals to keep.
 *
 * Conventions:
 * - Meters, +Y up. A generator's origin is the pivot it wants (usually the base center).
 * - Polygons are wound counter-clockwise seen from outside.
 * - Colors are linear RGB (`rgb()` converts palette hex values).
 */
import {
  BufferAttribute,
  BufferGeometry,
  Euler,
  IcosahedronGeometry,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three';
import { type PaletteColor, palette } from '../palette.ts';
import type { MaterialSlot, Part, Vec3 } from '../types.ts';

export type RGB = readonly [number, number, number];

/** A fixed color, or one computed from the vertex position (after placement). */
export type ColorSource = RGB | ((p: Vector3) => RGB);

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Palette name or `#rrggbb` to linear RGB. */
export function rgb(color: PaletteColor | `#${string}`): RGB {
  const hex = color.startsWith('#') ? color : palette[color as PaletteColor];
  const value = Number.parseInt(hex.slice(1), 16);
  return [
    srgbToLinear(((value >> 16) & 255) / 255),
    srgbToLinear(((value >> 8) & 255) / 255),
    srgbToLinear((value & 255) / 255),
  ];
}

/** Multiplies a linear color: < 1 darkens, > 1 brightens. */
export function shade(color: RGB, factor: number): RGB {
  return [color[0] * factor, color[1] * factor, color[2] * factor];
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Deterministic PRNG (mulberry32), so `pnpm room:build` always writes the same bytes. */
export function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const v3 = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

/** Translation, then rotation (Euler XYZ, radians), then scale, like a glTF node. */
export function place(at: Vec3 = [0, 0, 0], rotation: Vec3 = [0, 0, 0], scale = 1): Matrix4 {
  return new Matrix4().compose(
    new Vector3(...at),
    new Quaternion().setFromEuler(new Euler(...rotation)),
    new Vector3(scale, scale, scale),
  );
}

/** Accumulates indexed triangles with per-vertex colors and, optionally, UVs. */
export class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly uvs: number[] = [];
  private readonly indices: number[] = [];
  private withUv: boolean | null = null;

  get isEmpty(): boolean {
    return this.indices.length === 0;
  }

  vertex(p: Vector3, color: RGB, uv?: readonly [number, number]): number {
    const hasUv = uv !== undefined;
    if (this.withUv === null) this.withUv = hasUv;
    if (this.withUv !== hasUv)
      throw new Error('MeshBuilder: mixing vertices with and without UVs.');
    this.positions.push(p.x, p.y, p.z);
    this.colors.push(color[0], color[1], color[2]);
    if (uv) this.uvs.push(uv[0], uv[1]);
    return this.positions.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  /** A convex polygon, counter-clockwise seen from the front, fanned from its first point. */
  polygon(points: readonly Vector3[], color: ColorSource): void {
    const ids = points.map((p) => this.vertex(p, resolve(color, p)));
    for (let i = 1; i + 1 < ids.length; i++) {
      const [a, b, c] = [ids[0], ids[i], ids[i + 1]];
      if (a === undefined || b === undefined || c === undefined) continue;
      if (area(points[0], points[i], points[i + 1]) < 1e-12) continue;
      this.triangle(a, b, c);
    }
  }

  /** Copies a three.js geometry's triangles, transformed by `matrix`. Normals and UVs are dropped. */
  geometry(source: BufferGeometry, color: ColorSource, matrix = new Matrix4()): void {
    const position = source.getAttribute('position');
    const index = source.getIndex();
    const count = index ? index.count : position.count;
    const corner = (i: number) =>
      new Vector3().fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(matrix);
    const flip = matrix.determinant() < 0;
    for (let i = 0; i + 2 < count; i += 3) {
      const a = corner(i);
      const b = corner(i + 1);
      const c = corner(i + 2);
      this.polygon(flip ? [a, c, b] : [a, b, c], color);
    }
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3));
    if (this.withUv)
      geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2));
    geometry.setIndex(new BufferAttribute(new Uint32Array(this.indices), 1));
    return geometry;
  }
}

function resolve(color: ColorSource, p: Vector3): RGB {
  return typeof color === 'function' ? color(p) : color;
}

function area(a?: Vector3, b?: Vector3, c?: Vector3): number {
  if (!a || !b || !c) return 0;
  return new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a)).length() / 2;
}

/** One `MeshBuilder` per material slot. */
export class PartBuilder {
  private readonly slots = new Map<MaterialSlot, MeshBuilder>();

  slot(material: MaterialSlot = 'matte'): MeshBuilder {
    let builder = this.slots.get(material);
    if (!builder) {
      builder = new MeshBuilder();
      this.slots.set(material, builder);
    }
    return builder;
  }

  build(): Part {
    return [...this.slots]
      .filter(([, builder]) => !builder.isEmpty)
      .map(([material, builder]) => ({ material, geometry: builder.build() }));
  }
}

/** Appends `extra` to `part`, transformed. */
export function addPart(target: PartBuilder, extra: Part, matrix = new Matrix4()): void {
  for (const piece of extra) {
    const source = piece.geometry;
    const position = source.getAttribute('position');
    const colors = source.getAttribute('color');
    const index = source.getIndex();
    if (!index) throw new Error('addPart: pieces must be indexed.');
    const builder = target.slot(piece.material);
    const ids: number[] = [];
    for (let i = 0; i < position.count; i++) {
      const p = new Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix);
      ids.push(builder.vertex(p, [colors.getX(i), colors.getY(i), colors.getZ(i)]));
    }
    for (let i = 0; i + 2 < index.count; i += 3) {
      const [a, b, c] = [ids[index.getX(i)], ids[index.getX(i + 1)], ids[index.getX(i + 2)]];
      if (a !== undefined && b !== undefined && c !== undefined) builder.triangle(a, b, c);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Shapes. Each one adds polygons to a MeshBuilder, placed by a matrix.

/**
 * A box with every edge chamfered once: 26 faces, 44 triangles. The chamfer is what makes the
 * furniture read as chunky and cartoony under flat shading. `size` is the full size; the box is
 * centered on the matrix origin.
 */
export function chamferBox(
  target: MeshBuilder,
  size: Vec3,
  matrix: Matrix4,
  color: ColorSource,
  bevel = 0.006,
): void {
  const h = new Vector3(size[0] / 2, size[1] / 2, size[2] / 2);
  const b = Math.min(bevel, h.x * 0.45, h.y * 0.45, h.z * 0.45);
  // The corner vertex of the box, pulled in by `b` on the two axes other than `face`.
  const corner = (s: Vec3, face: number): Vector3 => {
    const along = (axis: number) => {
      const half = h.getComponent(axis);
      return (s[axis] ?? 1) * (axis === face ? half : half - b);
    };
    return new Vector3(along(0), along(1), along(2));
  };
  const signs: Vec3[] = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) signs.push([x, y, z]);
  const polygons: Vector3[][] = [];
  for (let axis = 0; axis < 3; axis++) {
    for (const s of [-1, 1]) polygons.push(faceQuad(axis, s, (sg) => corner(sg, axis)));
  }
  if (b > 0) {
    // Edge strips: between face a and face c, running along the remaining axis.
    for (const [a, c, run] of [
      [0, 1, 2],
      [0, 2, 1],
      [1, 2, 0],
    ] as const) {
      for (const sa of [-1, 1]) {
        for (const sc of [-1, 1]) {
          const at = (sr: number, face: number) => {
            const s = [0, 0, 0];
            s[a] = sa;
            s[c] = sc;
            s[run] = sr;
            return corner(s as unknown as Vec3, face);
          };
          polygons.push([at(-1, a), at(1, a), at(1, c), at(-1, c)]);
        }
      }
    }
    for (const s of signs) polygons.push([corner(s, 0), corner(s, 1), corner(s, 2)]);
  }
  for (const polygon of polygons) {
    const world = orientOutward(polygon).map((p) => p.applyMatrix4(matrix));
    target.polygon(matrix.determinant() < 0 ? world.reverse() : world, color);
  }
}

function faceQuad(axis: number, sign: number, at: (s: Vec3) => Vector3): Vector3[] {
  const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
  const s = (su: number, sv: number) => {
    const out = [0, 0, 0];
    out[axis] = sign;
    out[u] = su;
    out[v] = sv;
    return at(out as unknown as Vec3);
  };
  return [s(-1, -1), s(1, -1), s(1, 1), s(-1, 1)];
}

/** Reverses a convex polygon around the origin if it faces inward. */
function orientOutward(points: Vector3[]): Vector3[] {
  const [a, b, c] = points;
  if (!a || !b || !c) return points;
  const normal = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a));
  const centroid = points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(points.length);
  return normal.dot(centroid) < 0 ? [...points].reverse() : points;
}

/** A chamfered box spanning two corners (axis-aligned before `matrix`). */
export function chamferBoxSpan(
  target: MeshBuilder,
  min: Vec3,
  max: Vec3,
  color: ColorSource,
  bevel = 0.006,
  matrix = new Matrix4(),
): void {
  const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  chamferBox(target, size, matrix.clone().multiply(place(center)), color, bevel);
}

/**
 * A box whose top face is smaller than its base: a keycap, a pot, a monitor foot. `size` is the
 * base; `top` is the top's width and depth. Origin at the base center. The bottom is left open
 * unless `closed`.
 */
export function taperedBox(
  target: MeshBuilder,
  size: Vec3,
  top: readonly [number, number],
  matrix: Matrix4,
  color: ColorSource,
  closed = false,
): void {
  const [w, h, d] = size;
  const base = [
    v3(-w / 2, 0, d / 2),
    v3(w / 2, 0, d / 2),
    v3(w / 2, 0, -d / 2),
    v3(-w / 2, 0, -d / 2),
  ];
  const cap = [
    v3(-top[0] / 2, h, top[1] / 2),
    v3(top[0] / 2, h, top[1] / 2),
    v3(top[0] / 2, h, -top[1] / 2),
    v3(-top[0] / 2, h, -top[1] / 2),
  ];
  const polygons: Vector3[][] = [cap];
  if (closed) polygons.push([...base].reverse());
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const [b0, b1, c1, c0] = [base[i], base[j], cap[j], cap[i]];
    if (b0 && b1 && c1 && c0) polygons.push([b0, b1, c1, c0]);
  }
  for (const polygon of polygons) {
    target.polygon(
      polygon.map((p) => p.clone().applyMatrix4(matrix)),
      color,
    );
  }
}

export interface ProfilePoint {
  /** Radius. */
  r: number;
  y: number;
  color: RGB;
}

/**
 * Revolves a profile (bottom to top, outside first) around +Y. Points with r = 0 close the shape.
 * `segments` stays low on purpose: 8 to 14 facets read as low-poly.
 */
export function lathe(
  target: MeshBuilder,
  profile: readonly ProfilePoint[],
  segments: number,
  matrix: Matrix4,
  options: { phase?: number; arc?: number } = {},
): void {
  const arc = options.arc ?? Math.PI * 2;
  const phase = options.phase ?? 0;
  const closedLoop = Math.abs(arc - Math.PI * 2) < 1e-9;
  const columns = closedLoop ? segments : segments + 1;
  const ring = (point: ProfilePoint, i: number) => {
    const angle = phase + (arc * i) / segments;
    return v3(point.r * Math.sin(angle), point.y, point.r * Math.cos(angle)).applyMatrix4(matrix);
  };
  const flip = matrix.determinant() < 0;
  for (let k = 0; k + 1 < profile.length; k++) {
    const p0 = profile[k];
    const p1 = profile[k + 1];
    if (!p0 || !p1) continue;
    for (let i = 0; i < segments; i++) {
      const i1 = (i + 1) % columns;
      const a = ring(p0, i);
      const b = ring(p0, closedLoop ? i1 : i + 1);
      const c = ring(p1, closedLoop ? i1 : i + 1);
      const d = ring(p1, i);
      const ids = [
        target.vertex(a, p0.color),
        target.vertex(b, p0.color),
        target.vertex(c, p1.color),
        target.vertex(d, p1.color),
      ] as const;
      const quad = flip ? ([ids[0], ids[3], ids[2], ids[1]] as const) : ids;
      if (p0.r > 0) target.triangle(quad[0], quad[1], quad[2]);
      if (p1.r > 0) target.triangle(quad[0], quad[2], quad[3]);
    }
  }
}

/** A capped cylinder (or cone) standing on the matrix origin. */
export function cylinder(
  target: MeshBuilder,
  radius: number,
  height: number,
  segments: number,
  matrix: Matrix4,
  color: RGB,
  topRadius = radius,
): void {
  lathe(
    target,
    [
      { r: 0, y: 0, color },
      { r: radius, y: 0, color },
      { r: topRadius, y: height, color },
      { r: 0, y: height, color },
    ],
    segments,
    matrix,
  );
}

/** A cylinder from `from` to `to` (a rod, a cable segment). */
export function rod(
  target: MeshBuilder,
  from: Vec3,
  to: Vec3,
  radius: number,
  segments: number,
  color: RGB,
): void {
  const start = v3(...from);
  const direction = v3(...to).sub(start);
  const rotation = new Quaternion().setFromUnitVectors(v3(0, 1, 0), direction.clone().normalize());
  const matrix = new Matrix4().compose(start, rotation, v3(1, 1, 1));
  cylinder(target, radius, direction.length(), segments, matrix, color);
}

/**
 * A flat slab with rounded corners in plan view (a mousepad, a coaster). Origin at the base
 * center; the bottom is left open.
 */
export function roundedSlab(
  target: MeshBuilder,
  width: number,
  depth: number,
  height: number,
  radius: number,
  matrix: Matrix4,
  color: ColorSource,
  cornerSegments = 3,
): void {
  const outline: Vector3[] = [];
  const a = width / 2 - radius;
  const b = depth / 2 - radius;
  // Corner k sweeps the direction (sin θ, cos θ) from k·90° to (k+1)·90°: +Z, +X, -Z, -X.
  const centers: readonly [number, number][] = [
    [a, b],
    [a, -b],
    [-a, -b],
    [-a, b],
  ];
  centers.forEach(([cx, cz], k) => {
    for (let i = 0; i <= cornerSegments; i++) {
      const theta = ((k + i / cornerSegments) * Math.PI) / 2;
      outline.push(v3(cx + radius * Math.sin(theta), 0, cz + radius * Math.cos(theta)));
    }
  });
  const top = outline.map((p) => p.clone().setY(height).applyMatrix4(matrix));
  const bottom = outline.map((p) => p.clone().applyMatrix4(matrix));
  target.polygon(orientUp(top, matrix), color);
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    const [b0, b1, t1, t0] = [bottom[i], bottom[j], top[j], top[i]];
    if (b0 && b1 && t1 && t0) target.polygon(orientAway([b0, b1, t1, t0], matrix), color);
  }
}

/** Orders a horizontal polygon so it faces the matrix's +Y. */
function orientUp(points: Vector3[], matrix: Matrix4): Vector3[] {
  const [a, b, c] = points;
  if (!a || !b || !c) return points;
  const up = v3(0, 1, 0).transformDirection(matrix);
  const normal = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a));
  return normal.dot(up) < 0 ? [...points].reverse() : points;
}

/** Orders a side quad so it faces away from the matrix origin's vertical axis. */
function orientAway(points: Vector3[], matrix: Matrix4): Vector3[] {
  const [a, b, c] = points;
  if (!a || !b || !c) return points;
  const origin = v3(0, 0, 0).applyMatrix4(matrix);
  const centroid = points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(points.length);
  const out = centroid.sub(origin).setY(0);
  const normal = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a));
  return normal.dot(out) < 0 ? [...points].reverse() : points;
}

/** A low-poly ball (icosahedron, 20 faces). */
export function ball(target: MeshBuilder, radius: number, at: Vec3, color: ColorSource): void {
  target.geometry(new IcosahedronGeometry(radius, 0), color, place(at));
}

/** An axis-aligned quad with UVs in glTF convention: (0,0) top-left, (1,1) bottom-right. */
export function texturedQuad(
  target: MeshBuilder,
  width: number,
  height: number,
  matrix: Matrix4,
  color: (u: number, v: number) => RGB,
  segments: readonly [number, number] = [1, 1],
): void {
  const [columns, rows] = segments;
  const ids: number[][] = [];
  for (let row = 0; row <= rows; row++) {
    const line: number[] = [];
    const v = row / rows;
    for (let column = 0; column <= columns; column++) {
      const u = column / columns;
      const p = v3((u - 0.5) * width, (0.5 - v) * height, 0).applyMatrix4(matrix);
      line.push(target.vertex(p, color(u, v), [u, v]));
    }
    ids.push(line);
  }
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const a = ids[row + 1]?.[column];
      const b = ids[row + 1]?.[column + 1];
      const c = ids[row]?.[column + 1];
      const d = ids[row]?.[column];
      if (a === undefined || b === undefined || c === undefined || d === undefined) continue;
      target.triangle(a, b, c);
      target.triangle(a, c, d);
    }
  }
}

/**
 * Pixel glyphs (5 rows) drawn as small raised squares, for keycap legends. `rows` uses `#` for a
 * lit pixel. The glyph is centered on the matrix origin, in its XZ plane, reading toward +Z.
 */
export function pixelGlyph(
  target: MeshBuilder,
  rows: readonly string[],
  pixel: number,
  matrix: Matrix4,
  color: RGB,
): void {
  const height = rows.length;
  const width = Math.max(...rows.map((row) => row.length));
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      if (row[c] !== '#') continue;
      const x = (c - width / 2) * pixel;
      const z = (r - height / 2) * pixel;
      target.polygon(
        [v3(x, 0, z + pixel), v3(x + pixel, 0, z + pixel), v3(x + pixel, 0, z), v3(x, 0, z)].map(
          (p) => p.applyMatrix4(matrix),
        ),
        color,
      );
    }
  });
}
