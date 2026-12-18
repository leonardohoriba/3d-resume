/**
 * The pages' heads: the social and canonical tags (scripts/lib/head.ts), the icons and the
 * manifest in public/, the social card, the image header reader and the metric-matched font
 * fallbacks.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ICON_LINKS,
  MANIFEST_COLORS,
  type OgImage,
  PNG_ICONS,
  socialTags,
  webManifest,
} from '../../scripts/lib/head.ts';
import { fontFacesOf, inlineStylesheet, type MetaTag, renderTag } from '../../scripts/lib/html.ts';
import { imageInfo } from '../../scripts/lib/image-size.ts';
import { OG_IMAGE, site } from '../../src/app/site.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const read = (path: string) => readFileSync(resolve(ROOT, path));
const text = (path: string) => readFileSync(resolve(ROOT, path), 'utf8');

const IMAGE: OgImage = { ...OG_IMAGE };

/** The value of a tag in a list, by its name, property or rel. */
function tagValue(tags: MetaTag[], key: string): string | undefined {
  for (const tag of tags) {
    if ('rel' in tag && tag.rel === key) return tag.href;
    if ('name' in tag && tag.name === key) return tag.content;
    if ('property' in tag && tag.property === key) return tag.content;
  }
  return undefined;
}

describe('socialTags', () => {
  it('without the site URL: no canonical link, no absolute URL, no image, a summary card', () => {
    const tags = socialTags(site.pages.home, null, IMAGE);
    expect(tagValue(tags, 'og:title')).toBe(site.pages.home.title);
    expect(tagValue(tags, 'og:description')).toBe(site.pages.home.description);
    expect(tagValue(tags, 'twitter:card')).toBe('summary');
    for (const key of ['canonical', 'og:url', 'og:image', 'og:image:width', 'og:image:alt']) {
      expect(tagValue(tags, key), key).toBeUndefined();
    }
  });

  it('with the site URL and the card: canonical, og:url and the image with its size and alt', () => {
    const tags = socialTags(site.pages.resume, 'https://example.com', IMAGE);
    expect(tagValue(tags, 'canonical')).toBe('https://example.com/resume/');
    expect(tagValue(tags, 'og:url')).toBe('https://example.com/resume/');
    expect(tagValue(tags, 'og:image')).toBe('https://example.com/og.png');
    expect(tagValue(tags, 'og:image:type')).toBe('image/png');
    expect(tagValue(tags, 'og:image:width')).toBe('1200');
    expect(tagValue(tags, 'og:image:height')).toBe('630');
    expect(tagValue(tags, 'og:image:alt')).toBe(OG_IMAGE.alt);
    expect(tagValue(tags, 'twitter:image:alt')).toBe(OG_IMAGE.alt);
    expect(tagValue(tags, 'twitter:card')).toBe('summary_large_image');
  });

  it('with the site URL but no card: absolute URLs, a summary card and no image', () => {
    const tags = socialTags(site.pages.home, 'https://example.com', null);
    expect(tagValue(tags, 'canonical')).toBe('https://example.com/');
    expect(tagValue(tags, 'twitter:card')).toBe('summary');
    expect(tagValue(tags, 'og:image')).toBeUndefined();
  });

  it('renders icon links with their type and sizes', () => {
    expect(renderTag({ rel: 'icon', href: '/a.png', type: 'image/png', sizes: '32x32' })).toBe(
      '<link rel="icon" href="/a.png" type="image/png" sizes="32x32" />',
    );
    expect(renderTag({ rel: 'canonical', href: 'https://x.dev/?a&b' })).toBe(
      '<link rel="canonical" href="https://x.dev/?a&amp;b" />',
    );
  });
});

describe('index.html head', () => {
  const doc = new DOMParser().parseFromString(text('index.html'), 'text/html');

  it('links the same icons and manifest as /resume/, and no touch icon', () => {
    const links = [...doc.querySelectorAll('link[rel="icon"], link[rel="manifest"]')].map(
      (link) => ({
        rel: link.getAttribute('rel'),
        href: link.getAttribute('href'),
        type: link.getAttribute('type') ?? undefined,
        sizes: link.getAttribute('sizes') ?? undefined,
      }),
    );
    expect(links).toEqual(ICON_LINKS.map((link) => ({ ...link })));
    expect(doc.querySelector('link[rel$="touch-icon"]')).toBeNull();
  });

  it('declares a theme color that matches the manifest', () => {
    expect(doc.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      MANIFEST_COLORS.theme,
    );
  });
});

describe('icons and manifest in public/', () => {
  it('has the SVG favicon: the monogram drawn as paths, so it needs no font', () => {
    const svg = text('public/favicon.svg');
    expect(svg).toContain('viewBox="0 0 64 64"');
    expect(svg).not.toMatch(/<text\b/);
  });

  it.each(PNG_ICONS)('has $file at $size px', ({ file, size }) => {
    expect(imageInfo(read(`public/${file}`))).toEqual({
      type: 'image/png',
      width: size,
      height: size,
    });
  });

  it('has the manifest `pnpm icons` writes from the site metadata', () => {
    const manifest = JSON.parse(text('public/site.webmanifest')) as Record<string, unknown>;
    expect(manifest).toEqual(webManifest());
    const icons = manifest.icons as Array<{ sizes: string }>;
    expect(icons.map((icon) => icon.sizes)).toEqual(['192x192', '512x512']);
  });
});

describe('the social card', () => {
  it('is in public/ with the type and size OG_IMAGE declares, under 200 KB', () => {
    const bytes = read(`public${OG_IMAGE.path}`);
    expect(imageInfo(bytes)).toEqual({
      type: OG_IMAGE.type,
      width: OG_IMAGE.width,
      height: OG_IMAGE.height,
    });
    expect(bytes.length).toBeLessThanOrEqual(200 * 1024);
    expect(OG_IMAGE.alt.length).toBeGreaterThan(20);
  });
});

describe('imageInfo', () => {
  it('reads a JPEG start-of-frame', () => {
    // SOI, an APP0 segment of 4 bytes, then SOF0: length, precision, height 630, width 1200.
    const jpeg = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x76,
      0x04, 0xb0, 0x03,
    ]);
    expect(imageInfo(jpeg)).toEqual({ type: 'image/jpeg', width: 1200, height: 630 });
  });

  it('reads WebP headers (extended and lossless)', () => {
    const riff = (chunk: string, body: number[]) =>
      Uint8Array.from([
        ...'RIFF'.split('').map((c) => c.charCodeAt(0)),
        0,
        0,
        0,
        0,
        ...'WEBP'.split('').map((c) => c.charCodeAt(0)),
        ...chunk.split('').map((c) => c.charCodeAt(0)),
        ...body,
      ]);
    // VP8X: chunk size (4), flags (4), then width - 1 and height - 1 in 24 bits each.
    const extended = riff('VP8X', [10, 0, 0, 0, 0, 0, 0, 0, 0xaf, 0x04, 0x00, 0x75, 0x02, 0x00]);
    expect(imageInfo(extended)).toEqual({ type: 'image/webp', width: 1200, height: 630 });
    // VP8L: chunk size (4), the 0x2f signature, then 14 bits of width - 1 and 14 of height - 1.
    const bits = (1199 | (629 << 14)) >>> 0;
    const lossless = riff('VP8L', [
      0,
      0,
      0,
      0,
      0x2f,
      bits & 0xff,
      (bits >> 8) & 0xff,
      (bits >> 16) & 0xff,
      (bits >> 24) & 0xff,
    ]);
    expect(imageInfo(lossless)).toEqual({ type: 'image/webp', width: 1200, height: 630 });
  });

  it('returns null for anything else', () => {
    expect(imageInfo(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe(
      null,
    );
  });
});

describe('font fallbacks', () => {
  const css = text('src/styles/font-fallbacks.css');

  it.each(['Nunito Fallback', 'Inter Fallback'])(
    '%s overrides every metric, from local Arial or a clone',
    (family) => {
      const rules = fontFacesOf(css, family);
      expect(rules.length).toBeGreaterThan(0);
      for (const rule of rules) {
        for (const descriptor of [
          'size-adjust',
          'ascent-override',
          'descent-override',
          'line-gap-override',
          'font-weight',
        ]) {
          expect(rule, `${family}: ${descriptor}`).toMatch(new RegExp(`${descriptor}\\s*:`));
        }
        expect(rule).toMatch(/local\("Arial( Bold)?"\)/);
        expect(rule).toMatch(/local\("Liberation Sans( Bold)?"\)/);
        expect(rule).not.toMatch(/url\(/);
      }
    },
  );

  it('sits in every stack between the web font and Arial', () => {
    for (const [file, family] of [
      ['src/styles/base.css', 'Nunito'],
      ['src/styles/base.css', 'Inter'],
      ['src/os/styles/tokens.css', 'Nunito'],
      ['src/os/styles/tokens.css', 'Inter'],
      ['src/pages/resume-page.css', 'Inter'],
    ] as const) {
      expect(text(file), `${file}: ${family}`).toContain(
        `"${family} Variable", "${family}", "${family} Fallback", Arial, sans-serif`,
      );
    }
  });
});

describe('inlineStylesheet', () => {
  const page = [
    '<head>',
    '    <script type="module" crossorigin src="/assets/index-a.js"></script>',
    '    <link rel="stylesheet" crossorigin href="/assets/index-b.css">',
    '  </head>',
  ].join('\n');

  it('inlines the stylesheet and keeps its link, disabled, for the preload helper', () => {
    const once = inlineStylesheet(page, '/assets/index-b.css', () => 'body{color:red}\n');
    expect(once).toContain(
      [
        '    <!-- static-pages:css -->',
        '    <style>body{color:red}</style>',
        '    <link rel="stylesheet" crossorigin href="/assets/index-b.css" disabled>',
        '    <!-- /static-pages:css -->',
      ].join('\n'),
    );
    // A second run finds only the disabled link: nothing changes, nothing is read.
    expect(
      inlineStylesheet(once, '/assets/index-b.css', () => {
        throw new Error('read again');
      }),
    ).toBe(once);
  });

  it('leaves other stylesheets alone and refuses CSS that would close the element', () => {
    expect(inlineStylesheet(page, '/assets/other.css', () => '')).toBe(page);
    expect(() => inlineStylesheet(page, '/assets/index-b.css', () => 'a{}</style>')).toThrow(
      /cannot be inlined/,
    );
  });
});
