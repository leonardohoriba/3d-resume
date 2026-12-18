import { describe, expect, it, vi } from 'vitest';
import type { AppId } from '../../src/app/apps.ts';
import { createNavigation, phaseMatches } from '../../src/app/navigation.ts';
import { createHashRouter, layerOf, type RouterWindow } from '../../src/app/router.ts';
import { createAppState, type TransitionHandlers } from '../../src/app/state.ts';

/**
 * A session history with hash entries and their states, enough for the router: push, replace,
 * Back and Forward (which fire popstate, and hashchange when the hash changes, a task later, as
 * browsers do).
 */
function fakeHistory(initialHash = '') {
  const events = new EventTarget();
  const entries: Array<{ hash: string; state: unknown }> = [{ hash: initialHash, state: null }];
  let index = 0;
  const location = { hash: initialHash, pathname: '/', search: '' };
  const hashOf = (url: string | URL | null | undefined) => {
    const text = String(url ?? '');
    const at = text.indexOf('#');
    return at < 0 ? '' : text.slice(at);
  };
  const go = (step: number) => {
    const next = index + step;
    if (next < 0 || next >= entries.length) return;
    index = next;
    setTimeout(() => {
      const before = location.hash;
      location.hash = entries[index]?.hash ?? '';
      history.state = entries[index]?.state ?? null;
      events.dispatchEvent(new Event('popstate'));
      if (location.hash !== before) events.dispatchEvent(new Event('hashchange'));
    }, 0);
  };
  const history = {
    state: null as unknown,
    pushState: vi.fn((state: unknown, _title: string, url?: string | URL | null) => {
      entries.splice(index + 1);
      entries.push({ hash: hashOf(url), state });
      index = entries.length - 1;
      location.hash = hashOf(url);
      history.state = state;
    }),
    replaceState: vi.fn((state: unknown, _title: string, url?: string | URL | null) => {
      entries[index] = { hash: hashOf(url), state };
      location.hash = hashOf(url);
      history.state = state;
    }),
  };
  const win = Object.assign(events, { location, history }) as unknown as RouterWindow;
  return {
    win,
    history,
    location,
    back: vi.fn((steps = 1) => go(-steps)),
    forward: () => go(1),
    /** The entries' hashes. */
    entries: () => entries.map((entry) => entry.hash),
    /** The entries' layers (0 for a plain entry). */
    layers: () => entries.map((entry) => layerOf(entry.state)),
    index: () => index,
  };
}

/** A tick for the fake history's events, then the transitions they start. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

function setup(hash = '', handlers: Partial<TransitionHandlers> = {}) {
  const session = fakeHistory(hash);
  const router = createHashRouter(session.win);
  const state = createAppState();
  state.setRoomStatus('ready');
  const opened: AppId[] = [];
  const calls = {
    enter: vi.fn<TransitionHandlers['enter']>(handlers.enter ?? (() => Promise.resolve())),
    exit: vi.fn<TransitionHandlers['exit']>(handlers.exit ?? (() => Promise.resolve())),
    open: vi.fn((appId: AppId) => {
      opened.push(appId);
    }),
  };
  state.registerTransitionHandlers(calls);
  const navigation = createNavigation({ state, router, back: session.back });
  return { session, router, state, calls, navigation, opened };
}

describe('phaseMatches', () => {
  it('matches the desktop route only to the open desktop, and the room to the room views', () => {
    expect(phaseMatches({ view: 'desktop', app: null }, 'os')).toBe(true);
    expect(phaseMatches({ view: 'desktop', app: null }, 'entering')).toBe(false);
    expect(phaseMatches({ view: 'room' }, 'room')).toBe(true);
    expect(phaseMatches({ view: 'room' }, 'loading')).toBe(true);
    expect(phaseMatches({ view: 'room' }, 'exiting')).toBe(false);
  });
});

describe('navigation', () => {
  it('opening adds a history entry, and Exit goes back to it', async () => {
    const { session, state, navigation, calls } = setup();
    await navigation.start();
    expect(state.phase.value).toBe('room');

    await navigation.open();
    expect(state.phase.value).toBe('os');
    expect(calls.enter).toHaveBeenCalledWith(null);
    expect(session.entries()).toEqual(['', '#/desktop']);

    await navigation.exit();
    expect(state.phase.value).toBe('room');
    expect(session.back).toHaveBeenCalledTimes(1);
    await flush();
    expect(session.location.hash).toBe('');
    expect(session.index()).toBe(0);
    // The popstate that Back fires reports the room again: no second exit.
    expect(calls.exit).toHaveBeenCalledTimes(1);
  });

  it('the browser Back leaves the desktop and Forward opens it again', async () => {
    const { session, state, navigation, calls } = setup();
    await navigation.start();
    await navigation.open();
    navigation.activeAppChanged('projects');
    expect(session.entries()).toEqual(['', '#/desktop/projects']);

    session.back();
    await flush();
    await navigation.settled();
    expect(state.phase.value).toBe('room');
    expect(calls.exit).toHaveBeenCalledTimes(1);

    session.forward();
    await flush();
    await navigation.settled();
    expect(state.phase.value).toBe('os');
    expect(calls.enter).toHaveBeenLastCalledWith('projects');

    // After Forward the room is still behind: Exit goes back rather than replacing.
    await navigation.exit();
    expect(session.back).toHaveBeenCalledTimes(2);
  });

  it('a deep link opens the app, and Exit replaces the URL instead of leaving the site', async () => {
    const { session, state, navigation, calls } = setup('#/desktop/projects');
    await navigation.start();
    expect(state.phase.value).toBe('os');
    expect(calls.enter).toHaveBeenCalledWith('projects');

    await navigation.exit();
    expect(state.phase.value).toBe('room');
    expect(session.back).not.toHaveBeenCalled();
    expect(session.entries()).toEqual(['']);
  });

  it('a deep link opens the desktop while the room is still loading, and exits to the loader', async () => {
    const session = fakeHistory('#/desktop');
    const router = createHashRouter(session.win);
    const state = createAppState();
    state.registerTransitionHandlers({ enter: () => {}, exit: () => {} });
    const navigation = createNavigation({ state, router, back: session.back });
    await navigation.start();
    expect(state.phase.value).toBe('os');
    await navigation.exit();
    expect(state.phase.value).toBe('loading');
    state.setRoomStatus('ready');
    expect(state.phase.value).toBe('room');
  });

  it('mirrors the focused app with replaced entries, never while the desktop mounts', async () => {
    const { session, navigation, state } = setup();
    let release: () => void = () => {};
    state.registerTransitionHandlers({
      enter: () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      exit: () => {},
    });
    const opening = navigation.open('about');
    expect(state.phase.value).toBe('entering');
    // The desktop mounts with no window focused: that must not drop the app from the URL.
    navigation.activeAppChanged(null);
    expect(session.location.hash).toBe('#/desktop/about');
    release();
    await opening;

    navigation.activeAppChanged('skills');
    navigation.activeAppChanged('contact');
    expect(session.entries()).toEqual(['', '#/desktop/contact']);
    navigation.activeAppChanged(null);
    expect(session.location.hash).toBe('#/desktop');
    expect(session.history.pushState).toHaveBeenCalledTimes(1);
  });

  it('a hash naming another app while the desktop is open opens that app', async () => {
    const { session, navigation, opened, calls } = setup();
    await navigation.open();
    session.win.history.pushState(null, '', '/#/desktop/resume');
    (session.win as unknown as EventTarget).dispatchEvent(new Event('hashchange'));
    await flush();
    await navigation.settled();
    expect(opened).toEqual(['resume']);
    expect(calls.enter).toHaveBeenCalledTimes(1);
  });

  it('Back during the flight in lets the flight finish, then leaves', async () => {
    const { session, navigation, state, calls } = setup();
    let release: () => void = () => {};
    state.registerTransitionHandlers({
      enter: () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      exit: calls.exit,
    });
    void navigation.open();
    expect(state.phase.value).toBe('entering');
    session.back();
    await flush();
    expect(state.phase.value).toBe('entering');
    release();
    await flush();
    await navigation.settled();
    expect(calls.exit).toHaveBeenCalledTimes(1);
    expect(state.phase.value).toBe('room');
    expect(session.location.hash).toBe('');
  });

  it('when the desktop cannot open, the URL goes back to the room', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { session, navigation, state } = setup('', {
      enter: () => Promise.reject(new Error('offline')),
    });
    await navigation.open('skills');
    await navigation.settled();
    expect(state.phase.value).toBe('room');
    expect(session.location.hash).toBe('');
    expect(error).toHaveBeenCalled();
    // A later try works again.
    state.registerTransitionHandlers({ enter: () => {}, exit: () => {} });
    await navigation.open('skills');
    expect(state.phase.value).toBe('os');
    expect(session.location.hash).toBe('#/desktop/skills');
    error.mockRestore();
  });

  it('opening twice adds one entry; opening with an app while open switches to it', async () => {
    const { session, navigation, opened } = setup();
    await Promise.all([navigation.open(), navigation.open()]);
    expect(session.history.pushState).toHaveBeenCalledTimes(1);
    await navigation.open('contact');
    expect(opened).toEqual(['contact']);
    expect(session.location.hash).toBe('#/desktop/contact');
  });
});

describe('navigation layers (detail views on a phone)', () => {
  /** The desktop open on Projects from the room, as a visitor gets there. */
  async function openProjects(hash = '') {
    const context = setup(hash);
    await context.navigation.start();
    if (hash === '') await context.navigation.open();
    context.navigation.activeAppChanged('projects');
    return context;
  }

  it('Back closes the detail first, then a second Back leaves the desktop', async () => {
    const { session, navigation, state, calls } = await openProjects();
    const close = vi.fn();
    navigation.pushLayer(close);
    expect(session.entries()).toEqual(['', '#/desktop/projects', '#/desktop/projects']);
    expect(session.layers()).toEqual([0, 0, 1]);

    session.back();
    await flush();
    await navigation.settled();
    expect(close).toHaveBeenCalledTimes(1);
    expect(state.phase.value).toBe('os');
    expect(calls.exit).not.toHaveBeenCalled();

    session.back();
    await flush();
    await navigation.settled();
    expect(state.phase.value).toBe('room');
    expect(session.location.hash).toBe('');
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("the view's own Back drops its entry, so Exit still goes back to the room", async () => {
    const { session, navigation, state } = await openProjects();
    const close = vi.fn();
    const release = navigation.pushLayer(close);
    release();
    expect(session.back).toHaveBeenLastCalledWith(1);
    await flush();
    expect(session.index()).toBe(1);
    expect(session.location.hash).toBe('#/desktop/projects');
    expect(close).not.toHaveBeenCalled();
    // A second release is a no-op.
    release();
    expect(session.back).toHaveBeenCalledTimes(1);

    await navigation.exit();
    expect(session.back).toHaveBeenLastCalledWith(1);
    await flush();
    expect(state.phase.value).toBe('room');
    expect(session.index()).toBe(0);
  });

  it('Exit from a detail closes it and goes back past its entry to the room', async () => {
    const { session, navigation, state, calls } = await openProjects();
    const close = vi.fn();
    const release = navigation.pushLayer(close);
    await navigation.exit();
    expect(close).toHaveBeenCalledTimes(1);
    expect(session.back).toHaveBeenLastCalledWith(2);
    await flush();
    await navigation.settled();
    expect(state.phase.value).toBe('room');
    expect(session.index()).toBe(0);
    expect(session.location.hash).toBe('');
    expect(calls.exit).toHaveBeenCalledTimes(1);
    // The view unmounting afterwards changes nothing.
    release();
    expect(session.back).toHaveBeenCalledTimes(1);
  });

  it('after a deep link, Exit drops the detail entry and replaces the desktop entry with the room', async () => {
    const { session, navigation, state } = await openProjects('#/desktop/projects');
    navigation.pushLayer(() => {});
    await navigation.exit();
    expect(session.back).toHaveBeenLastCalledWith(1);
    await flush();
    await navigation.settled();
    expect(state.phase.value).toBe('room');
    expect(session.index()).toBe(0);
    expect(session.location.hash).toBe('');
  });

  it('switching apps closes the detail and drops its entry before mirroring the new app', async () => {
    const { session, navigation, state } = await openProjects();
    const close = vi.fn();
    navigation.pushLayer(close);
    navigation.activeAppChanged('skills');
    expect(close).toHaveBeenCalledTimes(1);
    expect(session.back).toHaveBeenLastCalledWith(1);
    // The app changes again before the Back lands: the URL still ends on the newest.
    navigation.activeAppChanged('contact');
    await flush();
    expect(session.index()).toBe(1);
    expect(session.location.hash).toBe('#/desktop/contact');
    expect(session.layers()[1]).toBe(0);
    expect(state.phase.value).toBe('os');
  });

  it('Forward onto the entry of a closed detail changes nothing', async () => {
    const { session, navigation, state } = await openProjects();
    const close = vi.fn();
    navigation.pushLayer(close);
    session.back();
    await flush();
    session.forward();
    await flush();
    await navigation.settled();
    expect(close).toHaveBeenCalledTimes(1);
    expect(state.phase.value).toBe('os');
    expect(session.location.hash).toBe('#/desktop/projects');
  });

  it('adds nothing outside the open desktop', async () => {
    const { session, navigation } = setup();
    await navigation.start();
    const release = navigation.pushLayer(() => {});
    expect(session.history.pushState).not.toHaveBeenCalled();
    release();
    expect(session.back).not.toHaveBeenCalled();
  });

  it('the browser leaving the desktop from a detail closes it', async () => {
    const { session, navigation, state } = await openProjects();
    const close = vi.fn();
    navigation.pushLayer(close);
    // Two steps back at once (a long press on Back): the room.
    session.back(2);
    await flush();
    await navigation.settled();
    expect(close).toHaveBeenCalledTimes(1);
    expect(state.phase.value).toBe('room');
  });
});
