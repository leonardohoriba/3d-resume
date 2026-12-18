/**
 * The site on a phone (the `mobile` project: Pixel 7, touch, coarse pointer, DPR 2.625): the low
 * quality tier, touch on the room, and the compact desktop.
 *
 * Touch gestures go through the DevTools protocol (`Input.dispatchTouchEvent`), which can put two
 * fingers down; Playwright's touchscreen only taps. Under SwiftShader a frame takes over 100 ms,
 * hence the long timeouts.
 */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  expect as baseExpect,
  type CDPSession,
  type Locator,
  type Page,
  test,
} from '@playwright/test';
import { APP_IDS } from '../src/app/apps';
import { ui } from '../src/content/ui-strings';

const expect = baseExpect.configure({ timeout: 30_000 });
/** Review shots of the compact desktop, next to the room's (`e2e/review.spec.ts`). */
const OUT = join(import.meta.dirname, '..', 'test-results', 'review');
test.describe.configure({ timeout: 150_000 });

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'mobile', 'Runs in the mobile project only.');
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

async function openRoom(page: Page, freeze = true): Promise<void> {
  await page.goto('/?e2e');
  await expect(page.locator('html')).toHaveAttribute('data-room', 'ready', { timeout: 60_000 });
  await page.waitForFunction(() => window.__room !== undefined);
  await expect(page.locator('canvas.scene')).toHaveCSS('opacity', '1');
  if (freeze) await page.evaluate(() => window.__room?.setAmbientTime(0));
}

const roomInfo = async (page: Page) => {
  const info = await page.evaluate(() => window.__room?.info() ?? null);
  if (!info) throw new Error('The room test hook is missing.');
  return info;
};
const pose = async (page: Page) => {
  const value = await page.evaluate(() => window.__room?.getPose() ?? null);
  if (!value) throw new Error('The room test hook is missing.');
  return value;
};
const hashOf = (page: Page) => page.evaluate(() => location.hash);
const phaseOf = (page: Page) => page.locator('html');
/** The phone's Back button. Layer entries share their URL, so this goes through `history`. */
const pressBack = (page: Page) => page.evaluate(() => history.back());

type Point = { x: number; y: number };

/** Moves fingers from `from` to `to` (one point per finger) in `steps` moves, then lifts them. */
async function gesture(cdp: CDPSession, from: Point[], to: Point[], steps = 8): Promise<void> {
  const at = (t: number) =>
    from.map((start, id) => {
      const end = to[id] ?? start;
      return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t, id };
    });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let step = 1; step <= steps; step++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: at(step / steps),
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/** Waits for orbit damping to settle: two polls 300 ms apart see the same pose. */
async function settledPose(page: Page) {
  let last = await pose(page);
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(300);
    const next = await pose(page);
    const still =
      Math.abs(next.distance - last.distance) < 1e-4 &&
      Math.abs(next.azimuth - last.azimuth) < 1e-4 &&
      Math.abs(next.polar - last.polar) < 1e-4;
    last = next;
    if (still) return next;
  }
  return last;
}

test.describe('the room on a phone', () => {
  test('runs the low tier: no shadow map, 30 fps ambient, DPR 1.5 and adaptive resolution', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    // Ambient motion keeps the room rendering, which feeds the adaptive resolution.
    await openRoom(page, false);
    const info = await roomInfo(page);
    expect(info.tier).toBe('low');
    expect(info.mobile).toBe(true);
    expect(info.shadows).toBe(false);
    expect(info.ambientFps).toBe(30);
    // DPR 2.625, capped at 1.5 on a phone.
    expect(info.fullPixelRatio).toBe(1.5);
    expect(info.pixelRatio).toBeLessThanOrEqual(1.5);
    // The screen texture follows the viewport and the pixel ratio, up to 2048 px on this tier.
    const texture = info.screenTexture;
    expect(texture).not.toBeNull();
    expect(Math.max(texture?.width ?? 0, texture?.height ?? 0)).toBeLessThanOrEqual(2048);
    expect(texture?.height ?? 0).toBeGreaterThan(900);
    // The portrait orbit is farther away, so the flight takes longer, within the cap.
    expect(info.flightDuration).toBeGreaterThan(1.2);
    expect(info.flightDuration).toBeLessThanOrEqual(1.6);

    // SwiftShader draws far slower than 22 ms a frame: the resolution steps down to the floor.
    await expect
      .poll(async () => (await roomInfo(page)).pixelRatio, { timeout: 90_000 })
      .toBeLessThan(1.5);
    expect((await roomInfo(page)).pixelRatio).toBeGreaterThanOrEqual(info.minPixelRatio);

    // A tap on the computer's screen enters the desktop.
    await page.evaluate(() => window.__room?.setAmbientTime(0));
    const screen = await page.evaluate(() => window.__room?.screenPoint('Screen') ?? null);
    expect(screen?.visible).toBe(true);
    await page.touchscreen.tap(screen?.x ?? 0, screen?.y ?? 0);
    await expect(phaseOf(page)).toHaveAttribute('data-app-phase', 'os');
    expect((await roomInfo(page)).mode).toBe('atScreen');
    expect(errors).toEqual([]);
  });

  test('one finger orbits; a pinch zooms only within the limits, and the page never zooms', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await openRoom(page);
    const cdp = await page.context().newCDPSession(page);
    const limits = await page.evaluate(() => window.__room?.getLimits());
    if (!limits) throw new Error('The room test hook is missing.');
    const start = await pose(page);

    // One finger across the room, above the hero.
    await gesture(cdp, [{ x: 120, y: 260 }], [{ x: 300, y: 270 }]);
    const turned = await settledPose(page);
    expect(Math.abs(turned.azimuth - start.azimuth)).toBeGreaterThan(0.02);
    expect(turned.azimuth).toBeGreaterThanOrEqual(limits.azimuth[0] - 1e-6);
    expect(turned.azimuth).toBeLessThanOrEqual(limits.azimuth[1] + 1e-6);

    // Fingers apart, far: zoom in, but not past the nearest distance.
    await gesture(
      cdp,
      [
        { x: 190, y: 300 },
        { x: 220, y: 330 },
      ],
      [
        { x: 30, y: 140 },
        { x: 380, y: 490 },
      ],
    );
    const near = await settledPose(page);
    expect(near.distance).toBeLessThan(turned.distance);
    expect(near.distance).toBeGreaterThanOrEqual(limits.distance[0] - 1e-6);

    // Fingers together, twice: zoom out, but not past the farthest distance.
    for (let i = 0; i < 2; i++) {
      await gesture(
        cdp,
        [
          { x: 30, y: 140 },
          { x: 380, y: 490 },
        ],
        [
          { x: 195, y: 305 },
          { x: 215, y: 325 },
        ],
      );
    }
    const far = await settledPose(page);
    expect(far.distance).toBeGreaterThan(near.distance);
    expect(far.distance).toBeLessThanOrEqual(limits.distance[1] + 1e-6);

    // The canvas took the gestures: the page is still at its normal scale, with no sideways scroll.
    const page_ = await page.evaluate(() => ({
      scale: window.visualViewport?.scale ?? 1,
      scrollWidth: document.documentElement.scrollWidth,
      width: innerWidth,
    }));
    expect(page_.scale).toBe(1);
    expect(page_.scrollWidth).toBeLessThanOrEqual(page_.width);
    expect(errors).toEqual([]);
  });
});

/** Every element inside `scope` matching `selector` that is visible, with its size. */
async function targets(page: Page, scope: string, selector: string) {
  return page.locator(scope).evaluate((root, selector) => {
    return Array.from(root.querySelectorAll<HTMLElement>(selector))
      .filter((element) => element.checkVisibility() && element.getClientRects().length > 0)
      .map((element) => {
        const box = element.getBoundingClientRect();
        const name =
          element.getAttribute('aria-label') ||
          element.textContent?.trim().slice(0, 30) ||
          element.className;
        return { name, width: Math.round(box.width), height: Math.round(box.height) };
      });
  }, selector);
}

/**
 * Resolves once `locator`'s element and everything in it have finished their one-off animations
 * (an opening scale, a fade). Endless ones, such as a blinking caret, never finish: skipped.
 */
async function animationsDone(locator: Locator): Promise<void> {
  await locator.evaluate((element) =>
    Promise.all(
      element
        .getAnimations({ subtree: true })
        .filter(
          (animation) => animation.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY,
        )
        .map((animation) => animation.finished),
    ),
  );
}

/** The page never scrolls sideways, and neither does the open window's content. */
async function expectNoSidewaysScroll(page: Page, where: string): Promise<void> {
  const sizes = await page.evaluate(() => {
    const body = document.querySelector<HTMLElement>('.lh-window:not([hidden]) .lh-window__body');
    return {
      page: document.documentElement.scrollWidth,
      bodyPage: document.body.scrollWidth,
      viewport: innerWidth,
      window: body ? body.scrollWidth - body.clientWidth : 0,
    };
  });
  expect(sizes.page, `${where}: page width`).toBeLessThanOrEqual(sizes.viewport);
  expect(sizes.bodyPage, `${where}: body width`).toBeLessThanOrEqual(sizes.viewport);
  expect(sizes.window, `${where}: window content overflow`).toBeLessThanOrEqual(0);
}

test.describe('the compact desktop', () => {
  test('one full window at a time, a bottom bar dock, Exit and the clock, 44px targets', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto('/#/desktop/projects');
    const desktop = page.locator('.lh-os');
    await expect(desktop).toHaveAttribute('data-layout', 'compact');
    await expect(page.getByRole('dialog', { name: ui.apps.projects })).toBeVisible();
    await expectNoSidewaysScroll(page, 'projects');
    mkdirSync(OUT, { recursive: true });
    await expect(desktop).toHaveCSS('opacity', '1');
    await page.screenshot({ path: join(OUT, 'compact-projects.png') });

    // The bar: the site menu, the clock and Exit; no Window or Help menus, no status buttons.
    const bar = page.locator('.lh-menubar');
    await expect(bar.getByRole('menuitem', { name: ui.desktop.systemMenu })).toBeVisible();
    await expect(bar.getByRole('menuitem', { name: ui.desktop.windowMenu })).toHaveCount(0);
    await expect(bar.getByRole('menuitem', { name: ui.desktop.helpMenu })).toHaveCount(0);
    await expect(bar.locator('.lh-clock')).toBeVisible();
    await expect(page.getByRole('button', { name: ui.desktop.exit, exact: true })).toBeVisible();

    // Every app opens maximized, alone on screen, and nothing scrolls sideways.
    const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
    for (const appId of APP_IDS) {
      await page.locator(`[data-dock-app="${appId}"]`).click();
      const window = page.getByRole('dialog', { name: ui.apps[appId] });
      await expect(window).toBeVisible();
      await expect(page.locator('.lh-window:not([hidden])')).toHaveCount(1);
      // Measured once its opening animation (a slight scale) is over.
      await animationsDone(window);
      const box = await window.boundingBox();
      expect(box?.width ?? 0, `${appId} fills the width`).toBeGreaterThanOrEqual(width - 16);
      expect(box?.height ?? 0, `${appId} fills the height`).toBeGreaterThan(height * 0.7);
      await expectNoSidewaysScroll(page, appId);
    }

    // The dock is a full-width bar at the bottom that scrolls sideways when the apps do not fit.
    const dock = page.locator('.lh-dock');
    const dockBox = await dock.boundingBox();
    expect(dockBox?.width).toBe(width);
    expect(Math.round((dockBox?.y ?? 0) + (dockBox?.height ?? 0))).toBe(height);
    expect(await dock.evaluate((element) => getComputedStyle(element).overflowX)).toBe('auto');

    // Touch targets: the bar, the dock, the window controls and the app's own controls, in a list
    // and in a detail view.
    const controls = 'button, [role="tab"], a.app-button';
    await page.locator('[data-dock-app="experience"]').click();
    const experience = page.getByRole('dialog', { name: ui.apps.experience });
    await expect(experience.locator('.xp-item').first()).toBeVisible();
    await animationsDone(experience);
    const listView = await targets(page, '.lh-window:not([hidden])', controls);
    await experience.locator('.xp-item').first().click();
    await expect(experience.getByRole('button', { name: ui.experienceApp.back })).toBeVisible();
    await animationsDone(experience);
    const small = [
      ...(await targets(page, '.lh-menubar', 'button')),
      ...(await targets(page, '.lh-dock', 'button')),
      ...listView,
      ...(await targets(page, '.lh-window:not([hidden])', controls)),
    ].filter((target) => target.width < 44 || target.height < 44);
    expect(small).toEqual([]);

    await page.screenshot({ path: join(OUT, 'compact-experience-detail.png') });

    // The site menu's items too.
    await page.locator('#lh-menu-site').click();
    await page.screenshot({ path: join(OUT, 'compact-site-menu.png') });
    const items = await targets(page, '.lh-menu', '[role^="menuitem"]');
    expect(items.length).toBeGreaterThan(4);
    expect(items.filter((item) => item.height < 44)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('the theme and the sound are reachable from the site menu', async ({ page }) => {
    const errors = watchErrors(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/#/desktop');
    const desktop = page.locator('.lh-os');
    await expect(desktop).toHaveAttribute('data-theme', 'light');

    await page.locator('#lh-menu-site').click();
    await page.getByRole('menuitemradio', { name: ui.theme.dark }).click();
    await expect(desktop).toHaveAttribute('data-theme', 'dark');

    await page.locator('#lh-menu-site').click();
    const sound = page.getByRole('menuitemcheckbox', { name: ui.sound.label });
    await expect(sound).toHaveAttribute('aria-checked', 'true');
    await sound.click();
    await page.locator('#lh-menu-site').click();
    await expect(sound).toHaveAttribute('aria-checked', 'false');
    const stored = await page.evaluate(() => localStorage.getItem('lh-site:settings:v1'));
    expect(JSON.parse(stored ?? '{}')).toEqual({ theme: 'dark', muted: true });
    expect(errors).toEqual([]);
  });

  test('Back from a detail returns to its list, and a second Back exits to the room', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await page.getByRole('button', { name: ui.hud.openComputer }).click();
    await expect(phaseOf(page)).toHaveAttribute('data-app-phase', 'os', { timeout: 60_000 });

    // Projects: a card opens the detail; the phone's Back shows the list again.
    await page.locator('[data-dock-app="projects"]').click();
    const projects = page.getByRole('dialog', { name: ui.apps.projects });
    const card = projects.locator('.proj-card__open').first();
    await card.click();
    const back = projects.getByRole('button', { name: ui.projectsApp.back });
    await expect(back).toBeVisible();
    await pressBack(page);
    await expect(back).toBeHidden();
    await expect(card).toBeVisible();
    await expect(phaseOf(page)).toHaveAttribute('data-app-phase', 'os');
    expect(await hashOf(page)).toBe('#/desktop/projects');

    // The in-app Back drops the detail's history entry too: Back then leaves the desktop.
    await card.click();
    await back.click();
    await expect(card).toBeVisible();

    // Experience: the same for a company.
    await page.locator('[data-dock-app="experience"]').click();
    const experience = page.getByRole('dialog', { name: ui.apps.experience });
    const company = experience.locator('.xp-item').first();
    await company.click();
    const backToList = experience.getByRole('button', { name: ui.experienceApp.back });
    await expect(backToList).toBeVisible();
    await pressBack(page);
    await expect(backToList).toBeHidden();
    await expect(company).toBeVisible();
    await expect(phaseOf(page)).toHaveAttribute('data-app-phase', 'os');

    // A second Back leaves the desktop for the room.
    await pressBack(page);
    await expect(phaseOf(page)).toHaveAttribute('data-app-phase', 'room', { timeout: 30_000 });
    expect(await hashOf(page)).toBe('');
    await expect(page.getByRole('button', { name: ui.hud.openComputer })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('Exit from a detail lands in the room with nothing of the desktop left behind', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    // A page before the room, to see where Back goes afterwards.
    await page.goto('/resume/');
    await page.goto('/');
    await page.getByRole('button', { name: ui.hud.openComputer }).click();
    await expect(phaseOf(page)).toHaveAttribute('data-app-phase', 'os', { timeout: 60_000 });
    await page.locator('[data-dock-app="projects"]').click();
    await page.locator('.proj-card__open').first().click();
    await expect(page.getByRole('button', { name: ui.projectsApp.back })).toBeVisible();
    await page.getByRole('button', { name: ui.desktop.exit, exact: true }).click();
    await expect(phaseOf(page)).toHaveAttribute('data-app-phase', 'room', { timeout: 30_000 });
    expect(await hashOf(page)).toBe('');
    // Right behind the room is the page before it, not a desktop entry.
    await page.goBack();
    await expect(page).toHaveURL(/\/resume\/$/);
    expect(errors).toEqual([]);
  });

  test('the Terminal prompt stays in view when the keyboard takes the bottom of the screen', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto('/#/desktop/terminal');
    const input = page.getByRole('textbox', { name: ui.terminal.inputLabel });
    await expect(input).toBeVisible();
    await input.focus();
    const size = page.viewportSize() ?? { width: 412, height: 915 };
    // With `interactive-widget=resizes-content` the keyboard shrinks the page, as here.
    await page.setViewportSize({ width: size.width, height: 480 });
    await expect
      .poll(async () => {
        const box = await input.boundingBox();
        return box ? box.y + box.height : Number.POSITIVE_INFINITY;
      })
      .toBeLessThanOrEqual(480);
    const box = await input.boundingBox();
    expect(box?.y ?? 0).toBeGreaterThan(48);
    await expect(input).toBeFocused();
    expect(errors).toEqual([]);
  });
});
