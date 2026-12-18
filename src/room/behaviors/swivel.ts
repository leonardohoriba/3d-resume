/**
 * `swivel`: the chair sways slowly around its seat axis (local +Y), a sine of `maxAngle`
 * amplitude. It is ambient motion: the room renders continuously while it runs, at 30 fps on the
 * low tier, and under reduced motion the chair stays at rest and rendering goes back to on-demand.
 *
 * Shadows: the chair stands in the sun patch from the window, so its cast shadow is one of the
 * strongest in the room. A blob shadow would lose its shape next to every other crisp shadow, so
 * the chair stays in the shadow map, which is redrawn at a throttled rate instead: once the chair
 * has turned `shadowStep` since the last draw, and never more often than `shadowInterval`. That
 * is about ten depth passes a second over a scene of some 12k triangles, on the high tier only.
 */

import { Quaternion, Vector3 } from 'three';
import { smoothstep } from '../util/easing';
import { castsShadow } from './shadows';
import type { BehaviorFactory } from './types';

export const SWIVEL = {
  /** Seconds for a full swing, there and back. */
  period: 14,
  /** Seconds for the swing to grow to full amplitude once motion starts, from rest. */
  rampUp: 3,
  /** Radians the chair turns before its shadow is redrawn (about 0.9°). */
  shadowStep: 0.015,
  /** The shortest time between two shadow redraws, in seconds. */
  shadowInterval: 1 / 15,
} as const;

const UP = new Vector3(0, 1, 0);

/** The swivel angle (radians) at `time` seconds on the ambient clock. */
export function swivelAngle(maxAngle: number, time: number): number {
  const amplitude = maxAngle * smoothstep(time / SWIVEL.rampUp);
  return amplitude * Math.sin((2 * Math.PI * time) / SWIVEL.period);
}

export const swivel: BehaviorFactory<'swivel'> = ({ node, params, label }, ctx) => {
  const rest = node.quaternion.clone();
  const yaw = new Quaternion();
  const casts = castsShadow(node);
  let angle = 0;
  /** The angle the shadow map last saw. */
  let drawnAngle = 0;
  let sinceDraw = Number.POSITIVE_INFINITY;

  const turn = (next: number): void => {
    angle = next;
    node.quaternion.copy(rest).multiply(yaw.setFromAxisAngle(UP, next));
  };

  const redrawShadow = (): void => {
    drawnAngle = angle;
    sinceDraw = 0;
    ctx.invalidateShadows();
  };

  const stop = ctx.ambient.add({
    update(delta, time) {
      turn(swivelAngle(params.maxAngle, time));
      sinceDraw += delta;
      // A zero delta sets a pose (a freeze): its shadow is due at once.
      const due = delta === 0 || sinceDraw >= SWIVEL.shadowInterval;
      if (casts && due && Math.abs(angle - drawnAngle) >= SWIVEL.shadowStep) redrawShadow();
    },
    rest() {
      turn(0);
      if (casts && drawnAngle !== 0) redrawShadow();
    },
  });

  return {
    behavior: 'swivel',
    node,
    label,
    // No reaction of its own, but it hides what is behind it (the keyboard, from some angles).
    pointer: 'solid',
    inspect: () => ({ angle }),
    dispose() {
      stop();
      node.quaternion.copy(rest);
    },
  };
};
