/**
 * A compact keyboard: a charcoal case with tapered keycaps in five staggered rows. Three keycaps
 * (left Ctrl, C and V) come out as separate parts so they can be pressed; they get accent colors
 * and pixel legends. Origin: center of the case's underside. The keyboard faces +Z (the front row
 * is at +Z).
 */
import type { PressKeyCode } from '../../../src/room/contract.ts';
import type { Part, Vec3 } from '../types.ts';
import {
  chamferBox,
  type MeshBuilder,
  PartBuilder,
  pixelGlyph,
  place,
  type RGB,
  rgb,
  shade,
  taperedBox,
} from './shapes.ts';

/** One key unit, in meters. */
const U = 0.019;
const CAP_HEIGHT = 0.0085;
const CASE_HEIGHT = 0.017;
const MARGIN = 0.009;

/** Key widths in units, back row first. Every row adds up to 15 units. */
const ROWS: readonly (readonly number[])[] = [
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2],
  [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5],
  [1.75, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.25],
  [2.25, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.75],
  [1.25, 1.25, 1.25, 6.25, 1.25, 1.25, 1.25, 1.25],
];

interface InteractiveKey {
  code: PressKeyCode;
  label: string;
  row: number;
  index: number;
  color: RGB;
  glyph: readonly string[];
}

const KEYS: readonly InteractiveKey[] = [
  {
    code: 'ControlLeft',
    label: 'Ctrl key',
    row: 4,
    index: 0,
    color: rgb('terracotta'),
    glyph: ['..#..', '.#.#.', '#...#'],
  },
  {
    code: 'KeyC',
    label: 'C key',
    row: 3,
    index: 3,
    color: rgb('mustard'),
    glyph: ['.###.', '#...#', '#....', '#...#', '.###.'],
  },
  {
    code: 'KeyV',
    label: 'V key',
    row: 3,
    index: 4,
    color: rgb('sage'),
    glyph: ['#...#', '#...#', '#...#', '.#.#.', '..#..'],
  },
];

export interface Keycap {
  code: PressKeyCode;
  label: string;
  /** Base center of the keycap in the keyboard's space: the pivot for the press. */
  at: Vec3;
  part: Part;
}

export interface Keyboard {
  body: Part;
  keycaps: Keycap[];
}

function keycap(target: MeshBuilder, units: number, color: RGB, at: Vec3): void {
  const width = units * U;
  taperedBox(
    target,
    [width - 0.0028, CAP_HEIGHT, U - 0.0028],
    [width - 0.0075, U - 0.0075],
    place(at),
    color,
  );
}

export function keyboard(): Keyboard {
  const body = new PartBuilder();
  const m = body.slot('matte');
  const width = 15 * U + 2 * MARGIN;
  const depth = ROWS.length * U + 2 * MARGIN;
  chamferBox(
    m,
    [width, CASE_HEIGHT, depth],
    place([0, CASE_HEIGHT / 2, 0]),
    rgb('charcoal'),
    0.005,
  );

  const alpha = rgb('cream');
  const modifier = shade(rgb('steel'), 1.1);
  const keycaps: Keycap[] = [];
  ROWS.forEach((row, r) => {
    let x = -7.5 * U;
    const z = (r - (ROWS.length - 1) / 2) * U;
    row.forEach((units, i) => {
      const at: Vec3 = [x + (units * U) / 2, CASE_HEIGHT, z];
      x += units * U;
      const special = KEYS.find((key) => key.row === r && key.index === i);
      if (special) {
        const cap = new PartBuilder();
        const capMesh = cap.slot('matte');
        keycap(capMesh, units, special.color, [0, 0, 0]);
        const pixel = special.glyph.length === 5 ? 0.0017 : 0.0019;
        pixelGlyph(
          capMesh,
          special.glyph,
          pixel,
          place([0, CAP_HEIGHT + 0.0004, 0]),
          rgb('charcoal'),
        );
        keycaps.push({ code: special.code, label: special.label, at, part: cap.build() });
        return;
      }
      const isModifier = units !== 1 && units !== 6.25;
      keycap(m, units, isModifier ? modifier : alpha, at);
    });
  });
  return { body: body.build(), keycaps };
}
