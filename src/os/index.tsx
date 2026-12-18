/**
 * The desktop: a fullscreen DOM overlay (no iframe) with a menu bar, a dock, windows and apps.
 * This module is the desktop chunk's entry; the page imports it on demand.
 *
 *   const { mountOS } = await import('./os');
 *   const os = mountOS(document.getElementById('os-root'), { onExit: () => appState.exitOS() });
 *   await os.show('projects');   // fades in; resolves when fully visible
 *   await os.hide();             // fades out; resolves when gone
 *
 * The overlay mounts hidden. `show` and `hide` fade it over OS_TRANSITION_MS, with the menu bar
 * sliding down and the dock rising (only the fade under reduced motion).
 */

import './styles/tokens.css';
import './styles/glass.css';
import './styles/desktop.css';
import './styles/menubar.css';
import './styles/dock.css';
import './styles/window.css';
import './styles/apps.css';

import { computed, effect, signal } from '@preact/signals-core';
import { render } from 'preact';
import { type AppId, DEFAULT_APP } from '../app/apps';
import { settings as appSettings, type Settings } from '../app/settings';
import { APPS, preloadApp } from './apps/registry';
import { OSContext, type OSContextValue } from './context';
import { Desktop } from './Desktop';
import { defaultVisitStorage, isFirstVisit, markVisited, type VisitStorage } from './firstVisit';
import { focusSoon } from './util';
import { createViewport } from './viewport';
import { type Desk, DOCK_RESERVE, MENU_BAR_HEIGHT, MIN_SIZE } from './wm/geometry';
import { createWindowManager } from './wm/store';

export type { AppProps } from './apps/types';
export { useOS } from './context';

/** Length of the show and hide fades. Matches `--os-fade` in styles/tokens.css. */
export const OS_TRANSITION_MS = 250;

export interface OSOptions {
  /** The "Exit" button and "Exit to room" call this. The page then runs the way back. */
  onExit(): void;
  /** Solid surfaces instead of glass, and a 1x wallpaper: for the low quality tier. */
  lowQuality?: boolean;
  /**
   * Called with the focused window's app whenever it changes (null when no window is focused),
   * so the page can mirror it in the URL (`#/desktop/<app>`).
   */
  onActiveAppChange?(appId: AppId | null): void;
  /**
   * Adds a history entry that the browser's Back closes before it leaves the desktop: apps call it
   * (through `useOS().pushLayer`) when a detail view replaces a list in the compact layout. Returns
   * the function that removes the entry when the view closes some other way. Without it, Back
   * leaves the desktop from any view.
   */
  pushLayer?(close: () => void): () => void;
  /** Theme and sound settings. Defaults to the app-wide instance; tests pass their own. */
  settings?: Settings;
  /** Where the first-visit flag lives. Defaults to localStorage; null keeps it in memory. */
  storage?: VisitStorage | null;
}

export interface OSHandle {
  /**
   * Fades the desktop in. With an app id, opens (or focuses) that app; without one, opens About on
   * the first visit. Resolves once the desktop is fully visible.
   */
  show(appId?: AppId | null): Promise<void>;
  /** Fades the desktop out and returns focus to where it was. Resolves once it is gone. */
  hide(): Promise<void>;
  /** Opens or focuses an app without changing visibility (e.g. a deep link while open). */
  open(appId: AppId): void;
  /** Starts loading an app's code early, e.g. during the camera flight. Never rejects. */
  preload(appId?: AppId | null): Promise<void>;
  /** True from `show()` until `hide()`. */
  readonly visible: boolean;
  /** Removes the desktop from the page and stops its listeners. */
  unmount(): void;
}

type Phase = 'hidden' | 'showing' | 'shown' | 'hiding';

export function mountOS(container: HTMLElement, options: OSOptions): OSHandle {
  const settings = options.settings ?? appSettings;
  const storage = options.storage === undefined ? defaultVisitStorage() : options.storage;
  const lowQuality = options.lowQuality ?? false;
  const viewport = createViewport();
  const deskFor = (width: number, height: number): Desk => ({
    width,
    height,
    top: MENU_BAR_HEIGHT,
    bottom: DOCK_RESERVE,
  });
  const wm = createWindowManager({
    desk: deskFor(viewport.width.peek(), viewport.height.peek()),
    sizeOf: (appId) => APPS[appId].size,
    minSizeOf: (appId) => APPS[appId].minSize ?? MIN_SIZE,
  });
  const visible = signal(false);

  const root = document.createElement('div');
  root.className = 'lh-os';
  root.hidden = true;
  root.inert = true;
  root.dataset.state = 'closed';
  root.dataset.quality = lowQuality ? 'low' : 'high';
  container.append(root);

  const find = (selector: string) => root.querySelector<HTMLElement>(selector);
  const focusWindow = (id: string) => focusSoon(() => find(`#${id}`));
  /** After a window closes or minimizes: the next window, or the app's dock button. */
  const focusAfterLeaving = (appId: AppId) => {
    const next = wm.focused.peek();
    focusSoon(() => (next ? find(`#${next.id}`) : find(`[data-dock-app="${appId}"]`)));
  };

  const ctx: OSContextValue = {
    wm,
    settings,
    compact: viewport.compact,
    visible,
    lowQuality,
    noteVisible: signal(true),
    aboutSiteOpen: signal(false),
    openApp(appId) {
      focusWindow(wm.open(appId).id);
    },
    closeWindow(id) {
      const win = wm.get(id);
      if (!win) return;
      wm.close(id);
      focusAfterLeaving(win.appId);
    },
    minimizeWindow(id) {
      const win = wm.get(id);
      if (!win) return;
      wm.minimize(id);
      focusAfterLeaving(win.appId);
    },
    toggleMaximize(id) {
      wm.toggleMaximize(id);
      focusWindow(id);
    },
    exit() {
      options.onExit();
    },
    pushLayer(close) {
      return options.pushLayer?.(close) ?? (() => {});
    },
  };

  const activeApp = computed(() => wm.focused.value?.appId ?? null);
  const disposers = [
    effect(() => {
      root.dataset.theme = settings.resolvedTheme.value;
    }),
    effect(() => {
      root.dataset.layout = viewport.compact.value ? 'compact' : 'full';
    }),
    effect(() => {
      // The on-screen keyboard where the browser does not resize the page for it (src/os/viewport.ts).
      const keyboard = viewport.keyboard.value;
      root.style.setProperty('--os-keyboard', `${keyboard}px`);
      if (keyboard > 0) root.dataset.keyboard = '';
      else delete root.dataset.keyboard;
    }),
    effect(() => {
      wm.clampAll(deskFor(viewport.width.value, viewport.height.value));
    }),
    effect(() => {
      const appId = activeApp.value;
      options.onActiveAppChange?.(appId);
    }),
  ];

  render(
    <OSContext.Provider value={ctx}>
      <Desktop />
    </OSContext.Provider>,
    root,
  );

  let phase: Phase = 'hidden';
  let generation = 0;
  let returnFocus: HTMLElement | null = null;
  let unmounted = false;

  /** Resolves after the fade; runs `done` only if no later show/hide took over. */
  const afterFade = (done: () => void): Promise<void> => {
    const ticket = ++generation;
    return new Promise((resolve) => {
      setTimeout(() => {
        if (ticket === generation && !unmounted) done();
        resolve();
      }, OS_TRANSITION_MS);
    });
  };

  return {
    show(appId = null) {
      if (unmounted) return Promise.resolve();
      const target = appId ?? (isFirstVisit(storage) ? DEFAULT_APP : null);
      markVisited(storage);

      if (phase === 'shown') {
        if (target) ctx.openApp(target);
        return Promise.resolve();
      }
      if (phase === 'hidden' || phase === 'hiding') {
        const active = document.activeElement;
        returnFocus = active instanceof HTMLElement && !root.contains(active) ? active : null;
      }
      phase = 'showing';
      root.hidden = false;
      root.inert = false;
      visible.value = true;
      // Paint the closed state once, so the switch to open transitions instead of jumping.
      void root.offsetWidth;
      root.dataset.state = 'open';

      if (target) {
        void preloadApp(target);
        ctx.openApp(target);
      } else {
        const front = wm.focused.peek();
        focusSoon(() => (front ? find(`#${front.id}`) : find('.lh-dock__btn[tabindex="0"]')));
      }
      return afterFade(() => {
        phase = 'shown';
      });
    },

    hide() {
      if (unmounted || phase === 'hidden') return Promise.resolve();
      phase = 'hiding';
      visible.value = false;
      root.dataset.state = 'closed';
      root.inert = true;
      const back = returnFocus;
      returnFocus = null;
      if (back?.isConnected) back.focus({ preventScroll: true });
      return afterFade(() => {
        phase = 'hidden';
        root.hidden = true;
      });
    },

    open(appId) {
      ctx.openApp(appId);
    },

    preload(appId = null) {
      return preloadApp(appId ?? DEFAULT_APP);
    },

    get visible() {
      return visible.peek();
    },

    unmount() {
      if (unmounted) return;
      unmounted = true;
      generation++;
      render(null, root);
      for (const dispose of disposers) dispose();
      viewport.dispose();
      root.remove();
    },
  };
}
