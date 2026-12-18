/**
 * A wooden desk with a pull-out keyboard tray, a drawer and an open compartment underneath, sized
 * for a hutch on top. Origin: center of the back edge, on the floor. The desk faces +Z.
 */
import type { Cavity, Part, Vec3 } from '../types.ts';
import { chamferBoxSpan, PartBuilder, rgb, shade } from './shapes.ts';

export interface DeskOptions {
  width: number;
  depth: number;
  height: number;
  /** Width of the right-hand section (drawer and open compartment), panels included. */
  pedestal: number;
  /** How far the keyboard tray sticks out past the desk's front edge. */
  trayPull: number;
}

/** Where things go on and under the desk, in the desk's own space. */
export interface DeskLayout {
  topY: number;
  /** Center of the tray's top surface. */
  tray: Vec3;
  trayWidth: number;
  trayDepth: number;
  /** Inner bounds of the knee space and of the compartment under the drawer. */
  knee: { min: Vec3; max: Vec3 };
  compartment: { min: Vec3; max: Vec3 };
}

const TOP = 0.035;
const PANEL = 0.03;
const DRAWER = 0.15;

export function deskLayout(o: DeskOptions): DeskLayout {
  const left = -o.width / 2 + PANEL;
  const divider = o.width / 2 - o.pedestal;
  const right = o.width / 2 - PANEL;
  const under = o.height - TOP;
  const trayWidth = Math.min(0.8, divider - PANEL - left - 0.05);
  const trayDepth = 0.46;
  const trayFront = o.depth + o.trayPull;
  return {
    topY: o.height,
    tray: [(left + divider - PANEL) / 2, under - 0.055, trayFront - trayDepth / 2],
    trayWidth,
    trayDepth,
    knee: { min: [left, 0, 0.03], max: [divider - PANEL, under, o.depth] },
    compartment: { min: [divider, 0.06, 0.02], max: [right, under - DRAWER - 0.02, o.depth] },
  };
}

/** Shading boxes for the room's fake AO, translated to the desk's placement (no rotation). */
export function deskCavities(o: DeskOptions, at: Vec3): Cavity[] {
  const layout = deskLayout(o);
  const shift = (v: Vec3, dy = 0): Vec3 => [v[0] + at[0], v[1] + at[1] + dy, v[2] + at[2]];
  return [
    {
      min: shift(layout.knee.min, -0.1),
      max: shift(layout.knee.max),
      open: '+z',
      strength: 0.38,
      depth: 0.55,
    },
    {
      min: shift(layout.compartment.min, -0.1),
      max: shift(layout.compartment.max),
      open: '+z',
      strength: 0.3,
      depth: 0.5,
    },
  ];
}

export function desk(o: DeskOptions): Part {
  const part = new PartBuilder();
  const m = part.slot('matte');
  const wood = rgb('wood');
  const inner = rgb('woodShade');
  const light = rgb('woodLight');
  const metal = rgb('graphite');
  const layout = deskLayout(o);
  const w = o.width / 2;
  const d = o.depth;
  const under = o.height - TOP;
  const divider = w - o.pedestal;

  // Top, with a small overhang at the front.
  chamferBoxSpan(m, [-w, under, 0], [w, o.height, d + 0.02], wood, 0.012);
  // Side panels and the divider.
  chamferBoxSpan(m, [-w, 0, 0.01], [-w + PANEL, under, d], wood, 0.007);
  chamferBoxSpan(m, [w - PANEL, 0, 0.01], [w, under, d], wood, 0.007);
  chamferBoxSpan(m, [divider - PANEL, 0, 0.01], [divider, under, d - 0.006], wood, 0.007);
  // Back panels.
  chamferBoxSpan(m, [-w + PANEL, 0.3, 0.012], [divider - PANEL, under, 0.032], inner, 0.004);
  chamferBoxSpan(m, [divider, 0.02, 0.006], [w - PANEL, under, 0.022], inner, 0.004);

  // Pedestal: plinth, shelf under the drawer, drawer front and handle.
  chamferBoxSpan(m, [divider, 0, 0.012], [w - PANEL, 0.06, d - 0.012], wood, 0.006);
  chamferBoxSpan(
    m,
    [divider - 0.002, 0.0, d - 0.03],
    [w - PANEL + 0.002, 0.045, d - 0.008],
    inner,
    0.004,
  );
  const shelfY = under - DRAWER;
  chamferBoxSpan(m, [divider, shelfY - 0.022, 0.012], [w - PANEL, shelfY, d - 0.008], wood, 0.005);
  chamferBoxSpan(
    m,
    [divider + 0.006, shelfY + 0.004, d - 0.012],
    [w - PANEL - 0.006, under - 0.008, d + 0.012],
    light,
    0.009,
  );
  const handleX = (divider + w - PANEL) / 2;
  const handleY = shelfY + DRAWER / 2;
  chamferBoxSpan(
    m,
    [handleX - 0.08, handleY - 0.009, d + 0.024],
    [handleX + 0.08, handleY + 0.009, d + 0.036],
    rgb('steel'),
    0.004,
  );
  for (const x of [handleX - 0.065, handleX + 0.065]) {
    chamferBoxSpan(
      m,
      [x - 0.008, handleY - 0.007, d + 0.012],
      [x + 0.008, handleY + 0.007, d + 0.026],
      rgb('steel'),
      0.002,
    );
  }

  // Keyboard tray on two runners.
  const [tx, ty, tz] = layout.tray;
  const halfW = layout.trayWidth / 2;
  const halfD = layout.trayDepth / 2;
  chamferBoxSpan(
    m,
    [tx - halfW, ty - 0.018, tz - halfD],
    [tx + halfW, ty, tz + halfD],
    light,
    0.006,
  );
  for (const x of [tx - halfW - 0.014, tx + halfW]) {
    chamferBoxSpan(m, [x, ty - 0.03, 0.12], [x + 0.014, under, d - 0.02], metal, 0.003);
    chamferBoxSpan(
      m,
      [x, ty - 0.026, tz - halfD + 0.02],
      [x + 0.014, ty - 0.01, d - 0.01],
      shade(metal, 1.3),
      0.003,
    );
  }
  return part.build();
}
