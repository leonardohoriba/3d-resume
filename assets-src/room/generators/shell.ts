/**
 * The room shell: a floor of chamfered planks on a slab, the window wall (plane x = 0) with its
 * opening, the desk wall (plane z = 0), baseboards, the window casing and sashes, and the curtain
 * rod. The corner sits at the origin and the room extends toward +X and +Z.
 *
 * Wall faces and planks are split along extra grid lines near the edges, so the fake AO gradients
 * stay close to the corners instead of smearing across a whole wall.
 */
import { Vector3 } from 'three';
import { contactOcclusion, type ShellSurface, shellOcclusion } from '../ao.ts';
import type { Part, Vec3 } from '../types.ts';
import {
  ball,
  type ColorSource,
  chamferBoxSpan,
  type MeshBuilder,
  mix,
  PartBuilder,
  random,
  rgb,
  rod,
  shade,
  v3,
} from './shapes.ts';

export interface WindowOpening {
  zMin: number;
  zMax: number;
  yMin: number;
  yMax: number;
}

export interface ShellOptions {
  /** Desk wall length, along X. */
  width: number;
  /** Window wall length, along Z. */
  depth: number;
  height: number;
  wallThickness: number;
  window: WindowOpening;
  plankWidth: number;
  /** Extra X positions where planks are split, for cavity shading under furniture. */
  plankSplits: readonly number[];
  seed: number;
}

/** Positions where wall faces and planks are split so AO falls off near edges and corners. */
const EDGE_LINES = [0, 0.05, 0.14, 0.3, 0.55, 0.9];

export function shell(options: ShellOptions): Part {
  const part = new PartBuilder();
  const matte = part.slot('matte');
  floor(matte, options);
  walls(matte, options);
  baseboards(matte, options);
  windowFrame(matte, options.window);
  curtainRod(matte, options.window);
  return part.build();
}

/** Adds a polygon, reversed if needed so its normal points along `facing`. */
function face(target: MeshBuilder, points: Vector3[], facing: Vector3, color: ColorSource): void {
  const [a, b, c] = points;
  if (!a || !b || !c) return;
  const normal = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a));
  target.polygon(normal.dot(facing) < 0 ? [...points].reverse() : points, color);
}

function lines(min: number, max: number, extra: readonly number[]): number[] {
  const values = [min, max, ...extra, ...EDGE_LINES.map((d) => min + d)];
  return [...new Set(values.filter((v) => v >= min && v <= max).map((v) => +v.toFixed(5)))].sort(
    (a, b) => a - b,
  );
}

// --- Floor --------------------------------------------------------------------------------------

function floor(target: MeshBuilder, o: ShellOptions): void {
  const t = o.wallThickness;
  const bevel = 0.006;
  chamferBoxSpan(target, [-t, -0.16, -t], [o.width, -bevel, o.depth], rgb('slab'), 0.02);

  const rng = random(o.seed);
  const tones = [rgb('plankA'), rgb('plankB'), rgb('plankC')];
  const splits = lines(0, o.width, o.plankSplits);
  const rows = Math.round(o.depth / o.plankWidth);
  for (let row = 0; row < rows; row++) {
    const z0 = row * o.plankWidth;
    const z1 = Math.min(o.depth, z0 + o.plankWidth);
    let x = 0;
    // Stagger the joints: the first plank of each row has a random length.
    let length = 0.35 + rng() * 1.1;
    while (x < o.width - 1e-6) {
      const x1 = Math.min(o.width, x + length);
      const tone = tones[Math.floor(rng() * tones.length)] ?? tones[0];
      const color = shade(tone ?? [0.5, 0.5, 0.5], 0.96 + rng() * 0.08);
      plank(target, x, x1, z0, z1, bevel, splits, color);
      x = x1;
      length = 1.1 + rng() * 0.7;
    }
  }
}

/** The visible top of one plank: a flat top with chamfers on all four sides. */
function plank(
  target: MeshBuilder,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  b: number,
  splits: readonly number[],
  color: readonly [number, number, number],
): void {
  const lit = (p: Vector3) => shade(color, shellOcclusion(p, 'floor'));
  const edge = (p: Vector3) => shade(color, 0.8 * shellOcclusion(p, 'floor'));
  const inner = splits.filter((s) => s > x0 + b + 1e-4 && s < x1 - b - 1e-4);
  const top = [x0 + b, ...inner, x1 - b];
  const bottom = [x0, ...inner, x1];
  const up = v3(0, 1, 0);
  for (let i = 0; i + 1 < top.length; i++) {
    const [a, c] = [top[i] ?? 0, top[i + 1] ?? 0];
    const [a0, c0] = [bottom[i] ?? 0, bottom[i + 1] ?? 0];
    face(target, [v3(a, 0, z0 + b), v3(c, 0, z0 + b), v3(c, 0, z1 - b), v3(a, 0, z1 - b)], up, lit);
    face(
      target,
      [v3(a, 0, z0 + b), v3(c, 0, z0 + b), v3(c0, -b, z0), v3(a0, -b, z0)],
      v3(0, 1, -1),
      edge,
    );
    face(
      target,
      [v3(a, 0, z1 - b), v3(c, 0, z1 - b), v3(c0, -b, z1), v3(a0, -b, z1)],
      v3(0, 1, 1),
      edge,
    );
  }
  face(
    target,
    [v3(x0 + b, 0, z0 + b), v3(x0 + b, 0, z1 - b), v3(x0, -b, z1), v3(x0, -b, z0)],
    v3(-1, 1, 0),
    edge,
  );
  face(
    target,
    [v3(x1 - b, 0, z0 + b), v3(x1 - b, 0, z1 - b), v3(x1, -b, z1), v3(x1, -b, z0)],
    v3(1, 1, 0),
    edge,
  );
}

// --- Walls --------------------------------------------------------------------------------------

function wallColor(surface: ShellSurface, height: number): ColorSource {
  const low = rgb('wall');
  const high = rgb('wallTop');
  return (p) => shade(mix(low, high, Math.min(1, p.y / height)), shellOcclusion(p, surface));
}

/** A planar grid of quads; `point(u, v)` maps grid coordinates to 3D. Cells where `skip` holds are left out. */
function grid(
  target: MeshBuilder,
  us: readonly number[],
  vs: readonly number[],
  point: (u: number, v: number) => Vector3,
  facing: Vector3,
  color: ColorSource,
  skip: (u0: number, u1: number, v0: number, v1: number) => boolean = () => false,
): void {
  for (let i = 0; i + 1 < us.length; i++) {
    for (let j = 0; j + 1 < vs.length; j++) {
      const [u0, u1, v0, v1] = [us[i] ?? 0, us[i + 1] ?? 0, vs[j] ?? 0, vs[j + 1] ?? 0];
      if (skip(u0, u1, v0, v1)) continue;
      face(target, [point(u0, v0), point(u1, v0), point(u1, v1), point(u0, v1)], facing, color);
    }
  }
}

function walls(target: MeshBuilder, o: ShellOptions): void {
  const { width, depth, height, window: w } = o;
  const t = o.wallThickness;
  const cut = rgb('wallCut');
  const outside = shade(rgb('wall'), 0.88);
  const ys = lines(0, height, [w.yMin, w.yMax, height * 0.5]);

  // Window wall, inner face (x = 0), with the opening left out.
  const zs = lines(0, depth, [w.zMin, w.zMax, w.zMax + 0.3]);
  const inOpening = (z0: number, z1: number, y0: number, y1: number) =>
    z0 >= w.zMin - 1e-6 && z1 <= w.zMax + 1e-6 && y0 >= w.yMin - 1e-6 && y1 <= w.yMax + 1e-6;
  grid(
    target,
    zs,
    ys,
    (z, y) => v3(0, y, z),
    v3(1, 0, 0),
    wallColor('windowWall', height),
    inOpening,
  );

  // Reveal: the four sides of the opening, through the wall's thickness.
  const reveal: ColorSource = (p) => shade(rgb('wall'), 0.9 * shellOcclusion(p, 'windowWall'));
  const xs = [-t, 0];
  grid(target, xs, [w.yMin, w.yMax], (x, y) => v3(x, y, w.zMin), v3(0, 0, 1), reveal);
  grid(target, xs, [w.yMin, w.yMax], (x, y) => v3(x, y, w.zMax), v3(0, 0, -1), reveal);
  grid(target, xs, [w.zMin, w.zMax], (x, z) => v3(x, w.yMax, z), v3(0, -1, 0), reveal);
  grid(target, xs, [w.zMin, w.zMax], (x, z) => v3(x, w.yMin, z), v3(0, 1, 0), reveal);

  // Outer face (x = -t), around the opening.
  grid(
    target,
    [0, w.zMin, w.zMax, depth],
    [0, w.yMin, w.yMax, height],
    (z, y) => v3(-t, y, z),
    v3(-1, 0, 0),
    outside,
    inOpening,
  );

  // Desk wall, inner face (z = 0).
  const wallXs = lines(0, width, [1.2, 2, 3]);
  grid(target, wallXs, ys, (x, y) => v3(x, y, 0), v3(0, 0, 1), wallColor('deskWall', height));
  grid(target, [-t, width], [0, height], (x, y) => v3(x, y, -t), v3(0, 0, -1), outside);
  grid(target, [-t, 0], [0, height], (z, y) => v3(-t, y, z), v3(-1, 0, 0), outside);

  // Cut edges: wall tops and the open ends.
  grid(target, [-t, 0], [0, depth], (x, z) => v3(x, height, z), v3(0, 1, 0), cut);
  grid(target, [-t, width], [-t, 0], (x, z) => v3(x, height, z), v3(0, 1, 0), cut);
  grid(target, [-t, 0], [0, height], (x, y) => v3(x, y, depth), v3(0, 0, 1), cut);
  grid(target, [-t, 0], [0, height], (z, y) => v3(width, y, z), v3(1, 0, 0), cut);
}

function baseboards(target: MeshBuilder, o: ShellOptions): void {
  const color: ColorSource = (p) => shade(rgb('trim'), 0.92 * contactOcclusion(p));
  chamferBoxSpan(target, [0, 0, 0], [o.width, 0.085, 0.018], color, 0.004);
  chamferBoxSpan(target, [0, 0, 0], [0.018, 0.085, o.depth], color, 0.004);
}

// --- Window -------------------------------------------------------------------------------------

function windowFrame(target: MeshBuilder, w: WindowOpening): void {
  const trim = rgb('trim');
  const casing = 0.07;
  const box = (min: Vec3, max: Vec3, bevel = 0.006) =>
    chamferBoxSpan(target, min, max, trim, bevel);

  // Casing on the inner face.
  box([0, w.yMin - 0.01, w.zMin - casing], [0.03, w.yMax + casing, w.zMin]);
  box([0, w.yMin - 0.01, w.zMax], [0.03, w.yMax + casing, w.zMax + casing]);
  box([0, w.yMax, w.zMin - casing], [0.032, w.yMax + casing, w.zMax + casing]);
  // Sill (stool) and the apron under it.
  box([-0.03, w.yMin - 0.035, w.zMin - 0.1], [0.1, w.yMin, w.zMax + 0.1], 0.008);
  box([0, w.yMin - 0.13, w.zMin - 0.05], [0.025, w.yMin - 0.035, w.zMax + 0.05]);

  // Sliding sashes, set back in the reveal.
  const sash = 0.045;
  const [x0, x1] = [-0.1, -0.06];
  box([x0, w.yMin, w.zMin], [x1, w.yMin + sash, w.zMax], 0.004);
  box([x0, w.yMax - sash, w.zMin], [x1, w.yMax, w.zMax], 0.004);
  box([x0, w.yMin, w.zMin], [x1, w.yMax, w.zMin + sash], 0.004);
  box([x0, w.yMin, w.zMax - sash], [x1, w.yMax, w.zMax], 0.004);
  const middle = (w.zMin + w.zMax) / 2;
  box([x0 - 0.01, w.yMin, middle - sash * 0.6], [x1 + 0.01, w.yMax, middle + sash * 0.6], 0.004);
}

function curtainRod(target: MeshBuilder, w: WindowOpening): void {
  const metal = rgb('charcoal');
  const y = w.yMax + 0.16;
  const x = 0.11;
  const [z0, z1] = [w.zMin - 0.32, w.zMax + 0.22];
  rod(target, [x, y, z0], [x, y, z1], 0.011, 8, metal);
  ball(target, 0.024, [x, y, z0 - 0.02], metal);
  ball(target, 0.024, [x, y, z1 + 0.02], metal);
  for (const z of [z0 + 0.06, z1 - 0.06]) {
    chamferBoxSpan(target, [0, y - 0.03, z - 0.012], [x, y - 0.006, z + 0.012], metal, 0.003);
  }
}
