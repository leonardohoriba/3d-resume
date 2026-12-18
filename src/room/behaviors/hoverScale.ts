/**
 * `hoverScale`: a prop grows to `scale` while the pointer is over it and shrinks back when it
 * leaves, around its origin (the base center), on a critically damped spring: quick, smooth and
 * without wobble. A touch has no hover, so a tap gives a short pulse instead.
 *
 * Shadows: the shadow map is redrawn once the scale settles, if the prop casts shadows.
 */

import { springStep } from '../util/easing';
import { castsShadow } from './shadows';
import type { BehaviorFactory } from './types';

export const HOVER_SCALE = {
  /** Spring angular frequency (1/s): most of the way in a quarter second, settled in 0.45 s. */
  omega: 18,
  /** How long a tap holds the grown scale before letting go, in seconds. */
  tapHold: 0.35,
} as const;

/** Closer than this to the target (in scale units), nearly at rest, counts as settled. */
const SETTLED = 5e-4;

export const hoverScale: BehaviorFactory<'hoverScale'> = ({ node, params, label }, ctx) => {
  const base = node.scale.clone();
  const casts = castsShadow(node);
  const spring = { value: 1, velocity: 0 };
  let target = 1;
  let moving = false;
  let hovered = false;
  /** Seconds left in a tap's pulse. */
  let hold = 0;

  const aim = (next: number): void => {
    if (next === target && !moving) return;
    target = next;
    moving = true;
    ctx.ticker.requestFrame();
  };

  const update = (delta: number): boolean => {
    if (hold > 0) {
      hold -= delta;
      if (hold <= 0 && !hovered) aim(1);
    }
    if (!moving) return hold > 0;

    springStep(spring, target, HOVER_SCALE.omega, delta);
    if (Math.abs(spring.value - target) < SETTLED && Math.abs(spring.velocity) < SETTLED * 10) {
      spring.value = target;
      spring.velocity = 0;
      moving = false;
      if (casts) ctx.invalidateShadows();
    }
    node.scale.copy(base).multiplyScalar(spring.value);
    return moving || hold > 0;
  };

  const stop = ctx.ticker.add(update);

  return {
    behavior: 'hoverScale',
    node,
    label,
    pointer: 'interactive',
    onHoverEnter() {
      hovered = true;
      aim(params.scale);
    },
    onHoverLeave() {
      hovered = false;
      if (hold <= 0) aim(1);
    },
    onClick({ pointerType }) {
      if (pointerType !== 'touch') return;
      hold = HOVER_SCALE.tapHold;
      aim(params.scale);
    },
    inspect: () => ({ scale: spring.value, target, moving }),
    dispose() {
      stop();
      node.scale.copy(base);
    },
  };
};
