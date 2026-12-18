/**
 * Pointer and keyboard interaction in the room, driven through the `?e2e` test hook
 * (`window.__room`): keycaps press on a click and on the physical key, props grow on hover,
 * orbit drags never click, and the computer's screen asks the app to open the desktop.
 *
 * Ambient motion is frozen at rest, so the chair cannot swing between the pointer and a target.
 * The hovered-mug shot lands in test-results/review/ for a person to look at.
 *
 * Animations run on frame time, and under SwiftShader a 1440×900 frame takes a few hundred
 * milliseconds, more when the specs run in parallel: hence the long timeouts.
 */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect as baseExpect, type Page, test } from '@playwright/test';
import type { BehaviorSnapshot, InteractionInfo, ScreenPoint } from '../src/room/debug/testHook';
import { waitForBackdropPhoto } from './room';

const expect = baseExpect.configure({ timeout: 30_000 });
// In order, in one worker: fewer rooms rendering at once under SwiftShader.
test.describe.configure({ mode: 'default', timeout: 120_000 });

const OUT = join(import.meta.dirname, '..', 'test-results', 'review');

/** Opens the room with the test hook, waits until it is ready and freezes ambient motion. */
async function openRoom(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?e2e');
  await expect(page.locator('html')).toHaveAttribute('data-room', 'ready', { timeout: 60_000 });
  await page.waitForFunction(() => window.__room !== undefined);
  await expect(page.locator('canvas.scene')).toHaveCSS('opacity', '1');
  await page.evaluate(() => window.__room?.setAmbientTime(0));
  // The photo's fade draws frames of its own: let it finish before measuring the pointer.
  await waitForBackdropPhoto(page);
  return errors;
}

async function pointOf(page: Page, name: string): Promise<ScreenPoint> {
  const point = await page.evaluate((node) => window.__room?.screenPoint(node) ?? null, name);
  if (!point) throw new Error(`No node named ${name}.`);
  expect(point.visible, `${name} is on screen`).toBe(true);
  return point;
}

const stateOf = (page: Page, name: string): Promise<BehaviorSnapshot | null> =>
  page.evaluate((node) => window.__room?.behavior(node) ?? null, name);

const interaction = async (page: Page): Promise<InteractionInfo> => {
  const info = await page.evaluate(() => window.__room?.interaction() ?? null);
  if (!info) throw new Error('The room test hook is missing.');
  return info;
};

/**
 * Samples a behavior field on every animation frame for `frames` frames, starting now. Polling
 * from the test could miss a 70 ms press; the page cannot.
 */
async function sampleField(
  page: Page,
  name: string,
  field: string,
  frames: number,
): Promise<() => Promise<number[]>> {
  await page.evaluate(
    ([node, key, count]) => {
      const samples: number[] = [];
      (window as unknown as { __samples: number[] }).__samples = samples;
      const sample = (): void => {
        samples.push(Number(window.__room?.behavior(node)?.[key] ?? Number.NaN));
        if (samples.length < count) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    },
    [name, field, frames] as const,
  );
  return () => page.evaluate(() => (window as unknown as { __samples: number[] }).__samples);
}

/** Draws a hand cursor where the mouse is: headless screenshots do not show the real one. */
async function showCursor(page: Page, point: ScreenPoint): Promise<void> {
  await page.evaluate(({ x, y }) => {
    const cursor = document.createElement('div');
    cursor.id = 'e2e-cursor';
    cursor.style.cssText = `position:fixed;left:${x - 7}px;top:${y - 2}px;width:22px;height:24px;z-index:9999;pointer-events:none;`;
    cursor.innerHTML =
      '<svg viewBox="0 0 22 24" width="22" height="24" xmlns="http://www.w3.org/2000/svg">' +
      '<path d="M7 2.5a1.8 1.8 0 0 1 3.6 0V10l1-.2a1.8 1.8 0 0 1 3.4.5 1.8 1.8 0 0 1 3.2 1 ' +
      '1.8 1.8 0 0 1 2.8 1.5V17a6 6 0 0 1-6 6h-2.5a6 6 0 0 1-4.6-2.2L2.4 14.9a1.8 1.8 0 0 1 ' +
      '2.7-2.4L7 14.3Z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>' +
      '</svg>';
    document.body.append(cursor);
  }, point);
}

function desktopProjectOnly(): void {
  test.skip(test.info().project.name !== 'desktop', 'Runs in the desktop project only.');
}

function mobileProjectOnly(): void {
  test.skip(test.info().project.name !== 'mobile', 'Runs in the mobile project only.');
}

test.describe('room interaction (mouse and keyboard)', () => {
  test.beforeEach(() => desktopProjectOnly());

  test('clicking a keycap presses it down and lets it back up', async ({ page }) => {
    const errors = await openRoom(page);
    const key = await pointOf(page, 'KeyC');
    await page.mouse.move(key.x, key.y);
    await expect.poll(async () => (await interaction(page)).hovered).toBe('KeyC');
    expect((await interaction(page)).cursor).toBe('pointer');

    const samples = await sampleField(page, 'KeyC', 'depth', 40);
    await page.mouse.down();
    await page.mouse.up();
    await expect.poll(async () => (await stateOf(page, 'KeyC'))?.presses).toBe(1);
    await expect.poll(async () => (await stateOf(page, 'KeyC'))?.phase).toBe('idle');

    const depths = await samples();
    expect(Math.max(...depths), 'the keycap reached the bottom').toBeGreaterThan(0.99);
    expect((await stateOf(page, 'KeyC'))?.offset, 'and came back to rest').toBe(0);
    expect((await stateOf(page, 'KeyV'))?.presses).toBe(0);
    expect((await interaction(page)).soundsPlayed).toBe(1);
    expect(errors).toEqual([]);
  });

  test('the physical keys press their keycaps, without repeats', async ({ page }) => {
    const errors = await openRoom(page);
    await page.keyboard.down('v');
    await expect.poll(async () => (await stateOf(page, 'KeyV'))?.phase).toBe('held');
    // Playwright sends a second `down` of a held key as an auto-repeat.
    await page.keyboard.down('v');
    await page.keyboard.up('v');
    await expect.poll(async () => (await stateOf(page, 'KeyV'))?.phase).toBe('idle');
    expect((await stateOf(page, 'KeyV'))?.presses).toBe(1);
    expect((await stateOf(page, 'KeyV'))?.offset).toBe(0);

    await page.keyboard.press('Control');
    await expect.poll(async () => (await stateOf(page, 'KeyControlLeft'))?.presses).toBe(1);
    expect((await stateOf(page, 'KeyC'))?.presses).toBe(0);
    expect(errors).toEqual([]);
  });

  test('hovering the mug grows it, and leaving shrinks it back', async ({ page }) => {
    const errors = await openRoom(page);
    const mug = await pointOf(page, 'Mug');
    mkdirSync(OUT, { recursive: true });
    const around = { x: mug.x - 160, y: mug.y - 110, width: 320, height: 220 };
    await page.screenshot({ path: join(OUT, 'room-mug-rest-crop.png'), clip: around });

    await page.mouse.move(mug.x, mug.y);
    await expect.poll(async () => (await interaction(page)).hovered).toBe('Mug');
    await expect
      .poll(async () => Number((await stateOf(page, 'Mug'))?.scale))
      .toBeGreaterThan(1.11);
    await expect.poll(async () => (await stateOf(page, 'Mug'))?.moving).toBe(false);
    expect((await interaction(page)).cursor).toBe('pointer');

    // No pointer motion and no camera motion means no raycasts, even while ambient motion keeps
    // the room rendering.
    await page.evaluate(() => window.__room?.setAmbientTime(null));
    expect((await interaction(page)).ambient).toBe(true);
    const raycasts = (await interaction(page)).raycasts;
    await page.waitForTimeout(400);
    expect((await interaction(page)).raycasts).toBe(raycasts);
    await page.evaluate(() => window.__room?.setAmbientTime(0));

    await showCursor(page, mug);
    await page.screenshot({ path: join(OUT, 'room-mug-hover.png') });
    await page.screenshot({ path: join(OUT, 'room-mug-hover-crop.png'), clip: around });
    await page.evaluate(() => document.getElementById('e2e-cursor')?.remove());

    // Plain wall, above the desk: nothing interactive.
    const wall = await pointOf(page, 'Screen');
    await page.mouse.move(wall.x, wall.y - 220);
    await expect.poll(async () => (await interaction(page)).hovered).toBe(null);
    await expect.poll(async () => Number((await stateOf(page, 'Mug'))?.scale)).toBe(1);
    expect((await interaction(page)).cursor).not.toBe('pointer');
    expect(errors).toEqual([]);
  });

  test('many pointer moves in one frame cost one raycast', async ({ page }) => {
    await openRoom(page);
    const before = (await interaction(page)).raycasts;
    await page.evaluate(() => {
      const canvas = document.querySelector('canvas.scene');
      for (let i = 0; i < 20; i++) {
        canvas?.dispatchEvent(
          new PointerEvent('pointermove', {
            clientX: 700 + i,
            clientY: 400,
            pointerType: 'mouse',
            pointerId: 1,
            bubbles: true,
          }),
        );
      }
    });
    await expect.poll(async () => (await interaction(page)).raycasts).toBe(before + 1);
    await page.waitForTimeout(300);
    expect((await interaction(page)).raycasts).toBe(before + 1);
  });

  test('an orbit drag that starts on a keycap does not press it', async ({ page }) => {
    const errors = await openRoom(page);
    const key = await pointOf(page, 'KeyC');
    const before = await page.evaluate(() => window.__room?.getPose());
    await page.mouse.move(key.x, key.y);
    await page.mouse.down();
    await page.mouse.move(key.x + 140, key.y + 12, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(300);

    const after = await page.evaluate(() => window.__room?.getPose());
    expect(Math.abs((after?.azimuth ?? 0) - (before?.azimuth ?? 0))).toBeGreaterThan(0.01);
    expect((await stateOf(page, 'KeyC'))?.presses).toBe(0);
    expect((await stateOf(page, 'KeyC'))?.phase).toBe('idle');
    expect(errors).toEqual([]);
  });

  test('clicking the screen asks the app to open the computer', async ({ page }) => {
    const errors = await openRoom(page);
    const screen = await pointOf(page, 'Screen');
    await page.mouse.click(screen.x, screen.y);
    await expect.poll(async () => (await interaction(page)).screenActivations).toBe(1);
    expect((await stateOf(page, 'Screen'))?.activations).toBe(1);
    // The flight starts: the room stops taking input until the visitor comes back.
    await expect(page.locator('html')).toHaveAttribute('data-app-phase', /entering|os/);
    expect((await interaction(page)).active).toBe(false);
    expect(errors).toEqual([]);
  });
});

test.describe('room interaction (touch)', () => {
  test.beforeEach(() => mobileProjectOnly());

  test('a tap clicks, and nothing stays hovered', async ({ page }) => {
    const errors = await openRoom(page);
    // A tap on a hover prop pulses it, then lets go: touch has no hover to stick.
    const mug = await pointOf(page, 'Mug');
    const samples = await sampleField(page, 'Mug', 'scale', 60);
    await page.touchscreen.tap(mug.x, mug.y);
    await expect.poll(async () => (await samples()).length, { timeout: 15_000 }).toBe(60);
    expect(Math.max(...(await samples()))).toBeGreaterThan(1.05);
    await expect.poll(async () => Number((await stateOf(page, 'Mug'))?.scale)).toBe(1);
    const info = await interaction(page);
    expect(info.hovered).toBe(null);
    expect(info.cursor).not.toBe('pointer');

    // Last, since it opens the desktop over the room.
    const screen = await pointOf(page, 'Screen');
    await page.touchscreen.tap(screen.x, screen.y);
    await expect.poll(async () => (await interaction(page)).screenActivations).toBe(1);
    await expect(page.locator('html')).toHaveAttribute('data-app-phase', 'os');
    expect(errors).toEqual([]);
  });
});
