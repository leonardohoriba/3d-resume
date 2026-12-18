/**
 * The fallback when the 3D room cannot run: without WebGL, or after the WebGL context is lost, a
 * still of the room (public/poster*.webp) replaces the canvas, and the desktop still works. A
 * normal visit never downloads the poster.
 *
 * Runs in both projects: the mobile one checks that a portrait screen gets the portrait still.
 */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect as baseExpect, type Page, test } from '@playwright/test';
import { ui } from '../src/content/ui-strings';
import { HERO_HEADING } from './hero';

/** Review shots of the fallback, next to the room's (`e2e/review.spec.ts`). */
const OUT = join(import.meta.dirname, '..', 'test-results', 'review');

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/** Makes every canvas refuse a WebGL context, as a browser without WebGL does. */
async function disableWebGL(page: Page): Promise<void> {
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
}

const poster = (page: Page) => page.locator('picture.poster img');

/** The poster shows, fills the viewport and has loaded the still for this orientation. */
async function expectPoster(page: Page): Promise<void> {
  await expect(poster(page)).toBeVisible();
  await expect
    .poll(() => poster(page).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0);
  const { box, source, viewport } = await poster(page).evaluate((img: HTMLImageElement) => ({
    box: img.getBoundingClientRect().toJSON() as DOMRect,
    source: img.currentSrc,
    viewport: { width: innerWidth, height: innerHeight },
  }));
  expect(box.width).toBe(viewport.width);
  expect(box.height).toBe(viewport.height);
  const portrait = viewport.height > viewport.width;
  expect(source).toMatch(portrait ? /\/poster-portrait\.webp$/ : /\/poster\.webp$/);
}

test('without WebGL the poster stands in for the room, and the desktop still works', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await disableWebGL(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-room', 'unavailable');
  await expectPoster(page);
  await expect(page.locator('canvas.scene')).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: HERO_HEADING })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText(ui.hud.roomUnavailable);
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: join(OUT, `fallback-poster-${test.info().project.name}.png`) });

  await page.getByRole('button', { name: ui.hud.openComputer }).click();
  await expect(page.locator('html')).toHaveAttribute('data-app-phase', 'os', { timeout: 30_000 });
  await expect(page.getByRole('dialog', { name: ui.apps.about })).toBeVisible();

  // Apps open and work: Projects, then one project's detail.
  await page.locator('[data-dock-app="projects"]').click();
  const projects = page.getByRole('dialog', { name: ui.apps.projects });
  await expect(projects).toBeVisible();
  await projects.locator('.proj-card__open').first().click();
  await expect(projects.getByRole('button', { name: ui.projectsApp.back })).toBeVisible();

  await page.getByRole('button', { name: ui.desktop.exit, exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-app-phase', 'room', { timeout: 30_000 });
  await expectPoster(page);
  await expect(page.getByRole('button', { name: ui.hud.openComputer })).toBeFocused();
  expect(errors).toEqual([]);
});

test('a lost WebGL context swaps the room for the poster', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-room', 'ready', { timeout: 60_000 });
  await expect(poster(page)).toBeHidden();
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas.scene');
    canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  });
  await expect(page.locator('html')).toHaveAttribute('data-room', 'unavailable');
  await expect(page.locator('canvas.scene')).toBeHidden();
  await expectPoster(page);

  // The desktop opens without a flight, over the poster.
  await page.getByRole('button', { name: ui.hud.openComputer }).click();
  await expect(page.locator('html')).toHaveAttribute('data-app-phase', 'os', { timeout: 30_000 });
  await page.getByRole('button', { name: ui.desktop.exit, exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-app-phase', 'room', { timeout: 30_000 });
  await expectPoster(page);
  // The context loss itself is reported as a warning, not an error.
  expect(errors).toEqual([]);
});

test('a visit where the room runs never downloads the poster', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', (request) => {
    if (/\/poster[^/]*\.webp$/.test(request.url())) requested.push(request.url());
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-room', 'ready', { timeout: 60_000 });
  await page.waitForTimeout(500);
  expect(requested).toEqual([]);
});
