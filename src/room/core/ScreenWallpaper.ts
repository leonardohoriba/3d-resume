/**
 * The desktop wallpaper on the computer's screen. The room paints the picture the desktop paints
 * (src/app/wallpaper.ts) on a CanvasTexture, so at the end of the flight into the screen the 3D
 * display already shows what the desktop fades in with, and the cut does not show.
 *
 * The texture has the display's aspect, and its size follows the viewport: one texel per device
 * pixel of the canvas where the display covers the view at the end of the flight, up to a cap per
 * quality tier (`screenTextureSize`). The room sizes it at load and again before each flight, and
 * only a different size reallocates it.
 *
 * Where the wallpaper sits on it depends on the viewport too:
 * the end of the flight shows a centered band of the display (`CameraRig.screenFraction`), and
 * that band holds the full wallpaper height, exactly as the desktop lays it out over the viewport
 * (`wallpaperBand`). Above and below the band, seen only mid-flight, the band's edge rows stretch
 * on, so the margins continue its colors.
 */

import {
  CanvasTexture,
  type Material,
  type Mesh,
  type MeshBasicMaterial,
  type Object3D,
  SRGBColorSpace,
} from 'three';
import type { ResolvedTheme } from '../../app/settings';
import { paintWallpaper } from '../../app/wallpaper';
import { wallpaperBand } from '../util/screenFraming';

/**
 * The texture's longer side in pixels, at most. 3072 × 1890 covers a 1440×900 viewport at twice
 * the density; phones (the low tier) stop at 2048 × 1260 to spare GPU memory.
 */
export const SCREEN_TEXTURE_MAX_SIDE = { high: 3072, low: 2048 } as const;

/** A texture size in pixels. */
export interface PixelSize {
  width: number;
  height: number;
}

function isMesh(object: Object3D): object is Mesh {
  return (object as Mesh).isMesh === true;
}

export class ScreenWallpaper {
  readonly texture: CanvasTexture;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  /** What is on the texture now: theme, size and band, or null before the first paint. */
  private painted: string | null = null;

  /**
   * Puts a wallpaper texture of `pixels` on every mesh under `node` (the `focusScreen` node), each
   * with its own copy of the unlit material. Returns null where Canvas 2D is unavailable; the screen then
   * keeps its placeholder gradient.
   */
  static attach(node: Object3D, pixels: PixelSize): ScreenWallpaper | null {
    const canvas = globalThis.document?.createElement('canvas');
    const ctx = canvas?.getContext('2d', { alpha: false });
    if (!canvas || !ctx) return null;
    canvas.width = pixels.width;
    canvas.height = pixels.height;
    const wallpaper = new ScreenWallpaper(canvas, ctx);

    const replaced = new Map<Material, Material>();
    node.traverse((object) => {
      if (!isMesh(object) || Array.isArray(object.material)) return;
      const source = object.material as MeshBasicMaterial;
      if (!source.isMeshBasicMaterial) return;
      let material = replaced.get(source);
      if (!material) {
        // The unlit `Glow` material is shared with the lamp shade and the backdrop: copy it.
        const own = source.clone();
        own.map = wallpaper.texture;
        // The vertex colors hold the placeholder gradient; the texture replaces it.
        own.vertexColors = false;
        own.color.setRGB(1, 1, 1);
        // The desktop shows these colors untouched; so does the screen.
        own.toneMapped = false;
        own.needsUpdate = true;
        replaced.set(source, own);
        material = own;
      }
      object.material = material;
    });
    if (replaced.size === 0) {
      wallpaper.texture.dispose();
      return null;
    }
    return wallpaper;
  }

  private constructor(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
    this.canvas = canvas;
    this.ctx = ctx;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    // glTF UVs put (0, 0) at the top left of the image.
    texture.flipY = false;
    texture.anisotropy = 4;
    this.texture = texture;
  }

  /** The texture's size in pixels. */
  get size(): PixelSize {
    return { width: this.canvas.width, height: this.canvas.height };
  }

  /**
   * Paints the wallpaper for `theme`, laid out for a flight end that shows the share `visibleY` of
   * the display's height, on a texture of `pixels` (the current size if absent). Does nothing when
   * that is already on the texture. Returns whether it painted (the room then needs a frame).
   */
  paint(theme: ResolvedTheme, visibleY: number, pixels: PixelSize = this.size): boolean {
    const { canvas, ctx } = this;
    const resized = pixels.width !== canvas.width || pixels.height !== canvas.height;
    if (resized) {
      canvas.width = pixels.width;
      canvas.height = pixels.height;
      // The GPU copy has the old size: let the renderer allocate a new one on the next upload.
      this.texture.dispose();
    }
    const width = canvas.width;
    const height = canvas.height;
    const band = wallpaperBand(height, visibleY);
    const key = `${theme}:${width}x${height}:${band.top.toFixed(2)}`;
    if (key === this.painted) return false;
    this.painted = key;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.save();
    ctx.translate(0, band.top);
    paintWallpaper(ctx, width, band.height, theme);
    ctx.restore();

    // Stretch the band's first and last whole rows over the margins.
    const top = Math.ceil(band.top);
    const bottom = Math.floor(band.top + band.height);
    if (top > 0) ctx.drawImage(canvas, 0, top, width, 1, 0, 0, width, top);
    if (bottom < height) {
      ctx.drawImage(canvas, 0, bottom - 1, width, 1, 0, bottom, width, height - bottom);
    }
    this.texture.needsUpdate = true;
    return true;
  }
}
