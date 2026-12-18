/**
 * Ambient animations: motion nobody asked for, like the chair swaying (later the curtain and the
 * LED board). While any runs, the room renders continuously (`Ticker.addAmbient`, capped at
 * 30 fps on the low tier). Under `prefers-reduced-motion` they all stop, put their nodes back
 * at rest, and the room returns to pure on-demand rendering.
 *
 * The ambient clock restarts at zero whenever ambient motion starts, so an animation that starts
 * from its rest pose at time zero never jumps.
 */

import type { AmbientUpdater } from './Ticker';

export interface AmbientAnimation {
  /**
   * Advances the animation. `time` (seconds on the ambient clock) drives the pose; `delta` is the
   * frame time, for rate limits. A zero `delta` means the pose is being set rather than animated
   * (the first frame of a run, or a freeze): apply everything at once.
   */
  update(delta: number, time: number): void;
  /** Puts the node back in its rest pose: ambient motion stopped. */
  rest(): void;
}

/** The parts of a signal this module reads (a `ReadonlySignal<boolean>` fits). */
export interface BooleanSource {
  readonly value: boolean;
  subscribe(listener: (value: boolean) => void): () => void;
}

export interface AmbientTicker {
  addAmbient(updater: AmbientUpdater): () => void;
  requestFrame(): void;
}

export class AmbientMotion {
  private readonly animations = new Set<AmbientAnimation>();
  private readonly ticker: AmbientTicker;
  private readonly unsubscribe: () => void;
  private stopTicker: (() => void) | null = null;
  private enabled = false;
  private time = 0;
  private frozenAt: number | null = null;

  constructor(ticker: AmbientTicker, reducedMotion: BooleanSource) {
    this.ticker = ticker;
    // `subscribe` calls back at once with the current value.
    this.unsubscribe = reducedMotion.subscribe((reduced) => this.setEnabled(!reduced));
  }

  /** Whether ambient animations are running (and keeping the room rendering). */
  get running(): boolean {
    return this.stopTicker !== null;
  }

  /** Whether motion is allowed (no reduced-motion preference). */
  get allowed(): boolean {
    return this.enabled;
  }

  /** Seconds on the ambient clock. */
  get clock(): number {
    return this.frozenAt ?? this.time;
  }

  /** Registers an animation. Returns a function that removes it and puts its node at rest. */
  add(animation: AmbientAnimation): () => void {
    this.animations.add(animation);
    this.sync();
    return () => {
      if (!this.animations.delete(animation)) return;
      animation.rest();
      this.sync();
      this.ticker.requestFrame();
    };
  }

  /**
   * Holds every ambient animation at its pose for `time` seconds, or lets them run on from there
   * with null. Nothing moves while frozen, so the room stops rendering continuously. The `?e2e`
   * hook uses it for deterministic poses (zero is the rest pose).
   */
  freeze(time: number | null): void {
    if (time === null) {
      if (this.frozenAt !== null) this.time = this.frozenAt;
      this.frozenAt = null;
    } else {
      this.frozenAt = time;
      // A zero delta sets the pose at once (see `AmbientAnimation.update`).
      if (this.enabled) for (const animation of this.animations) animation.update(0, time);
    }
    this.sync(false);
    this.ticker.requestFrame();
  }

  dispose(): void {
    this.unsubscribe();
    this.stopTicker?.();
    this.stopTicker = null;
    this.animations.clear();
  }

  private setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) {
      for (const animation of this.animations) animation.rest();
    }
    this.sync();
    // Draw the rest pose (or the first moving frame).
    this.ticker.requestFrame();
  }

  /** Runs the ambient updater exactly while something can move. `restart` rewinds the clock. */
  private sync(restart = true): void {
    const wanted = this.enabled && this.animations.size > 0 && this.frozenAt === null;
    if (wanted && !this.stopTicker) {
      if (restart) this.time = 0;
      this.stopTicker = this.ticker.addAmbient(this.step);
    } else if (!wanted && this.stopTicker) {
      this.stopTicker();
      this.stopTicker = null;
    }
  }

  private readonly step = (delta: number): void => {
    this.time += delta;
    for (const animation of this.animations) animation.update(delta, this.time);
  };
}
