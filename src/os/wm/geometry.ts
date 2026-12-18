/**
 * Window geometry: pure functions on rectangles in CSS pixels, so the store and the drag hook share
 * one set of rules and tests can check them without a DOM.
 *
 * The rule that matters most: a window's title bar always stays reachable. It never goes above
 * the menu bar or below the bottom edge, and at least `GRAB_MARGIN` pixels of it stay on screen
 * horizontally, so the visitor can always drag the window back.
 */

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Size {
  readonly w: number;
  readonly h: number;
}

/** The screen the windows live on. */
export interface Desk {
  /** Viewport width and height. */
  readonly width: number;
  readonly height: number;
  /** Height of the menu bar. Windows never go above it. */
  readonly top: number;
  /** Space kept for the dock at the bottom when placing and maximizing windows. */
  readonly bottom: number;
}

/** A resize handle: a side or a corner, by compass direction. */
export type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const EDGES: readonly Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

/** Keep in sync with `--os-menubar-h` and `--os-titlebar-h` in styles/tokens.css. */
export const MENU_BAR_HEIGHT = 32;
export const TITLE_BAR_HEIGHT = 44;
/** Room for the floating dock under maximized and newly placed windows. */
export const DOCK_RESERVE = 96;
export const MIN_SIZE: Size = { w: 320, h: 220 };
/** How much of a window stays on screen horizontally when it is dragged aside. */
export const GRAB_MARGIN = 96;
/** Offset between cascaded windows. */
export const CASCADE_STEP = 30;
/** Gap between a maximized window and the edges of its area. */
export const MAXIMIZED_GAP = 8;
/** Margin new windows keep from the edges of the work area. */
const PLACEMENT_MARGIN = 16;

/** `value` limited to [lo, hi]. When the range is empty, `lo` wins. */
export function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(value, hi));
}

function round(rect: Rect): Rect {
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    w: Math.round(rect.w),
    h: Math.round(rect.h),
  };
}

export function sameRect(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

/** The area between the menu bar and the dock. */
export function workArea(desk: Desk): Rect {
  return {
    x: 0,
    y: desk.top,
    w: Math.max(0, desk.width),
    h: Math.max(0, desk.height - desk.top - desk.bottom),
  };
}

/** The bounds of a maximized window. */
export function maximizedRect(desk: Desk): Rect {
  const area = workArea(desk);
  return round({
    x: area.x + MAXIMIZED_GAP,
    y: area.y + MAXIMIZED_GAP,
    w: Math.max(0, area.w - 2 * MAXIMIZED_GAP),
    h: Math.max(0, area.h - 2 * MAXIMIZED_GAP),
  });
}

/** A default size shrunk to fit the work area, but not below the minimum the screen allows. */
export function fitSize(size: Size, desk: Desk, min: Size = MIN_SIZE): Size {
  const area = workArea(desk);
  const maxW = Math.max(area.w - 2 * PLACEMENT_MARGIN, Math.min(min.w, desk.width));
  const maxH = Math.max(area.h - PLACEMENT_MARGIN, Math.min(min.h, desk.height - desk.top));
  return {
    w: Math.round(clamp(size.w, Math.min(min.w, maxW), maxW)),
    h: Math.round(clamp(size.h, Math.min(min.h, maxH), maxH)),
  };
}

/**
 * Keeps a window usable on the desk: no larger than the screen below the menu bar, no smaller than
 * `min` (unless the screen is), and with its title bar reachable.
 */
export function clampRect(rect: Rect, desk: Desk, min: Size = MIN_SIZE): Rect {
  const maxW = Math.max(0, desk.width);
  const maxH = Math.max(0, desk.height - desk.top);
  const w = clamp(rect.w, Math.min(min.w, maxW), maxW);
  const h = clamp(rect.h, Math.min(min.h, maxH), maxH);
  const grab = Math.min(GRAB_MARGIN, w);
  const x = clamp(rect.x, grab - w, desk.width - grab);
  const y = clamp(rect.y, desk.top, desk.height - TITLE_BAR_HEIGHT);
  return round({ x, y, w, h });
}

/**
 * Where the `slot`-th cascaded window goes. Slot 0 is centered horizontally and a little above the
 * middle of the work area; each next slot steps down and to the right, and the sequence starts
 * over when a window would leave the area.
 */
export function cascadeRect(slot: number, size: Size, desk: Desk): Rect {
  const area = workArea(desk);
  const fitted = fitSize(size, desk);
  const originX = area.x + Math.max(PLACEMENT_MARGIN, Math.round((area.w - fitted.w) / 2));
  const originY = area.y + Math.max(PLACEMENT_MARGIN, Math.round((area.h - fitted.h) * 0.3));
  const roomX = area.x + area.w - PLACEMENT_MARGIN - fitted.w - originX;
  const roomY = area.y + area.h - fitted.h - originY;
  const slots = Math.max(1, Math.floor(Math.min(roomX, roomY) / CASCADE_STEP) + 1);
  const k = ((slot % slots) + slots) % slots;
  return clampRect(
    { x: originX + k * CASCADE_STEP, y: originY + k * CASCADE_STEP, w: fitted.w, h: fitted.h },
    desk,
  );
}

/**
 * Where a new window opens, given the visible windows in z-order (`stack`, top last). The first
 * one takes slot 0. The next ones step down and to the right of the window on top, so its title
 * bar stays in view. When that step would leave the work area, the window takes the first slot no
 * other window sits at.
 */
export function nextCascadeRect(stack: readonly Rect[], size: Size, desk: Desk): Rect {
  const area = workArea(desk);
  const fitted = fitSize(size, desk);
  const taken = (r: Rect) => stack.some((o) => o.x === r.x && o.y === r.y);
  const top = stack[stack.length - 1];
  if (top) {
    const next = round({ x: top.x + CASCADE_STEP, y: top.y + CASCADE_STEP, ...fitted });
    const fits =
      next.x >= area.x &&
      next.y >= area.y &&
      next.x + next.w <= area.x + area.w - PLACEMENT_MARGIN &&
      next.y + next.h <= area.y + area.h;
    if (fits && !taken(next)) return next;
  }
  for (let slot = 0; slot <= stack.length; slot++) {
    const candidate = cascadeRect(slot, size, desk);
    if (!taken(candidate)) return candidate;
  }
  return cascadeRect(stack.length, size, desk);
}

/**
 * The bounds after dragging a resize handle by (`dx`, `dy`) from `start`. The opposite side stays
 * put, the size respects `min` and the screen, and the top edge never goes under the menu bar.
 */
export function resizeRect(
  start: Rect,
  edge: Edge,
  dx: number,
  dy: number,
  desk: Desk,
  min: Size = MIN_SIZE,
): Rect {
  const north = edge.includes('n');
  const south = edge.includes('s');
  const east = edge.includes('e');
  const west = edge.includes('w');
  const maxW = Math.max(0, desk.width);
  const maxH = Math.max(0, desk.height - desk.top);

  let w = start.w + (east ? dx : 0) - (west ? dx : 0);
  let h = start.h + (south ? dy : 0) - (north ? dy : 0);
  w = clamp(w, Math.min(min.w, maxW), maxW);
  h = clamp(h, Math.min(min.h, maxH), maxH);

  let x = west ? start.x + start.w - w : start.x;
  let y = north ? start.y + start.h - h : start.y;
  if (y < desk.top) {
    h -= desk.top - y;
    y = desk.top;
  }
  // The title bar must stay reachable even after resizing from the left or the bottom.
  x = clamp(x, Math.min(GRAB_MARGIN, w) - w, desk.width - Math.min(GRAB_MARGIN, w));
  return round({ x, y, w, h });
}
