import '../styles/apps-contact.css';

import { ArrowUpRight, Check, CircleCheck, Copy, Mail, Send, TriangleAlert } from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { profile, ui } from '../../content';
import { NEW_TAB, NewTabHint, profileLinks } from './common';
import type { AppProps } from './types';

type CopyState = 'idle' | 'copied' | 'failed';

/** How long "Copied" stays on the button before it reads "Copy email" again. */
const COPIED_MS = 2400;

/**
 * How to reach Leonardo: the e-mail address (open it in the mail app, or copy it) and the
 * LinkedIn and GitHub profiles. No form, and never a phone number.
 */
export default function Contact({ windowId }: AppProps) {
  const id = (name: string) => `${windowId}-${name}`;
  const text = ui.contact;
  const [copy, setCopy] = useState<CopyState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const address = useRef<HTMLAnchorElement>(null);
  const webLinks = profileLinks().filter((link) => link.external);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copyEmail = async () => {
    clearTimeout(timer.current);
    try {
      if (!navigator.clipboard) throw new Error('The Clipboard API is not available.');
      await navigator.clipboard.writeText(profile.email);
      setCopy('copied');
      timer.current = setTimeout(() => setCopy('idle'), COPIED_MS);
    } catch {
      // Leave the address selected, so the visitor can copy it with the keyboard or the menu.
      const element = address.current;
      if (element) window.getSelection()?.selectAllChildren(element);
      setCopy('failed');
    }
  };

  return (
    <div class="app contact">
      {/* A div: a header here would be one more banner landmark (axe). */}
      <div class="contact-header">
        <h3 class="app-title">{text.title}</h3>
        <p class="app-lead">{text.lead}</p>
      </div>

      <section class="contact-email" aria-labelledby={id('email')}>
        <span class="contact-email__icon" aria-hidden="true">
          <Mail />
        </span>
        <div class="contact-email__body">
          <h4 id={id('email')} class="app-eyebrow">
            {text.email}
          </h4>
          <p class="contact-email__address">
            <a ref={address} href={`mailto:${profile.email}`}>
              {profile.email}
            </a>
          </p>
          <div class="contact-email__actions">
            <a class="app-button" href={`mailto:${profile.email}`}>
              <Send aria-hidden="true" />
              {text.sendEmail}
            </a>
            <button
              type="button"
              class="app-button app-button--ghost contact-copy"
              data-state={copy}
              onClick={copyEmail}
            >
              {copy === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copy === 'copied' ? text.copied : text.copyEmail}
            </button>
            {/* Always in the page, so screen readers announce the message when it appears. */}
            <p class="contact-status" role="status" data-state={copy}>
              {copy === 'copied' && (
                <>
                  <CircleCheck aria-hidden="true" />
                  {text.copiedStatus}
                </>
              )}
              {copy === 'failed' && (
                <>
                  <TriangleAlert aria-hidden="true" />
                  {text.copyFailed}
                </>
              )}
            </p>
          </div>
        </div>
      </section>

      <section class="contact-elsewhere" aria-labelledby={id('elsewhere')}>
        <h4 id={id('elsewhere')} class="app-eyebrow">
          {text.elsewhere}
        </h4>
        <ul class="contact-links">
          {webLinks.map((link) => {
            const Icon = link.icon;
            return (
              <li key={link.id}>
                <a class="contact-link" href={link.href} {...NEW_TAB}>
                  <span class="contact-link__icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <span class="contact-link__text">
                    <span class="contact-link__name">{link.label}</span>
                    <span class="contact-link__url">{link.display}</span>
                  </span>
                  <ArrowUpRight class="contact-link__arrow" aria-hidden="true" />
                  <NewTabHint />
                </a>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
