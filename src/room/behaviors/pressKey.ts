/**
 * `pressKey`: a keycap that sinks by `travel` along its local -Y, on a click and on the physical
 * key with the same `KeyboardEvent.code`. A click taps it: down fast, then back up with a slight
 * overshoot. A physical key holds it down until the key comes up. Each press plays a "pop".
 *
 * Shadows: every press ends exactly where it started, and a few millimeters of travel cannot show
 * in a shadow map that spans the room, so pressing never redraws the shadow map.
 */

import { Vector3 } from 'three';
import { easeOutBack, easeOutCubic } from '../util/easing';
import type { BehaviorFactory } from './types';

export const PRESS_KEY = {
  /** Seconds to go down. */
  down: 0.07,
  /** Seconds to come back up, overshoot included. */
  up: 0.12,
  /** `easeOutBack` strength: the cap rises about 10% of its travel above rest, then settles. */
  overshoot: 1.70158,
} as const;

/** Keys that press another code's keycap: the room has a single Ctrl key. */
export const KEY_ALIASES: Readonly<Record<string, string>> = { ControlRight: 'ControlLeft' };

/** Wider keys sound a little lower. */
const KEY_PITCH: Readonly<Record<string, number>> = { ControlLeft: 0.82 };

export type KeyPhase = 'idle' | 'down' | 'held' | 'up';

export const pressKey: BehaviorFactory<'pressKey'> = ({ node, params, label }, ctx) => {
  const rest = node.position.clone();
  const sink = new Vector3(0, -1, 0).applyQuaternion(node.quaternion).multiplyScalar(params.travel);
  const pitch = KEY_PITCH[params.code] ?? 1;

  let phase: KeyPhase = 'idle';
  /** Seconds into the current phase. */
  let time = 0;
  /** Depth when the current phase started. */
  let from = 0;
  /** 0 at rest, 1 fully down; slightly negative during the overshoot. */
  let depth = 0;
  let keyHeld = false;
  /** Presses that reached the bottom. */
  let presses = 0;

  const apply = (): void => {
    node.position.copy(rest).addScaledVector(sink, depth);
  };

  const start = (next: 'down' | 'up'): void => {
    phase = next;
    time = 0;
    from = depth;
    ctx.ticker.requestFrame();
  };

  const press = (): void => {
    start('down');
    ctx.audio.play('pop', { pitch });
  };

  const update = (delta: number): boolean => {
    if (phase === 'idle' || phase === 'held') return false;
    time += delta;
    if (phase === 'down') {
      const progress = time / PRESS_KEY.down;
      depth = from + (1 - from) * easeOutCubic(progress);
      if (progress >= 1) {
        depth = 1;
        presses += 1;
        if (keyHeld) {
          phase = 'held';
        } else {
          start('up');
        }
      }
    } else {
      const progress = time / PRESS_KEY.up;
      depth = from * (1 - easeOutBack(progress, PRESS_KEY.overshoot));
      if (progress >= 1) {
        depth = 0;
        phase = 'idle';
      }
    }
    apply();
    return phase === 'down' || phase === 'up';
  };

  const stop = ctx.ticker.add(update);

  return {
    behavior: 'pressKey',
    node,
    label,
    pointer: 'interactive',
    onClick() {
      if (phase === 'down' || phase === 'held') return;
      press();
    },
    onKey(code, down) {
      if ((KEY_ALIASES[code] ?? code) !== params.code) return;
      if (down) {
        if (keyHeld) return;
        keyHeld = true;
        // A tap already on its way down simply stays down.
        if (phase !== 'down') press();
      } else {
        if (!keyHeld) return;
        keyHeld = false;
        // Still going down: it comes up once it reaches the bottom.
        if (phase === 'held') start('up');
      }
    },
    inspect: () => ({
      code: params.code,
      phase,
      depth,
      /** Meters below rest along the key's axis (negative: above, in the overshoot). */
      offset: depth * params.travel,
      presses,
      keyHeld,
    }),
    dispose() {
      stop();
      depth = 0;
      phase = 'idle';
      apply();
    },
  };
};
