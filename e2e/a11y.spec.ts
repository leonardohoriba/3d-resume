/**
 * Accessibility: axe-core on every state a visitor can reach, plus the keyboard path through the
 * site (room → desktop → dock → apps → menus → room) with no traps.
 *
 * A state passes axe with zero `serious` or `critical` violations. Lesser findings (`moderate`,
 * `minor`) are attached to the test as annotations, so a run shows them without failing.
 *
 * Under SwiftShader the room keeps loading behind a deep-linked desktop, and every frame costs
 * over 100 ms: hence the generous timeouts.
 */

import AxeBuilder from '@axe-core/playwright';
import { expect as baseExpect, type Locator, type Page, test } from '@playwright/test';
import { APP_IDS, type AppId } from '../src/app/apps';
import { ui } from '../src/content/ui-strings';

const expect = baseExpect.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 180_000 });

const BLOCKING = new Set(['serious', 'critical']);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/**
 * Runs axe on the page as it is now. Fails on serious or critical violations, listing each rule
 * with the elements it flagged; lesser ones become annotations.
 */
async function expectNoSeriousViolations(page: Page, state: string): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  const summarize = (violation: (typeof results.violations)[number]) =>
    `${violation.id} (${violation.impact}): ${violation.help}\n${violation.nodes
      .map(
        (node) =>
          `    ${node.target.join(' ')}\n      ${node.failureSummary?.replace(/\n/g, '\n      ')}`,
      )
      .join('\n')}`;
  const blocking = results.violations.filter((v) => BLOCKING.has(v.impact ?? ''));
  for (const violation of results.violations.filter((v) => !BLOCKING.has(v.impact ?? ''))) {
    test.info().annotations.push({ type: `axe ${state}`, description: summarize(violation) });
  }
  expect(blocking.map(summarize), `axe: ${state}`).toEqual([]);
}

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

/** The window of an app, once its code has loaded (no loading state left). */
async function openedApp(page: Page, appId: AppId): Promise<Locator> {
  const window = page.getByRole('dialog', { name: ui.apps[appId] });
  await expect(window).toBeVisible();
  await expect(window.locator('[aria-busy="true"]')).toHaveCount(0);
  return window;
}

/** Waits for the CSS transitions and animations inside `root` to end (not a caret's endless blink). */
async function settled(root: Locator): Promise<void> {
  await root.evaluate((element) =>
    Promise.all(
      element
        .getAnimations({ subtree: true })
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}

test.describe('axe', () => {
  test('the room view: hero, "Open computer", the loader done', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/?e2e');
    await expect(page.locator('html')).toHaveAttribute('data-room', 'ready', { timeout: 90_000 });
    await page.waitForFunction(() => window.__room !== undefined);
    await page.evaluate(() => window.__room?.setAmbientTime(0));
    await expect(page.locator('#loader')).toBeHidden();
    await expect(page.locator('canvas.scene')).toHaveCSS('opacity', '1');
    await expectNoSeriousViolations(page, 'room');
    expect(errors).toEqual([]);
  });

  test('the no-WebGL fallback: the poster and its note', async ({ page }) => {
    const errors = watchErrors(page);
    await disableWebGL(page);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-room', 'unavailable');
    await expect(page.locator('picture.poster img')).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(ui.hud.roomUnavailable);
    await expectNoSeriousViolations(page, 'fallback');
    expect(errors).toEqual([]);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`/resume/ (${scheme})`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/resume/');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expectNoSeriousViolations(page, `resume ${scheme}`);
      expect(errors).toEqual([]);
    });

    test(`the desktop with each app open (${scheme})`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/#/desktop');
      const desktop = page.locator('.lh-os');
      await expect(page.locator('html')).toHaveAttribute('data-app-phase', 'os');
      await expect(desktop).toHaveAttribute('data-theme', scheme);
      await expect(desktop).toHaveCSS('opacity', '1');
      await expectNoSeriousViolations(page, `desktop ${scheme}`);

      for (const appId of APP_IDS) {
        await page.locator(`[data-dock-app="${appId}"]`).click();
        const window = await openedApp(page, appId);
        await settled(window);
        await expectNoSeriousViolations(page, `${appId} ${scheme}`);

        if (appId === 'experience') {
          await window.getByRole('tab', { name: ui.experienceApp.educationTab }).click();
          await expect(
            window.getByRole('tabpanel', { name: ui.experienceApp.educationTab }),
          ).toBeVisible();
          await expectNoSeriousViolations(page, `experience education ${scheme}`);
          await window.getByRole('tab', { name: ui.experienceApp.experienceTab }).click();
          await window.locator('.xp-item').first().click();
          await settled(window);
          await expectNoSeriousViolations(page, `experience company ${scheme}`);
        }
        if (appId === 'projects') {
          await window.locator('.proj-card__open').first().click();
          await expect(window.getByRole('button', { name: ui.projectsApp.back })).toBeVisible();
          await settled(window);
          await expectNoSeriousViolations(page, `projects detail ${scheme}`);
        }
        // One app at a time, so each finding points at its app.
        await window
          .getByRole('button', { name: `${ui.desktop.closeWindow} ${ui.apps[appId]}` })
          .click();
        await expect(window).toBeHidden();
      }

      // An open menu, and the "About this site" panel.
      await page.locator('#lh-menu-site').click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      await settled(menu);
      await expectNoSeriousViolations(page, `site menu ${scheme}`);
      await page.getByRole('menuitem', { name: ui.desktop.aboutThisSite }).click();
      await expect(page.getByRole('dialog', { name: ui.desktop.aboutSite.title })).toBeVisible();
      await expectNoSeriousViolations(page, `about this site ${scheme}`);
      expect(errors).toEqual([]);
    });
  }
});

// --- The keyboard -----------------------------------------------------------------------------

/** Records every `<html data-app-phase>` value: a transition can be over between two polls. */
async function recordPhases(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const phases: string[] = [];
    (window as unknown as { __phases: string[] }).__phases = phases;
    // Init scripts run before <html> exists: watch the whole document for it.
    new MutationObserver(() => {
      const phase = document.documentElement?.dataset.appPhase ?? '';
      if (phase && phases.at(-1) !== phase) phases.push(phase);
    }).observe(document, { subtree: true, attributeFilter: ['data-app-phase'] });
  });
  return () => page.evaluate(() => (window as unknown as { __phases: string[] }).__phases);
}

/** Whether the focused element is inside `root` (or is `root`). */
const focusInside = (root: Locator) =>
  root.evaluate((element) => element.contains(document.activeElement));

/** A short description of the focused element, for failure messages. */
const focusedElement = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement;
    if (!element || element === document.body) return 'body';
    const name = element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 40);
    return `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}.${element.className} "${name}"`;
  });

/**
 * Presses `key` until `done` holds, at most `max` times. Returns the number of presses; fails
 * with the path focus took when `done` never holds (a trap, or a missing stop).
 */
async function pressUntil(
  page: Page,
  key: string,
  done: () => Promise<boolean>,
  what: string,
  max = 60,
): Promise<number> {
  const path: string[] = [];
  for (let presses = 1; presses <= max; presses++) {
    await page.keyboard.press(key);
    if (await done()) return presses;
    path.push(await focusedElement(page));
  }
  throw new Error(
    `${key} never reached ${what} in ${max} presses. Focus went:\n${path.join('\n')}`,
  );
}

test.describe('keyboard', () => {
  test.beforeEach(() => {
    test.skip(test.info().project.name !== 'desktop', 'A keyboard and the full layout.');
  });

  test('Tab reaches "Open computer", Enter opens the desktop, the dock takes arrows, Exit returns', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    const phases = await recordPhases(page);
    const html = page.locator('html');
    await page.goto('/?e2e');
    await expect(html).toHaveAttribute('data-room', 'ready', { timeout: 90_000 });
    await page.waitForFunction(() => window.__room !== undefined);
    await page.evaluate(() => window.__room?.setAmbientTime(0));
    await expect(html).toHaveAttribute('data-app-phase', 'room');

    // "Open computer" is the page's first tab stop.
    const openComputer = page.getByRole('button', { name: ui.hud.openComputer });
    await page.keyboard.press('Tab');
    await expect(openComputer).toBeFocused();

    // Enter flies into the desktop; focus lands in About's window (a first visit).
    await page.keyboard.press('Enter');
    await expect(html).toHaveAttribute('data-app-phase', 'os', { timeout: 60_000 });
    const desktop = page.locator('.lh-os');
    const about = page.getByRole('dialog', { name: ui.apps.about });
    await expect(about).toBeFocused();
    expect(await phases()).toEqual(['loading', 'room', 'entering', 'os']);

    // Tab walks out of the window to the dock, which is one tab stop.
    const dockButton = (appId: AppId) => page.locator(`[data-dock-app="${appId}"]`);
    await pressUntil(page, 'Tab', () => focusInside(page.locator('.lh-dock')), 'the dock');
    await expect(dockButton('about')).toBeFocused();
    // The arrows move between apps, wrapping; Home and End jump to the ends.
    await page.keyboard.press('ArrowRight');
    await expect(dockButton('experience')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(dockButton('about')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(dockButton(APP_IDS.at(-1) ?? 'terminal')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(dockButton('about')).toBeFocused();
    await page.keyboard.press('End');
    await expect(dockButton(APP_IDS.at(-1) ?? 'terminal')).toBeFocused();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(dockButton('projects')).toBeFocused();
    // Enter opens the app and focus moves into its window.
    await page.keyboard.press('Enter');
    const projects = page.getByRole('dialog', { name: ui.apps.projects });
    await expect(projects).toBeFocused();
    await expect(html).toHaveAttribute('data-app-phase', 'os');

    // The menu bar: Enter opens the site menu on its first item, Esc closes it back to its button,
    // and Tab leaves an open menu (it closes).
    const siteMenu = page.locator('#lh-menu-site');
    await pressUntil(
      page,
      'Tab',
      () => siteMenu.evaluate((el) => el === document.activeElement),
      'the site menu',
    );
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu');
    await expect(page.getByRole('menuitem', { name: ui.desktop.aboutThisSite })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    expect(await focusInside(menu)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(siteMenu).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu).toBeVisible();
    expect(await focusInside(menu)).toBe(true);
    await page.keyboard.press('Tab');
    await expect(menu).toHaveCount(0);
    expect(await focusInside(page.locator('.lh-menubar__menus'))).toBe(false);

    // Exit, from the keyboard, returns to the room and gives focus back to "Open computer".
    const exit = page.getByRole('button', { name: ui.desktop.exit, exact: true });
    await pressUntil(
      page,
      'Tab',
      () => exit.evaluate((el) => el === document.activeElement),
      'Exit',
    );
    await page.keyboard.press('Enter');
    await expect(html).toHaveAttribute('data-app-phase', 'room', { timeout: 60_000 });
    await expect(openComputer).toBeFocused();
    expect(await focusInside(desktop)).toBe(false);
    expect(await phases()).toEqual(['loading', 'room', 'entering', 'os', 'exiting', 'room']);
    expect(errors).toEqual([]);
  });

  test('no keyboard traps: Tab and Shift+Tab leave every window and every menu', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto('/#/desktop');
    await expect(page.locator('html')).toHaveAttribute('data-app-phase', 'os');
    await expect(page.locator('.lh-os')).toHaveCSS('opacity', '1');

    for (const appId of APP_IDS) {
      await page.locator(`[data-dock-app="${appId}"]`).click();
      const window = await openedApp(page, appId);
      const outside = async () => !(await focusInside(window));

      // Backwards, from the window's first stop.
      await window.focus();
      expect(await focusInside(window), `${appId} takes focus`).toBe(true);
      await pressUntil(page, 'Shift+Tab', outside, `outside ${appId} (Shift+Tab)`);

      // Forwards. The Terminal's prompt keeps Tab for completion: Esc on an empty prompt hands
      // focus to the window, and Shift+Tab leaves from there.
      await window.focus();
      if (appId === 'terminal') {
        await expect(window.getByRole('textbox', { name: ui.terminal.inputLabel })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(window).toBeFocused();
        await pressUntil(page, 'Shift+Tab', outside, 'outside terminal after Esc');
      } else {
        await pressUntil(page, 'Tab', outside, `outside ${appId} (Tab)`);
      }
    }

    // Every menu of the menu bar: Tab closes it and moves past the menu bar. Shift+Tab closes it
    // on its own button (the menu bar's tab stop, just before it), and one more leaves the bar.
    const tops = page.locator('.lh-menubar__top');
    const bar = page.locator('.lh-menubar__menus');
    const count = await tops.count();
    expect(count).toBeGreaterThan(1);
    for (let i = 0; i < count; i++) {
      for (const key of ['Tab', 'Shift+Tab']) {
        await tops.nth(i).focus();
        await page.keyboard.press('ArrowDown');
        const menu = page.getByRole('menu');
        await expect(menu).toBeVisible();
        expect(await focusInside(menu)).toBe(true);
        await page.keyboard.press(key);
        await expect(menu).toHaveCount(0);
        if (key === 'Tab') {
          expect(await focusInside(bar), `Tab leaves menu ${i}`).toBe(false);
        } else {
          await expect(tops.nth(i)).toBeFocused();
          await pressUntil(page, key, async () => !(await focusInside(bar)), 'outside the bar', 1);
        }
      }
    }
    expect(errors).toEqual([]);
  });
});
