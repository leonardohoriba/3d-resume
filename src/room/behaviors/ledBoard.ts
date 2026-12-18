/**
 * `ledBoard`: the pixel board on the wall. It paints the frames of `ledFrames.ts` (a monogram,
 * a clock, a mug of coffee, a heart) into a small canvas texture on the `LedScreen` plane: square
 * dots with a soft glow, unlit ones faintly visible, like a real LED matrix.
 *
 * The loop is ambient motion: it advances with the ambient clock, repaints only when the frame
 * changes (one to four times a second), and under reduced motion shows the still monogram. A click
 * skips to the next scene, which also works without motion (it changes the still frame).
 */

import {
  CanvasTexture,
  LinearMipmapLinearFilter,
  type Material,
  type Mesh,
  MeshBasicMaterial,
  NearestFilter,
  SRGBColorSpace,
} from 'three';
import {
  LED_COLORS,
  LED_OFF,
  LED_SCENES,
  type LedColorCode,
  type LedFrame,
  ledCellAt,
  ledFrameAt,
  ledRestFrame,
  ledSceneFrame,
  ledTimeToNextScene,
} from './ledFrames';
import type { Behavior, BehaviorContext, BehaviorTarget } from './types';

export const LED_BOARD = {
  /** Texture pixels per LED. */
  cell: 16,
  /** The lit dot, as a fraction of the cell, and its corner radius in texture pixels. */
  dot: 0.62,
  radius: 2.5,
  /** How far the glow reaches past the dot, in cells. */
  glow: 0.55,
  /** Between the dots, and the unlit dots. */
  background: '#121318',
  unlit: '#262831',
} as const;

/** Where the frames end up. The canvas display is the real one; tests pass their own. */
export interface LedDisplay {
  paint(frame: LedFrame): void;
  dispose(): void;
}

export interface LedBoardOptions {
  /** Defaults to a canvas texture on the node's mesh. Null paints nothing (no 2D canvas). */
  display?: LedDisplay | null;
  /** The clock scene's time source. */
  now?: () => Date;
}

/** Seconds added when skipping, so the next scene starts exactly, not a hair before it. */
const SKIP_EPSILON = 1e-4;

export function createLedBoard(
  { node, params, label }: BehaviorTarget<'ledBoard'>,
  ctx: BehaviorContext,
  options: LedBoardOptions = {},
): Behavior {
  const now = options.now ?? (() => new Date());
  const display =
    options.display === undefined
      ? createCanvasDisplay(node, params.columns, params.rows)
      : options.display;

  /** The ambient clock, and how far clicks skipped ahead of it. */
  let time = 0;
  let shift = 0;
  /** Whether the ambient clock drives the board (false: motion stopped, a still frame). */
  let driven = false;
  /** The scene of the still frame. */
  let stillScene = 0;
  let current: LedFrame | null = null;
  let paints = 0;

  const show = (frame: LedFrame): void => {
    if (frame.key === current?.key) return;
    current = frame;
    paints += 1;
    display?.paint(frame);
    ctx.ticker.requestFrame();
  };

  show(ledRestFrame(now()));

  const stop = ctx.ambient.add({
    update(_delta, ambientTime) {
      time = ambientTime;
      driven = true;
      show(ledFrameAt(time + shift, now()));
    },
    rest() {
      driven = false;
      show(ledSceneFrame(stillScene, 0, now()));
    },
  });

  return {
    behavior: 'ledBoard',
    node,
    label,
    pointer: 'interactive',
    onClick() {
      if (driven) {
        shift += ledTimeToNextScene(time + shift) + SKIP_EPSILON;
        show(ledFrameAt(time + shift, now()));
      } else {
        stillScene = (stillScene + 1) % LED_SCENES.length;
        show(ledSceneFrame(stillScene, 0, now()));
      }
      ctx.audio.play('pop', { pitch: 1.35 });
    },
    inspect: () => ({ scene: current?.scene ?? null, frame: current?.key ?? null, paints, driven }),
    dispose() {
      stop();
      display?.dispose();
    },
  };
}

export const ledBoard = (target: BehaviorTarget<'ledBoard'>, ctx: BehaviorContext): Behavior =>
  createLedBoard(target, ctx);

// --- Canvas display -----------------------------------------------------------------------------

function firstMesh(node: BehaviorTarget['node']): Mesh | null {
  let found: Mesh | null = null;
  node.traverse((object) => {
    if (!found && (object as Mesh).isMesh) found = object as Mesh;
  });
  return found;
}

/**
 * Paints frames into a canvas and shows it on the node's mesh through a clone of its material
 * (the `Glow` material is shared with the screen and the lamp). Returns null where there is no
 * 2D canvas (tests), leaving the panel's placeholder look.
 */
export function createCanvasDisplay(
  node: BehaviorTarget['node'],
  columns: number,
  rows: number,
): LedDisplay | null {
  const mesh = firstMesh(node);
  const doc = globalThis.document as Document | undefined;
  if (!mesh || !doc) return null;
  const canvas = doc.createElement('canvas');
  const { cell } = LED_BOARD;
  canvas.width = columns * cell;
  canvas.height = rows * cell;
  const g = canvas.getContext('2d');
  if (!g) return null;

  const original = mesh.material as Material;
  const texture = new CanvasTexture(canvas);
  // glTF UVs: (0, 0) is the image's top-left.
  texture.flipY = false;
  texture.colorSpace = SRGBColorSpace;
  // Crisp dots up close, and no shimmer from afar.
  texture.magFilter = NearestFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  const material = new MeshBasicMaterial({ map: texture });
  material.name = `${original.name}LedBoard`;
  mesh.material = material;

  const unlit = unlitLayer(doc, columns, rows);
  const sprites = new Map<string, HTMLCanvasElement>();
  const sprite = (code: string): HTMLCanvasElement | null => {
    let s = sprites.get(code);
    if (!s) {
      const color = LED_COLORS[code as LedColorCode];
      if (!color) return null;
      s = glowSprite(doc, color);
      sprites.set(code, s);
    }
    return s;
  };

  return {
    paint(frame) {
      g.globalCompositeOperation = 'source-over';
      if (unlit) g.drawImage(unlit, 0, 0);
      const pad = Math.round(cell * LED_BOARD.glow);
      // Glows add up where neighbors meet, like light does.
      g.globalCompositeOperation = 'lighter';
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          const code = ledCellAt(frame, column, row, columns, rows);
          if (code === LED_OFF) continue;
          const s = sprite(code);
          if (s) g.drawImage(s, column * cell - pad, row * cell - pad);
        }
      }
      texture.needsUpdate = true;
    },
    dispose() {
      mesh.material = original;
      material.dispose();
      texture.dispose();
    },
  };
}

function roundedSquare(g: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  g.beginPath();
  if (typeof g.roundRect === 'function') g.roundRect(x, y, size, size, LED_BOARD.radius);
  else g.rect(x, y, size, size);
  g.fill();
}

/** The board with every LED off: the background and the faint unlit dots. Drawn once. */
function unlitLayer(doc: Document, columns: number, rows: number): HTMLCanvasElement | null {
  const { cell, dot } = LED_BOARD;
  const layer = doc.createElement('canvas');
  layer.width = columns * cell;
  layer.height = rows * cell;
  const g = layer.getContext('2d');
  if (!g) return null;
  g.fillStyle = LED_BOARD.background;
  g.fillRect(0, 0, layer.width, layer.height);
  g.fillStyle = LED_BOARD.unlit;
  const size = Math.round(cell * dot);
  const inset = (cell - size) / 2;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      roundedSquare(g, column * cell + inset, row * cell + inset, size);
    }
  }
  return layer;
}

/** One lit LED: a soft round glow with the square dot on top, a little hotter in the middle. */
function glowSprite(doc: Document, color: string): HTMLCanvasElement {
  const { cell, dot, glow } = LED_BOARD;
  const pad = Math.round(cell * glow);
  const size = cell + pad * 2;
  const sprite = doc.createElement('canvas');
  sprite.width = size;
  sprite.height = size;
  const g = sprite.getContext('2d');
  if (!g) return sprite;
  const center = size / 2;
  const halo = g.createRadialGradient(center, center, 0, center, center, center);
  halo.addColorStop(0, withAlpha(color, 0.55));
  halo.addColorStop(0.45, withAlpha(color, 0.18));
  halo.addColorStop(1, withAlpha(color, 0));
  g.fillStyle = halo;
  g.fillRect(0, 0, size, size);

  const square = Math.round(cell * dot);
  const corner = center - square / 2;
  g.fillStyle = color;
  roundedSquare(g, corner, corner, square);
  // A hot spot: the middle of a lit LED reads close to white.
  const core = g.createRadialGradient(center, center, 0, center, center, square * 0.5);
  core.addColorStop(0, 'rgb(255 255 255 / 0.28)');
  core.addColorStop(1, 'rgb(255 255 255 / 0)');
  g.fillStyle = core;
  roundedSquare(g, corner, corner, square);
  return sprite;
}

/** `#rrggbb` to `rgb(r g b / alpha)`. */
function withAlpha(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 255} ${(value >> 8) & 255} ${value & 255} / ${alpha})`;
}
