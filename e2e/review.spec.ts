/**
 * Review screenshots of the room (`pnpm review:shots`) and the camera-limit check.
 *
 * The shots land in test-results/review/: the room at 1440×900 in the default pose and at the
 * edges of the orbit, one portrait phone, and the flight into the screen and the cut to the
 * desktop in landscape and in portrait. They are for a person to look at; the checks below are
 * what fails the run.
 *
 * The camera is driven through `window.__room`, a test hook the room installs only with `?e2e`.
 */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import sharp from 'sharp';
import { waitForBackdropPhoto } from './room';

const OUT = join(import.meta.dirname, '..', 'test-results', 'review');

type PoseValue = 'min' | 'mid' | 'max' | 'home';
interface PoseSpec {
  distance?: PoseValue;
  polar?: PoseValue;
  azimuth?: PoseValue;
}

/** Opens the room with the test hook and waits until it is ready. */
async function openRoom(page: Page): Promise<void> {
  await page.goto('/?e2e');
  await expect(page.locator('html')).toHaveAttribute('data-room', 'ready', { timeout: 60_000 });
  await page.waitForFunction(() => window.__room !== undefined);
  // The canvas fades in; wait for it so the shots show the room, not the fade.
  await expect(page.locator('canvas.scene')).toHaveCSS('opacity', '1');
  // Ambient motion at rest: the shots are reproducible, and the room stops rendering continuously
  // (each frame is expensive under SwiftShader).
  await page.evaluate(() => window.__room?.setAmbientTime(0));
  await waitForBackdropPhoto(page);
}

/** Moves the camera to a pose given relative to the limits in force. */
async function setPose(page: Page, spec: PoseSpec): Promise<void> {
  await page.evaluate(async (spec) => {
    const room = window.__room;
    if (!room) throw new Error('The room test hook is missing.');
    const limits = room.getLimits();
    const home = room.homePose();
    const pick = (key: 'distance' | 'polar' | 'azimuth'): number => {
      const [min, max] = limits[key];
      const value = spec[key] ?? 'home';
      if (value === 'min') return min;
      if (value === 'max') return max;
      if (value === 'mid') return (min + max) / 2;
      return home[key];
    };
    await room.setPose({
      distance: pick('distance'),
      polar: pick('polar'),
      azimuth: pick('azimuth'),
    });
  }, spec);
}

async function gapPixels(page: Page): Promise<number> {
  return page.evaluate(() => window.__room?.measureGap().gapPixels ?? -1);
}

/** Every corner, edge midpoint and face center of the limits box (portrait framing leaks there). */
const GRID: Array<[string, PoseSpec]> = (['min', 'mid', 'max'] as const).flatMap((polar) =>
  (['min', 'mid', 'max'] as const).flatMap((azimuth) =>
    (['min', 'max'] as const).map((distance): [string, PoseSpec] => [
      `polar ${polar}, azimuth ${azimuth}, distance ${distance}`,
      { polar, azimuth, distance },
    ]),
  ),
);

/** A phone held upright: the tier detection reads the screen, and touch makes it the low tier. */
const phone = (width: number, height: number) => ({
  viewport: { width, height },
  screen: { width, height },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});

/** Every corner of the limits box: the extremes a visitor can reach. */
const CORNERS: Array<[string, PoseSpec]> = (['min', 'max'] as const).flatMap((polar) =>
  (['min', 'max'] as const).flatMap((azimuth) =>
    (['min', 'max'] as const).map((distance): [string, PoseSpec] => [
      `polar ${polar}, azimuth ${azimuth}, distance ${distance}`,
      { polar, azimuth, distance },
    ]),
  ),
);

/** The review runs once, in the desktop project; the portrait shot sets its own device. */
function desktopProjectOnly(): void {
  test.skip(test.info().project.name !== 'desktop', 'Runs in the desktop project only.');
}

test.describe('room review', () => {
  test('shots at 1440×900', async ({ page }) => {
    desktopProjectOnly();
    test.setTimeout(120_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openRoom(page);

    const shots: Array<[string, PoseSpec]> = [
      ['default', {}],
      ['azimuth-min', { azimuth: 'min' }],
      ['azimuth-max', { azimuth: 'max' }],
      ['polar-min', { polar: 'min' }],
      ['distance-min', { distance: 'min' }],
      ['distance-max', { distance: 'max' }],
    ];
    for (const [name, pose] of shots) {
      await setPose(page, pose);
      await page.screenshot({ path: join(OUT, `room-${name}.png`) });
    }

    const info = await page.evaluate(() => window.__room?.info());
    expect(info?.tier).toBe('high');
    expect(info?.lighting).toBe('realtime');
    expect(info?.mode).toBe('orbit');
    // The CLAUDE.md scene budget: at most 40 draw calls and 60k triangles.
    expect(info?.drawCalls).toBeLessThanOrEqual(40);
    expect(info?.triangles).toBeLessThanOrEqual(60_000);
  });

  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
    [2560, 1080],
  ] as const) {
    test(`the view stays inside the room at every orbit limit (${width}×${height})`, async ({
      page,
    }) => {
      desktopProjectOnly();
      test.setTimeout(180_000);
      await page.setViewportSize({ width, height });
      await openRoom(page);
      const leaks: string[] = [];
      for (const [name, pose] of [['default', {}] as [string, PoseSpec], ...CORNERS]) {
        await setPose(page, pose);
        const gap = await gapPixels(page);
        if (gap !== 0) leaks.push(`${name}: ${gap} px`);
      }
      expect(leaks).toEqual([]);
    });
  }

  test.describe('portrait phone', () => {
    // The desktop project's device reports a 1920×1080 screen; the tier detection reads it.
    test.use(phone(390, 844));

    test('shot at 390×844, inside the room in the default pose', async ({ page }) => {
      desktopProjectOnly();
      mkdirSync(OUT, { recursive: true });
      await openRoom(page);
      await page.screenshot({ path: join(OUT, 'room-portrait.png') });
      const info = await page.evaluate(() => window.__room?.info());
      expect(info?.tier).toBe('low');
      expect(await gapPixels(page)).toBe(0);
    });
  });

  for (const [width, height] of [
    [390, 844],
    [412, 915],
  ] as const) {
    test.describe(`portrait ${width}×${height}`, () => {
      test.use(phone(width, height));

      test(`the view stays inside the room across the orbit limits (${width}×${height})`, async ({
        page,
      }) => {
        desktopProjectOnly();
        test.setTimeout(240_000);
        mkdirSync(OUT, { recursive: true });
        await openRoom(page);
        const leaks: string[] = [];
        for (const [name, pose] of [['default', {}] as [string, PoseSpec], ...GRID]) {
          await setPose(page, pose);
          const gap = await gapPixels(page);
          if (gap !== 0) leaks.push(`${name}: ${gap} px`);
        }
        // The lowest, rightmost corner is where the floor's edge and the space above the walls
        // used to show: keep a shot of it.
        await setPose(page, { polar: 'max', azimuth: 'max', distance: 'max' });
        await page.screenshot({
          path: join(OUT, `room-portrait-${width}x${height}-low-right.png`),
        });
        expect(leaks).toEqual([]);
      });
    });
  }
});

/**
 * Mean absolute difference per channel (0 to 255) between two screenshots, inside a rectangle
 * given in fractions of the image.
 */
async function meanDifference(
  a: Buffer,
  b: Buffer,
  region: { x: number; y: number; width: number; height: number },
): Promise<number> {
  const crop = async (png: Buffer) => {
    const image = sharp(png);
    const { width = 0, height = 0 } = await image.metadata();
    return image
      .extract({
        left: Math.round(region.x * width),
        top: Math.round(region.y * height),
        width: Math.round(region.width * width),
        height: Math.round(region.height * height),
      })
      .removeAlpha()
      .raw()
      .toBuffer();
  };
  const [pa, pb] = await Promise.all([crop(a), crop(b)]);
  let sum = 0;
  for (let i = 0; i < pa.length; i++) sum += Math.abs((pa[i] ?? 0) - (pb[i] ?? 0));
  return sum / pa.length;
}

interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Shots of the flight into the screen (frozen halfway and at the end) and of the desktop right
 * after the cut, and the check that the screen's texture shows the desktop's wallpaper exactly
 * where the desktop paints it, in `regions` (fractions of the image where the desktop shows only
 * wallpaper).
 */
async function transitionShots(
  page: Page,
  size: string,
  theme: 'light' | 'dark',
  regions: Region[],
): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await page.emulateMedia({ colorScheme: theme });
  // Not a first visit: the desktop opens without the About window, so its wallpaper shows.
  await page.addInitScript(() => {
    localStorage.setItem('lh-site:desktop-visited:v1', '1');
  });
  await openRoom(page);

  // The HUD fades out during a real flight; do the same for the frozen frames.
  await page.evaluate(() => {
    document.documentElement.dataset.appPhase = 'entering';
  });
  await expect(page.locator('main.hud')).toBeHidden();
  await page.evaluate(() => window.__room?.previewFlight(0.5));
  await page.screenshot({ path: join(OUT, `transition-${size}-1-mid-flight.png`) });
  await page.evaluate(() => window.__room?.previewFlight(1));
  const flightEnd = await page.screenshot({
    path: join(OUT, `transition-${size}-2-flight-end.png`),
  });
  await page.evaluate(() => window.__room?.previewFlight(null));
  await page.evaluate(() => {
    document.documentElement.dataset.appPhase = 'room';
  });

  await page.getByRole('button', { name: 'Open computer' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-app-phase', 'os', {
    timeout: 30_000,
  });
  // The phase changes on a timer as long as the fade; under load its last frame can come later.
  await expect(page.locator('.lh-os')).toHaveCSS('opacity', '1');
  const desktop = await page.screenshot({
    path: join(OUT, `transition-${size}-3-desktop.png`),
  });

  // A misplaced or rescaled picture moves every facet edge and scores far higher; the small rest
  // is the texture's filtering.
  for (const region of regions) {
    const difference = await meanDifference(flightEnd, desktop, region);
    expect(difference, `${size}: flight end vs desktop in ${JSON.stringify(region)}`).toBeLessThan(
      3,
    );
  }
}

test.describe('room to desktop transition', () => {
  for (const [width, height, theme] of [
    [1440, 900, 'light'],
    [1920, 1080, 'light'],
    [1440, 900, 'dark'],
  ] as const) {
    test(`shots of the flight and the cut at ${width}×${height}, ${theme}; the wallpaper lines up`, async ({
      page,
    }) => {
      desktopProjectOnly();
      test.setTimeout(180_000);
      await page.setViewportSize({ width, height });
      // Where the desktop shows only wallpaper: the sky right of the sticky note, and the hills
      // above the dock, left of the desktop icons.
      await transitionShots(page, `${width}x${height}${theme === 'dark' ? '-dark' : ''}`, theme, [
        { x: 0.25, y: 0.06, width: 0.6, height: 0.3 },
        { x: 0.02, y: 0.42, width: 0.86, height: 0.45 },
      ]);
    });
  }

  test.describe('portrait phone', () => {
    test.use(phone(390, 844));

    test('shots of the flight and the cut at 390×844; the wallpaper lines up', async ({ page }) => {
      desktopProjectOnly();
      test.setTimeout(180_000);
      // The texture is sized for this viewport, and the portrait flight takes longer.
      await transitionShots(page, '390x844', 'light', [
        // Below the sticky note, left of the desktop icons, above the dock bar.
        { x: 0.03, y: 0.5, width: 0.66, height: 0.38 },
      ]);
      const info = await page.evaluate(() => window.__room?.info());
      expect(info?.flightDuration).toBeGreaterThan(1.2);
      expect(info?.flightDuration).toBeLessThanOrEqual(1.6);
      // 390×844 at the low tier's 1.5 pixel ratio: the visible band of the display needs 1280
      // rows, more than the old fixed 600.
      expect(info?.screenTexture?.height).toBeGreaterThanOrEqual(1260);
      expect(Math.max(info?.screenTexture?.width ?? 0, info?.screenTexture?.height ?? 0)).toBe(
        2048,
      );
    });
  });
});
