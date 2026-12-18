import { X } from 'lucide-preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { initials } from '../content/profile';
import { ui } from '../content/ui-strings';
import { useOS } from './context';
import { focusSoon } from './util';

const TITLE_ID = 'lh-about-site-title';

/** The small "About this site" panel the site menu opens. Esc or the close button dismiss it. */
export function AboutSite() {
  const { aboutSiteOpen } = useOS();
  const open = aboutSiteOpen.value;
  const panel = useRef<HTMLElement>(null);

  // Focus the panel in the commit that renders it, before the menu that opened it decides where
  // focus should go back to.
  useLayoutEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true });
  }, [open]);

  if (!open) return null;
  const text = ui.desktop.aboutSite;
  const close = () => {
    aboutSiteOpen.value = false;
    focusSoon(() => document.getElementById('lh-menu-site'));
  };

  return (
    <section
      ref={panel}
      class="lh-about-site lh-glass lh-glass--strong"
      role="dialog"
      aria-labelledby={TITLE_ID}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          close();
        }
      }}
    >
      <button type="button" class="lh-about-site__close" aria-label={text.close} onClick={close}>
        <X aria-hidden="true" />
      </button>
      <span class="lh-about-site__mark" aria-hidden="true">
        {initials()}
      </span>
      <h2 id={TITLE_ID} class="lh-about-site__title">
        {text.title}
      </h2>
      <p class="lh-about-site__lead">{text.lead}</p>
      {text.body.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </section>
  );
}
