/**
 * useKeyboardScroll (src/os/util.ts): a scrolling window body with nothing focusable inside
 * becomes a tab stop, so the keyboard can scroll it (axe: scrollable-region-focusable).
 */
import { render } from 'preact';
import { useRef } from 'preact/hooks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useKeyboardScroll } from '../../src/os/util.ts';

/** Lets Preact's effects (after a frame) and the mutation observer's callbacks run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

function Body({ children }: { children?: preact.ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null);
  useKeyboardScroll(ref, 'win-title');
  return (
    <div ref={ref} class="body">
      {children}
    </div>
  );
}

/** happy-dom does no layout: give the body a content height and a box height. */
function sizeBody(body: HTMLElement, content: number, box: number): void {
  Object.defineProperty(body, 'scrollHeight', { configurable: true, get: () => content });
  Object.defineProperty(body, 'clientHeight', { configurable: true, get: () => box });
}

describe('useKeyboardScroll', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
  });

  afterEach(() => {
    render(null, container);
    container.remove();
  });

  it('makes a scrolling body without focusable content a named tab stop, and undoes it', async () => {
    render(
      <Body>
        <p>Text only</p>
      </Body>,
      container,
    );
    await settle();
    const body = container.querySelector<HTMLElement>('.body');
    if (!body) throw new Error('No body.');
    // Not scrolling yet: no tab stop.
    expect(body.hasAttribute('tabindex')).toBe(false);

    sizeBody(body, 900, 300);
    body.append(document.createElement('p'));
    await settle();
    expect(body.getAttribute('tabindex')).toBe('0');
    expect(body.getAttribute('role')).toBe('region');
    expect(body.getAttribute('aria-labelledby')).toBe('win-title');

    // A link inside is enough: focus on it lets the arrows scroll.
    const link = document.createElement('a');
    link.href = '#x';
    body.append(link);
    await settle();
    expect(body.hasAttribute('tabindex')).toBe(false);
    expect(body.hasAttribute('role')).toBe(false);
    expect(body.hasAttribute('aria-labelledby')).toBe(false);
  });

  it('leaves a body with focusable content alone', async () => {
    render(
      <Body>
        <button type="button">Go</button>
      </Body>,
      container,
    );
    await settle();
    const body = container.querySelector<HTMLElement>('.body');
    if (!body) throw new Error('No body.');
    sizeBody(body, 900, 300);
    body.append(document.createElement('p'));
    await settle();
    expect(body.hasAttribute('tabindex')).toBe(false);
  });
});
