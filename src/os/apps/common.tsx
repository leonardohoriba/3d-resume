/**
 * Small pieces shared by the content apps: the profile's contact links, metric emphasis, the
 * "Back" control of the detail views and the hidden "opens in a new tab" hint. Only the app
 * chunks import this module, so it never weighs on the desktop chunk.
 */

import type { LucideIcon } from 'lucide-preact';
import { ChevronLeft, CodeXml, Mail, UsersRound } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useContext, useEffect, useRef } from 'preact/hooks';
import { displayUrl, profile, ui } from '../../content';
import { OSContext } from '../context';

export type ProfileLinkId = 'email' | 'linkedin' | 'github';

export interface ProfileLink {
  readonly id: ProfileLinkId;
  readonly label: string;
  readonly href: string;
  /** The address as people read it: `linkedin.com/in/x`, or the e-mail address. */
  readonly display: string;
  readonly icon: LucideIcon;
  /** Opens in a new tab (web links); `mailto:` links open the mail app instead. */
  readonly external: boolean;
}

/** E-mail, LinkedIn and GitHub, in that order. Never a phone number. */
export function profileLinks(): ProfileLink[] {
  return [
    {
      id: 'email',
      label: ui.contact.email,
      href: `mailto:${profile.email}`,
      display: profile.email,
      icon: Mail,
      external: false,
    },
    {
      id: 'linkedin',
      label: ui.contact.linkedin,
      href: profile.links.linkedin,
      display: displayUrl(profile.links.linkedin),
      icon: UsersRound,
      external: true,
    },
    {
      id: 'github',
      label: ui.contact.github,
      href: profile.links.github,
      display: displayUrl(profile.links.github),
      icon: CodeXml,
      external: true,
    },
  ];
}

/** `target` and `rel` for a link that leaves the site. */
export const NEW_TAB = { target: '_blank', rel: 'noopener' } as const;

/** Read after the text of a link that opens in a new tab. */
export function NewTabHint() {
  return <span class="lh-sr-only"> {ui.appCommon.newTab}</span>;
}

/**
 * The CV's metrics ("from 100% to 5%", "more than 5x", "more than 100 TB", "300+"). The text is
 * left exactly as written; only the figures get bolder type.
 */
const METRIC = /(?:more than |from )?\d+(?:%|x\b|\+|\s?TB\b)(?: to \d+%)?/g;

/** Splits `text` around its metrics so they can be emphasized. */
export function withMetrics(text: string): ComponentChildren[] {
  const parts: ComponentChildren[] = [];
  let last = 0;
  for (const match of text.matchAll(METRIC)) {
    const start = match.index;
    if (start > last) parts.push(text.slice(last, start));
    parts.push(
      <strong class="app-metric" key={start}>
        {match[0]}
      </strong>,
    );
    last = start + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** The control that leaves a detail view for its list. */
export function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" class="app-back" onClick={onClick}>
      <ChevronLeft aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

/** The nearest ancestor that scrolls (the window body), or null. */
export function scrollParent(element: Element | null | undefined): HTMLElement | null {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

/**
 * For a detail view that replaced a list: scrolls the window back to the top and moves focus to
 * the view's heading (give it `tabIndex={-1}`), so keyboard and screen reader users land on what
 * just opened.
 */
export function useLandOnMount<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const scroller = scrollParent(element);
    if (scroller) scroller.scrollTop = 0;
    element.focus({ preventScroll: true });
  }, []);
  return ref;
}

/**
 * The way back from a detail view: remembers the list's scroll position and which item opened the
 * detail, then restores both once the list is back on screen.
 */
export function useReturnPoint<T extends HTMLElement>(showingList: boolean) {
  const root = useRef<T>(null);
  const saved = useRef<{ scrollTop: number; focusId: string } | null>(null);

  useEffect(() => {
    const point = saved.current;
    if (!showingList || !point) return;
    saved.current = null;
    const scroller = scrollParent(root.current);
    if (scroller) scroller.scrollTop = point.scrollTop;
    document.getElementById(point.focusId)?.focus({ preventScroll: true });
  }, [showingList]);

  return {
    root,
    /** Call before switching to the detail view, with the id of the control that opened it. */
    leave(focusId: string) {
      saved.current = { scrollTop: scrollParent(root.current)?.scrollTop ?? 0, focusId };
    },
  };
}

/**
 * While `active` (a detail view replaces its list in the compact layout), the phone's Back calls
 * `close` instead of leaving the desktop: the view gets a history entry of its own, which goes away
 * when the view closes some other way (src/app/navigation.ts, `pushLayer`).
 */
export function useBackLayer(active: boolean, close: () => void): void {
  // Outside a desktop (an app rendered on its own) there is no history to stack on.
  const pushLayer = useContext(OSContext)?.pushLayer;
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!active || !pushLayer) return;
    return pushLayer(() => latest.current());
  }, [active, pushLayer]);
}

/**
 * Esc inside a detail view goes back to the list first; the window closes on the next Esc. The
 * window's own handler skips an event that is already handled.
 */
export function escapeTo(back: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    back();
  };
}
