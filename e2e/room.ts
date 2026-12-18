import type { Page } from '@playwright/test';

/**
 * Waits until the window's photo has settled: shown, failed, or absent (no photo built). It loads
 * after the room is ready and fades in, so shots taken before would catch the skyline or the fade.
 */
export async function waitForBackdropPhoto(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const photo = window.__room?.behavior('Backdrop')?.photo;
      return photo !== 'loading' && photo !== 'fading';
    },
    undefined,
    { timeout: 30_000 },
  );
}
