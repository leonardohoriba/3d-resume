// Installs the Preact integration: a component that reads `signal.value` while rendering
// re-renders when that signal changes. The stores use @preact/signals-core and know nothing of it.
import '@preact/signals';
import type { ReadonlySignal, Signal } from '@preact/signals-core';
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { AppId } from '../app/apps';
import type { Settings } from '../app/settings';
import type { WindowManager } from './wm/store';

/** What the desktop's components share. Apps can read it with `useOS()`. */
export interface OSContextValue {
  readonly wm: WindowManager;
  readonly settings: Settings;
  /** True below 768 px wide: one full-screen window at a time, and the dock becomes a bar. */
  readonly compact: ReadonlySignal<boolean>;
  /** False while the desktop is hidden (the visitor is in the room). */
  readonly visible: ReadonlySignal<boolean>;
  /** Solid surfaces instead of glass, and a cheaper wallpaper. */
  readonly lowQuality: boolean;
  /** The welcome sticky note. */
  readonly noteVisible: Signal<boolean>;
  /** The "About this site" panel. */
  readonly aboutSiteOpen: Signal<boolean>;
  /** Opens an app (or focuses it, restoring it if minimized) and moves keyboard focus into it. */
  openApp(appId: AppId): void;
  /** Closes a window and moves keyboard focus to the next window, or to the app's dock button. */
  closeWindow(id: string): void;
  minimizeWindow(id: string): void;
  toggleMaximize(id: string): void;
  /** Calls the `onExit` given to `mountOS`: back to the room. */
  exit(): void;
  /**
   * For a view that replaces a list in the compact layout (a project's detail): the browser's Back
   * calls `close` instead of leaving the desktop. Returns the function to call when the view closes
   * some other way. See `pushLayer` in src/app/navigation.ts.
   */
  pushLayer(close: () => void): () => void;
}

export const OSContext = createContext<OSContextValue | null>(null);

export function useOS(): OSContextValue {
  const value = useContext(OSContext);
  if (!value) throw new Error('useOS() must be called inside the desktop.');
  return value;
}
