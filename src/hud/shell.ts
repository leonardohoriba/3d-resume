/**
 * The page shell: connects the room, the desktop, the URL and the HUD.
 *
 * - "Open computer" and a click on the 3D screen open the desktop. The desktop's "Exit", its
 *   "Exit to room" menu item and the Terminal's `exit` leave it, and so does the browser's Back.
 * - Entering: the camera flies into the monitor while the desktop's code loads (it is a separate
 *   chunk, imported on first use or preloaded when the page is idle). The desktop fades in over
 *   the 3D screen, which already shows the same wallpaper; then the canvas hides and the room
 *   stops rendering. Without a ready room (still loading, or no WebGL) there is no flight: the
 *   desktop simply fades in.
 * - Exiting: the room resumes and draws, the desktop fades out over it, focus returns to where it
 *   was (or to "Open computer"), and the camera flies back to the orbit.
 * - `<html data-app-phase>` mirrors the state machine: hud.css hides the hero and the canvas
 *   from it.
 */

import { createNavigation, type Navigation } from '../app/navigation';
import { createHashRouter, type HashRouter } from '../app/router';
import { type AppState, appState } from '../app/state';
import type { OSHandle } from '../os';

export type OSModule = Pick<typeof import('../os'), 'mountOS'>;

/** What the shell needs from the room (`RoomHandle` fits). */
export interface ShellRoom {
  flyToScreen(): Promise<void>;
  flyToOrbit(): Promise<void>;
  setPaused(paused: boolean): void;
}

export interface ShellOptions {
  /** Where the desktop mounts (`#os-root`). */
  container: HTMLElement;
  /** The HUD's "Open computer" button. */
  openButton: HTMLElement | null;
  /** Solid surfaces instead of glass on the desktop (the low quality tier). */
  lowQuality: boolean;
  state?: AppState;
  router?: HashRouter;
  /** Loads the desktop chunk. Defaults to `import('../os')`. */
  loadOS?: () => Promise<OSModule>;
  /** Goes `steps` entries back in the session history (one by default). Defaults to `history.go`. */
  back?: (steps?: number) => void;
}

export interface Shell {
  /** The room exists (it may still be loading). It is paused at once if the desktop is open. */
  attachRoom(room: ShellRoom): void;
  /** The room is gone (no WebGL, or the context was lost): no more flights. */
  detachRoom(): void;
  /** The visitor asked for the desktop (the button, the 3D screen). */
  open(): Promise<void>;
  /** Starts downloading the desktop's code. Never rejects. */
  preload(): void;
  /** Preloads the desktop's code once the browser is idle. */
  preloadWhenIdle(): void;
  /** Follows the URL the page loaded with: a deep link opens the desktop right away. */
  start(): Promise<void>;
  readonly navigation: Navigation;
  dispose(): void;
}

/** How long to wait for an idle moment before preloading anyway. */
const IDLE_TIMEOUT_MS = 4000;

function whenIdle(callback: () => void): void {
  if (typeof globalThis.requestIdleCallback === 'function') {
    globalThis.requestIdleCallback(callback, { timeout: IDLE_TIMEOUT_MS });
  } else {
    setTimeout(callback, 1500);
  }
}

export function createShell(options: ShellOptions): Shell {
  const state = options.state ?? appState;
  const router = options.router ?? createHashRouter();
  const loadOS = options.loadOS ?? (() => import('../os'));
  const doc = options.container.ownerDocument;
  const navigation = createNavigation({ state, router, back: options.back });

  let room: ShellRoom | null = null;
  let module: Promise<OSModule> | null = null;
  let os: OSHandle | null = null;
  /** What had focus when the desktop opened, to give it back on the way out. */
  let returnFocus: HTMLElement | null = null;

  const loadModule = (): Promise<OSModule> => {
    module ??= loadOS().catch((error: unknown) => {
      // Let a later attempt try again (a flaky network).
      module = null;
      throw error;
    });
    return module;
  };

  const desktop = async (): Promise<OSHandle> => {
    const { mountOS } = await loadModule();
    os ??= mountOS(options.container, {
      lowQuality: options.lowQuality,
      onExit: () => void navigation.exit(),
      onActiveAppChange: (appId) => navigation.activeAppChanged(appId),
      pushLayer: (close) => navigation.pushLayer(close),
    });
    return os;
  };

  const focused = (): HTMLElement | null => {
    const active = doc.activeElement;
    return active instanceof HTMLElement && active !== doc.body ? active : null;
  };

  const restoreFocus = (): void => {
    const target = returnFocus?.isConnected ? returnFocus : options.openButton;
    returnFocus = null;
    target?.focus({ preventScroll: true });
  };

  const unregister = state.registerTransitionHandlers({
    async enter(appId) {
      returnFocus = focused();
      const flying = room !== null && state.roomStatus.peek() === 'ready' ? room : null;
      const loading = desktop();
      const flight = flying?.flyToScreen() ?? Promise.resolve();
      let handle: OSHandle;
      try {
        handle = await loading;
      } catch (error) {
        // No desktop to show: undo the flight before the machine rolls back to the room.
        await flight;
        await flying?.flyToOrbit();
        throw error;
      }
      void handle.preload(appId);
      await flight;
      await handle.show(appId);
      room?.setPaused(true);
    },

    async exit() {
      const current = room;
      // Draw the room before the desktop uncovers it: the canvas shows again from `exiting`.
      current?.setPaused(false);
      await os?.hide();
      restoreFocus();
      await current?.flyToOrbit();
    },

    open(appId) {
      os?.open(appId);
    },
  });

  const stopPhase = state.phase.subscribe((phase) => {
    doc.documentElement.dataset.appPhase = phase;
  });

  const preload = (): void => {
    loadModule().catch(() => {
      // Reported when the visitor actually opens the desktop.
    });
  };

  const button = options.openButton;
  const onOpen = (): void => {
    void navigation.open();
  };
  button?.addEventListener('click', onOpen);
  button?.addEventListener('pointerenter', preload);
  button?.addEventListener('focus', preload);

  return {
    navigation,

    attachRoom(next) {
      room = next;
      const phase = state.phase.peek();
      if (phase === 'os') next.setPaused(true);
    },

    detachRoom() {
      room = null;
    },

    open: () => navigation.open(),
    preload,

    preloadWhenIdle() {
      whenIdle(preload);
    },

    start: () => navigation.start(),

    dispose() {
      unregister();
      stopPhase();
      navigation.dispose();
      button?.removeEventListener('click', onOpen);
      button?.removeEventListener('pointerenter', preload);
      button?.removeEventListener('focus', preload);
      os?.unmount();
      os = null;
    },
  };
}
