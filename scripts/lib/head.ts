/**
 * What the static-pages build puts in a page's `<head>`: the icon links and the social and
 * canonical tags. Pure functions, so the unit tests can check them without a build.
 */

import { absoluteUrl, type PageMeta, site } from '../../src/app/site.ts';
import type { LinkTag, MetaTag } from './html.ts';

/**
 * The favicons and the web app manifest, in public/ (`pnpm icons` renders the PNGs and writes the
 * manifest from public/favicon.svg). The PNG comes first and the SVG last: browsers that read SVG
 * icons take it, the others keep the PNG. There is no touch icon link on purpose: browsers that
 * look for one fall back to these icons. index.html carries the same links by hand.
 */
export const ICON_LINKS: readonly LinkTag[] = [
  { rel: 'icon', href: '/favicon-32.png', type: 'image/png', sizes: '32x32' },
  { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
  { rel: 'manifest', href: '/site.webmanifest' },
];

/** The favicon PNGs `pnpm icons` renders into public/: file name and size in pixels. */
export const PNG_ICONS = [
  { file: 'favicon-32.png', size: 32 },
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
] as const;

/** The pre-load background (src/styles/base.css, `--dusk-dark`) and the page's theme color. */
export const MANIFEST_COLORS = { background: '#4b372c', theme: '#5b4336' } as const;

/** public/site.webmanifest, from the site metadata (`pnpm icons` writes it). */
export function webManifest(): Record<string, unknown> {
  return {
    name: site.pages.home.title,
    short_name: site.name,
    description: site.pages.home.description,
    lang: 'en',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: MANIFEST_COLORS.background,
    theme_color: MANIFEST_COLORS.theme,
    icons: PNG_ICONS.filter(({ size }) => size >= 192).map(({ file, size }) => ({
      src: `/${file}`,
      sizes: `${size}x${size}`,
      type: 'image/png',
    })),
  };
}

/** The social card as the build found it in dist/. */
export interface OgImage {
  /** Root-relative path. */
  path: string;
  type: string;
  width: number;
  height: number;
  alt: string;
}

/**
 * The Open Graph, Twitter and canonical tags of a page. A canonical link, `og:url` and the image
 * need absolute URLs, so they come only with the site URL; without it the card is a plain summary.
 */
export function socialTags(
  page: PageMeta,
  siteUrl: string | null,
  image: OgImage | null,
): MetaTag[] {
  const large = siteUrl !== null && image !== null;
  const tags: MetaTag[] = [
    { property: 'og:type', content: 'website' },
    { property: 'og:site_name', content: site.name },
    { property: 'og:title', content: page.title },
    { property: 'og:description', content: page.description },
    { property: 'og:locale', content: 'en_US' },
    { name: 'twitter:card', content: large ? 'summary_large_image' : 'summary' },
  ];
  if (siteUrl) {
    const url = absoluteUrl(siteUrl, page.path);
    tags.unshift({ rel: 'canonical', href: url });
    tags.push({ property: 'og:url', content: url });
    if (image) {
      tags.push(
        { property: 'og:image', content: absoluteUrl(siteUrl, image.path) },
        { property: 'og:image:type', content: image.type },
        { property: 'og:image:width', content: String(image.width) },
        { property: 'og:image:height', content: String(image.height) },
        { property: 'og:image:alt', content: image.alt },
        { name: 'twitter:image:alt', content: image.alt },
      );
    }
  }
  return tags;
}
