import { describe, expect, it, vi } from 'vitest';
import { APP_IDS } from '../../src/app/apps.ts';
import {
  createHashRouter,
  formatHash,
  LAYER_STATE_KEY,
  layerOf,
  parseHash,
  type Route,
  type RouterWindow,
} from '../../src/app/router.ts';

describe('parseHash', () => {
  it.each(['', '#', '#/', '#//', '   '])('reads %j as the room', (hash) => {
    expect(parseHash(hash)).toEqual({ view: 'room' });
  });

  it.each(['#/projects', '#about', '#/resume', '#/room', '#/desktops'])(
    'reads %j, which is not a desktop route, as the room',
    (hash) => {
      expect(parseHash(hash)).toEqual({ view: 'room' });
    },
  );

  it.each([
    ['#/desktop', null],
    ['#/desktop/', null],
    ['#desktop', null],
    ['#/desktop/projects', 'projects'],
    ['#/Desktop/Projects', 'projects'],
    ['#desktop/skills', 'skills'],
    ['#/desktop//contact/', 'contact'],
    ['#/desktop/resume/extra/segments', 'resume'],
  ] as const)('reads %j as the desktop with app %j', (hash, app) => {
    expect(parseHash(hash)).toEqual({ view: 'desktop', app });
  });

  it.each(['#/desktop/unknown', '#/desktop/__proto__', '#/desktop/constructor', '#/desktop/%20'])(
    'opens the desktop without an app for the unknown id in %j',
    (hash) => {
      expect(parseHash(hash)).toEqual({ view: 'desktop', app: null });
    },
  );
});

describe('formatHash', () => {
  it('formats canonical hashes', () => {
    expect(formatHash({ view: 'room' })).toBe('');
    expect(formatHash({ view: 'desktop', app: null })).toBe('#/desktop');
    expect(formatHash({ view: 'desktop', app: 'experience' })).toBe('#/desktop/experience');
  });

  it('round-trips every route through parseHash', () => {
    const routes: Route[] = [
      { view: 'room' },
      { view: 'desktop', app: null },
      ...APP_IDS.map((app): Route => ({ view: 'desktop', app })),
    ];
    for (const route of routes) expect(parseHash(formatHash(route))).toEqual(route);
  });
});

/** A window stand-in whose history updates `location.hash` like a browser's does. */
function fakeWindow(initialHash = '') {
  const events = new EventTarget();
  const location = { hash: initialHash, pathname: '/', search: '' };
  const setUrl = (url: string | URL | null | undefined) => {
    const hashIndex = String(url).indexOf('#');
    location.hash = hashIndex === -1 ? '' : String(url).slice(hashIndex);
  };
  const history = {
    state: null as unknown,
    pushState: vi.fn((state: unknown, _title: string, url?: string | URL | null) => {
      history.state = state;
      setUrl(url);
    }),
    replaceState: vi.fn((state: unknown, _title: string, url?: string | URL | null) => {
      history.state = state;
      setUrl(url);
    }),
  };
  const win = Object.assign(events, { location, history }) as unknown as RouterWindow;
  /** Simulates the visitor editing the hash or pressing Back: the browser fires both events. */
  const visit = (hash: string, state: unknown = null) => {
    location.hash = hash;
    history.state = state;
    events.dispatchEvent(new Event('popstate'));
    events.dispatchEvent(new Event('hashchange'));
  };
  /** Back or Forward between two entries with the same URL: only popstate fires. */
  const traverse = (state: unknown) => {
    history.state = state;
    events.dispatchEvent(new Event('popstate'));
  };
  return { win, history, location, visit, traverse };
}

describe('layerOf', () => {
  it('reads the layer from history.state, and 0 from anything else', () => {
    expect(layerOf({ [LAYER_STATE_KEY]: 2 })).toBe(2);
    expect(layerOf(null)).toBe(0);
    expect(layerOf(undefined)).toBe(0);
    expect(layerOf('lhLayer')).toBe(0);
    expect(layerOf({ [LAYER_STATE_KEY]: -1 })).toBe(0);
    expect(layerOf({ [LAYER_STATE_KEY]: 1.5 })).toBe(0);
    expect(layerOf({ other: 3 })).toBe(0);
  });
});

describe('createHashRouter', () => {
  it('reads the current route', () => {
    const { win } = fakeWindow('#/desktop/skills');
    expect(createHashRouter(win).current()).toEqual({ view: 'desktop', app: 'skills' });
  });

  it('pushes canonical URLs, replaces on request and skips the route already shown', () => {
    const { win, history, location } = fakeWindow();
    const router = createHashRouter(win);

    router.navigate({ view: 'desktop', app: 'projects' });
    expect(history.pushState).toHaveBeenLastCalledWith(null, '', '/#/desktop/projects');
    expect(location.hash).toBe('#/desktop/projects');

    router.navigate({ view: 'desktop', app: 'projects' });
    expect(history.pushState).toHaveBeenCalledTimes(1);

    router.navigate({ view: 'desktop', app: 'about' }, { replace: true });
    expect(history.replaceState).toHaveBeenLastCalledWith(null, '', '/#/desktop/about');

    router.navigate({ view: 'room' });
    expect(history.pushState).toHaveBeenLastCalledWith(null, '', '/');
    expect(location.hash).toBe('');
  });

  it('notifies once per change made by the visitor, not for its own navigation', () => {
    const { win, visit } = fakeWindow();
    const router = createHashRouter(win);
    const listener = vi.fn();
    router.subscribe(listener);

    router.navigate({ view: 'desktop', app: null });
    expect(listener).not.toHaveBeenCalled();

    visit('#/desktop/contact');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenLastCalledWith({ view: 'desktop', app: 'contact' }, 0);

    visit('#/DESKTOP/contact/');
    expect(listener).toHaveBeenCalledTimes(1);

    visit('');
    expect(listener).toHaveBeenLastCalledWith({ view: 'room' }, 0);
  });

  it('pushes a layer entry with the same URL, and reports Back and Forward across it', () => {
    const { win, history, location, traverse } = fakeWindow('#/desktop/projects');
    const router = createHashRouter(win);
    const listener = vi.fn();
    router.subscribe(listener);

    router.pushLayer(1);
    expect(history.pushState).toHaveBeenLastCalledWith(
      { [LAYER_STATE_KEY]: 1 },
      '',
      '/#/desktop/projects',
    );
    expect(location.hash).toBe('#/desktop/projects');
    expect(router.layer()).toBe(1);
    // Its own push is no news.
    expect(listener).not.toHaveBeenCalled();

    traverse(null);
    expect(listener).toHaveBeenLastCalledWith({ view: 'desktop', app: 'projects' }, 0);
    traverse({ [LAYER_STATE_KEY]: 1 });
    expect(listener).toHaveBeenLastCalledWith({ view: 'desktop', app: 'projects' }, 1);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('a replace on a layer entry keeps the layer when the URL is already there', () => {
    const { win, history } = fakeWindow('#/desktop/projects');
    const router = createHashRouter(win);
    router.pushLayer(1);
    router.navigate({ view: 'desktop', app: 'projects' }, { replace: true });
    expect(history.replaceState).not.toHaveBeenCalled();
    expect(router.layer()).toBe(1);
    router.navigate({ view: 'desktop', app: 'skills' }, { replace: true });
    expect(router.layer()).toBe(0);
  });

  it('stops notifying after unsubscribe and dispose', () => {
    const { win, visit } = fakeWindow();
    const router = createHashRouter(win);
    const kept = vi.fn();
    const removed = vi.fn();
    router.subscribe(kept);
    router.subscribe(removed)();
    visit('#/desktop');
    expect(removed).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);

    router.dispose();
    visit('#/desktop/about');
    expect(kept).toHaveBeenCalledTimes(1);
  });
});
