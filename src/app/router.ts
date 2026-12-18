/**
 * Hash routing for the desktop: `#/desktop` opens it and `#/desktop/<appId>` opens an app in it.
 * Anything else, including no hash, is the room. `parseHash` and `formatHash` are pure; the
 * `history` binding below is deliberately thin, and src/app/navigation.ts connects it to the state
 * machine.
 *
 * Layers: a view stacked inside a page (a project's detail over the list, on a phone) can add a
 * history entry with the same URL, marked in `history.state`, so the browser's Back closes the view
 * before it leaves the page. The router reports the layer with the route.
 */

import { type AppId, isAppId } from './apps';

export type Route = { view: 'room' } | { view: 'desktop'; app: AppId | null };

const DESKTOP_SEGMENT = 'desktop';

/**
 * Reads a `location.hash`. Matching is case-insensitive and ignores empty and extra segments.
 * An unknown app id still opens the desktop, with no app, so a mistyped link lands somewhere.
 */
export function parseHash(hash: string): Route {
  const segments = hash
    .replace(/^#/, '')
    .split('/')
    .map((segment) => segment.trim().toLowerCase())
    .filter(Boolean);
  if (segments[0] !== DESKTOP_SEGMENT) return { view: 'room' };
  const app = segments[1];
  return { view: 'desktop', app: isAppId(app) ? app : null };
}

/** The canonical hash for a route. The room has none: an empty string. */
export function formatHash(route: Route): string {
  if (route.view === 'room') return '';
  return route.app ? `#/${DESKTOP_SEGMENT}/${route.app}` : `#/${DESKTOP_SEGMENT}`;
}

export function sameRoute(a: Route, b: Route): boolean {
  return formatHash(a) === formatHash(b);
}

/** Where a layer entry keeps its depth in `history.state`. */
export const LAYER_STATE_KEY = 'lhLayer';

/** The layer an entry's `history.state` records: 0 for a plain entry. */
export function layerOf(state: unknown): number {
  const value = (state as Record<string, unknown> | null | undefined)?.[LAYER_STATE_KEY];
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0;
}

/** The window members the binding needs, so tests can pass a fake. */
export type RouterWindow = Pick<Window, 'addEventListener' | 'removeEventListener'> & {
  location: Pick<Location, 'hash' | 'pathname' | 'search'>;
  history: Pick<History, 'pushState' | 'replaceState'> & { readonly state?: unknown };
};

export interface HashRouter {
  /** The route in the address bar now. */
  current(): Route;
  /** The current history entry's layer: 0 for a page, n for the n-th view stacked on it. */
  layer(): number;
  /**
   * Puts a route in the address bar: a new history entry, or the current one replaced. It does not
   * notify subscribers, because the caller already knows. No-op when the route is already there.
   */
  navigate(route: Route, options?: { replace?: boolean }): void;
  /**
   * Adds a history entry with the current URL for a view stacked on the page, as layer `depth`.
   * Like `navigate`, it does not notify subscribers.
   */
  pushLayer(depth: number): void;
  /**
   * Called when the visitor changes the route or the layer: Back, Forward, or editing the hash.
   * Back from a layer entry reports the same route with a lower layer.
   */
  subscribe(listener: (route: Route, layer: number) => void): () => void;
  dispose(): void;
}

export function createHashRouter(win: RouterWindow = window): HashRouter {
  const listeners = new Set<(route: Route, layer: number) => void>();
  const read = (): Route => parseHash(win.location.hash);
  const layer = (): number => layerOf(win.history.state);
  const keyOf = (route: Route, depth: number): string => `${formatHash(route)}|${depth}`;
  let last = keyOf(read(), layer());

  // A hash navigation fires both popstate and hashchange; `last` turns them into one notification.
  const onLocationChange = () => {
    const route = read();
    const depth = layer();
    const key = keyOf(route, depth);
    if (key === last) return;
    last = key;
    for (const listener of listeners) listener(route, depth);
  };
  win.addEventListener('popstate', onLocationChange);
  win.addEventListener('hashchange', onLocationChange);

  return {
    current: read,
    layer,

    navigate(route, { replace = false } = {}) {
      const hash = formatHash(route);
      if (hash === formatHash(read())) {
        last = keyOf(route, layer());
        return;
      }
      last = keyOf(route, 0);
      const url = `${win.location.pathname}${win.location.search}${hash}`;
      if (replace) win.history.replaceState(null, '', url);
      else win.history.pushState(null, '', url);
    },

    pushLayer(depth) {
      const { pathname, search, hash } = win.location;
      win.history.pushState({ [LAYER_STATE_KEY]: depth }, '', `${pathname}${search}${hash}`);
      last = keyOf(read(), depth);
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    dispose() {
      listeners.clear();
      win.removeEventListener('popstate', onLocationChange);
      win.removeEventListener('hashchange', onLocationChange);
    },
  };
}
