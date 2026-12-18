/** A round pet bed with a puffy rim and a cushion, and a chew bone to put on it. Origin: base center. */
import type { Part } from '../types.ts';
import { ball, lathe, mix, PartBuilder, place, rgb, rod } from './shapes.ts';

export function petBed(radius = 0.34): Part {
  const part = new PartBuilder();
  const m = part.slot('matte');
  const rim = rgb('terracotta');
  const base = rgb('rust');
  const s = radius / 0.34;
  const ring = (r: number, y: number, t: number) => ({
    r: r * s,
    y: y * s,
    color: mix(base, rim, t),
  });
  lathe(
    m,
    [
      ring(0.3, 0, 0),
      ring(0.335, 0.04, 0.5),
      ring(0.34, 0.085, 1),
      ring(0.318, 0.125, 1),
      ring(0.275, 0.142, 1),
      ring(0.235, 0.128, 0.9),
      ring(0.218, 0.09, 0.7),
      ring(0.215, 0.05, 0.5),
    ],
    14,
    place(),
  );
  const cushion = rgb('cream');
  const dip = mix(cushion, rgb('wallCut'), 0.35);
  lathe(
    m,
    [
      { r: 0, y: 0.01, color: cushion },
      { r: 0.23 * s, y: 0.01, color: cushion },
      { r: 0.232 * s, y: 0.05 * s, color: cushion },
      { r: 0.2 * s, y: 0.078 * s, color: cushion },
      { r: 0.1 * s, y: 0.072 * s, color: dip },
      { r: 0, y: 0.068 * s, color: dip },
    ],
    14,
    place(),
  );
  return part.build();
}

/** A chew bone lying flat. Origin: under its middle. */
export function bone(length = 0.13): Part {
  const part = new PartBuilder();
  const m = part.slot('matte');
  const color = rgb('paper');
  const r = 0.012;
  const half = length / 2 - 0.016;
  rod(m, [-half, r, 0], [half, r, 0], r, 6, color);
  for (const x of [-half, half]) {
    for (const z of [-0.011, 0.011]) ball(m, 0.017, [x + Math.sign(x) * 0.006, 0.016, z], color);
  }
  return part.build();
}
