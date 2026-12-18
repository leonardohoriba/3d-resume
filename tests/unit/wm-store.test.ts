import { describe, expect, it } from 'vitest';
import type { AppId } from '../../src/app/apps.ts';
import {
  type Desk,
  GRAB_MARGIN,
  maximizedRect,
  TITLE_BAR_HEIGHT,
} from '../../src/os/wm/geometry.ts';
import { createWindowManager, windowId } from '../../src/os/wm/store.ts';

const desk: Desk = { width: 1440, height: 900, top: 32, bottom: 96 };

function manager(d: Desk = desk) {
  return createWindowManager({ desk: d, sizeOf: () => ({ w: 720, h: 540 }) });
}

const order = (wm: ReturnType<typeof manager>): AppId[] => wm.windows.value.map((w) => w.appId);

describe('open', () => {
  it('opens a focused window on top', () => {
    const wm = manager();
    const win = wm.open('about');
    expect(win.id).toBe(windowId('about'));
    expect(wm.focusedId.value).toBe(win.id);
    expect(wm.focused.value?.appId).toBe('about');
  });

  it('focuses and raises the existing window instead of opening a second one', () => {
    const wm = manager();
    const about = wm.open('about');
    wm.open('projects');
    const again = wm.open('about');
    expect(wm.windows.value).toHaveLength(2);
    expect(again.id).toBe(about.id);
    expect(order(wm)).toEqual(['projects', 'about']);
    expect(wm.focusedId.value).toBe(about.id);
  });

  it('cascades new windows instead of stacking them exactly', () => {
    const wm = manager();
    const a = wm.open('about');
    const b = wm.open('projects');
    expect(b.x).toBeGreaterThan(a.x);
    expect(b.y).toBeGreaterThan(a.y);
  });
});

describe('z-order and focus', () => {
  it('raises a focused window to the end of the array', () => {
    const wm = manager();
    wm.open('about');
    wm.open('projects');
    wm.open('contact');
    wm.focus(windowId('about'));
    expect(order(wm)).toEqual(['projects', 'contact', 'about']);
    expect(wm.focusedId.value).toBe(windowId('about'));
  });

  it('focuses the topmost remaining window after closing the focused one', () => {
    const wm = manager();
    wm.open('about');
    wm.open('projects');
    wm.close(windowId('projects'));
    expect(order(wm)).toEqual(['about']);
    expect(wm.focusedId.value).toBe(windowId('about'));
    wm.close(windowId('about'));
    expect(wm.focusedId.value).toBeNull();
  });

  it('keeps every window open but none focused after blur', () => {
    const wm = manager();
    wm.open('about');
    wm.blur();
    expect(wm.windows.value).toHaveLength(1);
    expect(wm.focusedId.value).toBeNull();
  });

  it('does not create a new state when focusing the window that is already on top', () => {
    const wm = manager();
    wm.open('about');
    const before = wm.windows.value;
    wm.focus(windowId('about'));
    expect(wm.windows.value).toBe(before);
  });
});

describe('minimize and restore', () => {
  it('hides a window, moves focus to the next one, and restores it on open', () => {
    const wm = manager();
    wm.open('about');
    wm.open('projects');
    wm.minimize(windowId('projects'));
    expect(wm.get(windowId('projects'))?.minimized).toBe(true);
    expect(wm.focusedId.value).toBe(windowId('about'));

    wm.open('projects');
    expect(wm.get(windowId('projects'))?.minimized).toBe(false);
    expect(wm.focusedId.value).toBe(windowId('projects'));
    expect(order(wm)).toEqual(['about', 'projects']);
  });

  it('leaves nothing focused when the last visible window is minimized', () => {
    const wm = manager();
    wm.open('about');
    wm.minimize(windowId('about'));
    expect(wm.focusedId.value).toBeNull();
  });

  it('restores every minimized window, and hides all but one', () => {
    const wm = manager();
    wm.open('about');
    wm.open('projects');
    wm.open('contact');
    wm.minimizeOthers(windowId('contact'));
    expect(wm.windows.value.filter((w) => w.minimized).map((w) => w.appId)).toEqual([
      'about',
      'projects',
    ]);
    wm.restoreAll();
    expect(wm.windows.value.every((w) => !w.minimized)).toBe(true);
  });
});

describe('maximize', () => {
  it('keeps the previous bounds and restores them exactly', () => {
    const wm = manager();
    const id = wm.open('about').id;
    wm.move(id, 210, 140);
    const before = wm.get(id);
    wm.toggleMaximize(id);
    const max = wm.get(id);
    expect(max?.maximized).toBe(true);
    expect(max).toMatchObject(maximizedRect(desk));
    expect(max?.prevBounds).toEqual({ x: 210, y: 140, w: before?.w, h: before?.h });

    wm.toggleMaximize(id);
    const back = wm.get(id);
    expect(back).toMatchObject({ x: 210, y: 140, w: before?.w, h: before?.h, maximized: false });
    expect(back?.prevBounds).toBeNull();
  });

  it('ignores moves while maximized, and leaves the maximized state on resize', () => {
    const wm = manager();
    const id = wm.open('about').id;
    wm.toggleMaximize(id);
    wm.move(id, 0, 500);
    expect(wm.get(id)).toMatchObject(maximizedRect(desk));
    wm.resize(id, { x: 100, y: 100, w: 600, h: 400 });
    expect(wm.get(id)).toMatchObject({ x: 100, y: 100, w: 600, h: 400, maximized: false });
  });
});

describe('move, resize and clampAll', () => {
  it('clamps moves so the title bar stays on screen', () => {
    const wm = manager();
    const id = wm.open('about').id;
    wm.move(id, 5000, -300);
    const win = wm.get(id);
    expect(win?.x).toBe(desk.width - GRAB_MARGIN);
    expect(win?.y).toBe(desk.top);
  });

  it('fits every window to a smaller viewport, keeping title bars reachable', () => {
    const wm = manager();
    const a = wm.open('about').id;
    const b = wm.open('projects').id;
    wm.move(a, 1300, 820);
    wm.toggleMaximize(b);

    const small: Desk = { width: 800, height: 600, top: 32, bottom: 96 };
    wm.clampAll(small);
    expect(wm.desk.value).toEqual(small);

    const moved = wm.get(a);
    expect(moved?.w).toBeLessThanOrEqual(small.width);
    expect(moved?.x).toBeLessThanOrEqual(small.width - GRAB_MARGIN);
    expect((moved?.y ?? 0) + TITLE_BAR_HEIGHT).toBeLessThanOrEqual(small.height);

    const maximized = wm.get(b);
    expect(maximized).toMatchObject({ ...maximizedRect(small), maximized: true });
    expect(maximized?.prevBounds?.w).toBeLessThanOrEqual(small.width);
  });

  it('leaves the state untouched when nothing needs clamping', () => {
    const wm = manager();
    wm.open('about');
    const before = wm.windows.value;
    wm.clampAll();
    expect(wm.windows.value).toBe(before);
  });
});
