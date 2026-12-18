/**
 * Easing curves and a damped spring for the room's animations. Pure math, no three.js.
 * Curves map progress `t` in [0, 1] to [0, 1] (`easeOutBack` overshoots past 1 on the way).
 */

export const clamp01 = (t: number): number => Math.min(Math.max(t, 0), 1);

export const easeOutCubic = (t: number): number => 1 - (1 - clamp01(t)) ** 3;

/** Cubic ease in and out: a slow start, a fast middle and a slow stop. The camera flights use it. */
export const power3InOut = (t: number): number => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
};

/** Smooth start and stop (Hermite smoothstep). */
export const smoothstep = (t: number): number => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};

/**
 * Ends past 1 and settles back. `overshoot` 1.70158 peaks about 10% past the target; smaller is
 * subtler.
 */
export const easeOutBack = (t: number, overshoot = 1.70158): number => {
  const x = clamp01(t) - 1;
  return 1 + (overshoot + 1) * x ** 3 + overshoot * x ** 2;
};

export interface SpringState {
  value: number;
  velocity: number;
}

/**
 * Advances a critically damped spring toward `target` by `delta` seconds, in place. `omega` is
 * the spring's angular frequency: about 4 / omega seconds to settle, with no overshoot. The step
 * is exact, so it stays stable at any frame rate.
 */
export function springStep(state: SpringState, target: number, omega: number, delta: number): void {
  const offset = state.value - target;
  const decay = Math.exp(-omega * delta);
  const drift = (state.velocity + omega * offset) * delta;
  state.velocity = (state.velocity - omega * drift) * decay;
  state.value = target + (offset + drift) * decay;
}
