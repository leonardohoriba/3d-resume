/**
 * Dragging and resizing windows with Pointer Events. During a gesture the hook writes `transform`
 * (and the size, when resizing) straight onto the window element, so nothing re-renders per frame.
 * The store gets the final bounds once, on `pointerup`.
 */

import type { RefObject } from 'preact';
import { useRef } from 'preact/hooks';
import {
  clampRect,
  type Edge,
  MIN_SIZE,
  type Rect,
  resizeRect,
  type Size,
  sameRect,
} from './geometry';
import type { WindowManager } from './store';

interface Gesture {
  readonly mode: 'move' | Edge;
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly start: Rect;
  last: Rect;
}

type PointerHandlers = {
  onPointerDown(event: PointerEvent): void;
  onPointerMove(event: PointerEvent): void;
  onPointerUp(event: PointerEvent): void;
  onPointerCancel(event: PointerEvent): void;
};

export function writeBounds(element: HTMLElement, rect: Rect, size: boolean): void {
  element.style.transform = `translate3d(${rect.x}px, ${rect.y}px, 0)`;
  if (size) {
    element.style.width = `${rect.w}px`;
    element.style.height = `${rect.h}px`;
  }
}

export function useWindowDrag(
  wm: WindowManager,
  id: string,
  element: RefObject<HTMLElement | null>,
  options: { enabled: boolean; minSize?: Size },
): { bar: PointerHandlers; handle(edge: Edge): PointerHandlers } {
  const gesture = useRef<Gesture | null>(null);
  const { enabled, minSize = MIN_SIZE } = options;

  const begin = (mode: Gesture['mode'], event: PointerEvent) => {
    const win = wm.get(id);
    const el = element.current;
    if (!enabled || !win || win.maximized || !el || event.button !== 0) return;
    // No preventDefault: the press still focuses the window. CSS (user-select, touch-action)
    // keeps it from selecting text or scrolling the page.
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    const start = { x: win.x, y: win.y, w: win.w, h: win.h };
    gesture.current = {
      mode,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      start,
      last: start,
    };
    el.dataset.gesture = mode === 'move' ? 'move' : 'resize';
  };

  const move = (event: PointerEvent) => {
    const g = gesture.current;
    const el = element.current;
    if (!g || !el || event.pointerId !== g.pointerId) return;
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    const desk = wm.desk.peek();
    g.last =
      g.mode === 'move'
        ? clampRect({ ...g.start, x: g.start.x + dx, y: g.start.y + dy }, desk, minSize)
        : resizeRect(g.start, g.mode, dx, dy, desk, minSize);
    writeBounds(el, g.last, g.mode !== 'move');
  };

  const end = (event: PointerEvent) => {
    const g = gesture.current;
    if (!g || event.pointerId !== g.pointerId) return;
    gesture.current = null;
    const el = element.current;
    if (el) delete el.dataset.gesture;
    if (sameRect(g.last, g.start)) return;
    if (g.mode === 'move') wm.move(id, g.last.x, g.last.y);
    else wm.resize(id, g.last);
  };

  const handlers = (mode: Gesture['mode']): PointerHandlers => ({
    onPointerDown: (event) => begin(mode, event),
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: end,
  });

  return {
    bar: {
      ...handlers('move'),
      // The window controls live in the title bar; pressing them must not start a drag.
      onPointerDown: (event) => {
        if ((event.target as Element).closest('button')) return;
        begin('move', event);
      },
    },
    handle: handlers,
  };
}
