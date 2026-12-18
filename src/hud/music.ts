/**
 * The music feature, entry side: whether the radio plays music, and a toggle that loads the player
 * (`./musicPlayer.ts`, a separate chunk) the first time the radio is clicked.
 *
 * Music needs `features.music` and a track (`src/content/music.ts`). In development only, `?music`
 * turns it on with a generated test tone, to try the player before a real track exists; the
 * production build leaves that code out.
 */

import { type Features, features } from '../app/features';
import { type MusicTrack, musicTrack } from '../content/music';

/** Whether the radio opens the music player. */
export function musicEnabled(search: string = globalThis.location?.search ?? ''): boolean {
  if (features.music && musicTrack !== null) return true;
  return import.meta.env.DEV && new URLSearchParams(search).has('music');
}

/** The feature flags for the room, with `music` as `musicEnabled()` decides. */
export function roomFeatures(): Features {
  return { ...features, music: musicEnabled() };
}

async function resolveTrack(): Promise<MusicTrack | null> {
  if (musicTrack) return musicTrack;
  if (import.meta.env.DEV) {
    const { devToneTrack } = await import('./musicDevTone');
    return devToneTrack();
  }
  return null;
}

let player: Promise<{ toggle(): void }> | null = null;

/** Opens or closes the music player, loading it first if needed. Inert while music is off. */
export function toggleMusicPlayer(): void {
  if (!musicEnabled()) return;
  player ??= Promise.all([import('./musicPlayer'), resolveTrack()]).then(
    ([{ createMusicPlayer }, track]) => createMusicPlayer({ track }),
  );
  player
    .then((loaded) => loaded.toggle())
    .catch((error: unknown) => {
      player = null;
      console.error('[music] The music player could not load.', error);
    });
}
