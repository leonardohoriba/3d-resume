/**
 * The heads of both pages as a browser and a crawler see them: language, title, description,
 * theme color, icons, manifest, social tags and JSON-LD; and every icon and the manifest answer
 * with the right type (`vite preview` answers a missing file with the home page, so a status of
 * 200 alone proves nothing). Nothing on either page fails to load.
 *
 * The social tags depend on `SITE_URL` (src/app/site.ts): without it there is no canonical link
 * and no `og:image`; with it, both are absolute and the card is a large image.
 */

import { expect as baseExpect, type Page, test } from '@playwright/test';
import { site } from '../src/app/site';

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 90_000 });

/** Responses that failed, console errors and uncaught exceptions while the page loads. */
function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  page.on('requestfailed', (request) => {
    // Aborted on purpose by navigation away is not a failure of ours.
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') {
      problems.push(`failed ${request.url()}: ${request.failure()?.errorText}`);
    }
  });
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`page: ${error.message}`));
  return problems;
}

const meta = (page: Page, selector: string) =>
  page.locator(selector).first().getAttribute('content');

for (const [key, pageMeta] of Object.entries(site.pages)) {
  test(`${pageMeta.path}: the head, the icons and the manifest`, async ({ page, request }) => {
    const problems = watchProblems(page);
    await page.goto(pageMeta.path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle(pageMeta.title);
    expect(await meta(page, 'meta[name="description"]')).toBe(pageMeta.description);
    expect(await meta(page, 'meta[name="theme-color"]')).toMatch(/^#[0-9a-f]{6}$/i);
    expect(await meta(page, 'meta[property="og:title"]')).toBe(pageMeta.title);
    // No touch icon link, on purpose (scripts/lib/head.ts).
    await expect(page.locator('link[rel$="touch-icon"]')).toHaveCount(0);

    // Icons and the manifest: each answers with its own type.
    const links = await page
      .locator('link[rel="icon"], link[rel="manifest"]')
      .evaluateAll((elements) =>
        elements.map((link) => ({
          rel: link.getAttribute('rel') ?? '',
          href: link.getAttribute('href') ?? '',
          type: link.getAttribute('type'),
        })),
      );
    expect(links.map((link) => link.rel).sort()).toEqual(['icon', 'icon', 'manifest']);
    for (const link of links) {
      const response = await request.get(link.href);
      expect(response.status(), link.href).toBe(200);
      const expected = link.rel === 'manifest' ? 'application/manifest+json' : (link.type ?? '');
      expect(response.headers()['content-type'], link.href).toContain(expected);
      if (link.rel === 'manifest') {
        const manifest = (await response.json()) as {
          name: string;
          icons: Array<{ src: string; sizes: string; type: string }>;
        };
        expect(manifest.name).toBe(site.pages.home.title);
        for (const icon of manifest.icons) {
          const image = await request.get(icon.src);
          expect(image.status(), icon.src).toBe(200);
          expect(image.headers()['content-type'], icon.src).toContain(icon.type);
        }
      }
    }

    // Social and canonical tags: all absolute with SITE_URL, none of them without it.
    const canonicalLink = page.locator('link[rel="canonical"]');
    const canonical =
      (await canonicalLink.count()) > 0 ? await canonicalLink.getAttribute('href') : null;
    const image = await page.locator('meta[property="og:image"]').count();
    const card = await meta(page, 'meta[name="twitter:card"]');
    if (canonical === null) {
      expect(image, 'og:image without SITE_URL').toBe(0);
      expect(card).toBe('summary');
    } else {
      expect(canonical).toMatch(
        new RegExp(`^https?://[^/]+.*${pageMeta.path.replace(/\//g, '\\/')}$`),
      );
      expect(await meta(page, 'meta[property="og:image"]')).toMatch(/^https?:\/\/.+\/og\.png$/);
      expect(await meta(page, 'meta[property="og:image:width"]')).toBe('1200');
      expect(await meta(page, 'meta[property="og:image:height"]')).toBe('630');
      expect(await meta(page, 'meta[property="og:image:alt"]')).toBeTruthy();
      expect(card).toBe('summary_large_image');
    }

    // JSON-LD: a Person.
    const jsonLd = await page.locator('script[type="application/ld+json"]').textContent();
    expect(JSON.parse(jsonLd ?? '{}')).toMatchObject({ '@type': 'Person', name: site.name });

    if (key === 'resume') {
      // Plain HTML: the JSON-LD is its only script.
      await expect(page.locator('script:not([type="application/ld+json"])')).toHaveCount(0);
    }
    expect(problems).toEqual([]);
  });
}

test('the home page inlines its stylesheet, and the desktop and its apps never fetch it', async ({
  page,
}) => {
  const problems = watchProblems(page);
  const stylesheets: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'stylesheet') stylesheets.push(new URL(request.url()).pathname);
  });
  await page.goto('/#/desktop/projects');
  await expect(page.getByRole('dialog', { name: 'Projects' })).toBeVisible();
  await page.locator('[data-dock-app="experience"]').click();
  await expect(page.getByRole('dialog', { name: 'Experience' })).toBeVisible();

  // The hero's styles are in the page: its stylesheet link is there only, disabled, for Vite's
  // preload helper, and no request ever goes out for it.
  const entry = await page
    .locator('link[rel="stylesheet"][disabled]')
    .evaluateAll((links) => links.map((link) => new URL((link as HTMLLinkElement).href).pathname));
  expect(entry).toHaveLength(1);
  expect(stylesheets).not.toContain(entry[0]);
  // The desktop's and the apps' own stylesheets do load.
  expect(stylesheets.some((path) => /\/os-[\w-]+\.css$/.test(path))).toBe(true);
  expect(stylesheets.some((path) => /\/Projects-[\w-]+\.css$/.test(path))).toBe(true);
  await expect(page.locator('h1.hero__name')).toHaveCSS('font-weight', '600');
  expect(problems).toEqual([]);
});
