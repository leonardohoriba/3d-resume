/**
 * The viewport as signals: its size, whether the desktop uses the compact (phone) layout, and how
 * much of it the on-screen keyboard covers. Resize events are coalesced to one update per
 * animation frame.
 *
 * The keyboard: index.html asks for `interactive-widget=resizes-content`, so browsers that honor
 * it (Chromium and Firefox on Android) shrink the layout viewport when the keyboard opens, and the
 * fixed desktop simply gets shorter. Others (Safari on iOS) only shrink the visual viewport, over a
 * layout viewport that keeps its height; `keyboard` measures the difference so the compact window
 * can end above the keyboard (styles/window.css, `--os-keyboard`).
 */

import { computed, type ReadonlySignal, signal } from '@preact/signals-core';

/** Below this width the desktop switches to the compact layout. */
export const COMPACT_MAX_WIDTH = 768;

/**
 * Less covered than this (CSS pixels) is browser chrome, such as an address bar sliding away, not
 * a keyboard.
 */
export const KEYBOARD_MIN_HEIGHT = 120;

/** The parts of `window.visualViewport` the keyboard measure reads. */
export interface VisualViewportLike {
  readonly height: number;
  readonly offsetTop: number;
  readonly scale: number;
  addEventListener(type: 'resize' | 'scroll', listener: () => void): void;
  removeEventListener(type: 'resize' | 'scroll', listener: () => void): void;
}

/**
 * How many CSS pixels at the bottom of the layout viewport (`layoutHeight` tall) the on-screen
 * keyboard covers: what the visual viewport leaves out below itself. Zero without a visual
 * viewport, while the page is pinch-zoomed (the visual viewport is smaller for another reason),
 * and below `KEYBOARD_MIN_HEIGHT`.
 */
export function keyboardInset(
  layoutHeight: number,
  visual: Pick<VisualViewportLike, 'height' | 'offsetTop' | 'scale'> | null | undefined,
): number {
  if (!visual || Math.abs(visual.scale - 1) > 0.01) return 0;
  const covered = layoutHeight - visual.height - visual.offsetTop;
  return covered >= KEYBOARD_MIN_HEIGHT ? Math.round(covered) : 0;
}

export interface Viewport {
  readonly width: ReadonlySignal<number>;
  readonly height: ReadonlySignal<number>;
  readonly compact: ReadonlySignal<boolean>;
  /** CSS pixels of the layout viewport's bottom under the on-screen keyboard (0 when closed). */
  readonly keyboard: ReadonlySignal<number>;
  dispose(): void;
}

type ViewportWindow = Pick<
  Window,
  'innerWidth' | 'innerHeight' | 'addEventListener' | 'removeEventListener'
> & { readonly visualViewport?: VisualViewportLike | null };

export function createViewport(win: ViewportWindow = window): Viewport {
  const width = signal(win.innerWidth);
  const height = signal(win.innerHeight);
  const visual = win.visualViewport ?? null;
  const keyboard = signal(keyboardInset(win.innerHeight, visual));
  const compact = computed(() => width.value < COMPACT_MAX_WIDTH);
  let frame = 0;

  const read = () => {
    frame = 0;
    width.value = win.innerWidth;
    height.value = win.innerHeight;
    keyboard.value = keyboardInset(win.innerHeight, visual);
  };
  const onResize = () => {
    if (frame) return;
    frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(read) : 0;
    if (!frame) read();
  };
  win.addEventListener('resize', onResize);
  visual?.addEventListener('resize', onResize);
  visual?.addEventListener('scroll', onResize);

  return {
    width,
    height,
    compact,
    keyboard,
    dispose() {
      if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      win.removeEventListener('resize', onResize);
      visual?.removeEventListener('resize', onResize);
      visual?.removeEventListener('scroll', onResize);
    },
  };
}
