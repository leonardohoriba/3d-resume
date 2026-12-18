/**
 * Remembers whether this browser has opened the desktop before, so the About window opens on its
 * own only the first time. Storage can be missing or throw (private mode, blocked cookies); then
 * every visit counts as the first, which is harmless.
 */

export const DESKTOP_VISITED_KEY = 'lh-site:desktop-visited:v1';

export type VisitStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function defaultVisitStorage(): VisitStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function isFirstVisit(storage: VisitStorage | null): boolean {
  if (!storage) return true;
  try {
    return storage.getItem(DESKTOP_VISITED_KEY) === null;
  } catch {
    return true;
  }
}

export function markVisited(storage: VisitStorage | null): void {
  try {
    storage?.setItem(DESKTOP_VISITED_KEY, '1');
  } catch {
    // Blocked or full storage: the About window opens again next time.
  }
}
