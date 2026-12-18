/**
 * The room's loading indicator: a thin progress bar with the current stage under it. It shows
 * real progress through the three stages the room reports, then fades out as the canvas fades
 * in. If the room cannot run, it gives way to a short note.
 *
 * Plain DOM, no framework: it ships in the entry chunk.
 */

import { ui } from '../content/ui-strings';
import type { LoadProgress, LoadStage } from '../room/core/AssetLoader';

/** Where each stage starts on the bar and how much of it the stage fills. */
export const STAGE_SPANS: Readonly<Record<LoadStage, readonly [start: number, span: number]>> = {
  engine: [0, 0.3],
  assets: [0.3, 0.5],
  compile: [0.8, 0.2],
};

/** Overall progress (0 to 1) for a stage report. */
export function overallProgress({ stage, value }: LoadProgress): number {
  const [start, span] = STAGE_SPANS[stage];
  return start + span * Math.min(Math.max(value, 0), 1);
}

export interface LoaderView {
  /** Shows the loader at the start of the `engine` stage. */
  start(): void;
  progress(progress: LoadProgress): void;
  /** Fills the bar, announces that the room is ready and hides the loader. */
  done(): void;
  /** Replaces the loader with a note that the room cannot run. */
  fail(): void;
}

const HIDE_AFTER_MS = 450;

export function createLoader(doc: Document = document): LoaderView {
  const root = doc.getElementById('loader');
  const bar = root?.querySelector<HTMLElement>('[role="progressbar"]') ?? null;
  const label = root?.querySelector<HTMLElement>('.loader__stage') ?? null;
  const status = doc.getElementById('room-status');
  const reducedMotion =
    typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let shown = 0;
  let finished = false;

  const render = (value: number, stage: LoadStage | 'ready'): void => {
    // Progress only moves forward, even if a stage reports out of order.
    shown = Math.max(shown, value);
    const percent = Math.round(shown * 100);
    root?.style.setProperty('--progress', shown.toFixed(3));
    root?.setAttribute('data-stage', stage);
    if (bar) {
      bar.setAttribute('aria-valuenow', String(percent));
      const text = stage === 'ready' ? ui.hud.loaded : ui.hud.loadingStages[stage];
      bar.setAttribute('aria-valuetext', `${text}, ${percent}%`);
    }
    if (label && stage !== 'ready') label.textContent = ui.hud.loadingStages[stage];
  };

  const hide = (): void => {
    if (!root) return;
    root.classList.add('is-leaving');
    const finish = () => {
      root.hidden = true;
    };
    if (reducedMotion) finish();
    else setTimeout(finish, HIDE_AFTER_MS);
  };

  return {
    start() {
      if (!root) return;
      root.hidden = false;
      render(0, 'engine');
    },
    progress(progress) {
      if (finished) return;
      render(overallProgress(progress), progress.stage);
    },
    done() {
      if (finished) return;
      finished = true;
      render(1, 'ready');
      if (status) status.textContent = ui.hud.loaded;
      hide();
    },
    fail() {
      finished = true;
      if (root) root.hidden = true;
      if (status) {
        status.textContent = ui.hud.roomUnavailable;
        status.classList.add('is-visible');
      }
    },
  };
}
