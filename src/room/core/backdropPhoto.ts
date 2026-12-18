/**
 * The photo seen through the window (optional). `pnpm backdrop` writes it next to the room as
 * `assets/backdrop-high.webp`, `assets/backdrop-low.webp` and `assets/backdrop.meta.json`; when
 * they are missing, the window keeps the procedural skyline from the GLB.
 *
 * The files are found with an eager glob, so a build without them still compiles, and only their
 * URLs (and the small meta file) are in the room chunk: the image itself is fetched by the
 * `backdrop` behavior once the room is up, so it never delays the room.
 */

import {
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
} from 'three';
import type { BackdropPhotoLevel, BackdropPhotoMeta } from '../contract';
import type { QualityTier } from './quality';

/** A photo file to load, with the meta that places it. */
export interface BackdropPhotoAsset {
  url: string;
  level: BackdropPhotoLevel;
  meta: BackdropPhotoMeta;
}

/** Anisotropic filtering for the photo: the window is seen at an angle. */
export const PHOTO_ANISOTROPY = 4;

const FILES = import.meta.glob<string>('../assets/backdrop-*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});
const METAS = import.meta.glob<BackdropPhotoMeta>('../assets/backdrop.meta.json', {
  eager: true,
  import: 'default',
});

/**
 * Picks the file for a quality tier from the globbed files (keys end in `backdrop-<level>.webp`).
 * Null when there is no photo, or when the visitor asked to save data.
 */
export function pickBackdropPhoto(
  files: Record<string, string>,
  meta: BackdropPhotoMeta | undefined,
  tier: QualityTier,
  saveData = false,
): BackdropPhotoAsset | null {
  if (!meta || saveData) return null;
  const level: BackdropPhotoLevel = tier === 'low' ? 'low' : 'high';
  const key = Object.keys(files).find((path) => path.endsWith(`/backdrop-${level}.webp`));
  const url = key ? files[key] : undefined;
  return url ? { url, level, meta } : null;
}

/** The photo for this tier, or null (no photo built, or Save-Data on). */
export function findBackdropPhoto(tier: QualityTier, saveData = false): BackdropPhotoAsset | null {
  return pickBackdropPhoto(FILES, Object.values(METAS)[0], tier, saveData);
}

/** Whether the browser asks to save data (`Save-Data`, Chromium only). */
export function prefersSaveData(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return connection?.saveData === true;
}

/**
 * Loads an image as a color texture, decoded before it resolves, so the upload on the first frame
 * that draws it does not also pay for the decode. The image's first row is the top of the photo
 * (`flipY` off): the surface's UVs count down from its top.
 */
export async function loadImageTexture(url: string): Promise<Texture> {
  const texture = await new TextureLoader().loadAsync(url);
  const image = texture.image as HTMLImageElement | undefined;
  if (image && typeof image.decode === 'function') {
    await image.decode().catch(() => undefined);
  }
  texture.name = 'BackdropPhoto';
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = PHOTO_ANISOTROPY;
  texture.needsUpdate = true;
  return texture;
}
