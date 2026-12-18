/**
 * A framed print for the wall, with original flat art. Origin: center of the back, on the wall.
 * Faces +Z.
 */
import type { Part } from '../types.ts';
import { chamferBoxSpan, type MeshBuilder, mix, PartBuilder, type RGB, rgb, v3 } from './shapes.ts';

export type Artwork = 'hills' | 'shapes';

export function pictureFrame(width: number, height: number, art: Artwork): Part {
  const part = new PartBuilder();
  const m = part.slot('matte');
  const frame = rgb('woodLight');
  const bar = 0.024;
  const depth = 0.024;
  const [w, h] = [width / 2, height / 2];
  chamferBoxSpan(m, [-w, -h, 0], [w, -h + bar, depth], frame, 0.005);
  chamferBoxSpan(m, [-w, h - bar, 0], [w, h, depth], frame, 0.005);
  chamferBoxSpan(m, [-w, -h + bar, 0], [-w + bar, h - bar, depth], frame, 0.005);
  chamferBoxSpan(m, [w - bar, -h + bar, 0], [w, h - bar, depth], frame, 0.005);
  // Mat, recessed behind the frame's front.
  chamferBoxSpan(m, [-w + bar, -h + bar, 0], [w - bar, h - bar, depth * 0.45], rgb('paper'), 0.001);
  const inner = { w: w - bar - 0.025, h: h - bar - 0.025, z: depth * 0.45 + 0.0008 };
  if (art === 'hills') hills(m, inner);
  else shapes(m, inner);
  return part.build();
}

interface Canvas {
  w: number;
  h: number;
  z: number;
}

function quad(
  target: MeshBuilder,
  c: Canvas,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: RGB | ((y: number) => RGB),
  dz = 0,
): void {
  const pick = (y: number) => (typeof color === 'function' ? color(y) : color);
  const z = c.z + dz;
  target.polygon([v3(x0, y0, z), v3(x1, y0, z), v3(x1, y1, z), v3(x0, y1, z)], (p) => pick(p.y));
}

function disc(
  target: MeshBuilder,
  cx: number,
  cy: number,
  z: number,
  r: number,
  color: RGB,
  sides = 10,
): void {
  const points = Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2;
    return v3(cx + r * Math.cos(a), cy + r * Math.sin(a), z);
  });
  target.polygon(points, color);
}

/** Rolling hills under a low sun. */
function hills(target: MeshBuilder, c: Canvas): void {
  const sky = rgb('cornflower');
  const glow = mix(rgb('blush'), rgb('mustard'), 0.3);
  quad(target, c, -c.w, -c.h, c.w, c.h, (y) => mix(glow, sky, (y + c.h) / (2 * c.h)));
  disc(target, c.w * 0.3, c.h * 0.05, c.z + 0.0004, c.w * 0.32, rgb('mustard'));
  const back = rgb('sage');
  const front = rgb('leafDeep');
  target.polygon(
    [
      v3(-c.w, -c.h, c.z + 0.0008),
      v3(c.w, -c.h, c.z + 0.0008),
      v3(c.w, -c.h * 0.1, c.z + 0.0008),
      v3(c.w * 0.1, c.h * 0.12, c.z + 0.0008),
      v3(-c.w, -c.h * 0.25, c.z + 0.0008),
    ],
    back,
  );
  target.polygon(
    [
      v3(-c.w, -c.h, c.z + 0.0012),
      v3(c.w, -c.h, c.z + 0.0012),
      v3(c.w, -c.h * 0.55, c.z + 0.0012),
      v3(-c.w * 0.35, -c.h * 0.3, c.z + 0.0012),
      v3(-c.w, -c.h * 0.5, c.z + 0.0012),
    ],
    front,
  );
}

/** A calm composition of flat shapes on paper. */
function shapes(target: MeshBuilder, c: Canvas): void {
  quad(target, c, -c.w, -c.h, c.w, c.h, rgb('cream'));
  quad(target, c, -c.w * 0.75, -c.h * 0.8, -c.w * 0.1, c.h * 0.55, rgb('terracotta'), 0.0004);
  quad(target, c, c.w * 0.05, -c.h * 0.8, c.w * 0.7, -c.h * 0.15, rgb('cornflower'), 0.0004);
  disc(target, c.w * 0.38, c.h * 0.4, c.z + 0.0006, c.w * 0.3, rgb('mustard'));
}
