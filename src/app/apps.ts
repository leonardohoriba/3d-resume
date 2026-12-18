/**
 * The desktop's apps, in dock order. Ids appear in URLs (`#/desktop/<id>`), so they are stable,
 * lowercase and URL-safe. Labels live in `src/content/ui-strings.ts`.
 */
export const APP_IDS = [
  'about',
  'experience',
  'projects',
  'skills',
  'resume',
  'contact',
  'terminal',
] as const;

export type AppId = (typeof APP_IDS)[number];

/** The app the desktop opens on a first visit. */
export const DEFAULT_APP: AppId = 'about';

export function isAppId(value: unknown): value is AppId {
  return typeof value === 'string' && (APP_IDS as readonly string[]).includes(value);
}
