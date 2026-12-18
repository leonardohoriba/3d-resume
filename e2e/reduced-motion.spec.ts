/**
 * Reduced motion, everywhere: with `prefers-reduced-motion: reduce` the room's ambient animations
 * stay at rest, the camera does not fly (the desktop fades in over the room instead), the dock does
 * not magnify, windows and menus appear without animating, and the Terminal's caret does not
 * blink. Fades stay: a fade is not motion.
 */

import { expect as baseExpect, type Page, test } from '@playwright/test';
import { ui } from '../src/content/ui-strings';

const expect = baseExpect.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 120_000 });
test.use({ reducedMotion: 'reduce' });

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'desktop', 'Runs in the desktop project only.');
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/** Animations and transitions running in the document right now, by target and name. */
const running = (page: Page) =>
  page.evaluate(() =>
    document.getAnimations().map((animation) => {
      const target = (animation.effect as KeyframeEffect | null)?.target as Element | null;
      const name =
        (animation as CSSAnimation).animationName ??
        (animation as CSSTransition).transitionProperty ??
        'script';
      return `${target?.className || target?.tagName || '?'}: ${name}`;
    }),
  );

test('the room holds still and the desktop fades in without a flight', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?e2e');
  await expect(page.locator('html')).toHaveAttribute('data-room', 'ready', { timeout: 60_000 });
  await page.waitForFunction(() => window.__room !== undefined);
  // No freeze from the test: the preference alone keeps ambient motion off, and the loop idle.
  const room = await page.evaluate(() => window.__room?.interaction());
  expect(room?.ambient).toBe(false);
  await page.waitForTimeout(300);
  const info = await page.evaluate(() => window.__room?.info());
  expect(info?.running).toBe(false);
  // The canvas and the HUD appear without transitions.
  expect(
    await page.locator('canvas.scene').evaluate((el) => getComputedStyle(el).transitionDuration),
  ).toBe('0s');
  expect(
    await page.locator('main.hud').evaluate((el) => getComputedStyle(el).transitionDuration),
  ).toBe('0s');

  const home = await page.evaluate(() => window.__room?.getPose());
  await page.getByRole('button', { name: ui.hud.openComputer }).click();
  await expect(page.locator('html')).toHaveAttribute('data-app-phase', 'os');
  // No flight: the camera never left the orbit. The desktop faded in over the room instead.
  expect((await page.evaluate(() => window.__room?.info()))?.mode).toBe('orbit');
  const fade = await page
    .locator('.lh-os')
    .evaluate((el) => [
      getComputedStyle(el).transitionProperty,
      getComputedStyle(el).transitionDuration,
    ]);
  expect(fade).toEqual(['opacity', '0.25s']);

  await page.getByRole('button', { name: ui.desktop.exit, exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-app-phase', 'room');
  const pose = await page.evaluate(() => window.__room?.getPose());
  expect(pose?.azimuth).toBeCloseTo(home?.azimuth ?? 0, 9);
  expect(pose?.distance).toBeCloseTo(home?.distance ?? 0, 9);
  expect(errors).toEqual([]);
});

test('the desktop: no dock magnification, no window or menu animation, no caret blink', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto('/#/desktop');
  await expect(page.locator('.lh-os')).toHaveAttribute('data-state', 'open');
  // The menu bar and the dock do not slide in.
  expect(
    await page.locator('.lh-menubar').evaluate((el) => getComputedStyle(el).transitionDuration),
  ).toBe('0s');
  expect(
    await page.locator('.lh-dock-wrap').evaluate((el) => getComputedStyle(el).transitionDuration),
  ).toBe('0s');

  // Dock: hovering a tile leaves it, and its neighbors, as they were.
  await page.locator('[data-dock-app="skills"]').hover();
  const transforms = await page
    .locator('.lh-dock__tile')
    .evaluateAll((tiles) => tiles.map((tile) => getComputedStyle(tile).transform));
  expect(new Set(transforms)).toEqual(new Set(['none']));

  // A window opens without animating, and so does a detail view inside it.
  await page.waitForTimeout(400); // past the desktop's own fade
  await page.locator('[data-dock-app="projects"]').click();
  const projects = page.getByRole('dialog', { name: ui.apps.projects });
  await expect(projects).toBeVisible();
  expect(await running(page)).toEqual([]);
  await projects.locator('.proj-card__open').first().click();
  await expect(projects.getByRole('button', { name: ui.projectsApp.back })).toBeVisible();
  expect(await running(page)).toEqual([]);

  // A menu opens without animating.
  await page.getByRole('menuitem', { name: ui.desktop.windowMenu }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  expect(await running(page)).toEqual([]);
  await page.keyboard.press('Escape');

  // The Terminal's caret is solid: no blink.
  await page.locator('[data-dock-app="terminal"]').click();
  const input = page.getByRole('textbox', { name: ui.terminal.inputLabel });
  await input.focus();
  const caret = page.locator('.lh-term__caret.is-active');
  await expect(caret).toBeVisible();
  expect(await caret.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  await page.waitForTimeout(800);
  expect(await caret.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  expect(await running(page)).toEqual([]);
  expect(errors).toEqual([]);
});
