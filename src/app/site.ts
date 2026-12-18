/**
 * Site-wide metadata. The public origin comes from the `SITE_URL` environment variable and has no
 * default: hosting is not decided yet. Without it the build skips `sitemap.xml` and every absolute
 * URL (canonical link, `og:url`, `og:image`), and says so in the build log.
 *
 *   SITE_URL=https://example.com pnpm build
 *
 * Vite exposes `SITE_URL` to this module through `envPrefix` (vite.config.ts). Node scripts, where
 * `import.meta.env` does not exist, read it with `loadEnv` and pass it to `parseSiteUrl`.
 */

export const SITE_URL_ENV = 'SITE_URL';

/**
 * Normalizes a `SITE_URL` value to an absolute http(s) URL without a trailing slash. Returns null
 * when the value is missing or blank, and throws when it is set but not a usable URL.
 */
export function parseSiteUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${SITE_URL_ENV} must be an absolute URL like https://example.com: "${value}"`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`${SITE_URL_ENV} must use https (or http locally): "${value}"`);
  }
  if (url.search || url.hash) {
    throw new Error(`${SITE_URL_ENV} must not have a query or a fragment: "${value}"`);
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/** Joins the site URL and a root-relative path: (`https://x.dev`, `/resume/`) → `https://x.dev/resume/`. */
export function absoluteUrl(siteUrl: string, path: string): string {
  return `${siteUrl}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * The social card: a render of the room with the hero's greeting and headline, made by `pnpm og`
 * (scripts/capture-og.ts) and served from public/. Pages link it only when `SITE_URL` is set,
 * since `og:image` must be an absolute URL.
 */
export const OG_IMAGE = {
  path: '/og.png',
  type: 'image/png',
  width: 1200,
  height: 630,
  alt: "“hi, i'm leo. software engineer - portfolio”, over a low-poly 3D illustration of Leonardo Horiba's room: a desk with a computer and shelves, a chair, and a window onto Rio de Janeiro.",
} as const;

export interface PageMeta {
  /** Root-relative path with a trailing slash. */
  path: string;
  title: string;
  description: string;
}

export const site = {
  name: 'Leonardo Horiba',
  /** Absolute origin (plus base path, if any) without a trailing slash, or null when unset. */
  siteUrl: parseSiteUrl(import.meta.env?.[SITE_URL_ENV]),
  pages: {
    home: {
      path: '/',
      title: 'Leonardo Horiba · Software Engineer',
      description:
        'Leonardo Horiba is a software engineer building Java backend systems and LLM agents for fintech. Explore his 3D room and open the computer to see his work.',
    },
    resume: {
      path: '/resume/',
      title: 'Resume · Leonardo Horiba, Software Engineer',
      description:
        'Resume of Leonardo Horiba, a software engineer in Rio de Janeiro working on Java and Spring Boot backends and LLM agents in fintech.',
    },
  } satisfies Record<string, PageMeta>,
};
