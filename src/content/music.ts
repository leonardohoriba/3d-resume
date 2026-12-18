/**
 * The room's music: one track for the radio's player. While it is null the radio is plain
 * furniture, whatever `features.music` says.
 *
 * To turn music on (docs/ROADMAP.md, "Content"):
 *
 * 1. pick a CC0 track (no attribution required, no copyrighted music);
 * 2. put the file in `public/music/` (or use a stable absolute URL) and list it in CREDITS.md;
 * 3. fill in `musicTrack` below;
 * 4. set `music: true` in `src/app/features.ts`.
 */

export interface MusicTrack {
  /** The audio file: a path under `public/` such as `/music/track.ogg`, or an absolute URL. */
  readonly src: string;
  readonly title: string;
  readonly artist: string;
  /** The license as the source names it, such as `CC0 1.0`. */
  readonly license: string;
  /** Where the track comes from; the player links to it (no link when empty). */
  readonly sourceUrl: string;
}

// TODO(content): choose a CC0 track and fill this in (see the steps above).
export const musicTrack: MusicTrack | null = null;
