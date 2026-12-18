/**
 * Keeps the address bar and the state machine in step. The URL says where the visitor wants to
 * be (`#/desktop[/<app>]`, or the room); the machine runs one transition at a time toward it. A
 * route that changes while a transition runs (Back during the flight in) waits for it to end, and
 * then the machine follows.
 *
 * History: opening the desktop from the room adds an entry, so Back leaves the desktop and
 * Forward opens it again. Exit reuses that entry (`history.back()`) when the room is right behind
 * it; after a deep link nothing of ours is behind it, so Exit replaces the URL instead of leaving
 * the site. App switches inside the desktop replace the entry, so they never pile up.
 *
 * Layers: on a phone, a detail view that replaces a list inside a window (a project, a company)
 * calls `pushLayer`, which adds an entry with the same URL. Back then closes the view instead of
 * leaving the desktop, and a second Back leaves. Exit and app switches first drop those entries
 * (one `back(n)`), so the room stays right behind the desktop's entry. A layer belongs to the
 * focused app: switching apps closes it.
 *
 * No DOM: the history's `back` is passed in, and tests drive a fake router.
 */

import type { AppId } from './apps';
import { type HashRouter, type Route, sameRoute } from './router';
import type { AppPhase, AppState } from './state';

const ROOM: Route = { view: 'room' };
const desktopRoute = (app: AppId | null): Route => ({ view: 'desktop', app });

/** Transitions one `follow` run may start before it gives up (a guard against loops). */
const MAX_TRANSITIONS = 4;

export interface NavigationOptions {
  state: Pick<AppState, 'phase' | 'enterOS' | 'exitOS'>;
  router: HashRouter;
  /** Goes `steps` entries back in the session history (one by default). Defaults to `history.go`. */
  back?: (steps?: number) => void;
}

export interface Navigation {
  /** Follows the URL the page loaded with: a deep link opens the desktop. */
  start(): Promise<void>;
  /** The visitor asked for the desktop ("Open computer", the 3D screen). Adds a history entry. */
  open(appId?: AppId | null): Promise<void>;
  /** The visitor asked for the room (Exit, "Exit to room", the Terminal's `exit`). */
  exit(): Promise<void>;
  /** The desktop's focused app changed: mirror it in the URL, replacing the entry. */
  activeAppChanged(appId: AppId | null): void;
  /**
   * A view inside the open desktop that Back should close before leaving the desktop. Adds a
   * history entry with the same URL; Back then calls `close`. Returns `release`, to call when the
   * view closes some other way (its own Back button, Esc, the window closing): it removes the
   * entry. Outside the open desktop it adds nothing, and `release` does nothing.
   */
  pushLayer(close: () => void): () => void;
  /** Resolves once the machine has caught up with the URL. */
  settled(): Promise<void>;
  dispose(): void;
}

/** Whether the phase is where the route wants it, with no transition running. */
export function phaseMatches(route: Route, phase: AppPhase): boolean {
  return route.view === 'desktop' ? phase === 'os' : phase === 'room' || phase === 'loading';
}

export function createNavigation(options: NavigationOptions): Navigation {
  const { state, router } = options;
  const back = options.back ?? ((steps = 1) => globalThis.history.go(-steps));

  let wanted: Route = router.current();
  /** The history entry right before the current desktop entry is the room. */
  let roomBehind = false;
  /** The last desktop route, to put back in the URL if leaving the desktop fails. */
  let lastDesktop: Route = desktopRoute(null);
  /** The app the desktop last reported as focused. */
  let activeApp: AppId | null = null;
  let following: Promise<void> | null = null;
  /** Views stacked on the desktop's entry, bottom first: layer n is `layers[n - 1]`. */
  const layers: Array<{ close: () => void }> = [];
  /**
   * Set while our own `back()` over layer entries is under way: the route the URL must show once it
   * lands, which may have changed meanwhile (an app switch).
   */
  let landing: Route | null = null;

  const setWanted = (route: Route): void => {
    wanted = route;
    if (route.view === 'desktop') lastDesktop = route;
  };

  /** Closes the views above `depth`, top first. Their history entries are gone or going. */
  const closeAbove = (depth: number): void => {
    while (layers.length > depth) layers.pop()?.close();
  };

  /** Closes every view and drops their history entries; the URL then shows `route`. */
  const collapse = (route: Route): boolean => {
    const depth = layers.length;
    if (depth === 0) return false;
    closeAbove(0);
    landing = route;
    back(depth);
    return true;
  };

  async function follow(): Promise<void> {
    for (let transitions = 0; transitions < MAX_TRANSITIONS; transitions++) {
      const target = wanted;
      const phase = state.phase.peek();
      if (phase === 'entering' || phase === 'exiting') {
        // A transition is running (started before this run): wait for it, then look again.
        await state.enterOS();
        continue;
      }
      if (target.view === 'desktop') {
        if (phase === 'os') {
          // Already open: an app in the URL that is not the focused one opens.
          if (target.app && target.app !== activeApp) await state.enterOS(target.app);
          return;
        }
        await state.enterOS(target.app);
        if (state.phase.peek() !== 'os' && wanted.view === 'desktop') {
          // The desktop could not open (its code failed to load): the URL goes back to the room.
          setWanted(ROOM);
          roomBehind = false;
          router.navigate(ROOM, { replace: true });
          return;
        }
        if (sameRoute(wanted, target)) return;
      } else {
        if (phase !== 'os') return;
        await state.exitOS();
        if (state.phase.peek() === 'os' && wanted.view === 'room') {
          // Leaving failed and the desktop stays: so does its URL.
          setWanted(lastDesktop);
          router.navigate(lastDesktop, { replace: true });
          return;
        }
      }
    }
  }

  function drive(): Promise<void> {
    if (following) return following;
    const run = follow().finally(() => {
      following = null;
      // The URL changed after the last check of this run: follow it too.
      const phase = state.phase.peek();
      if (phase !== 'entering' && phase !== 'exiting' && !phaseMatches(wanted, phase)) {
        void drive();
      }
    });
    following = run;
    return run;
  }

  const stop = router.subscribe((route, layer) => {
    if (landing) {
      // Our own Back over layer entries landed: show the route the desktop is on now.
      const target = landing;
      landing = null;
      router.navigate(target, { replace: true });
      return;
    }
    const from = wanted;
    if (route.view === 'desktop' && from.view === 'desktop' && sameRoute(route, from)) {
      // Back or Forward between entries of the same desktop page: only the layers change. Forward
      // onto an entry whose view is gone finds nothing to reopen.
      closeAbove(layer);
      return;
    }
    // Another page: the views stacked on this one go with it.
    closeAbove(0);
    setWanted(route);
    // Forward from the room, or a hash typed over the room's URL: the room is the entry behind.
    roomBehind = route.view === 'desktop' && from.view === 'room';
    void drive();
  });

  return {
    start() {
      setWanted(router.current());
      roomBehind = false;
      return drive();
    },

    open(appId = null) {
      if (wanted.view === 'desktop') {
        if (appId && wanted.app !== appId) {
          setWanted(desktopRoute(appId));
          router.navigate(wanted, { replace: true });
        }
        return drive();
      }
      setWanted(desktopRoute(appId));
      roomBehind = true;
      router.navigate(wanted);
      return drive();
    },

    exit() {
      if (wanted.view === 'room') return drive();
      const depth = layers.length;
      closeAbove(0);
      setWanted(ROOM);
      if (roomBehind) {
        roomBehind = false;
        // Past the layer entries to the room. The popstate that follows reports the room again,
        // which changes nothing.
        back(depth + 1);
      } else if (depth > 0) {
        // A deep link: drop the layer entries, then replace the desktop's entry with the room.
        landing = ROOM;
        back(depth);
      } else {
        router.navigate(ROOM, { replace: true });
      }
      return drive();
    },

    activeAppChanged(appId) {
      const changed = appId !== activeApp;
      activeApp = appId;
      if (wanted.view !== 'desktop') return;
      const phase = state.phase.peek();
      // While the desktop mounts and before it shows, "no app" is not news.
      if (phase !== 'os' && (phase !== 'entering' || appId === null)) return;
      if (wanted.app === appId) return;
      setWanted(desktopRoute(appId));
      if (landing) {
        landing = wanted;
        return;
      }
      // The views stacked on the last app close with it.
      if (changed && collapse(wanted)) return;
      router.navigate(wanted, { replace: true });
    },

    pushLayer(close) {
      if (wanted.view !== 'desktop' || state.phase.peek() !== 'os' || landing) return () => {};
      const layer = { close };
      layers.push(layer);
      router.pushLayer(layers.length);
      return () => {
        const index = layers.indexOf(layer);
        // Already closed by Back, Exit or an app switch.
        if (index < 0) return;
        layers.splice(index, 1);
        // Only the top view can close by itself (the one on screen): drop its entry.
        if (index === layers.length) {
          landing = wanted;
          back(1);
        }
      };
    },

    settled() {
      return following ?? Promise.resolve();
    },

    dispose() {
      stop();
    },
  };
}
