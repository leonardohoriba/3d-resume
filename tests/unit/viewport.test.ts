import { describe, expect, it, vi } from 'vitest';
import { createViewport, KEYBOARD_MIN_HEIGHT, keyboardInset } from '../../src/os/viewport.ts';

describe('keyboardInset', () => {
  it('measures what the visual viewport leaves out at the bottom', () => {
    expect(keyboardInset(844, { height: 500, offsetTop: 0, scale: 1 })).toBe(344);
    // Scrolled up by the browser to show the focused field: the keyboard is what remains below.
    expect(keyboardInset(844, { height: 500, offsetTop: 40, scale: 1 })).toBe(304);
  });

  it('ignores browser chrome, pinch zoom and a missing visual viewport', () => {
    expect(keyboardInset(844, { height: 844, offsetTop: 0, scale: 1 })).toBe(0);
    // An address bar sliding in.
    expect(keyboardInset(844, { height: 788, offsetTop: 0, scale: 1 })).toBe(0);
    expect(KEYBOARD_MIN_HEIGHT).toBeGreaterThan(844 - 788);
    // Zoomed in: the visual viewport is small for another reason.
    expect(keyboardInset(844, { height: 422, offsetTop: 100, scale: 2 })).toBe(0);
    expect(keyboardInset(844, null)).toBe(0);
  });
});

describe('createViewport', () => {
  it('follows the visual viewport for the keyboard, one update per frame', () => {
    const events = new EventTarget();
    const visualEvents = new EventTarget();
    const visual = Object.assign(visualEvents, { height: 844, offsetTop: 0, scale: 1 });
    const win = Object.assign(events, {
      innerWidth: 390,
      innerHeight: 844,
      visualViewport: visual,
    });
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    try {
      const viewport = createViewport(win as never);
      expect(viewport.compact.value).toBe(true);
      expect(viewport.keyboard.value).toBe(0);

      visual.height = 520;
      visualEvents.dispatchEvent(new Event('resize'));
      visualEvents.dispatchEvent(new Event('scroll'));
      expect(frames).toHaveLength(1);
      frames[0]?.(0);
      expect(viewport.keyboard.value).toBe(324);

      viewport.dispose();
      visual.height = 844;
      visualEvents.dispatchEvent(new Event('resize'));
      expect(frames).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
