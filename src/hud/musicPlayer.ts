/**
 * The music player: a small panel at the bottom right of the room that the radio opens and
 * closes. Play and pause, a seek bar, the mute switch (the site's sound setting, shared with the
 * rest of the site) and a volume slider, with the track's title, artist and license.
 *
 * It loads on demand (`./music.ts`), only while music is on (`features.music` and a track). The
 * audio is a plain `<audio preload="none">`: nothing downloads until the first play. The first
 * time the panel opens it starts playing, unless the site is muted; closing the panel keeps the
 * music going, like turning away from a radio. The panel slides in, or just appears under reduced
 * motion.
 *
 * Plain DOM, no framework, so the chunk stays small.
 */

import './musicPlayer.css';
import { effect, type Signal } from '@preact/signals-core';
import { settings as appSettings } from '../app/settings';
import type { MusicTrack } from '../content/music';
import { ui } from '../content/ui-strings';

export const MUSIC_PLAYER = {
  /** Starting volume, 0 to 1: music in the background, not a concert. */
  volume: 0.6,
  /** The slide's length in ms; musicPlayer.css uses the same. */
  slideMs: 240,
  /** Seek bar steps over the whole track. */
  seekSteps: 1000,
} as const;

export interface MusicPlayerOptions {
  track: MusicTrack | null;
  /** The site's mute setting and the reduced-motion preference. Defaults to the app's. */
  settings?: { muted: Signal<boolean>; reducedMotion: { readonly value: boolean } };
  /** Where the panel goes. Defaults to `document.body`. */
  container?: HTMLElement;
  /** Tests pass a fake. */
  createAudio?: () => HTMLAudioElement;
}

export interface MusicPlayer {
  readonly element: HTMLElement;
  readonly audio: HTMLAudioElement;
  readonly isOpen: boolean;
  readonly isPlaying: boolean;
  open(): void;
  close(): void;
  toggle(): void;
  play(): Promise<void>;
  pause(): void;
  dispose(): void;
}

/** `m:ss`, or the unknown-time dash when the duration is not known yet. */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return ui.music.unknownTime;
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

const svg = (body: string): string =>
  `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">${body}</svg>`;
const stroke = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"';
const ICONS = {
  play: svg(
    '<path fill="currentColor" d="M8.5 5.6v12.8a.8.8 0 0 0 1.2.7l10-6.4a.8.8 0 0 0 0-1.4l-10-6.4a.8.8 0 0 0-1.2.7z"/>',
  ),
  pause: svg(
    '<rect fill="currentColor" x="6.5" y="5" width="4" height="14" rx="1.2"/><rect fill="currentColor" x="13.5" y="5" width="4" height="14" rx="1.2"/>',
  ),
  sound: svg(
    `<path fill="currentColor" d="M4 9.5h3.2L11.5 6v12l-4.3-3.5H4z"/><path ${stroke} d="M15 9.5a3.5 3.5 0 0 1 0 5M17.5 7a7 7 0 0 1 0 10"/>`,
  ),
  muted: svg(
    `<path fill="currentColor" d="M4 9.5h3.2L11.5 6v12l-4.3-3.5H4z"/><path ${stroke} d="m15 9.5 5 5m0-5-5 5"/>`,
  ),
  close: svg(`<path ${stroke} d="m7 7 10 10M17 7 7 17"/>`),
} as const;

const TEMPLATE = `
<div class="music-player__head">
  <span class="music-player__bars" aria-hidden="true"><i></i><i></i><i></i></span>
  <div class="music-player__meta">
    <p class="music-player__title"></p>
    <p class="music-player__artist"></p>
  </div>
  <button type="button" class="music-player__icon music-player__close">${ICONS.close}</button>
</div>
<div class="music-player__seek">
  <input type="range" class="music-player__range music-player__position" min="0" max="${MUSIC_PLAYER.seekSteps}" step="1" value="0" />
  <div class="music-player__times" aria-hidden="true">
    <span class="music-player__elapsed"></span><span class="music-player__total"></span>
  </div>
</div>
<div class="music-player__controls">
  <button type="button" class="music-player__play"></button>
  <button type="button" class="music-player__icon music-player__mute">${ICONS.sound}</button>
  <input type="range" class="music-player__range music-player__volume" min="0" max="100" step="1" />
</div>
<p class="music-player__credit"><span class="music-player__license"></span><a class="music-player__source" target="_blank" rel="noopener noreferrer"></a></p>
<p class="music-player__status" role="status"></p>
`;

function part<T extends Element>(root: Element, name: string): T {
  const found = root.querySelector<T>(`.music-player__${name}`);
  if (!found) throw new Error(`The music player has no ${name}.`);
  return found;
}

export function createMusicPlayer(options: MusicPlayerOptions): MusicPlayer {
  const settings = options.settings ?? appSettings;
  const { track } = options;
  const doc = document;
  const container = options.container ?? doc.body;

  const audio = options.createAudio?.() ?? doc.createElement('audio');
  audio.preload = 'none';
  audio.loop = true;
  audio.volume = MUSIC_PLAYER.volume;
  if (track) audio.src = track.src;

  const root = doc.createElement('section');
  root.className = 'music-player';
  root.setAttribute('aria-label', ui.music.player);
  root.hidden = true;
  root.innerHTML = TEMPLATE;

  const title = part<HTMLElement>(root, 'title');
  const artist = part<HTMLElement>(root, 'artist');
  const closeButton = part<HTMLButtonElement>(root, 'close');
  const position = part<HTMLInputElement>(root, 'position');
  const elapsed = part<HTMLElement>(root, 'elapsed');
  const total = part<HTMLElement>(root, 'total');
  const playButton = part<HTMLButtonElement>(root, 'play');
  const muteButton = part<HTMLButtonElement>(root, 'mute');
  const volume = part<HTMLInputElement>(root, 'volume');
  const license = part<HTMLElement>(root, 'license');
  const source = part<HTMLAnchorElement>(root, 'source');
  const status = part<HTMLElement>(root, 'status');

  title.textContent = track?.title ?? ui.music.noTrack;
  artist.textContent = track?.artist ?? '';
  license.textContent = track?.license ?? '';
  if (track?.sourceUrl) {
    source.href = track.sourceUrl;
    source.textContent = ui.music.source;
  } else {
    source.remove();
  }
  closeButton.setAttribute('aria-label', ui.music.close);
  position.setAttribute('aria-label', ui.music.seek);
  muteButton.setAttribute('aria-label', ui.sound.mute);
  volume.setAttribute('aria-label', ui.music.volume);
  if (!track) {
    playButton.disabled = true;
    position.disabled = true;
  }

  let isOpen = false;
  let started = false;
  let seeking = false;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;

  const showStatus = (text: string): void => {
    status.textContent = text;
    root.toggleAttribute('data-failed', text !== '');
  };

  const showPlaying = (): void => {
    const playing = !audio.paused;
    root.toggleAttribute('data-playing', playing);
    playButton.innerHTML = playing ? ICONS.pause : ICONS.play;
    playButton.setAttribute('aria-label', playing ? ui.music.pause : ui.music.play);
  };

  const showTime = (): void => {
    const duration = audio.duration;
    const known = Number.isFinite(duration) && duration > 0;
    const now = audio.currentTime || 0;
    elapsed.textContent = formatTime(now);
    total.textContent = formatTime(known ? duration : Number.NaN);
    if (track) position.disabled = !known;
    if (!seeking) {
      position.value = String(known ? Math.round((now / duration) * MUSIC_PLAYER.seekSteps) : 0);
    }
    const fill = (Number(position.value) / MUSIC_PLAYER.seekSteps) * 100;
    root.style.setProperty('--music-position', `${fill.toFixed(1)}%`);
    position.setAttribute(
      'aria-valuetext',
      ui.music.timeOf(formatTime(now), formatTime(known ? duration : Number.NaN)),
    );
  };

  const showVolume = (): void => {
    const percent = Math.round(audio.volume * 100);
    volume.value = String(percent);
    volume.setAttribute('aria-valuetext', `${percent}%`);
    root.style.setProperty('--music-volume', `${percent}%`);
  };

  const play = async (): Promise<void> => {
    if (!track) return;
    showStatus('');
    try {
      await audio.play();
    } catch (error) {
      // A blocked autoplay (no user gesture yet) just leaves the play button to press.
      const name = (error as { name?: string } | null)?.name;
      if (name !== 'NotAllowedError' && name !== 'AbortError') showStatus(ui.music.failed);
    }
    showPlaying();
  };

  const pause = (): void => {
    audio.pause();
    showPlaying();
  };

  const open = (): void => {
    if (isOpen) return;
    isOpen = true;
    if (hideTimer !== null) clearTimeout(hideTimer);
    hideTimer = null;
    root.hidden = false;
    // Lay the closed state out first, so the slide has somewhere to start from.
    if (!settings.reducedMotion.value) void root.offsetWidth;
    root.classList.add('is-open');
    if (!started) {
      started = true;
      if (!settings.muted.value) void play();
    }
  };

  const close = (): void => {
    if (!isOpen) return;
    isOpen = false;
    root.classList.remove('is-open');
    if (root.contains(doc.activeElement)) (doc.activeElement as HTMLElement | null)?.blur();
    if (settings.reducedMotion.value) {
      root.hidden = true;
      return;
    }
    hideTimer = setTimeout(() => {
      hideTimer = null;
      if (!isOpen) root.hidden = true;
    }, MUSIC_PLAYER.slideMs);
  };

  // --- Wiring -----------------------------------------------------------------------------------
  const listeners: Array<() => void> = [];
  const on = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
  ): void => {
    target.addEventListener(type, listener as EventListener);
    listeners.push(() => target.removeEventListener(type, listener as EventListener));
  };

  on(playButton, 'click', () => {
    if (audio.paused) void play();
    else pause();
  });
  on(closeButton, 'click', close);
  on(muteButton, 'click', () => {
    settings.muted.value = !settings.muted.value;
  });
  on(volume, 'input', () => {
    audio.volume = Number(volume.value) / 100;
    // Turning the volume up means "I want to hear it".
    if (audio.volume > 0 && settings.muted.value) settings.muted.value = false;
    showVolume();
  });
  on(position, 'pointerdown', () => {
    seeking = true;
  });
  on(position, 'input', () => {
    const duration = audio.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    audio.currentTime = (Number(position.value) / MUSIC_PLAYER.seekSteps) * duration;
    showTime();
  });
  on(position, 'change', () => {
    seeking = false;
  });
  on(position, 'pointerup', () => {
    seeking = false;
  });
  on(root, 'keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
  });
  on(audio, 'play', showPlaying);
  on(audio, 'pause', showPlaying);
  on(audio, 'ended', showPlaying);
  on(audio, 'timeupdate', showTime);
  on(audio, 'durationchange', showTime);
  on(audio, 'loadedmetadata', showTime);
  on(audio, 'volumechange', showVolume);
  on(audio, 'error', () => {
    if (track) showStatus(ui.music.failed);
    showPlaying();
  });

  // The mute switch is the site's sound setting.
  const stopMute = effect(() => {
    const muted = settings.muted.value;
    audio.muted = muted;
    muteButton.setAttribute('aria-pressed', String(muted));
    muteButton.innerHTML = muted ? ICONS.muted : ICONS.sound;
    root.toggleAttribute('data-muted', muted);
  });

  showPlaying();
  showTime();
  showVolume();
  container.append(root);

  return {
    element: root,
    audio,
    get isOpen() {
      return isOpen;
    },
    get isPlaying() {
      return !audio.paused;
    },
    open,
    close,
    toggle: () => (isOpen ? close() : open()),
    play,
    pause,
    dispose() {
      stopMute();
      for (const remove of listeners) remove();
      if (hideTimer !== null) clearTimeout(hideTimer);
      audio.pause();
      audio.removeAttribute('src');
      root.remove();
    },
  };
}
