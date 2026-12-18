/**
 * The desktop through the page: deep links, the dock, the theme and the Terminal's `exit`.
 *
 * Deep links open the desktop at once, without waiting for the room, which keeps loading behind
 * it under SwiftShader; hence the generous timeouts.
 */

import { expect as baseExpect, type Page, test } from '@playwright/test';
import { APP_IDS } from '../src/app/apps';
import { ui } from '../src/content/ui-strings';
import { HERO_HEADING } from './hero';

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

const phaseOf = (page: Page) => page.locator('html');
const hashOf = (page: Page) => page.evaluate(() => location.hash);

test('a deep link opens Projects right away while the room loads behind, and Exit returns', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto('/#/desktop/projects');
  await expect(phaseOf(page)).toHaveAttribute('data-app-phase', 'os');
  await expect(page.getByRole('dialog', { name: 'Projects' })).toBeVisible();
  expect(await hashOf(page)).toBe('#/desktop/projects');
  // The room finishes loading behind the desktop, which stays.
  await expect(phaseOf(page)).toHaveAttribute('data-room', 'ready', { timeout: 60_000 });
  await expect(page.getByRole('dialog', { name: 'Projects' })).toBeVisible();
  await expect(page.locator('canvas.scene')).toBeHidden();

  // Nothing of ours is behind a deep link: Exit stays on the site and lands in the room.
  await page.getByRole('button', { name: ui.desktop.exit, exact: true }).click();
  await expect(phaseOf(page)).toHaveAttribute('data-app-phase', 'room', { timeout: 30_000 });
  expect(await hashOf(page)).toBe('');
  await expect(page.getByRole('heading', { level: 1, name: HERO_HEADING })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the dock opens every app, and the URL follows the focused one', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#/desktop');
  await expect(phaseOf(page)).toHaveAttribute('data-app-phase', 'os');
  for (const appId of APP_IDS) {
    await page.locator(`[data-dock-app="${appId}"]`).click();
    await expect(page.getByRole('dialog', { name: ui.apps[appId] })).toBeVisible();
    await expect.poll(() => hashOf(page)).toBe(`#/desktop/${appId}`);
  }
  expect(errors).toEqual([]);
});

test('the theme toggle switches the desktop between light and dark', async ({ page }) => {
  test.skip(
    test.info().project.name !== 'desktop',
    'The compact layout keeps the theme in the site menu (e2e/mobile.spec.ts).',
  );
  const errors = watchErrors(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/#/desktop');
  const desktop = page.locator('.lh-os');
  await expect(desktop).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: ui.theme.toDark }).click();
  await expect(desktop).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: ui.theme.toLight }).click();
  await expect(desktop).toHaveAttribute('data-theme', 'light');
  expect(errors).toEqual([]);
});

test("the Terminal's exit returns to the room", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#/desktop/terminal');
  await expect(page.getByRole('dialog', { name: ui.apps.terminal })).toBeVisible();
  const input = page.getByRole('textbox', { name: ui.terminal.inputLabel });
  await input.fill('exit');
  await input.press('Enter');
  await expect(phaseOf(page)).toHaveAttribute('data-app-phase', 'room', { timeout: 30_000 });
  expect(await hashOf(page)).toBe('');
  await expect(page.getByRole('button', { name: ui.hud.openComputer })).toBeVisible();
  expect(errors).toEqual([]);
});
