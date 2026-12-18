/**
 * The room's sound. Browsers only let audio start after a user gesture, so the `AudioContext`
 * is created lazily: on the first gesture anywhere on the page, or on the first `play()` (which
 * runs from a click or a key press anyway). Until then nothing audio-related exists.
 *
 * It respects the visitor's mute setting and never throws: without Web Audio, or when the
 * browser refuses, every call is a quiet no-op.
 */

import { SOUNDS, type SoundName, type SoundOptions } from './sfx';

export type { SoundName, SoundOptions } from './sfx';

/** What behaviors need from the audio: play a named effect. */
export interface SoundPlayer {
  play(name: SoundName, options?: SoundOptions): void;
}

export type AudioState = 'idle' | 'running' | 'suspended' | 'unavailable';

export interface AudioManagerOptions {
  /** The visitor's mute setting (`settings.muted`). Read on every play. */
  muted: { readonly value: boolean };
  /** Builds the context. Defaults to `new AudioContext()`; return null without Web Audio. */
  createContext?: () => AudioContext | null;
  /** Where the first gesture is heard. Defaults to `window`; null does not listen. */
  gestureTarget?: EventTarget | null;
}

/** Overall volume: the effects are accents, not music. */
export const MASTER_VOLUME = 0.6;

const GESTURES = ['pointerdown', 'pointerup', 'keydown', 'touchend'] as const;

function defaultContext(): AudioContext | null {
  const Context = globalThis.AudioContext;
  return typeof Context === 'function' ? new Context({ latencyHint: 'interactive' }) : null;
}

/**
 * Whether the browser counts the event as a user activation, which lets audio start. A touch
 * activates on release, a mouse on press; Escape never does.
 */
function activates(event: Event): boolean {
  const pointerType = (event as PointerEvent).pointerType;
  switch (event.type) {
    case 'pointerdown':
      return pointerType === 'mouse';
    case 'pointerup':
      return pointerType !== 'mouse';
    case 'keydown':
      return (event as KeyboardEvent).key !== 'Escape';
    default:
      return true;
  }
}

export class AudioManager implements SoundPlayer {
  /** Effects started since load: the `?e2e` hook and the tests read it. */
  played = 0;

  private readonly muted: { readonly value: boolean };
  private readonly createContext: () => AudioContext | null;
  private readonly gestureTarget: EventTarget | null;
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private unavailable = false;
  private listening = false;

  constructor(options: AudioManagerOptions) {
    this.muted = options.muted;
    this.createContext = options.createContext ?? defaultContext;
    this.gestureTarget =
      options.gestureTarget === undefined ? (globalThis as EventTarget) : options.gestureTarget;
    this.listen(true);
  }

  get state(): AudioState {
    if (this.unavailable) return 'unavailable';
    if (!this.context) return 'idle';
    return this.context.state === 'running' ? 'running' : 'suspended';
  }

  /**
   * Creates the context, or resumes it. Call it from a user gesture. Returns whether there is a
   * context to play on (it may still be resuming).
   */
  unlock(): boolean {
    if (this.unavailable) return false;
    try {
      if (!this.context) {
        const context = this.createContext();
        if (!context) {
          this.markUnavailable();
          return false;
        }
        const master = context.createGain();
        master.gain.value = MASTER_VOLUME;
        master.connect(context.destination);
        this.context = context;
        this.master = master;
      }
      if (this.context.state === 'suspended') {
        this.context.resume().catch(() => {});
      }
      if (this.context.state === 'running') this.listen(false);
      return true;
    } catch {
      this.markUnavailable();
      return false;
    }
  }

  /** Plays an effect now, unless the visitor muted the site. Never throws. */
  play(name: SoundName, options?: SoundOptions): void {
    if (this.muted.value || !this.unlock()) return;
    const context = this.context;
    const master = this.master;
    if (!context || !master) return;
    try {
      SOUNDS[name](context, master, context.currentTime, options);
      this.played += 1;
    } catch {
      // A browser quirk in one effect must never break the room.
    }
  }

  dispose(): void {
    this.listen(false);
    const context = this.context;
    this.context = null;
    this.master = null;
    context?.close().catch(() => {});
  }

  private markUnavailable(): void {
    this.unavailable = true;
    this.context = null;
    this.master = null;
    this.listen(false);
  }

  private listen(on: boolean): void {
    const target = this.gestureTarget;
    if (!target || on === this.listening) return;
    this.listening = on;
    for (const type of GESTURES) {
      if (on) target.addEventListener(type, this.onGesture, { capture: true, passive: true });
      else target.removeEventListener(type, this.onGesture, { capture: true });
    }
  }

  private readonly onGesture = (event: Event): void => {
    // A muted visitor gets no context at all; the first gesture after unmuting creates it.
    if (this.muted.value || !activates(event)) return;
    this.unlock();
  };
}
