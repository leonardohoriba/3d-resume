import '../styles/apps-about.css';

import { ChevronRight, MapPin } from 'lucide-preact';
import type { AppId } from '../../app/apps';
import { initials, profile, ui } from '../../content';
import { AppIcon } from '../icons/AppIcon';
import { NEW_TAB, NewTabHint, profileLinks } from './common';
import type { AppProps } from './types';

/** The apps the "Keep exploring" list opens, in order. */
const NEXT_APPS = ['experience', 'projects', 'resume'] as const satisfies readonly AppId[];

/**
 * Who Leonardo is: avatar, name, headline, location and links up top, the story in a readable
 * column, and a side column with languages and shortcuts to the other apps. It opens on its own
 * the first time someone visits the desktop.
 */
export default function About({ windowId, openApp }: AppProps) {
  const id = (name: string) => `${windowId}-${name}`;
  const text = ui.aboutApp;

  return (
    <article class="app about" aria-labelledby={id('name')}>
      <header class="about-hero">
        <div class="about-avatar" aria-hidden="true">
          {profile.avatar ? <img src={profile.avatar} alt="" /> : <span>{initials()}</span>}
        </div>
        <div class="about-hero__text">
          <h3 id={id('name')} class="app-title about-name">
            {profile.name}
          </h3>
          <p class="about-headline">{profile.headline}</p>
          <p class="about-location">
            <MapPin aria-hidden="true" />
            <span class="lh-sr-only">{text.location}: </span>
            {profile.location}
          </p>
          <ul class="about-links" aria-label={text.links}>
            {profileLinks().map((link) => {
              const Icon = link.icon;
              return (
                <li key={link.id}>
                  <a
                    class="app-chip"
                    href={link.href}
                    title={link.display}
                    {...(link.external ? NEW_TAB : {})}
                  >
                    <Icon aria-hidden="true" />
                    <span>{link.label}</span>
                    {link.external && <NewTabHint />}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      </header>

      <div class="about-body">
        <section class="about-story" aria-labelledby={id('story')}>
          <h4 id={id('story')} class="lh-sr-only">
            {text.story}
          </h4>
          {profile.story.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </section>

        <aside class="about-aside">
          <nav class="about-panel" aria-labelledby={id('next')}>
            <h4 id={id('next')} class="app-eyebrow">
              {text.explore}
            </h4>
            <ul class="about-next">
              {NEXT_APPS.map((appId) => (
                <li key={appId}>
                  <button type="button" class="about-next__btn" onClick={() => openApp(appId)}>
                    <AppIcon appId={appId} class="about-next__tile" />
                    <span class="about-next__text">
                      <span class="about-next__name">{ui.apps[appId]}</span>
                      <span class="about-next__hint">{text.exploreHints[appId]}</span>
                    </span>
                    <ChevronRight class="about-next__chevron" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <section class="about-panel" aria-labelledby={id('languages')}>
            <h4 id={id('languages')} class="app-eyebrow">
              {text.languages}
            </h4>
            <ul class="about-langs">
              {profile.languages.map((language) => (
                <li key={language.code}>
                  <span class="about-langs__name">{language.name}</span>
                  <span class="about-langs__level">{language.level}</span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </article>
  );
}
