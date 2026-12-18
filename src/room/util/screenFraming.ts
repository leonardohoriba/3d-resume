/**
 * Framing for the flight into the computer's screen. Pure math, no three.js.
 *
 * The flight ends with the camera straight in front of the display, close enough that the display
 * covers the viewport: it reaches every edge and overflows in one direction. The desktop then
 * fades in with the same wallpaper over the whole viewport, so the screen texture must show, in
 * the part the viewport sees, exactly what the desktop paints there (`wallpaperBand`).
 */

export interface ScreenSize {
  /** Meters. */
  width: number;
  height: number;
}

export interface ScreenFramingInput extends ScreenSize {
  /** Vertical field of view, in degrees. */
  fov: number;
  /** Viewport width / height. */
  aspect: number;
}

/**
 * How much closer than an exact fit the camera stops: the display overflows the viewport by 1%,
 * so no sliver of the bezel shows along an edge it only just reaches.
 */
export const SCREEN_OVERSCAN = 1.01;

const tanHalfFov = (fov: number): number => Math.tan((fov * Math.PI) / 360);

/**
 * The distance from the display's center at which it covers the viewport. A viewport wider than
 * the display fits its width (the top and bottom overflow); a narrower one fits its height.
 */
export function coverDistance(input: ScreenFramingInput, overscan = SCREEN_OVERSCAN): number {
  const tan = tanHalfFov(input.fov);
  const fitHeight = input.height / 2 / tan;
  const fitWidth = input.width / 2 / (tan * input.aspect);
  return Math.min(fitHeight, fitWidth) / overscan;
}

/**
 * The share of the display's width (`x`) and height (`y`) that the viewport shows from `distance`
 * meters, looking straight at its center. Both are at most 1 at the cover distance.
 */
export function visibleFraction(
  input: ScreenFramingInput,
  distance: number,
): { x: number; y: number } {
  const viewHeight = 2 * distance * tanHalfFov(input.fov);
  return { x: (viewHeight * input.aspect) / input.width, y: viewHeight / input.height };
}

/**
 * Where the wallpaper goes on a screen texture `textureHeight` pixels tall, when the end of the
 * flight shows the share `visibleY` of the display's height: `height` pixels from `top`.
 *
 * The wallpaper is laid out in height units around the horizontal center (src/app/wallpaper.ts),
 * and the desktop paints it over the full viewport height. So the band of the texture that the
 * viewport sees must hold the full wallpaper height; with the texture's aspect equal to the
 * display's, the horizontal scale then matches too. The margins above and below the band only
 * show during the flight.
 */
export function wallpaperBand(
  textureHeight: number,
  visibleY: number,
): { top: number; height: number } {
  const share = Math.min(Math.max(visibleY, 0), 1);
  const height = textureHeight * share;
  return { top: (textureHeight - height) / 2, height };
}

export interface FlightTiming {
  /** Seconds, for any orbit up to `referenceDistance` away. */
  duration: number;
  /** Meters from the orbit target: the farthest landscape orbit (`ORBIT_LIMITS`). */
  referenceDistance: number;
  /** Seconds: the longest flight, however far the camera starts. */
  maxDuration: number;
}

/**
 * How long a flight between the screen and an orbit `distance` meters from the target takes. Every
 * landscape orbit flies in `duration`. A portrait view starts up to 1.6 times farther away, so its
 * flight lasts longer in proportion: the camera then moves no faster than it does from the
 * farthest landscape orbit, up to `maxDuration`.
 */
export function flightDuration(distance: number, timing: FlightTiming): number {
  if (!(distance > timing.referenceDistance)) return timing.duration;
  const scaled = (timing.duration * distance) / timing.referenceDistance;
  return Math.min(scaled, timing.maxDuration);
}

export interface ScreenTextureInput {
  /** The viewport in CSS pixels. */
  width: number;
  height: number;
  /** Device pixels per CSS pixel that the canvas draws at (the device's, capped by the tier). */
  pixelRatio: number;
  /** The share of the display's width and height in view at the end of the flight. */
  visible: { x: number; y: number };
  /** The display's width / height: the texture keeps it. */
  aspect: number;
  /** The texture's longer side never exceeds this many pixels. */
  maxSide: number;
}

/** Texture heights round up to a multiple of this, so a small resize does not repaint. */
export const SCREEN_TEXTURE_STEP = 64;

/**
 * The screen texture's size in pixels. At the end of the flight into the screen, the part of the
 * display in view covers the viewport, which the canvas draws at `width × height × pixelRatio`
 * device pixels. The texture gets at least one texel per device pixel there, so the cut to the
 * desktop does not soften the picture, up to `maxSide` (GPU memory). The height rounds up to
 * `SCREEN_TEXTURE_STEP`, so the address bar of a phone sliding in and out does not repaint it.
 */
export function screenTextureSize(input: ScreenTextureInput): { width: number; height: number } {
  const { pixelRatio, visible, aspect, maxSide } = input;
  const needed = Math.max(
    (input.height * pixelRatio) / Math.max(visible.y, 1e-3),
    (input.width * pixelRatio) / Math.max(visible.x, 1e-3) / aspect,
  );
  let height = Math.max(
    SCREEN_TEXTURE_STEP,
    Math.ceil(needed / SCREEN_TEXTURE_STEP) * SCREEN_TEXTURE_STEP,
  );
  let width = Math.round(height * aspect);
  if (Math.max(width, height) > maxSide) {
    // The longer side takes the cap; the other keeps the aspect.
    if (width >= height) {
      width = maxSide;
      height = Math.round(maxSide / aspect);
    } else {
      height = maxSide;
      width = Math.round(maxSide * aspect);
    }
  }
  return { width, height };
}
