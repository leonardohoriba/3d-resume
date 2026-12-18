/**
 * `focusScreen`: the computer's display. A click asks the app to open the desktop through
 * `callbacks.onScreenActivate`; the app runs the transition (the camera flight, the desktop
 * import, the fade), so this stays thin. Hovering it reports `onScreenHover`, so the app can
 * start loading the desktop before the click.
 *
 * The wallpaper on the display and the flight's target come from the room (src/room/index.ts),
 * which reads this node's transform and its `width` and `height`.
 */

import type { BehaviorFactory } from './types';

export const focusScreen: BehaviorFactory<'focusScreen'> = ({ node, label }, ctx) => {
  let activations = 0;
  return {
    behavior: 'focusScreen',
    node,
    label,
    pointer: 'interactive',
    onHoverEnter() {
      ctx.callbacks.onScreenHover?.();
    },
    onClick() {
      activations += 1;
      ctx.callbacks.onScreenActivate?.();
    },
    inspect: () => ({ activations }),
    dispose() {},
  };
};
