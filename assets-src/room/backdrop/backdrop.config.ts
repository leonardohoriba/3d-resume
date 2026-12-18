/**
 * The photo seen through the window, as `pnpm backdrop` prepares it (scripts/build-backdrop.ts).
 *
 * The master is `source.jpg` next to this file: the photo as it was given to
 * `pnpm backdrop --source <file>`, upright, at most 4096 px wide and without metadata (no
 * location). To change the photo, run that command with the new file, then update `credit` (and
 * CREDITS.md for a third-party photo). To adjust it, edit the numbers below and run
 * `pnpm backdrop` again. Either way, check the result with `pnpm review:shots`, then re-render the
 * stills with `pnpm poster` and `pnpm og`.
 */

export interface BackdropPhotoConfig {
  /** The part of the master to use, as fractions of its width and height (0 to 1). */
  crop: { x: number; y: number; width: number; height: number };
  /**
   * The photo's horizon: the row, as a fraction of the cropped height from its top, that sits at
   * `horizonY` meters above the floor (about the visitor's eye height).
   */
  horizon: number;
  horizonY: number;
  /**
   * Meters from the window's vertical axis to the photo. It must stay in front of the procedural
   * skyline it fades in over (its nearest layer is 3.84 m out).
   */
  radius: number;
  /** Extra angle (radians) on each side, beyond what the orbit can see through the window. */
  margin: number;
  /** How the photo is made to sit in the room's light, applied in this order. */
  grade: {
    /** 1 keeps the photo's colors, 0 makes it gray. */
    saturation: number;
    /** 1 keeps the photo's brightness. */
    brightness: number;
    /** Share of `hazeColor` mixed into every pixel: distance and a soft, sunny haze. */
    haze: number;
    hazeColor: string;
    /**
     * More haze toward the top, where the photo is farthest away: this share of `hazeColor` at the
     * top edge, fading to none at `depthHazeEnd` (a fraction of the height from the top). It keeps
     * the sky and the far mountains pale and light, as in the room's sunny light.
     */
    depthHaze: number;
    depthHazeEnd: number;
    /**
     * Bands, as fractions of the height, that fade the top edge to the photo's own sky color and
     * the bottom edge to its ground color mixed with the haze. The texture repeats its edges
     * beyond the image, so the view above and below it is a plain sky and a plain haze.
     */
    skyFade: number;
    groundFade: number;
  };
  /**
   * Widths of the two files, in pixels, and the WebP quality to start from: the script lowers it
   * until the file fits its budget (`BACKDROP_PHOTO_BUDGET` in src/room/contract.ts).
   */
  output: Record<'high' | 'low', { width: number; quality: number }>;
  /** Who made the photo. A third-party photo needs a CREDITS.md entry with its `source` URL. */
  credit:
    | { kind: 'original' }
    | { kind: 'third-party'; title: string; author: string; source: string; license: string };
}

export const backdropPhoto: BackdropPhotoConfig = {
  crop: { x: 0, y: 0, width: 1, height: 1 },
  horizon: 0.3,
  horizonY: 1.5,
  radius: 3.8,
  margin: 0.03,
  grade: {
    saturation: 0.85,
    brightness: 1.12,
    haze: 0.2,
    hazeColor: '#efe4d6',
    depthHaze: 0.3,
    depthHazeEnd: 0.55,
    skyFade: 0.1,
    groundFade: 0.12,
  },
  output: {
    high: { width: 2048, quality: 74 },
    low: { width: 1024, quality: 74 },
  },
  credit: {
    kind: 'third-party',
    title: 'Botafogo Bay and Corcovado viewed from Sugarloaf Mountain, Rio de Janeiro, Brazil',
    author: 'Wilfredor',
    source:
      'https://commons.wikimedia.org/wiki/File:Botafogo_Bay_and_Corcovado_viewed_from_Sugarloaf_Mountain,_Rio_de_Janeiro,_Brazil.jpg',
    license: 'CC0 1.0',
  },
};
