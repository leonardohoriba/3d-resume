/**
 * The window manager's state: plain signals, no DOM. One window per app at most. The array order
 * is the z-order: the last window is on top. Focus is explicit (`focusedId`), because clicking the
 * desktop leaves every window open but none focused.
 *
 * The UI moves DOM focus; this store only says which window is active.
 */

import { batch, computed, type ReadonlySignal, signal } from '@preact/signals-core';
import type { AppId } from '../../app/apps';
import {
  clampRect,
  type Desk,
  MIN_SIZE,
  maximizedRect,
  nextCascadeRect,
  type Rect,
  type Size,
  sameRect,
} from './geometry';

export interface WindowState {
  readonly id: string;
  readonly appId: AppId;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly minimized: boolean;
  readonly maximized: boolean;
  /** The bounds to go back to when the window leaves the maximized state. */
  readonly prevBounds: Rect | null;
}

export interface WindowManagerOptions {
  desk: Desk;
  /** The size an app's window opens at, before it is fitted to the desk. */
  sizeOf(appId: AppId): Size;
  /** The smallest size an app's window can be resized to. Defaults to `MIN_SIZE`. */
  minSizeOf?(appId: AppId): Size;
}

export interface WindowManager {
  /** Open windows in z-order, bottom to top. */
  readonly windows: ReadonlySignal<readonly WindowState[]>;
  readonly focusedId: ReadonlySignal<string | null>;
  readonly focused: ReadonlySignal<WindowState | null>;
  readonly desk: ReadonlySignal<Desk>;
  get(id: string): WindowState | undefined;
  /** The window of an app, if it is open. */
  byApp(appId: AppId): WindowState | undefined;
  /** Opens an app's window, or restores and focuses it when it is already open. */
  open(appId: AppId): WindowState;
  close(id: string): void;
  /** Raises a window to the top and focuses it, restoring it if it was minimized. */
  focus(id: string): void;
  /** Leaves every window open but none focused (the visitor clicked the desktop). */
  blur(): void;
  move(id: string, x: number, y: number): void;
  resize(id: string, bounds: Rect): void;
  minimize(id: string): void;
  /** Restores every minimized window. */
  restoreAll(): void;
  /** Minimizes every window except `id`. */
  minimizeOthers(id: string): void;
  toggleMaximize(id: string): void;
  /** Fits every window to the desk, or to a new desk after the viewport changed. */
  clampAll(desk?: Desk): void;
}

/** Windows are keyed by app, since an app has one window at most. */
export function windowId(appId: AppId): string {
  return `win-${appId}`;
}

function boundsOf(win: WindowState): Rect {
  return { x: win.x, y: win.y, w: win.w, h: win.h };
}

export function createWindowManager(options: WindowManagerOptions): WindowManager {
  const windows = signal<readonly WindowState[]>([]);
  const focusedId = signal<string | null>(null);
  const desk = signal<Desk>(options.desk);
  const minSizeOf = (appId: AppId): Size => options.minSizeOf?.(appId) ?? MIN_SIZE;

  const focused = computed(() => {
    const id = focusedId.value;
    return id ? (windows.value.find((w) => w.id === id) ?? null) : null;
  });

  const get = (id: string) => windows.peek().find((w) => w.id === id);

  /** The window that takes focus when the focused one goes away: the topmost visible one. */
  const topmostVisible = (list: readonly WindowState[]): string | null => {
    for (let i = list.length - 1; i >= 0; i--) {
      const win = list[i];
      if (win && !win.minimized) return win.id;
    }
    return null;
  };

  function update(id: string, change: (win: WindowState) => WindowState): void {
    const list = windows.peek();
    const index = list.findIndex((w) => w.id === id);
    const current = list[index];
    if (!current) return;
    const next = change(current);
    if (next === current) return;
    const copy = list.slice();
    copy[index] = next;
    windows.value = copy;
  }

  function raise(id: string, change?: (win: WindowState) => WindowState): void {
    const list = windows.peek();
    const current = list.find((w) => w.id === id);
    if (!current) return;
    const next = change ? change(current) : current;
    const isTop = list[list.length - 1] === current;
    batch(() => {
      if (!isTop || next !== current) windows.value = [...list.filter((w) => w.id !== id), next];
      focusedId.value = id;
    });
  }

  const restored = (win: WindowState): WindowState =>
    win.minimized ? { ...win, minimized: false } : win;

  return {
    windows,
    focusedId,
    focused,
    desk,
    get,
    byApp: (appId) => windows.peek().find((w) => w.appId === appId),

    open(appId) {
      const id = windowId(appId);
      if (get(id)) {
        raise(id, restored);
        return get(id) as WindowState;
      }
      const list = windows.peek();
      const visible = list.filter((w) => !w.minimized).map(boundsOf);
      const rect = nextCascadeRect(visible, options.sizeOf(appId), desk.peek());
      const win: WindowState = {
        id,
        appId,
        ...rect,
        minimized: false,
        maximized: false,
        prevBounds: null,
      };
      batch(() => {
        windows.value = [...list, win];
        focusedId.value = id;
      });
      return win;
    },

    close(id) {
      const list = windows.peek();
      if (!list.some((w) => w.id === id)) return;
      const rest = list.filter((w) => w.id !== id);
      batch(() => {
        windows.value = rest;
        if (focusedId.peek() === id) focusedId.value = topmostVisible(rest);
      });
    },

    focus(id) {
      raise(id, restored);
    },

    blur() {
      focusedId.value = null;
    },

    move(id, x, y) {
      update(id, (win) => {
        if (win.maximized) return win;
        const next = clampRect({ x, y, w: win.w, h: win.h }, desk.peek(), minSizeOf(win.appId));
        return sameRect(next, boundsOf(win)) ? win : { ...win, ...next };
      });
    },

    resize(id, bounds) {
      update(id, (win) => {
        const next = clampRect(bounds, desk.peek(), minSizeOf(win.appId));
        if (!win.maximized && sameRect(next, boundsOf(win))) return win;
        return { ...win, ...next, maximized: false, prevBounds: null };
      });
    },

    minimize(id) {
      const list = windows.peek();
      const index = list.findIndex((w) => w.id === id);
      const current = list[index];
      if (!current || current.minimized) return;
      const copy = list.slice();
      copy[index] = { ...current, minimized: true };
      batch(() => {
        windows.value = copy;
        if (focusedId.peek() === id) focusedId.value = topmostVisible(copy);
      });
    },

    restoreAll() {
      const list = windows.peek();
      if (!list.some((w) => w.minimized)) return;
      batch(() => {
        windows.value = list.map(restored);
        if (!focusedId.peek()) focusedId.value = topmostVisible(windows.peek());
      });
    },

    minimizeOthers(id) {
      const list = windows.peek();
      if (!list.some((w) => w.id !== id && !w.minimized)) return;
      batch(() => {
        windows.value = list.map((w) =>
          w.id === id || w.minimized ? w : { ...w, minimized: true },
        );
        if (focusedId.peek() !== id) focusedId.value = get(id) ? id : null;
      });
    },

    toggleMaximize(id) {
      raise(id, (win) => {
        const base = restored(win);
        if (base.maximized) {
          const back = clampRect(
            base.prevBounds ?? boundsOf(base),
            desk.peek(),
            minSizeOf(win.appId),
          );
          return { ...base, ...back, maximized: false, prevBounds: null };
        }
        return {
          ...base,
          ...maximizedRect(desk.peek()),
          maximized: true,
          prevBounds: boundsOf(base),
        };
      });
    },

    clampAll(next) {
      batch(() => {
        if (next) desk.value = next;
        const current = desk.peek();
        const list = windows.peek();
        let changed = false;
        const fitted = list.map((win) => {
          const min = minSizeOf(win.appId);
          if (win.maximized) {
            const bounds = maximizedRect(current);
            const prev = win.prevBounds ? clampRect(win.prevBounds, current, min) : null;
            const samePrev = prev && win.prevBounds ? sameRect(prev, win.prevBounds) : !prev;
            if (sameRect(bounds, boundsOf(win)) && samePrev) return win;
            changed = true;
            return { ...win, ...bounds, prevBounds: prev };
          }
          const bounds = clampRect(boundsOf(win), current, min);
          if (sameRect(bounds, boundsOf(win))) return win;
          changed = true;
          return { ...win, ...bounds };
        });
        if (changed) windows.value = fitted;
      });
    },
  };
}
