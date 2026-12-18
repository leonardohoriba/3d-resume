import { expect, type Page, test } from '@playwright/test';
import { HERO_HEADING } from './hero';

/** The room chunk (three.js and the room code), not the GLB, which is also named room-*. */
const ROOM_CHUNK = /\/assets\/room-[^/]+\.js$/;

// Under SwiftShader the room renders a frame in a few hundred milliseconds, and it renders
// continuously while ambient motion runs: leave room for the 60 s waits below.
test.describe.configure({ timeout: 90_000 });

test('the hero paints first, the loader walks the stages, and the room fades in', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));

  // Record every stage and progress value the loader shows.
  await page.addInitScript(() => {
    const seen: Array<{ stage: string | null; progress: string | null }> = [];
    (window as unknown as { __loaderLog: typeof seen }).__loaderLog = seen;
    document.addEventListener('DOMContentLoaded', () => {
      const loader = document.getElementById('loader');
      if (!loader) return;
      const record = () =>
        seen.push({
          stage: loader.getAttribute('data-stage'),
          progress:
            loader.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') ?? null,
        });
      // The entry module runs before DOMContentLoaded, so the loader may already show a stage.
      if (loader.hasAttribute('data-stage')) record();
      new MutationObserver(record).observe(loader, { attributes: true, subtree: true });
    });
  });

  // Hold the room chunk back: the hero must not depend on it.
  let release = (): void => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(ROOM_CHUNK, async (route) => {
    await gate;
    await route.continue();
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: HERO_HEADING })).toBeVisible();
  const openComputer = page.getByRole('button', { name: 'Open computer' });
  await expect(openComputer).toBeVisible();
  const loader = page.locator('#loader');
  await expect(loader).toBeVisible();
  await expect(loader).toHaveAttribute('data-stage', 'engine');
  await expect(page.locator('html')).toHaveAttribute('data-room', 'loading');

  release();
  await expect(page.locator('html')).toHaveAttribute('data-room', 'ready', { timeout: 60_000 });
  await expect(loader).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('The room is ready');
  await expect(page.locator('canvas.scene')).toHaveCSS('opacity', '1');
  await expect(openComputer).toBeVisible();

  const log = await page.evaluate(
    () =>
      (window as unknown as { __loaderLog: Array<{ stage: string; progress: string }> })
        .__loaderLog,
  );
  const stages = [...new Set(log.map((entry) => entry.stage))];
  expect(stages).toEqual(['engine', 'assets', 'compile', 'ready']);
  const progress = log.map((entry) => Number(entry.progress));
  expect(progress.every((value, i) => i === 0 || value >= (progress[i - 1] ?? 0))).toBe(true);
  expect(progress.at(-1)).toBe(100);

  expect(errors).toEqual([]);
});

test('without WebGL the hero stays and a short note replaces the loader', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      if (type === 'webgl2' || type === 'webgl') return null;
      return (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: HERO_HEADING })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-room', 'unavailable');
  await expect(page.locator('#loader')).toBeHidden();
  await expect(page.locator('canvas.scene')).toBeHidden();
  await expect(page.getByRole('status')).toHaveText(
    'The 3D room cannot run on this device, but the computer still works.',
  );
});

test('a lost WebGL context swaps the room for the note', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-room', 'ready', { timeout: 60_000 });
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas.scene');
    canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  });
  await expect(page.locator('html')).toHaveAttribute('data-room', 'unavailable');
  await expect(page.locator('canvas.scene')).toBeHidden();
  await expect(page.getByRole('status')).toHaveText(
    'The 3D room cannot run on this device, but the computer still works.',
  );
  await expect(page.getByRole('button', { name: 'Open computer' })).toBeVisible();
});

// --- The way into the computer and back -----------------------------------------------------------

/** Collects console errors and uncaught exceptions. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/** Opens the room with the test hook, waits until it shows, and freezes ambient motion. */
async function openRoom(page: Page, path = '/?e2e'): Promise<void> {
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('data-room', 'ready', { timeout: 60_000 });
  await page.waitForFunction(() => window.__room !== undefined);
  await expect(page.locator('canvas.scene')).toHaveCSS('opacity', '1');
  await page.evaluate(() => window.__room?.setAmbientTime(0));
}

const appPhase = (page: Page) => page.locator('html');
const roomInfo = async (page: Page) => {
  const info = await page.evaluate(() => window.__room?.info() ?? null);
  if (!info) throw new Error('The room test hook is missing.');
  return info;
};
const hashOf = (page: Page) => page.evaluate(() => location.hash);

test('"Open computer" flies into the desktop, which pauses the room, and Exit comes back', async ({
  page,
}) => {
  const errors = watchErrors(page);
  // Record every phase the page goes through: under load a transition can be over between two
  // polls from the test.
  await page.addInitScript(() => {
    const phases: string[] = [];
    (window as unknown as { __phases: string[] }).__phases = phases;
    // Init scripts run before <html> exists: watch the whole document for it.
    new MutationObserver(() => {
      const phase = document.documentElement?.dataset.appPhase ?? '';
      if (phase && phases.at(-1) !== phase) phases.push(phase);
    }).observe(document, { subtree: true, attributeFilter: ['data-app-phase'] });
  });
  const phases = () => page.evaluate(() => (window as unknown as { __phases: string[] }).__phases);
  await openRoom(page);
  const openComputer = page.getByRole('button', { name: 'Open computer' });
  await openComputer.click();
  await expect(appPhase(page)).toHaveAttribute('data-app-phase', 'os', { timeout: 30_000 });

  // The desktop, with About open on a first visit; the room and the hero are out of the way.
  await expect(page.getByRole('dialog', { name: 'About' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Exit', exact: true })).toBeVisible();
  await expect(page.locator('canvas.scene')).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: HERO_HEADING })).toBeHidden();
  expect(await hashOf(page)).toBe('#/desktop/about');

  // The loop is held: no frame is drawn while the desktop is open.
  const held = await roomInfo(page);
  expect(held.paused).toBe(true);
  expect(held.mode).toBe('atScreen');
  await page.waitForTimeout(600);
  expect((await roomInfo(page)).frames).toBe(held.frames);

  await page.getByRole('button', { name: 'Exit', exact: true }).click();
  await expect(appPhase(page)).toHaveAttribute('data-app-phase', 'room', { timeout: 30_000 });
  await expect(page.locator('.lh-os')).toBeHidden();
  await expect(page.locator('canvas.scene')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: HERO_HEADING })).toBeVisible();
  await expect(openComputer).toBeFocused();
  const back = await roomInfo(page);
  expect(back.paused).toBe(false);
  expect(back.mode).toBe('orbit');
  expect(back.frames).toBeGreaterThan(held.frames);
  expect(await hashOf(page)).toBe('');
  expect(await phases()).toEqual(['loading', 'room', 'entering', 'os', 'exiting', 'room']);
  expect(errors).toEqual([]);
});

test('clicking the 3D screen opens the desktop; Back leaves it and Forward returns', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'desktop', 'Runs in the desktop project only.');
  const errors = watchErrors(page);
  await openRoom(page);
  const home = await page.evaluate(() => window.__room?.getPose());
  const screen = await page.evaluate(() => window.__room?.screenPoint('Screen') ?? null);
  expect(screen?.visible).toBe(true);
  await page.mouse.click(screen?.x ?? 0, screen?.y ?? 0);
  await expect(appPhase(page)).toHaveAttribute('data-app-phase', 'os', { timeout: 30_000 });
  await expect(page.getByRole('dialog', { name: 'About' })).toBeVisible();
  expect((await roomInfo(page)).mode).toBe('atScreen');

  await page.goBack();
  await expect(appPhase(page)).toHaveAttribute('data-app-phase', 'room', { timeout: 30_000 });
  expect(await hashOf(page)).toBe('');
  expect((await roomInfo(page)).mode).toBe('orbit');
  // The camera is back exactly where it left.
  const pose = await page.evaluate(() => window.__room?.getPose());
  expect(pose?.distance).toBeCloseTo(home?.distance ?? 0, 6);
  expect(pose?.azimuth).toBeCloseTo(home?.azimuth ?? 0, 6);
  expect(pose?.polar).toBeCloseTo(home?.polar ?? 0, 6);

  await page.goForward();
  await expect(appPhase(page)).toHaveAttribute('data-app-phase', 'os', { timeout: 30_000 });
  await expect(page.getByRole('dialog', { name: 'About' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('without WebGL, "Open computer" still opens the desktop, and Exit returns', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      if (type === 'webgl2' || type === 'webgl') return null;
      return (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-room', 'unavailable');
  await page.getByRole('button', { name: 'Open computer' }).click();
  await expect(appPhase(page)).toHaveAttribute('data-app-phase', 'os', { timeout: 30_000 });
  await expect(page.getByRole('dialog', { name: 'About' })).toBeVisible();
  await page.getByRole('button', { name: 'Exit', exact: true }).click();
  await expect(appPhase(page)).toHaveAttribute('data-app-phase', 'room');
  await expect(page.getByRole('button', { name: 'Open computer' })).toBeFocused();
  expect(errors).toEqual([]);
});

test('under reduced motion the desktop fades in over the room, without a flight', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'desktop', 'Runs in the desktop project only.');
  const errors = watchErrors(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openRoom(page);
  const home = await page.evaluate(() => window.__room?.getPose());
  await page.getByRole('button', { name: 'Open computer' }).click();
  await expect(appPhase(page)).toHaveAttribute('data-app-phase', 'os');
  expect((await roomInfo(page)).mode).toBe('orbit');
  await page.getByRole('button', { name: 'Exit', exact: true }).click();
  await expect(appPhase(page)).toHaveAttribute('data-app-phase', 'room');
  const pose = await page.evaluate(() => window.__room?.getPose());
  expect(pose?.azimuth).toBeCloseTo(home?.azimuth ?? 0, 9);
  expect(errors).toEqual([]);
});
