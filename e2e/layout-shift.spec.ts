/**
 * Cumulative layout shift, measured with a `PerformanceObserver` installed before the page's own
 * scripts. The web fonts are held back so the page first paints with the metric-matched fallbacks
 * (src/styles/font-fallbacks.css) and then swaps: the swap must move nothing. On the home page the
 * room also loads meanwhile (loader, canvas fade-in, status), which must move nothing either.
 *
 * Runs in both projects: the hero wraps differently on a phone.
 */

import { expect as baseExpect, type Page, test } from '@playwright/test';
import { HERO_HEADING } from './hero';

const expect = baseExpect.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 120_000 });

/** "About zero": a few sub-pixel nudges at most. The site measures 0 to 0.0004 here. */
const NEAR_ZERO = 0.001;

interface Shift {
  value: number;
  sources: string[];
}

/** Sums layout shifts that no input caused, as CLS does, and keeps each one for the report. */
async function observeLayoutShifts(page: Page): Promise<() => Promise<Shift[]>> {
  await page.addInitScript(() => {
    const shifts: Shift[] = [];
    (window as unknown as { __shifts: Shift[] }).__shifts = shifts;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<
        PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
          sources: Array<{ node: Node | null }>;
        }
      >) {
        if (entry.hadRecentInput) continue;
        shifts.push({
          value: entry.value,
          sources: entry.sources.map((source) => {
            const node = source.node;
            return node instanceof Element ? `${node.tagName}.${node.className}` : String(node);
          }),
        });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  return () => page.evaluate(() => (window as unknown as { __shifts: Shift[] }).__shifts);
}

/**
 * Holds every web font back until the returned function is called, so the page paints with the
 * fallbacks first, however slow the machine.
 */
async function holdFonts(page: Page): Promise<() => void> {
  let release = (): void => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\.woff2$/, async (route) => {
    await gate;
    await route.continue();
  });
  return release;
}

const nextFrames = (page: Page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );

const fontStatus = (page: Page, family: string) =>
  page.evaluate(
    (name) => [...document.fonts].find((face) => face.family === name)?.status ?? 'none',
    family,
  );

/** Waits for the web font, then for the swap's layout to be reported. */
async function afterSwap(page: Page, family: string): Promise<void> {
  await expect.poll(() => fontStatus(page, family), { timeout: 30_000 }).toBe('loaded');
  await nextFrames(page);
  await page.waitForTimeout(300);
}

function expectNearZero(shifts: Shift[], what: string): void {
  const cls = shifts.reduce((sum, shift) => sum + shift.value, 0);
  test.info().annotations.push({ type: 'CLS', description: `${what}: ${cls.toFixed(4)}` });
  const detail = shifts.map((shift) => `${shift.value.toFixed(4)} ${shift.sources.join(', ')}`);
  expect(cls, `${what} CLS; shifts:\n${detail.join('\n')}`).toBeLessThanOrEqual(NEAR_ZERO);
}

test('the home page does not move while the room loads and Nunito swaps in', async ({ page }) => {
  const shifts = await observeLayoutShifts(page);
  const releaseFonts = await holdFonts(page);
  // Not `load`: it would wait for the preloaded font.
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  // The hero paints with the fallback first.
  await expect(page.getByRole('heading', { level: 1, name: HERO_HEADING })).toBeVisible();
  await nextFrames(page);
  expect(await fontStatus(page, 'Nunito Variable')).not.toBe('loaded');
  releaseFonts();
  await afterSwap(page, 'Nunito Variable');
  await expect(page.locator('html')).toHaveAttribute('data-room', 'ready', { timeout: 90_000 });
  await expect(page.locator('#loader')).toBeHidden();
  expectNearZero(await shifts(), 'home');
});

test('/resume/ does not move when Inter swaps in', async ({ page }) => {
  const shifts = await observeLayoutShifts(page);
  const releaseFonts = await holdFonts(page);
  await page.goto('/resume/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await nextFrames(page);
  expect(await fontStatus(page, 'Inter Variable')).not.toBe('loaded');
  releaseFonts();
  await afterSwap(page, 'Inter Variable');
  expectNearZero(await shifts(), '/resume/');
});
