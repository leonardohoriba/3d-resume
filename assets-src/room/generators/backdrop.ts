/**
 * The view out of the window: a curved panorama (a slice of a cylinder) with a sky gradient and
 * an original low-poly skyline in three layers, all in vertex colors on the unlit material.
 * Origin: on the cylinder's axis at floor level; the panorama wraps around -X and faces the axis.
 */
import { Vector3 } from 'three';
import type { Part } from '../types.ts';
import { type MeshBuilder, mix, PartBuilder, type RGB, random, rgb, shade, v3 } from './shapes.ts';

export interface BackdropOptions {
  radius: number;
  /**
   * Angles covered, in radians: 0 points along -X, positive angles turn toward +Z. The range is
   * wider on the -Z side because visitors look through the window toward the desk wall.
   */
  from: number;
  to: number;
  bottom: number;
  top: number;
  seed: number;
}

interface Layer {
  inset: number;
  color: RGB;
  minHeight: number;
  maxHeight: number;
  /** Building width range, in meters along the arc. */
  minWidth: number;
  maxWidth: number;
  gap: number;
  windows: number;
}

export function backdrop(o: BackdropOptions): Part {
  const part = new PartBuilder();
  const target = part.slot('glow');
  const rng = random(o.seed);
  sky(target, o);
  const haze = rgb('skyHaze');
  const layers: Layer[] = [
    {
      inset: 0.12,
      color: rgb('cityFar'),
      minHeight: 1.3,
      maxHeight: 2.4,
      minWidth: 0.25,
      maxWidth: 0.6,
      gap: 0,
      windows: 0,
    },
    {
      inset: 0.24,
      color: rgb('cityMid'),
      minHeight: 0.9,
      maxHeight: 2.7,
      minWidth: 0.3,
      maxWidth: 0.7,
      gap: 0.2,
      windows: 0.12,
    },
    {
      inset: 0.36,
      color: rgb('cityNear'),
      minHeight: 0.5,
      maxHeight: 2.3,
      minWidth: 0.4,
      maxWidth: 0.85,
      gap: 0.3,
      windows: 0.24,
    },
  ];
  for (const layer of layers) {
    const radius = o.radius - layer.inset;
    const end = o.to;
    let angle = o.from;
    while (angle < end) {
      const width = layer.minWidth + rng() * (layer.maxWidth - layer.minWidth);
      const span = width / radius;
      const a0 = angle;
      const a1 = Math.min(end, angle + span);
      angle = a1 + (rng() < layer.gap ? (0.05 + rng() * 0.25) / radius : 0.004);
      const height = layer.minHeight + rng() ** 1.5 * (layer.maxHeight - layer.minHeight);
      const tone = shade(layer.color, 0.94 + rng() * 0.1);
      building(target, radius, a0, a1, o.bottom, height, tone, haze, rng, layer.windows);
    }
  }
  return part.build();
}

/** A point on the cylinder: angle 0 is straight out along -X, positive angles go toward +Z. */
function at(radius: number, angle: number, y: number): Vector3 {
  return v3(-radius * Math.cos(angle), y, radius * Math.sin(angle));
}

/** Adds a polygon facing the cylinder's axis. */
function inward(target: MeshBuilder, points: Vector3[], color: RGB | ((p: Vector3) => RGB)): void {
  const [a, b, c] = points;
  if (!a || !b || !c) return;
  const normal = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a));
  const centroid = points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(points.length);
  const toAxis = v3(-centroid.x, 0, -centroid.z);
  target.polygon(normal.dot(toAxis) < 0 ? [...points].reverse() : points, color);
}

function sky(target: MeshBuilder, o: BackdropOptions): void {
  const haze = rgb('skyHaze');
  const mid = rgb('skyMid');
  const high = rgb('skyHigh');
  const stops: [number, RGB][] = [
    [o.bottom, haze],
    [0.6, haze],
    [1.6, mix(haze, mid, 0.7)],
    [2.6, mid],
    [3.6, mix(mid, high, 0.7)],
    [o.top, high],
  ];
  const columns = 28;
  const arc = o.to - o.from;
  for (let i = 0; i < columns; i++) {
    const a0 = o.from + (arc * i) / columns;
    const a1 = o.from + (arc * (i + 1)) / columns;
    for (let j = 0; j + 1 < stops.length; j++) {
      const [y0, c0] = stops[j] ?? [0, haze];
      const [y1, c1] = stops[j + 1] ?? [0, haze];
      const quad = [
        at(o.radius, a0, y0),
        at(o.radius, a1, y0),
        at(o.radius, a1, y1),
        at(o.radius, a0, y1),
      ];
      inward(target, quad, (p) => (Math.abs(p.y - y0) < 1e-6 ? c0 : c1));
    }
  }
}

function building(
  target: MeshBuilder,
  radius: number,
  a0: number,
  a1: number,
  bottom: number,
  top: number,
  color: RGB,
  haze: RGB,
  rng: () => number,
  windowChance: number,
): void {
  const foot = mix(color, haze, 0.3);
  const gradient = (p: Vector3) =>
    mix(foot, color, Math.min(1, Math.max(0, (p.y - bottom) / (top - bottom + 0.6))));
  inward(
    target,
    [at(radius, a0, bottom), at(radius, a1, bottom), at(radius, a1, top), at(radius, a0, top)],
    gradient,
  );
  const span = a1 - a0;
  const roof = rng();
  if (roof < 0.35) {
    // Setback: a narrower block on top.
    const inset = span * (0.15 + rng() * 0.15);
    const extra = 0.15 + rng() * 0.35;
    inward(
      target,
      [
        at(radius, a0 + inset, top),
        at(radius, a1 - inset, top),
        at(radius, a1 - inset, top + extra),
        at(radius, a0 + inset, top + extra),
      ],
      color,
    );
    if (rng() < 0.4) {
      const mid = (a0 + a1) / 2;
      const w = span * 0.04;
      inward(
        target,
        [
          at(radius, mid - w, top + extra),
          at(radius, mid + w, top + extra),
          at(radius, mid + w, top + extra + 0.3),
          at(radius, mid - w, top + extra + 0.3),
        ],
        color,
      );
    }
  } else if (roof < 0.5) {
    // Slanted roof.
    const rise = 0.12 + rng() * 0.2;
    const high = rng() < 0.5 ? a0 : a1;
    inward(target, [at(radius, a0, top), at(radius, a1, top), at(radius, high, top + rise)], color);
  }
  if (windowChance <= 0) return;
  const lit = rgb('cityWindow');
  const widthMeters = span * radius;
  const columns = Math.max(1, Math.floor(widthMeters / 0.11));
  for (let y = top - 0.14; y > 0.3; y -= 0.15) {
    for (let c = 0; c < columns; c++) {
      if (rng() > windowChance) continue;
      const center = a0 + (span * (c + 0.5)) / columns;
      const half = 0.022 / radius;
      const r = radius - 0.01;
      inward(
        target,
        [
          at(r, center - half, y - 0.03),
          at(r, center + half, y - 0.03),
          at(r, center + half, y + 0.03),
          at(r, center - half, y + 0.03),
        ],
        lit,
      );
    }
  }
}
