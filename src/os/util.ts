import { useEffect, useRef, useState } from 'preact/hooks';

/** Joins class names, skipping falsy ones. */
export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}

/**
 * Focuses an element once the pending render has reached the DOM. Signal updates re-render
 * asynchronously (on a microtask), and a timeout runs after those.
 */
export function focusSoon(find: () => HTMLElement | null | undefined): void {
  setTimeout(() => find()?.focus({ preventScroll: true }), 0);
}

/** Whether keyboard input goes to this element as text (Esc should leave it, not close things). */
export function isEditable(element: EventTarget | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  if (element.isContentEditable) return true;
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true;
  if (element instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'radio', 'range', 'reset', 'submit', 'color', 'file'].includes(
      element.type,
    );
  }
  return false;
}

/**
 * Roving tabindex: a group of buttons is one tab stop, and the arrow keys move between them.
 * Wire `onKeyDown` on the container, and `tabIndex`, `ref` and `onFocus` on each item.
 */
export function useRovingFocus(count: number, orientation: 'horizontal' | 'vertical') {
  const [index, setIndex] = useState(0);
  const items = useRef<(HTMLElement | null)[]>([]);
  const current = Math.min(index, Math.max(0, count - 1));
  const [back, forward] =
    orientation === 'horizontal' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];

  const onKeyDown = (event: KeyboardEvent) => {
    if (count === 0) return;
    let next = -1;
    if (event.key === back) next = (current - 1 + count) % count;
    else if (event.key === forward) next = (current + 1) % count;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    if (next < 0) return;
    event.preventDefault();
    setIndex(next);
    items.current[next]?.focus();
  };

  return {
    onKeyDown,
    tabIndex: (i: number) => (i === current ? 0 : -1),
    ref: (i: number) => (element: HTMLElement | null) => {
      items.current[i] = element;
    },
    onFocus: (i: number) => () => setIndex(i),
  };
}

/** Elements the Tab key can reach. */
const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
  'textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/**
 * A scroll container with nothing the Tab key can reach inside (the Skills app, for one) becomes a
 * tab stop itself, a region named by `labelledBy`, so the keyboard can scroll it. It leaves the tab
 * order again once it stops scrolling or gains a focusable element. With focusable content, focus
 * on that content already lets the arrow keys scroll the container.
 */
export function useKeyboardScroll(
  ref: { readonly current: HTMLElement | null },
  labelledBy: string,
): void {
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const scrolls =
        element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth;
      const needed = scrolls && element.querySelector(TABBABLE) === null;
      // Only real changes: the observer below sees this element's own attributes too.
      if (needed === (element.getAttribute('tabindex') === '0')) return;
      if (needed) {
        element.setAttribute('tabindex', '0');
        element.setAttribute('role', 'region');
        element.setAttribute('aria-labelledby', labelledBy);
      } else {
        element.removeAttribute('tabindex');
        element.removeAttribute('role');
        element.removeAttribute('aria-labelledby');
      }
    };
    // The container's size, and its content's (the app's root, swapped once its code loads).
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    resize?.observe(element);
    let content: Element | null = null;
    const watchContent = () => {
      const next = element.firstElementChild;
      if (next === content) return;
      if (content) resize?.unobserve(content);
      if (next) resize?.observe(next);
      content = next;
    };
    const mutations = new MutationObserver(() => {
      watchContent();
      update();
    });
    mutations.observe(element, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'disabled', 'tabindex', 'href'],
    });
    watchContent();
    update();
    return () => {
      mutations.disconnect();
      resize?.disconnect();
    };
  }, [ref, labelledBy]);
}
