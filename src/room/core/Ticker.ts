/**
 * The on-demand render loop. Nothing renders unless something asks:
 *
 * - `requestFrame()` asks for one frame (the controls moved, the window resized, a setting changed);
 * - an updater added with `add()` runs every frame and returns `true` while it still needs frames
 *   (orbit damping settling, a behavior animating, a tween running);
 * - an ambient updater added with `addAmbient()` (a chair swaying) keeps frames coming for as
 *   long as it is registered. `ambientFps` can cap those frames (30 on the low tier); frames
 *   anything else asks for are never capped.
 *
 * The loop stops when nothing needs another frame. It never runs while the tab is hidden or
 * while `setPaused(true)` holds it (the desktop is open); a frame requested meanwhile is drawn on
 * resume.
 */

/** Per-frame work. `delta` and `elapsed` are in seconds. Return `true` to keep frames coming. */
export type FrameUpdater = (delta: number, elapsed: number) => boolean | undefined;

/** Ambient per-frame work: it runs on every frame drawn while it is registered. */
export type AmbientUpdater = (delta: number, elapsed: number) => void;

export interface TickerOptions {
  /** Draws the scene. Runs once per frame, after the updaters. */
  render: () => void;
  /**
   * Gets the time between two frames of one continuous run (in ms), which measures how fast the
   * device renders. Not called for the first frame after an idle period, nor after a display
   * frame the ambient cap skipped.
   */
  onFrameTime?: (ms: number) => void;
  /**
   * Frame-rate cap for the frames only ambient updaters need, in frames per second. Zero or
   * absent draws them on every display frame.
   */
  ambientFps?: number;
  /** Defaults to `document`; tests pass a fake or null. */
  document?: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'> | null;
  /** Defaults to `requestAnimationFrame`. */
  requestAnimationFrame?: (callback: FrameRequestCallback) => number;
  cancelAnimationFrame?: (handle: number) => void;
}

/** A frame delta never exceeds this, so animations do not jump after a stall. */
const MAX_DELTA = 0.1;

/**
 * Display frames this close to the ambient interval count as due: `requestAnimationFrame`
 * timestamps jitter, and a 60 Hz display must still give an exact 30 fps.
 */
const AMBIENT_SLACK_MS = 4;

export class Ticker {
  /** Frames drawn since start: the debug panel's FPS counter reads it. */
  frames = 0;

  private readonly updaters = new Set<FrameUpdater>();
  private readonly ambient = new Set<AmbientUpdater>();
  private readonly options: TickerOptions;
  private readonly doc: TickerOptions['document'];
  private readonly raf: (callback: FrameRequestCallback) => number;
  private readonly caf: (handle: number) => void;
  /** Milliseconds between ambient-only frames; 0 draws every display frame. */
  private readonly ambientInterval: number;
  private handle = 0;
  private pending = false;
  private paused = false;
  private disposed = false;
  /** Time of the previous frame drawn in this run, or null when the next frame starts a run. */
  private lastTime: number | null = null;
  /** The regular updaters asked for another frame. */
  private wantsMore = false;
  /** The ambient cap skipped the previous display frame. */
  private skipped = false;
  private elapsed = 0;

  constructor(options: TickerOptions) {
    this.options = options;
    this.doc = options.document === undefined ? globalThis.document : options.document;
    this.raf = options.requestAnimationFrame ?? ((cb) => globalThis.requestAnimationFrame(cb));
    this.caf = options.cancelAnimationFrame ?? ((h) => globalThis.cancelAnimationFrame(h));
    const fps = options.ambientFps ?? 0;
    this.ambientInterval = fps > 0 ? 1000 / fps : 0;
    this.doc?.addEventListener('visibilitychange', this.onVisibility);
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /** Whether a frame is scheduled. */
  get isRunning(): boolean {
    return this.handle !== 0;
  }

  /** Whether ambient work keeps the loop running continuously. */
  get hasAmbient(): boolean {
    return this.ambient.size > 0;
  }

  /** Adds per-frame work and asks for a frame. Returns a function that removes it. */
  add(updater: FrameUpdater): () => void {
    this.updaters.add(updater);
    this.requestFrame();
    return () => {
      this.updaters.delete(updater);
    };
  }

  /**
   * Adds ambient work: it runs on every frame drawn and keeps frames coming, at `ambientFps` at
   * most when nothing else needs them. Returns a function that removes it.
   */
  addAmbient(updater: AmbientUpdater): () => void {
    this.ambient.add(updater);
    this.requestFrame();
    return () => {
      this.ambient.delete(updater);
    };
  }

  /** Asks for one frame. Cheap to call many times: at most one frame is scheduled. */
  requestFrame(): void {
    this.pending = true;
    this.schedule();
  }

  /** Holds the loop (the desktop is open) or releases it. Releasing draws a fresh frame. */
  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      this.cancel();
    } else {
      this.requestFrame();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.cancel();
    this.updaters.clear();
    this.ambient.clear();
    this.doc?.removeEventListener('visibilitychange', this.onVisibility);
  }

  private canRun(): boolean {
    return !this.disposed && !this.paused && !this.doc?.hidden;
  }

  private schedule(): void {
    if (this.handle !== 0 || !this.canRun()) return;
    this.handle = this.raf(this.tick);
  }

  private cancel(): void {
    if (this.handle !== 0) this.caf(this.handle);
    this.handle = 0;
    // The next frame starts a new run: its delta must not include the pause.
    this.lastTime = null;
    this.wantsMore = false;
    this.skipped = false;
  }

  /** Only capped ambient work wants this display frame, and its interval has not passed. */
  private ambientCapped(now: number): boolean {
    return (
      this.ambientInterval > 0 &&
      !this.pending &&
      !this.wantsMore &&
      this.lastTime !== null &&
      now - this.lastTime < this.ambientInterval - AMBIENT_SLACK_MS
    );
  }

  private readonly onVisibility = (): void => {
    if (this.doc?.hidden) {
      this.cancel();
    } else if (!this.paused) {
      this.requestFrame();
    }
  };

  private readonly tick = (now: number): void => {
    this.handle = 0;
    if (!this.canRun()) return;

    if (this.ambientCapped(now)) {
      this.skipped = true;
      this.schedule();
      return;
    }

    const continuing = this.lastTime !== null;
    const gap = continuing ? now - (this.lastTime ?? now) : 0;
    const delta = Math.min(gap / 1000, MAX_DELTA);
    if (continuing && !this.skipped) this.options.onFrameTime?.(gap);
    this.skipped = false;
    this.elapsed += delta;
    this.pending = false;

    let more = false;
    for (const update of this.updaters) {
      if (update(delta, this.elapsed) === true) more = true;
    }
    for (const update of this.ambient) update(delta, this.elapsed);
    this.options.render();
    this.frames += 1;
    this.wantsMore = more;

    if (more || this.pending || this.ambient.size > 0) {
      this.lastTime = now;
      this.schedule();
    } else {
      this.lastTime = null;
    }
  };
}
