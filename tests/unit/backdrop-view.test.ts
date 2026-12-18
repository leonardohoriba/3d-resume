// @vitest-environment node
/**
 * The backdrop photo's geometry (scripts/lib/backdrop-view.ts) and the committed photo files
 * (`pnpm backdrop`): where the orbit sees through the window, where the image goes, and whether
 * the files in src/room/assets match their meta and their budgets.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { backdropPhoto as config } from '../../assets-src/room/backdrop/backdrop.config.ts';
import {
  findBackdropOpening,
  hitCylinder,
  orbitPositions,
  placeImage,
  roomOrbitRange,
  SKYLINE_NEAREST,
  surfaceFor,
  visibleRegion,
  type WindowOpening,
} from '../../scripts/lib/backdrop-view.ts';
import { imageInfo } from '../../scripts/lib/image-size.ts';
import { createRoomIO, readRoomMeta } from '../../scripts/lib/room-gltf.ts';
import { BACKDROP_PHOTO_BUDGET, type BackdropPhotoMeta } from '../../src/room/contract.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const ASSETS = join(ROOT, 'src/room/assets');

/** A window in the x = 0 wall, looking out toward -X, 1.6 m wide and 1.2 m tall. */
const OPENING: WindowOpening = { center: [0, 1.5, 1], size: [1.6, 1.2], normal: [1, 0, 0] };

describe('hitCylinder', () => {
  it('meets the cylinder straight out of the window at angle 0', () => {
    const hit = hitCylinder(new Vector3(2, 1.5, 1), new Vector3(0, 1.5, 1), OPENING, 3.8);
    expect(hit?.angle).toBeCloseTo(0, 9);
    expect(hit?.y).toBeCloseTo(1.5, 9);
  });

  it('turns positive toward normal × up (+Z here), and follows the ray down', () => {
    // From inside, a ray through the window's -Z edge goes out toward +Z.
    const hit = hitCylinder(new Vector3(2, 2, 0.5), new Vector3(0, 1.5, 1), OPENING, 3.8);
    expect(hit?.angle).toBeGreaterThan(0);
    expect(hit?.y).toBeLessThan(1.5);
  });

  it('misses a ray that never leaves through the window side', () => {
    expect(hitCylinder(new Vector3(2, 1.5, 1), new Vector3(3, 1.5, 1), OPENING, 3.8)).toBeNull();
  });
});

describe('visibleRegion', () => {
  it('is symmetric for an eye straight in front of the window, and wider from closer', () => {
    const far = visibleRegion([new Vector3(4, 1.5, 1)], OPENING, 3.8);
    expect(far.from).toBeCloseTo(-far.to, 9);
    expect(far.bottom - 1.5).toBeCloseTo(1.5 - far.top, 9);
    const near = visibleRegion([new Vector3(1, 1.5, 1)], OPENING, 3.8);
    expect(near.to).toBeGreaterThan(far.to);
    expect(near.top).toBeGreaterThan(far.top);
  });

  it('covers every eye it is given', () => {
    const a = new Vector3(3, 2, 3);
    const b = new Vector3(4, 1.8, 2);
    const both = visibleRegion([a, b], OPENING, 3.8);
    for (const eye of [a, b]) {
      const one = visibleRegion([eye], OPENING, 3.8);
      expect(both.from).toBeLessThanOrEqual(one.from);
      expect(both.to).toBeGreaterThanOrEqual(one.to);
      expect(both.bottom).toBeLessThanOrEqual(one.bottom);
      expect(both.top).toBeGreaterThanOrEqual(one.top);
    }
  });

  it('samples the orbit at its limits', () => {
    const eyes = orbitPositions(
      { target: [0, 0, 0], polar: [1, 1.5], azimuth: [0, 1], distance: [2, 4] },
      3,
    );
    expect(eyes).toHaveLength(27);
    const lengths = eyes.map((eye) => eye.length());
    expect(Math.min(...lengths)).toBeCloseTo(2, 9);
    expect(Math.max(...lengths)).toBeCloseTo(4, 9);
  });
});

describe('placeImage', () => {
  it('spans the visible width plus the margins, at the aspect ratio, horizon at horizonY', () => {
    const visible = { from: -1, to: 0.2, bottom: -1, top: 3 };
    const image = placeImage(visible, 1.5, {
      horizon: 0.25,
      horizonY: 1.8,
      margin: 0.05,
      radius: 4,
    });
    expect(image.from).toBeCloseTo(-1.05, 9);
    expect(image.to).toBeCloseTo(0.25, 9);
    const height = image.top - image.bottom;
    expect((4 * (image.to - image.from)) / height).toBeCloseTo(1.5, 9);
    expect(image.top - 0.25 * height).toBeCloseTo(1.8, 9);
  });
});

// --- The committed photo -----------------------------------------------------------------------

const META_PATH = join(ASSETS, 'backdrop.meta.json');
const hasPhoto = existsSync(META_PATH);

describe.runIf(hasPhoto)('the committed backdrop photo', () => {
  const meta = hasPhoto ? (JSON.parse(readFileSync(META_PATH, 'utf8')) as BackdropPhotoMeta) : null;

  it('has both files, the sizes its meta says, within budget', () => {
    if (!meta) return;
    for (const level of ['high', 'low'] as const) {
      const path = join(ASSETS, `backdrop-${level}.webp`);
      const bytes = readFileSync(path);
      expect(imageInfo(bytes)).toEqual({
        type: 'image/webp',
        width: meta.files[level].width,
        height: meta.files[level].height,
      });
      expect(statSync(path).size).toBe(meta.files[level].bytes);
      expect(meta.files[level].bytes).toBeLessThanOrEqual(BACKDROP_PHOTO_BUDGET[level]);
    }
    expect(meta.files.low.width).toBeLessThan(meta.files.high.width);
  });

  it('stands in front of the skyline it fades in over', () => {
    expect(meta?.radius).toBeLessThan(SKYLINE_NEAREST);
  });

  it('covers everything the orbit sees through the window (rerun pnpm backdrop if not)', async () => {
    if (!meta) return;
    const io = await createRoomIO();
    const opening = findBackdropOpening(await io.read(join(ASSETS, 'room.glb')));
    expect(opening).not.toBeNull();
    if (!opening) return;
    const { camera } = readRoomMeta(join(ASSETS, 'room.meta.json'));
    const visible = visibleRegion(orbitPositions(roomOrbitRange(camera)), opening, meta.radius);
    const covered = surfaceFor(visible, 0, 0);
    expect(meta.surface.from).toBeLessThanOrEqual(covered.from + 1e-3);
    expect(meta.surface.to).toBeGreaterThanOrEqual(covered.to - 1e-3);
    expect(meta.surface.bottom).toBeLessThanOrEqual(covered.bottom + 1e-3);
    expect(meta.surface.top).toBeGreaterThanOrEqual(covered.top - 1e-3);
    // The image spans the whole visible width: only the plain sky and haze repeat above and below.
    expect(meta.image.from).toBeLessThanOrEqual(covered.from + 1e-3);
    expect(meta.image.to).toBeGreaterThanOrEqual(covered.to - 1e-3);
  });

  it('keeps its master and, for a third-party photo, its credit', () => {
    expect(existsSync(join(ROOT, 'assets-src/room/backdrop/source.jpg'))).toBe(true);
    if (config.credit.kind === 'third-party') {
      expect(readFileSync(join(ROOT, 'CREDITS.md'), 'utf8')).toContain(config.credit.source);
    }
  });
});
