/**
 * The desktop wallpaper: a low-poly landscape at golden hour (light) or at night (dark), painted
 * with Canvas 2D. The desktop paints it behind its windows, and the room paints the same picture
 * on the 3D monitor (a CanvasTexture), so the cut from the room to the desktop does not show.
 *
 * `paintWallpaper` is deterministic: the same size and theme always give the same pixels. There is
 * no `Math.random`; every jitter comes from an integer hash of a lattice position. The scene is laid
 * out in height units, anchored at the horizontal center, so two canvases with the same aspect
 * ratio show the same picture at any size, and a wider canvas only reveals more of the landscape at
 * the sides. The monitor's texture has the display's aspect (about 1.63) and is sized from the
 * viewport and its pixel ratio (src/room/core/ScreenWallpaper.ts); the room paints the wallpaper in
 * the band of it that the viewport sees at the end of the flight, laid out as the desktop lays it
 * out over the viewport.
 *
 * No DOM and no imports at runtime: the room chunk and the desktop chunk both bundle this module.
 */

import type { ResolvedTheme } from './settings';

/** A 2D context the wallpaper can paint on: a visible canvas or an OffscreenCanvas. */
export type WallpaperContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

type Rgb = readonly [number, number, number];

interface Stop {
  readonly at: number;
  readonly color: Rgb;
}

interface RidgeStyle {
  /** Mean height of the ridge line, from the top (0) to the bottom (1). */
  readonly base: number;
  /** How far peaks rise above `base`. */
  readonly amp: number;
  /** Distance between ridge points, in height units. */
  readonly step: number;
  readonly color: Rgb;
  /** Color the ridge fades to at the bottom of the screen. */
  readonly foot: Rgb;
  /** Strength of the facet shading, 0 to 1. */
  readonly contrast: number;
}

interface Scene {
  readonly sky: readonly Stop[];
  /** Warm light around the sun or the moon. */
  readonly glow: Rgb;
  readonly glowStrength: number;
  readonly disc: Rgb;
  /** Disc radius in height units. */
  readonly discRadius: number;
  readonly ridges: readonly RidgeStyle[];
  readonly stars: boolean;
}

const hex = (value: string): Rgb => {
  const n = Number.parseInt(value.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/*
 * Colors harmonize with the room's palette (assets-src/room/palette.ts): oat and cream, honey
 * wood, sage, terracotta and a dusk blue. Light is late afternoon; dark is the same view at night.
 */
const SCENES: Readonly<Record<ResolvedTheme, Scene>> = {
  light: {
    sky: [
      { at: 0, color: hex('#8fa6d4') },
      { at: 0.3, color: hex('#b8b9dc') },
      { at: 0.5, color: hex('#e7c9c4') },
      { at: 0.66, color: hex('#f6d3b0') },
      { at: 0.8, color: hex('#f7c08f') },
    ],
    glow: hex('#fff0cf'),
    glowStrength: 0.6,
    disc: hex('#fff6e2'),
    discRadius: 0.07,
    ridges: [
      {
        base: 0.64,
        amp: 0.15,
        step: 0.24,
        color: hex('#a5a8d3'),
        foot: hex('#b9b0d2'),
        contrast: 0.14,
      },
      {
        base: 0.745,
        amp: 0.085,
        step: 0.165,
        color: hex('#97b78e'),
        foot: hex('#86a780'),
        contrast: 0.19,
      },
      {
        base: 0.855,
        amp: 0.06,
        step: 0.21,
        color: hex('#e59d70'),
        foot: hex('#cf8257'),
        contrast: 0.17,
      },
    ],
    stars: false,
  },
  dark: {
    sky: [
      { at: 0, color: hex('#141830') },
      { at: 0.32, color: hex('#232647') },
      { at: 0.52, color: hex('#3a3058') },
      { at: 0.68, color: hex('#5e3d5e') },
      { at: 0.82, color: hex('#85505a') },
    ],
    glow: hex('#c9b8e8'),
    glowStrength: 0.4,
    disc: hex('#f4ead6'),
    discRadius: 0.055,
    ridges: [
      {
        base: 0.64,
        amp: 0.15,
        step: 0.24,
        color: hex('#3d4273'),
        foot: hex('#433f6c'),
        contrast: 0.18,
      },
      {
        base: 0.745,
        amp: 0.085,
        step: 0.165,
        color: hex('#30504b'),
        foot: hex('#29433f'),
        contrast: 0.22,
      },
      {
        base: 0.855,
        amp: 0.06,
        step: 0.21,
        color: hex('#64393a'),
        foot: hex('#4c2b2e'),
        contrast: 0.2,
      },
    ],
    stars: true,
  },
};

/**
 * Where the sun (or the moon) sits: right of center, above the far ridge, in height units. On a
 * narrow (portrait) canvas it moves in so it stays on screen.
 */
const DISC_X = 0.32;
const DISC_Y = 0.4;

/** Integer hash of a lattice position and a channel, as a float in [0, 1). */
function hash(a: number, b: number, c: number): number {
  let h =
    Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function scale(c: Rgb, f: number): Rgb {
  return [c[0] * f, c[1] * f, c[2] * f];
}

function css(c: Rgb, alpha = 1): string {
  const r = Math.round(Math.min(255, Math.max(0, c[0])));
  const g = Math.round(Math.min(255, Math.max(0, c[1])));
  const b = Math.round(Math.min(255, Math.max(0, c[2])));
  return alpha >= 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${alpha.toFixed(3)})`;
}

function gradient(stops: readonly Stop[], y: number): Rgb {
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (!first || !last) return [0, 0, 0];
  if (y <= first.at) return first.color;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1];
    const b = stops[i];
    if (a && b && y <= b.at) return mix(a.color, b.color, (y - a.at) / (b.at - a.at));
  }
  return last.color;
}

/** A vertex in scene units: x from the center, y from the top, z a made-up depth for shading. */
interface Vertex {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Light from the upper right, where the sun is, a little toward the viewer. */
const LIGHT = (() => {
  const v = [0.5, -0.62, 0.6];
  const len = Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
  return v.map((n) => n / len) as [number, number, number];
})();

/** Lambert term of a triangle's face, from 0 (facing away) to 1 (facing the light). */
function facing(a: Vertex, b: Vertex, c: Vertex): number {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uz = b.z - a.z;
  const vx = c.x - a.x;
  const vy = c.y - a.y;
  const vz = c.z - a.z;
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  if (nz < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const len = Math.hypot(nx, ny, nz) || 1;
  return clamp01((nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / len);
}

class Painter {
  readonly ctx: WallpaperContext;
  readonly unit: number;
  readonly cx: number;
  readonly halfWidth: number;
  readonly seam: number;
  readonly discX: number;

  constructor(ctx: WallpaperContext, width: number, height: number) {
    this.ctx = ctx;
    this.unit = height;
    this.cx = width / 2;
    this.halfWidth = width / 2 / height;
    this.discX = Math.min(DISC_X, this.halfWidth * 0.55);
    // Neighboring triangles are stroked with their own color, so antialiasing leaves no seams.
    this.seam = Math.max(1, height / 700);
  }

  triangle(a: Vertex, b: Vertex, c: Vertex, color: Rgb): void {
    const { ctx, unit, cx } = this;
    const fill = css(color);
    ctx.beginPath();
    ctx.moveTo(cx + a.x * unit, a.y * unit);
    ctx.lineTo(cx + b.x * unit, b.y * unit);
    ctx.lineTo(cx + c.x * unit, c.y * unit);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.strokeStyle = fill;
    ctx.fill();
    ctx.stroke();
  }

  /** Lattice columns that cover the canvas width, plus one on each side. */
  columns(step: number): [number, number] {
    const reach = Math.ceil(this.halfWidth / step) + 1;
    return [-reach, reach];
  }
}

function paintSky(p: Painter, scene: Scene): void {
  const stepX = 0.15;
  const stepY = 0.13;
  const [i0, i1] = p.columns(stepX);
  const rows = Math.ceil(0.9 / stepY) + 1;
  const point = (i: number, j: number): Vertex => ({
    x: i * stepX + (hash(i, j, 11) - 0.5) * stepX * 0.75,
    y: j * stepY + (hash(i, j, 12) - 0.5) * stepY * 0.75,
    z: hash(i, j, 13) * 0.05,
  });
  const color = (a: Vertex, b: Vertex, c: Vertex, salt: number): Rgb => {
    const x = (a.x + b.x + c.x) / 3;
    const y = (a.y + b.y + c.y) / 3;
    let base = gradient(scene.sky, y);
    const d = Math.hypot(x - p.discX, y - DISC_Y);
    const glow = Math.exp(-(d * d) / 0.07) * scene.glowStrength;
    base = mix(base, scene.glow, clamp01(glow));
    const shade = 0.975 + facing(a, b, c) * 0.035 + (hash(salt, 7, 14) - 0.5) * 0.015;
    return scale(base, shade);
  };
  let salt = 0;
  for (let j = -1; j < rows; j++) {
    for (let i = i0; i < i1; i++) {
      const a = point(i, j);
      const b = point(i + 1, j);
      const c = point(i, j + 1);
      const d = point(i + 1, j + 1);
      if ((i + j) & 1) {
        p.triangle(a, b, d, color(a, b, d, salt++));
        p.triangle(a, d, c, color(a, d, c, salt++));
      } else {
        p.triangle(a, b, c, color(a, b, c, salt++));
        p.triangle(b, d, c, color(b, d, c, salt++));
      }
    }
  }
}

function paintStars(p: Painter): void {
  const cell = 0.085;
  const [i0, i1] = p.columns(cell);
  const { ctx, unit, cx } = p;
  for (let j = 0; j * cell < 0.56; j++) {
    for (let i = i0; i <= i1; i++) {
      if (hash(i, j, 21) > 0.42) continue;
      const x = (i + hash(i, j, 22)) * cell;
      const y = (j + hash(i, j, 23)) * cell;
      if (Math.hypot(x - p.discX, y - DISC_Y) < 0.12) continue;
      const r = (0.0022 + hash(i, j, 24) * 0.004) * unit;
      // Dimmer toward the horizon.
      const alpha = (0.45 + hash(i, j, 25) * 0.5) * (1 - clamp01((y - 0.25) / 0.35) * 0.6);
      const px = cx + x * unit;
      const py = y * unit;
      ctx.beginPath();
      ctx.moveTo(px, py - r * 1.6);
      ctx.lineTo(px + r, py);
      ctx.lineTo(px, py + r * 1.6);
      ctx.lineTo(px - r, py);
      ctx.closePath();
      ctx.fillStyle = css([255, 246, 226], alpha);
      ctx.fill();
    }
  }
}

function paintDisc(p: Painter, scene: Scene): void {
  const sides = 18;
  const r = scene.discRadius;
  const center: Vertex = { x: p.discX, y: DISC_Y, z: 0.03 };
  const rim = (k: number): Vertex => {
    const t = (k / sides) * Math.PI * 2;
    return { x: p.discX + Math.cos(t) * r, y: DISC_Y + Math.sin(t) * r, z: 0 };
  };
  for (let k = 0; k < sides; k++) {
    // Facets turned toward the upper right catch a little more light.
    const t = ((k + 0.5) / sides) * Math.PI * 2;
    const lit = 0.955 + 0.045 * (0.5 + 0.5 * Math.cos(t + Math.PI / 4));
    p.triangle(center, rim(k), rim(k + 1), scale(scene.disc, lit));
  }
}

function paintRidge(p: Painter, ridge: RidgeStyle, layer: number): void {
  const { step } = ridge;
  const [i0, i1] = p.columns(step);
  // Rows below the ridge line, as offsets from it; the last one is past the bottom edge.
  const rows = [0, 0.045, 0.11, 0.2, 0.34];
  const top = (i: number): number => {
    const h = hash(i, layer, 31);
    // Alternating summits and saddles give a mountain profile instead of noise.
    const lift = i & 1 ? 0.08 + 0.42 * h : 0.55 + 0.45 * h;
    return ridge.base - ridge.amp * lift;
  };
  const point = (i: number, r: number): Vertex => {
    const offset = rows[r] ?? 0;
    const jitter = r === 0 ? 0.35 : 0.6;
    const y =
      r === rows.length - 1 ? 1.08 : top(i) + offset * (0.65 + 0.7 * hash(i, r, 32 + layer));
    return {
      x: (i + (hash(i, r, 33 + layer) - 0.5) * jitter) * step,
      y,
      z: hash(i, r, 34 + layer) * step * 0.9,
    };
  };
  const color = (a: Vertex, b: Vertex, c: Vertex): Rgb => {
    const y = (a.y + b.y + c.y) / 3;
    const depth = clamp01((y - (ridge.base - ridge.amp)) / (1.02 - (ridge.base - ridge.amp)));
    const base = mix(ridge.color, ridge.foot, depth * depth);
    const light = 1 - ridge.contrast + facing(a, b, c) * ridge.contrast * 1.6;
    return scale(base, light);
  };
  for (let r = 0; r < rows.length - 1; r++) {
    for (let i = i0; i < i1; i++) {
      const a = point(i, r);
      const b = point(i + 1, r);
      const c = point(i, r + 1);
      const d = point(i + 1, r + 1);
      if ((i + r + layer) & 1) {
        p.triangle(a, b, d, color(a, b, d));
        p.triangle(a, d, c, color(a, d, c));
      } else {
        p.triangle(a, b, c, color(a, b, c));
        p.triangle(b, d, c, color(b, d, c));
      }
    }
  }
}

/**
 * Paints the wallpaper over the whole `width` x `height` area of `ctx`, in the context's current
 * units (pass the canvas's pixel size with an identity transform). Deterministic.
 */
export function paintWallpaper(
  ctx: WallpaperContext,
  width: number,
  height: number,
  theme: ResolvedTheme,
): void {
  if (width <= 0 || height <= 0) return;
  const scene = SCENES[theme];
  const p = new Painter(ctx, width, height);
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = p.seam;
  ctx.globalAlpha = 1;
  ctx.fillStyle = css(gradient(scene.sky, 0.5));
  ctx.fillRect(0, 0, width, height);
  paintSky(p, scene);
  if (scene.stars) paintStars(p);
  paintDisc(p, scene);
  scene.ridges.forEach((ridge, layer) => {
    paintRidge(p, ridge, layer);
  });
  ctx.restore();
}

/**
 * A flat color close to the wallpaper's average, for the instant before it is painted or where a
 * canvas is not available.
 */
export function wallpaperBaseColor(theme: ResolvedTheme): string {
  return css(gradient(SCENES[theme].sky, 0.55));
}
