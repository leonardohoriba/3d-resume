/**
 * Feature flags. Flip one here; there is no runtime override.
 *
 * - `music`: the radio in the room and the music player. Off until a CC0 track is chosen
 *   (docs/ROADMAP.md, "Content").
 * - `terminal`: the Terminal app in the desktop's dock.
 */
export interface Features {
  readonly music: boolean;
  readonly terminal: boolean;
}

export const features: Features = { music: false, terminal: true };
