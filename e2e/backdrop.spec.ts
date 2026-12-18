/**
 * The photo seen through the window (`pnpm backdrop`): it is fetched only after the room has
 * loaded, in the size for the quality tier, fades in, and is never fetched without WebGL. Skipped
 * when the build has no photo.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { waitForBackdropPhoto } from './room';

const HAS_PHOTO = existsSync(
  join(import.meta.dirname, '..', 'src', 'room', 'assets', 'backdrop.meta.json'),
);
const PHOTO = /\/assets\/backdrop-(high|low)-[^/]+\.webp$/;
const ROOM = /\/assets\/room-[^/]+\.glb$/;

test.skip(!HAS_PHOTO, 'No backdrop photo in this build.');

/** Records the photo requests, and whether room.glb had finished loading when each one started. */
function watchRequests(page: Page): Array<{ url: string; afterRoom: boolean }> {
  const photos: Array<{ url: string; afterRoom: boolean }> = [];
  let roomLoaded = false;
  page.on('requestfinished', (request) => {
    if (ROOM.test(request.url())) roomLoaded = true;
  });
  page.on('request', (request) => {
    if (PHOTO.test(request.url())) photos.push({ url: request.url(), afterRoom: roomLoaded });
  });
  return photos;
}

test('the window photo loads after the room, in the size for the tier, and fades in', async ({
  page,
}) => {
  const photos = watchRequests(page);
  await page.goto('/?e2e');
  await expect(page.locator('html')).toHaveAttribute('data-room', 'ready', { timeout: 60_000 });
  await page.waitForFunction(() => window.__room !== undefined);
  await waitForBackdropPhoto(page);

  const level = test.info().project.name === 'mobile' ? 'low' : 'high';
  const state = await page.evaluate(() => window.__room?.behavior('Backdrop') ?? null);
  expect(state).toMatchObject({ photo: 'ready', photoLevel: level, photoOpacity: 1 });
  expect(photos).toHaveLength(1);
  expect(photos[0]?.url).toContain(`/backdrop-${level}-`);
  expect(photos[0]?.afterRoom, 'the photo waits for room.glb').toBe(true);
  // Masked to the window: nothing of it shows outside the room.
  expect(await page.evaluate(() => window.__room?.measureGap().gapPixels)).toBe(0);
});

test('without WebGL the photo is never fetched', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'One project is enough.');
  const photos = watchRequests(page);
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
      return (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-room', 'unavailable');
  await page.waitForLoadState('networkidle');
  expect(photos).toEqual([]);
});
